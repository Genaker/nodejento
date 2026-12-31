const { decodeHTML } = require('entities');
const { flattenProducts } = require('../utils/eav');
const { Feature, uid, empty } = require('./Feature');
const { NotAnswered, only } = require('./errors');
const { LINKED } = require('./LinkedProducts');

// Products in the shape of Magento's `products` query, put together from the other features: prices,
// stock, images, reviews, variants, parts, categories, linked products. What is not reproduced exactly
// (downloadable products, tax-inclusive or converted prices, ...) is not answered.
const TYPES = { simple: 'SimpleProduct', virtual: 'VirtualProduct', configurable: 'ConfigurableProduct', bundle: 'BundleProduct', grouped: 'GroupedProduct', giftcard: 'GiftCardProduct' };
const ATTRIBUTES = ['name', 'url_key', 'status', 'visibility', 'small_image', 'small_image_label', 'short_description', 'meta_title', 'meta_description', 'meta_keyword', 'image', 'thumbnail'];
// Without the other image roles: Magento does not load them for a variant and gives only this one.
const CHILD_ATTRIBUTES = ['name', 'status', 'small_image', 'small_image_label'];
const ENABLED = 1;
const VISIBLE_IN_CATALOG = [2, 4];

// Magento gives names with HTML entities decoded: "Band&trade;" is "Band™".
const text = (value) => (empty(value) ? null : decodeHTML(String(value)));

// Runs `load` when the first field asks for it, once for all products.
function lazy(load) {
  let value;
  return () => (value ||= load());
}


class Products extends Feature {
  // ---- the tables: every read takes a list of ids and is one query ----

