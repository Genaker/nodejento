const { flattenCategories } = require('../utils/eav');
const { Feature, uid, empty } = require('./Feature');
const { NotAnswered } = require('./errors');

// Categories the way Magento shows them: the tree, the breadcrumbs, the counts.
const ATTRIBUTES = [
  'name', 'is_active', 'meta_title', 'meta_description', 'display_mode', 'is_anchor', 'url_path', 'url_key', 'page_layout',
  // Not answered when set: they need CMS blocks or media URLs.
  'image', 'landing_page',
];
const CRUMB_ATTRIBUTES = ['name', 'url_path', 'url_key', 'is_active'];

/** The id in a category uid. */
function categoryId(value) {
  const id = Number(Buffer.from(String(value), 'base64').toString());
  if (!Number.isInteger(id) || id <= 0 || uid(id) !== value) throw new NotAnswered('category uid');
  return id;
}

class Categories extends Feature {
  /** Rows of the categories that exist, in the version active now. */
  async rows(ids) {
    if (!ids.length) return [];
    const { staging } = this.magento;
    return this.db.select(`SELECT entity_id, parent_id, path, level, position FROM catalog_category_entity WHERE entity_id IN (:ids)${await staging.now('catalog_category_entity')}`, {
      ids, version: await staging.version(),
    });
  }

  /** Direct children of the categories, in the order of the admin tree. */
  async children(parentIds) {
    if (!parentIds.length) return [];
    const { staging } = this.magento;
    return this.db.select(
      `SELECT entity_id, parent_id FROM catalog_category_entity WHERE parent_id IN (:parentIds)${await staging.now('catalog_category_entity')} ORDER BY position, entity_id`,
      { parentIds, version: await staging.version() }
    );
  }

  /** { id: { code: value } }, with the store's value before the default one. */
  attributes(ids, codes, storeId) {
    return flattenCategories(this.db.models, ids, codes, storeId);
  }

  /** Products a shopper sees in the category: Magento's own category index of the store, without the sold out ones when the shop hides them. */
  async productCount(id, store) {
    const inStock = (await this.magento.stock.showsSoldOut(store)) ? '' : ' JOIN cataloginventory_stock_status s ON s.product_id = i.product_id AND s.stock_status = 1';
    const row = await this.db.one(
      `SELECT COUNT(DISTINCT i.product_id) AS total FROM catalog_category_product_index_store${Number(store.store_id)} i${inStock} WHERE i.category_id = :id AND i.visibility IN (2, 4)`,
      { id }
    );
    return Number(row.total);
  }

  /** Categories a product is listed in, from Magento's category index: Map(id => [category id]). */
  async idsOfProducts(ids, storeId) {
    const result = new Map(ids.map((id) => [id, []]));
    if (!ids.length) return result;
    const rows = await this.db.select(
      `SELECT DISTINCT i.product_id, i.category_id FROM catalog_category_product_index_store${Number(storeId)} i
       WHERE i.product_id IN (:ids) AND i.category_id NOT IN (SELECT root_category_id FROM store_group) ORDER BY i.product_id, i.category_id`,
      { ids }
    );
    for (const row of rows) result.get(row.product_id).push(row.category_id);
    return result;
  }

