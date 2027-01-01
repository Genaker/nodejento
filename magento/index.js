// Magento's features, one class each: its tables (raw SQL) and its rules, as Magento applies them.
// Whatever needs Magento's data reads it through these, so each rule is written once:
//
//   const magento = new Magento(sequelize, getLiteModels(EAV_MODELS), { cache });
//   const store = await magento.stores.get('default');
//   const route = await magento.urlRewrites.find('gear/bags.html', store);
//   const prices = await magento.prices.index([1, 2], store.website_id);
//
// A feature reaches the others through `this.magento`. A method that reads a table takes a list of
// ids and is one query. What a feature does not reproduce exactly it does not answer (NotAnswered).
const { Database } = require('./Database');
const { ContentStaging } = require('./ContentStaging');
const { Stores } = require('./Stores');
const { UrlRewrites } = require('./UrlRewrites');
const { Categories } = require('./Categories');
const { Cms } = require('./Cms');
const { Currencies } = require('./Currencies');
const { Products } = require('./Products');
const { Prices } = require('./Prices');
const { Stock } = require('./Stock');
const { Reviews } = require('./Reviews');
const { MediaGallery } = require('./MediaGallery');
const { ConfigurableProducts } = require('./ConfigurableProducts');
const { BundleProducts } = require('./BundleProducts');
const { GroupedProducts } = require('./GroupedProducts');
const { GiftCards } = require('./GiftCards');
const { LinkedProducts } = require('./LinkedProducts');
const { Customers } = require('./Customers');
const { TargetRules } = require('./TargetRules');
const { LayeredNavigation } = require('./LayeredNavigation');
const { CatalogSearch } = require('./CatalogSearch');
const { NotAnswered } = require('./errors');

// The models the features need (utils/eav.js reads attributes through them).
const EAV_MODELS = [
  'EavAttribute',
  ...['Product', 'Category'].flatMap((entity) =>
    ['Varchar', 'Int', 'Decimal', 'Text', 'Datetime'].map((type) => `Catalog${entity}Entity${type}`)
  ),
];

const FEATURES = {
  staging: ContentStaging,
  stores: Stores,
  customers: Customers,
  urlRewrites: UrlRewrites,
  categories: Categories,
  cms: Cms,
  currencies: Currencies,
  products: Products,
  prices: Prices,
  stock: Stock,
  reviews: Reviews,
  mediaGallery: MediaGallery,
  configurableProducts: ConfigurableProducts,
  bundleProducts: BundleProducts,
  groupedProducts: GroupedProducts,
  giftCards: GiftCards,
  linkedProducts: LinkedProducts,
  targetRules: TargetRules,
  layeredNavigation: LayeredNavigation,
  search: CatalogSearch,
};

class Magento {
  /**
   * `cache`: Magento's own cache (cache/MagentoRedisCache.js), for what Magento keeps there. `url`: Magento's
   * GraphQL, asked once whether the token of a customer is valid. `extensions` (extensions.js): what a shop's own
   * modules add to Magento. All optional.
   */
  constructor(sequelize, models, { cache, url, extensions = [] } = {}) {
    this.db = new Database(sequelize, models);
    this.cache = cache;
    this.url = url;
    this.extensions = extensions;
    const features = { ...FEATURES };
    // An extension gives `(Base) => Feature`: a feature of its own, or one of Magento's with its rules changed.
    for (const extension of extensions) for (const [name, extend] of Object.entries(extension.features || {})) features[name] = extend(features[name]);
    for (const [name, Feature] of Object.entries(features)) this[name] = new Feature(this);
  }
}

module.exports = { Magento, EAV_MODELS, FEATURES, NotAnswered };