  async #rows(where, values) {
    if (!values.length) return [];
    const { staging } = this.magento;
    const link = await staging.linkField('catalog_product_entity');
    return this.db.select(`SELECT entity_id, ${link} AS link_id, sku, type_id FROM catalog_product_entity WHERE ${where}${await staging.now('catalog_product_entity')}`, {
      values, version: await staging.version(),
    });
  }

  /** Rows of the products with these SKUs. `link_id` is the id other product tables point at. */
  bySku(skus) {
    return this.#rows('sku IN (:values)', skus);
  }

  byId(ids) {
    return this.#rows('entity_id IN (:values)', ids);
  }

  /** { id: { code: value } }, with the store's value before the default one. */
  attributes(ids, codes, storeId) {
    return ids.length && codes.length ? flattenProducts(this.db.models, ids, codes, storeId) : {};
  }

  async inWebsite(ids, websiteId) {
    if (!ids.length) return new Set();
    const rows = await this.db.select('SELECT product_id FROM catalog_product_website WHERE product_id IN (:ids) AND website_id = :websiteId', { ids, websiteId });
    return new Set(rows.map((row) => row.product_id));
  }

  /** What a URL needs of its product: sku, type and page layout. */
  async forRoute(id, storeId) {
    const row = await this.magento.staging.activeRow('catalog_product_entity', 'entity_id', id, 'entity_id, sku, type_id');
    if (!row) return null;
    return { ...row, ...(await flattenProducts(this.db.models, [id], ['page_layout'], storeId))[id] };
  }

  async hasCustomOptions(product) {
    return Boolean(await this.db.one('SELECT option_id FROM catalog_product_option WHERE product_id = :link LIMIT 1', { link: product.link_id }));
  }

  // ---- what an extension adds ----

  /** The attributes read for every product, and for every variant of a configurable one. */
  attributeCodes() {
    return ATTRIBUTES;
  }

  childAttributeCodes() {
    return CHILD_ATTRIBUTES;
  }

  /** More fields of a product, from its `attributes`; `variants` are the attributes of its variants. None in Magento itself. */
  extraFields() {
    return {};
  }

  /** More fields of the `products` answer. `find()` gives the search result, see CatalogSearch.products(). */
  extraListFields() {
    return {};
  }

  // ---- products as GraphQL values ----

  /** Settings of the store that decide how a product is shown. Anything unusual is not answered. */
  async settings(store, currencyHeader) {
    const { prices, stock, mediaGallery } = this.magento;
    const [permissions, sharedCatalog, suffix, currency, imageBase, stocks, multiSource] = await Promise.all([
      this.config('catalog/magento_catalogpermissions/enabled', store, '0'),
      this.config('btob/website_configuration/sharedcatalog_active', store, '0'),
      this.config('catalog/seo/product_url_suffix', store, '.html'),
      prices.currency(store, currencyHeader),
      mediaGallery.cacheUrl(store),
      stock.count(),
      stock.isMultiSource(),
    ]);
    if (String(permissions) === '1' || String(sharedCatalog) === '1') throw new NotAnswered('catalog permissions');
    if (stocks > 1) throw new NotAnswered('several stocks');
    return { suffix: suffix ?? '', currency, imageBase, multiSource };
  }

  /** The fields every product has. `data` holds what was loaded for all products at once. */
  #common(row, attributes, data, settings) {
    const { mediaGallery } = this.magento;
    const price = data.prices.get(row.entity_id);
    if (!price) throw new NotAnswered(`price of ${row.sku}`);
    if (data.outdated.has(row.entity_id)) throw new NotAnswered(`outdated rule price of ${row.sku}`);
    const salable = Number(data.stock.get(row.entity_id)) === 1;
    return {
      __typename: TYPES[row.type_id],
      uid: uid(row.entity_id),
      id: row.entity_id,
      sku: row.sku,
      name: text(attributes.name),
      stock_status: salable ? 'IN_STOCK' : 'OUT_OF_STOCK',
      // Not a field of GraphQL: can it be bought? Magento says OUT_OF_STOCK of some that can (BundleProducts).
      salable,
      small_image: () => mediaGallery.smallImage(attributes, settings.imageBase, row.sku),
      price_tiers: () => this.magento.prices.tierPrices(data.tiers.get(row.entity_id) || [], price.price, settings.currency),
      media_gallery: async () => mediaGallery.images((await data.galleries()).get(row.entity_id) || [], attributes, settings.imageBase),
      price,
    };
  }

  #simple(row, attributes, data, settings) {
    const base = this.#common(row, attributes, data, settings);
    const own = { regular: base.price.price, final: base.price.final_price };
    return { ...base, price_range: this.magento.prices.range(own, own, settings.currency) };
  }

  // Its own tier prices: Magento allows none for these kinds.
  #withoutTiers(row, data) {
    if (data.tiers.has(row.entity_id)) throw new NotAnswered(`tier prices of ${row.sku}`);
  }

  #bundle(row, attributes, data, settings, store) {
    return this.magento.bundleProducts.view(row, this.#common(row, attributes, data, settings), data.bundles.get(row.entity_id), data.tiers.get(row.entity_id) || [], settings, store);
  }

  #grouped(row, attributes, data, settings, store) {
    this.#withoutTiers(row, data);
    return this.magento.groupedProducts.view(row, this.#common(row, attributes, data, settings), data.groups.get(row.entity_id), settings, store);
  }

  #giftCard(row, attributes, data, settings) {
    this.#withoutTiers(row, data);
    return this.magento.giftCards.view(this.#common(row, attributes, data, settings), data.cards.get(row.entity_id), settings);
  }

  #configurable(row, attributes, data, settings) {
    this.#withoutTiers(row, data);
    const asSimple = (child, childAttributes) => this.#simple(child, childAttributes, data, settings);
    return this.magento.configurableProducts.view(row, this.#common(row, attributes, data, settings), data, settings, asSimple);
  }

  /** The products of `found` (rows) that a shopper can see, as GraphQL values. `settings` are this.settings(). */
  async describe(found, settings, store, visibilities = VISIBLE_IN_CATALOG) {
    const { prices, stock, reviews, mediaGallery, configurableProducts, bundleProducts, groupedProducts, giftCards, categories, linkedProducts } = this.magento;
    const ids = found.map((row) => row.entity_id);
    const [attributes, inWebsite] = await Promise.all([this.attributes(ids, this.attributeCodes(), store.store_id), this.inWebsite(ids, store.website_id)]);
    const rows = found.filter((row) => {
      const a = attributes[row.entity_id] || {};
      return inWebsite.has(row.entity_id) && Number(a.status) === ENABLED && visibilities.includes(Number(a.visibility));
    });
    for (const row of rows) if (!TYPES[row.type_id]) throw new NotAnswered(`${row.type_id} product ${row.sku}`);

    // Everything else in batches: variants first, then prices, stock and options for all of them.
    const ofType = (type) => rows.filter((row) => row.type_id === type);
    const parents = ofType('configurable');
    const [links, options] = await Promise.all([configurableProducts.links(parents), configurableProducts.attributes(parents, store.store_id)]);
    const childIds = [...new Set([...links.values()].flat())];
    const optionCodes = [...new Set([...options.values()].flat().map((option) => option.code).filter(Boolean))];
    const all = [...rows.map((row) => row.entity_id), ...childIds];
    const [childRows, childAttributes, childValues, priceIndex, stockStatus, tiers, reviewSummary, optionValues, outdated, bundles, groups, cards] = await Promise.all([
      this.byId(childIds),
      this.attributes(childIds, this.childAttributeCodes(), store.store_id),
      this.attributes(childIds, optionCodes, store.store_id),
      prices.index(all, store),
      stock.status(all),
      prices.tiers(all, store),
      reviews.summary(rows.map((row) => row.entity_id), store.store_id),
      configurableProducts.optionValues([...new Set([...options.values()].flat().map((option) => option.attribute_id))], store.store_id),
      prices.withOutdatedRulePrice(all, store),
      bundleProducts.load(ofType('bundle'), store),
      groupedProducts.load(ofType('grouped'), store),
      giftCards.load(ofType('giftcard'), store),
    ]);
    const ofCategories = lazy(async () => {
      const byProduct = await categories.idsOfProducts(rows.map((row) => row.entity_id), store.store_id);
      const loaded = await categories.many([...new Set([...byProduct.values()].flat())], store);
      return { byProduct, loaded };
    });
    const data = {
      galleries: lazy(() => mediaGallery.ofProducts([...rows, ...childRows], store.store_id)),
      prices: priceIndex, stock: stockStatus, tiers, links, options, optionValues, outdated, bundles, groups, cards,
      children: new Map(childRows.map((row) => [row.entity_id, { row, attributes: childAttributes[row.entity_id] || {}, values: childValues[row.entity_id] || {} }])),
    };

    // Related, up-sell and cross-sell products: one load for all fields the query asks for.
    let linked;
    const linkedTo = (field, id) => {
      if (!linked || linked.started) {
        const load = { fields: new Set(), started: false };
        load.result = Promise.resolve().then(() => {
          load.started = true;
          return linkedProducts.of(rows, [...load.fields], settings, store);
        });
        linked = load;
      }
      linked.fields.add(field);
      return linked.result.then((byField) => byField.get(field).get(id));
    };

    return rows.map((row) => {
      const a = attributes[row.entity_id] || {};
      if (!empty(a.short_description) && a.short_description.includes('{{')) throw new NotAnswered(`short description of ${row.sku}`);
      const review = reviewSummary.get(row.entity_id);
      const kind = { configurable: this.#configurable, bundle: this.#bundle, grouped: this.#grouped, giftcard: this.#giftCard }[row.type_id] || this.#simple;
      const item = {
        ...kind.call(this, row, a, data, settings, store),
        url_key: a.url_key ?? null,
        url_suffix: settings.suffix,
        short_description: { html: a.short_description ?? '' },
        rating_summary: review ? Number(review.rating_summary) : 0,
        review_count: review ? Number(review.reviews_count) : 0,
        meta_title: a.meta_title ?? null,
        meta_description: a.meta_description ?? null,
        meta_keyword: a.meta_keyword ?? null,
        ...Object.fromEntries(Object.keys(LINKED).map((field) => [field, async (_, { cacheTags }) => {
          const products = await linkedTo(field, row.entity_id);
          cacheTags.linkedProducts(products);
          return products;
        }])),
        options: async () => {
          if (await this.hasCustomOptions(row)) throw new NotAnswered(`custom options of ${row.sku}`);
          return [];
        },
        staged: false,
        reviews: (args) => reviews.page(row.entity_id, store, args),
        categories: async (_, { cacheTags }) => {
          const { byProduct, loaded } = await ofCategories();
          const own = (byProduct.get(row.entity_id) || []).filter((id) => loaded.has(id)).map((id) => loaded.get(id));
          cacheTags.categories(own);
          return own;
        },
        // Fields of the route query; not part of a product list.
        relative_url: null,
        redirect_code: 0,
        type: null,
        ...this.extraFields(row, a, { store, variants: (links.get(row.entity_id) || []).map((id) => childAttributes[id] || {}) }),
      };
      return only(item);
    });
  }

  /** The value of GraphQL's `products(search, filter, sort, pageSize, currentPage)`. `asks(field)`: is the field in the query? */
  async list(args, store, currencyHeader, asks = () => false) {
    const { search, layeredNavigation } = this.magento;
    const filter = args.filter || {};
    const names = Object.keys(filter);
    const { pageSize = 20, currentPage = 1 } = args;
    const term = args.search;
    if ((!term && !names.length) || (term !== undefined && term !== null && !term) || pageSize < 1 || currentPage < 1) throw new NotAnswered('product query');
    const settings = await this.settings(store, currencyHeader);

    // Product data by SKU needs no search index; the layers of a product page do.
    const bySku = !term && names.length === 1 && names[0] === 'sku' && !args.sort;
    const find = lazy(() => search.products({ term, filter, sort: args.sort, pageSize, currentPage, withLayers: asks('aggregations') }, store));
    let items;
    let total;
    if (bySku) {
      if (Object.keys(filter.sku).some((key) => !['eq', 'in'].includes(key))) throw new NotAnswered('product filter');
      const skus = [...new Set([...(filter.sku.eq === undefined ? [] : [filter.sku.eq]), ...(filter.sku.in || [])])];
      if (!skus.length) throw new NotAnswered('product filter');
      if (skus.length > pageSize || currentPage !== 1) throw new NotAnswered('more products than one page');
      // The order Magento gives without a sort: the newest product first.
      items = (await this.describe(await this.bySku(skus), settings, store)).sort((a, b) => b.id - a.id);
      total = items.length;
    } else {
      const page = await find();
      total = page.total;
      if (total && currentPage > Math.ceil(total / pageSize)) throw new NotAnswered('page past the last one');
      const described = new Map((await this.describe(await this.byId(page.ids), settings, store, page.visibilities)).map((item) => [item.id, item]));
      // In the index but not visible in the database: the index is behind.
      if (page.ids.some((id) => !described.has(id))) throw new NotAnswered('product of the search index');
      items = page.ids.map((id) => described.get(id));
    }

    return {
      items,
      total_count: total,
      page_info: { current_page: currentPage, page_size: pageSize, total_pages: Math.ceil(total / pageSize) },
      aggregations: async ({ filter: wanted }) => (total ? (await find()).aggregations(Boolean(wanted?.category?.includeDirectChildrenOnly)) : []),
      // Magento may suggest other words when nothing is found.
      suggestions: () => {
        if (term && !total) throw new NotAnswered('search suggestions');
        return [];
      },
      sort_fields: async () => ({
        default: await this.config('catalog/frontend/default_sort_by', store, 'position'),
        options: [{ label: 'Position', value: 'position' }, ...(await layeredNavigation.sortable(store.store_id))],
      }),
      ...this.extraListFields({ filter, find, store }),
    };
  }
}

module.exports = { Products };
