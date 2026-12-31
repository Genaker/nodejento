const { Feature } = require('./Feature');
const { NotAnswered, only } = require('./errors');

const ENABLED = 1;
const ANY_VISIBILITY = [1, 2, 3, 4];
// By link type, in the order Magento lists them.
const LINK_TYPES = [[1, 'related'], [5, 'crosssell'], [4, 'upsell'], [3, 'associated']];
const PARTS = 3;

/** Grouped products: products sold next to each other on one page, each at its own price. */
class GroupedProducts extends Feature {
  /** Everything about these products, for view(): Map(id => { links, prices, unclear }). */
  async load(groups, store) {
    if (!groups.length) return new Map();
    const { linkedProducts, products, prices, stock } = this.magento;
    const [links, soldOut] = await Promise.all([linkedProducts.links(groups, LINK_TYPES.map(([type]) => type)), stock.showsSoldOut(store)]);
    const ids = [...new Set(links.map((link) => link.linked_id))];
    const [rows, attributes, inWebsite, index, status, outdated] = await Promise.all([
      products.byId(ids), products.attributes(ids, ['status'], store.store_id), products.inWebsite(ids, store.website_id),
      prices.index(ids, store), stock.status(ids), prices.withOutdatedRulePrice(ids, store),
    ]);
    const byId = new Map(rows.map((row) => [row.entity_id, row]));
    const shown = links.filter(({ linked_id: id }) => byId.has(id) && inWebsite.has(id) && Number(attributes[id]?.status) === ENABLED);
    const inStock = ({ linked_id: id }) => Number(status.get(id)) === 1;
    return new Map(groups.map((row) => {
      const own = shown.filter((link) => link.product_id === row.entity_id);
      const parts = own.filter((link) => link.type === PARTS && inStock(link));
      return [row.entity_id, {
        links: own.filter(inStock).map((link) => ({ ...link, row: byId.get(link.linked_id) })),
        prices: parts.map((link) => index.get(link.linked_id)).filter(Boolean),
        // A sold out part is left out; a shop that shows sold out products treats it in another way.
        unclear: (soldOut && own.some((link) => !inStock(link))) || parts.some((link) => !index.has(link.linked_id) || outdated.has(link.linked_id)),
      }];
    }));
  }

  /** The fields of a GroupedProduct, on top of `base`, the fields every product has. `group` is from load(). */
  view(row, base, group, settings, store) {
    if (group.unclear || !group.prices.length) throw new NotAnswered(`parts of grouped product ${row.sku}`);
    // It costs what the cheapest part costs; the cheapest regular price can be of another part.
    const lowest = (field) => Math.min(...group.prices.map((price) => Number(price[field])));
    const price = { regular: lowest('price'), final: lowest('final_price') };
    const parts = group.links.filter((link) => link.type === PARTS);
    let described;
    const products = () => (described ||= this.magento.products.describe(parts.map((link) => link.row), settings, store, ANY_VISIBILITY).then((items) => new Map(items.map((item) => [item.id, item]))));
    return {
      ...base,
      price_range: this.magento.prices.range(price, price, settings.currency),
      items: parts.map((link) => only({
        product: async () => {
          const product = (await products()).get(link.linked_id);
          if (!product) throw new NotAnswered(`part of grouped product ${row.sku}`);
          return product;
        },
      })),
      product_links: LINK_TYPES.flatMap(([type, name]) => group.links.filter((link) => link.type === type)
        .map((link) => only({ linked_product_sku: link.row.sku, position: Number(link.position ?? 0), link_type: name }))),
    };
  }
}

module.exports = { GroupedProducts };
