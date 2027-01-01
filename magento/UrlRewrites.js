const { Feature, uid } = require('./Feature');
const { NotAnswered, only } = require('./errors');

// URLs of the shop and what they lead to, the way Magento resolves them (UrlRewrite DbStorage,
// UrlRewriteGraphQl AbstractEntityUrl + Route).
const PRODUCT_TYPES = {
  simple: 'SimpleProduct',
  virtual: 'VirtualProduct',
  configurable: 'ConfigurableProduct',
  bundle: 'BundleProduct',
  downloadable: 'DownloadableProduct',
  grouped: 'GroupedProduct',
  giftcard: 'GiftCardProduct',
};
const REDIRECTS = [301, 302];

const rtrim = (value) => value.replace(/\/+$/, '');

// PHP urldecode()
function urldecode(value) {
  try {
    return decodeURIComponent(value.replace(/\+/g, ' '));
  } catch {
    return value;
  }
}

// PHP parse_url() for a relative URL
function parseUrl(url) {
  if (/^[a-z][a-z0-9+.-]*:|^\/\//i.test(url)) throw new NotAnswered('absolute URL');
  const withoutHash = url.split('#')[0];
  const mark = withoutHash.indexOf('?');
  let path = mark < 0 ? withoutHash : withoutHash.slice(0, mark);
  if (!path) throw new NotAnswered('URL without a path');
  if (path.startsWith('/') && path !== '/') path = path.replace(/^\/+/, '');
  return { path, query: mark < 0 ? '' : withoutHash.slice(mark + 1) };
}

class UrlRewrites extends Feature {
  byRequestPath(paths, storeId) {
    return this.db.select('SELECT * FROM url_rewrite WHERE request_path IN (:paths) AND store_id = :storeId', { paths, storeId });
  }

  byTargetPath(path, storeId) {
    return this.db.one('SELECT * FROM url_rewrite WHERE target_path = :path AND store_id = :storeId ORDER BY url_rewrite_id LIMIT 1', { path, storeId });
  }

  // DbStorage::doFindOneByData() for a request path: also matches with or without the last slash.
  async #findByRequestPath(requestPath, storeId) {
    const decoded = urldecode(requestPath);
    const paths = [...new Set([rtrim(requestPath), `${rtrim(requestPath)}/`, rtrim(decoded), `${rtrim(decoded)}/`])];
    const rows = await this.byRequestPath(paths, storeId);
    if (!rows.length) return null;

    const byPriority = {};
    for (const row of rows) {
      const trimmed = rtrim(row.request_path || '');
      let priority = 5;
      if (trimmed === rtrim(row.target_path || '')) priority = 99;
      else if (row.request_path === requestPath) priority = 1;
      else if (row.request_path === decoded) priority = 2;
      else if (trimmed === rtrim(requestPath)) priority = 3;
      else if (trimmed === rtrim(decoded)) priority = 4;
      byPriority[priority] = row;
    }
    const best = byPriority[Math.min(...Object.keys(byPriority).map(Number))];

    const exact = best.request_path === requestPath || best.request_path === decoded;
    if (exact || REDIRECTS.includes(Number(best.redirect_type))) return best;
    // Only the last slash differs: Magento redirects to the stored path.
    return { entity_type: 'custom', entity_id: 0, request_path: requestPath, target_path: best.request_path, redirect_type: 301, store_id: best.store_id };
  }

  /** Where a URL leads: { relative_url, redirect_code, type, entityId }, or null when it is unknown. */
  async find(url, store) {
    const { path: parsedPath, query } = parseUrl(url);
    const path = parsedPath === '/' ? await this.magento.stores.homePageIdentifier(store) : parsedPath;

    let redirectCode = 0;
    let rewrite = await this.#findByRequestPath(path, store.store_id);
    if (rewrite) redirectCode = Number(rewrite.redirect_type);
    else rewrite = await this.byTargetPath(path, store.store_id);
    if (!rewrite) return null;

    let final = rewrite;
    for (let hops = 0; ; hops++) {
      if (hops > 20) throw new NotAnswered('redirect loop');
      const next = await this.#findByRequestPath(final.target_path, Number(final.store_id));
      if (!next) break;
      final = next;
    }

    let entityId = Number(final.entity_id);
    let entityType = final.entity_type;
    if (!entityId) {
      const entity = await this.byTargetPath(final.target_path, store.store_id);
      if (!entity) throw new NotAnswered('redirect to a path without an entity');
      entityId = Number(entity.entity_id);
      entityType = entity.entity_type;
    }
    if (redirectCode === 0 && !entityId) throw new NotAnswered('no entity for the URL');

    let relativeUrl = rewrite.request_path;
    if (redirectCode > 0) relativeUrl = Number(final.redirect_type) > 0 ? final.target_path : final.request_path;
    if (query) relativeUrl += `?${query}`;

    return {
      relative_url: relativeUrl,
      redirect_code: redirectCode,
      type: entityId ? entityType.toUpperCase().replace(/-/g, '_') : null,
      entityId,
    };
  }

  async #entity(type, id, store) {
    const { products, categories, cms } = this.magento;
    if (type === 'PRODUCT') {
      const product = await products.forRoute(id, store.store_id);
      const typename = product && PRODUCT_TYPES[product.type_id];
      if (!typename) throw new NotAnswered(`product ${id}`);
      return { __typename: typename, uid: uid(id), sku: product.sku, page_layout: product.page_layout ?? null };
    }
    if (type === 'CATEGORY') {
      const category = await categories.one(id, store);
      if (!category) throw new NotAnswered(`category ${id}`);
      return category;
    }
    if (type === 'CMS_PAGE') {
      const page = await cms.pageById(id);
      if (!page || !Number(page.is_active)) throw new NotAnswered(`CMS page ${id}`);
      return { __typename: 'CmsPage', page_id: id, identifier: page.identifier, page_layout: page.page_layout ?? null };
    }
    throw new NotAnswered(`entity type ${type}`);
  }

  /** The value of GraphQL's `route(url)`: the entity with where the URL leads; null when the URL is unknown. */
  async route(url, store) {
    // PHP empty(): '0' is empty too.
    if (typeof url !== 'string' || !url.trim() || url.trim() === '0') throw new NotAnswered('empty url');
    const found = await this.find(url, store);
    if (!found) return null;
    const { entityId, ...route } = found;
    const data = route.type ? await this.#entity(route.type, entityId, store) : { __typename: 'RoutableUrl' };
    const answer = { ...data, ...route };
    // A product page asks for the rest of the product with the products query, not here.
    return route.type === 'PRODUCT' || route.type === 'CMS_PAGE' ? only(answer) : answer;
  }
}

module.exports = { UrlRewrites };
