// How cache tags are made from the data of an answer: Magento's tags, "cat_p" for the kind of data
// and "cat_p_8" for one entity. The business logic only says what it answers with:
//
//   const tags = new CacheTags();
//   tags.products(data, filter);
//   reply.header('X-Magento-Tags', tags.getTags().join(','));

const PRODUCT = 'cat_p';
const CATEGORY = 'cat_c';
// The products assigned to a category. Magento purges it when one joins or leaves.
const CATEGORY_PRODUCTS = 'cat_c_p';
const CMS_PAGE = 'cms_p';
const CMS_BLOCK = 'cms_b';
const STORE_CONFIG = 'gql_store_config';
const CURRENCY = 'gql_currency';

const idOf = ({ uid }) => Buffer.from(String(uid), 'base64').toString();

class CacheTags {
  #tags = new Set();

  /** All tags of the answer, each once. Empty: nobody could clear the answer, so do not cache it. */
  getTags() {
    return [...this.#tags];
  }

  /** Tags of one kind: "cms_b" and "cms_b_3" for add('cms_b', [3]). Nothing for no ids. */
  add(kind, ids) {
    if (!ids.length) return;
    this.#tags.add(kind);
    for (const id of ids) this.#tags.add(`${kind}_${id}`);
  }

  /** The value of `products`, and the filter it was asked with. */
  products({ items }, filter) {
    const { eq, in: list } = filter?.category_uid || {};
    const categories = [eq, ...(list || [])].filter(Boolean).map((uid) => idOf({ uid }));
    this.add(CATEGORY, categories);
    this.add(CATEGORY_PRODUCTS, categories);
    // An empty category has the tag of products too.
    if (categories.length) this.#tags.add(PRODUCT);
    this.add(PRODUCT, items.map((item) => item.id));
  }

  /** Products shown next to a product. */
  linkedProducts(products) {
    this.add(PRODUCT, products.map((product) => product.id));
  }

  categories(categories) {
    this.add(CATEGORY, categories.map(idOf));
  }

  /** How many products a category has. */
  productCount(category) {
    this.add(CATEGORY_PRODUCTS, [idOf(category)]);
  }

  cmsPage(page) {
    this.add(CMS_PAGE, [page.page_id]);
  }

  cmsBlocks({ items }) {
    this.add(CMS_BLOCK, items.flatMap((block) => [block.block_id, block.identifier]));
  }

  /** The value of `availableStores`. */
  stores(stores) {
    if (!stores.length) return;
    const [first] = stores;
    // One group out of several: the list is of that group alone.
    const oneGroup = new Set(stores.map((store) => store.group_id)).size === 1 && first.website_groups !== 1;
    this.add(STORE_CONFIG, [...stores.map((store) => store.id), `website_${first.website_id}${oneGroup ? `group_${first.group_id}` : ''}`]);
  }

  currency(store) {
    this.add(CURRENCY, [store.store_id]);
  }

  /** The value of `route`: null for an unknown URL. */
  route(route) {
    if (route?.type === 'PRODUCT') this.add(PRODUCT, [idOf(route)]);
    if (route?.type === 'CATEGORY') this.add(CATEGORY, [idOf(route)]);
    if (route?.type === 'CMS_PAGE') this.add(CMS_PAGE, [route.page_id]);
  }
}

module.exports = { CacheTags };