  /**
   * Categories by id with `depth` levels of active children, loaded in batches: one query for the rows
   * of a level and one per attribute table, however many categories there are.
   */
  async #tree(ids, store, depth) {
    const nodes = new Map();
    let level = ids;
    for (let i = 0; i <= depth && level.length; i++) {
      const [rows, attributes] = await Promise.all([this.rows(level), this.attributes(level, this.attributeCodes(), store.store_id)]);
      for (const row of rows) nodes.set(row.entity_id, { ...row, attributes: attributes[row.entity_id] || {}, childIds: null });
      if (i === depth) break;
      const children = await this.children(level);
      for (const id of level) if (nodes.has(id)) nodes.get(id).childIds = [];
      for (const child of children) nodes.get(child.parent_id)?.childIds.push(child.entity_id);
      level = children.map((child) => child.entity_id);
    }
    return nodes;
  }

  /** The attributes read for every category; an extension adds its own. */
  attributeCodes() {
    return ATTRIBUTES;
  }

  /** The ids of a category's breadcrumbs from its path: the parents below the root category of the store. */
  breadcrumbIds(path) {
    return path.slice(2, -1);
  }

  /** One breadcrumb. `attributes` are the parent's, `level` its level in the tree. */
  breadcrumb(id, attributes, level) {
    return {
      category_id: id,
      category_uid: uid(id),
      category_level: level,
      category_name: attributes.name ?? null,
      category_url_path: attributes.url_path ?? null,
      category_url_key: attributes.url_key ?? null,
    };
  }

  /** More fields of a category, from its `attributes`: none in Magento itself. */
  extraFields() {
    return {};
  }

  /** A category as GraphQL's CategoryTree. What costs a read is a function, run only when it is asked for. */
  #view(store, config, nodes, id, parentsOf = (path) => this.attributes(path, CRUMB_ATTRIBUTES, store.store_id)) {
    const node = nodes.get(id);
    const a = node.attributes;
    const suffix = config.suffix;

    // Children that are active, in the order of the admin tree.
    const children = async () => {
      let tree = nodes;
      if (!node.childIds || node.childIds.some((child) => !tree.has(child))) tree = await this.#tree([id], store, 2);
      return tree.get(id).childIds.filter((child) => Number(tree.get(child).attributes.is_active) === 1).map((child) => this.#view(store, config, tree, child));
    };

    const category = {
      __typename: 'CategoryTree',
      uid: uid(id),
      name: a.name ?? null,
      meta_title: a.meta_title ?? null,
      meta_description: a.meta_description ?? null,
      display_mode: a.display_mode ?? null,
      page_layout: a.page_layout ?? null,
      is_anchor: empty(a.is_anchor) ? null : Number(a.is_anchor),
      url_path: a.url_path ?? null,
      url_key: a.url_key ?? null,
      url_suffix: suffix,
      relative_url: null,
      redirect_code: 0,
      type: null,
      canonical_url: null,
      children_count: async () => String((await children()).length),
      children,
      products: (_, { cacheTags }) => {
        cacheTags.productCount(category);
        return { total_count: () => this.productCount(id, store) };
      },
      breadcrumbs: async () => {
        const all = String(node.path).split('/').map(Number);
        const path = this.breadcrumbIds(all);
        if (!path.length) return null;
        const parents = await parentsOf(path);
        // A switched-off parent is left out.
        const crumbs = path.filter((parent) => Number(parents[parent]?.is_active) === 1).map((parent) => this.breadcrumb(parent, parents[parent], all.indexOf(parent), suffix));
        return crumbs.length ? crumbs : null;
      },
      // Read by a field only when the query asks for it.
      image: () => {
        if (!empty(a.image)) throw new NotAnswered('category image');
        return null;
      },
      cms_block: () => {
        if (!empty(a.landing_page)) throw new NotAnswered('category CMS block');
        return null;
      },
      ...this.extraFields(a, store),
    };
    return category;
  }

  async #settings(store) {
    const [suffix, canonical, permissions, sharedCatalog] = await Promise.all([
      this.config('catalog/seo/category_url_suffix', store, '.html'),
      this.config('catalog/seo/category_canonical_tag', store, '0'),
      this.config('catalog/magento_catalogpermissions/enabled', store, '0'),
      this.config('btob/website_configuration/sharedcatalog_active', store, '0'),
    ]);
    // Who sees which category is by customer group there.
    if (String(permissions) === '1' || String(sharedCatalog) === '1') throw new NotAnswered('catalog permissions');
    if (canonical !== '0') throw new NotAnswered('category canonical URLs');
    return { suffix: suffix ?? '' };
  }

  /** One category for a URL: exists or null, whether active or not, as Magento does there. */
  async one(id, store) {
    const [config, nodes] = await Promise.all([this.#settings(store), this.#tree([id], store, 0)]);
    return nodes.has(id) ? this.#view(store, config, nodes, id) : null;
  }

  /** Map(id => category) for the categories of products; all breadcrumbs together take one more read. */
  async many(ids, store) {
    if (!ids.length) return new Map();
    const [config, nodes] = await Promise.all([this.#settings(store), this.#tree(ids, store, 0)]);
    let all;
    const parentsOf = () => (all ||= this.attributes([...new Set([...nodes.values()].flatMap((node) => this.breadcrumbIds(String(node.path).split('/').map(Number))))], CRUMB_ATTRIBUTES, store.store_id));
    return new Map([...nodes.keys()].map((id) => [id, this.#view(store, config, nodes, id, parentsOf)]));
  }

  /** The value of GraphQL's `categoryList(filters)`. Only `category_uid: { eq }` and `{ in }` are answered. */
  async list(filters, store) {
    const names = Object.keys(filters || {});
    const filter = filters?.category_uid;
    if (names.length !== 1 || !filter) throw new NotAnswered('category filter');
    const uids = [...(filter.eq === undefined ? [] : [filter.eq]), ...(filter.in || [])];
    if (!uids.length || Object.keys(filter).some((key) => !['eq', 'in'].includes(key))) throw new NotAnswered('category filter');
    const ids = [...new Set(uids.map(categoryId))];

    const [config, nodes] = await Promise.all([this.#settings(store), this.#tree(ids, store, 2)]);
    const root = `1/${store.root_category_id}`;
    // A switched-off category is not listed.
    const found = ids.filter((id) => nodes.has(id) && Number(nodes.get(id).attributes.is_active) === 1);
    for (const id of found) {
      const { path } = nodes.get(id);
      // Magento's answer for these is not reproduced here.
      if (path !== root && !String(path).startsWith(`${root}/`)) throw new NotAnswered('category of another store');
    }
    // Magento lists them by position in the tree, not in the order asked.
    found.sort((a, b) => nodes.get(a).position - nodes.get(b).position || a - b);
    return found.map((id) => this.#view(store, config, nodes, id));
  }
}

module.exports = { Categories, categoryId };
