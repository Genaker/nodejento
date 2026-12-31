const { Feature, uid, empty } = require('./Feature');
const { NotAnswered, only } = require('./errors');
const { round } = require('./Prices');

const FIXED_PRICE = 1;
const ENABLED = 1;
const MULTIPLE = ['multi', 'checkbox'];
// The parts of a bundle need not be visible in the shop.
const ANY_VISIBILITY = [1, 2, 3, 4];
const ATTRIBUTES = ['price_type', 'sku_type', 'weight_type', 'price_view', 'shipment_type', 'special_price', 'special_from_date', 'special_to_date'];

const same = (a, b) => Math.abs(Number(a) - Number(b)) < 0.01;
const sum = (list) => list.reduce((total, value) => total + value, 0);

// Magento compares dates by the day, both ends included.
function isActive(from, to) {
  const today = new Date().toISOString().slice(0, 10);
  const day = (value) => (value instanceof Date ? value.toISOString() : String(value)).slice(0, 10);
  return (empty(from) || day(from) <= today) && (empty(to) || day(to) >= today);
}

/** Bundle products: their options, the parts to choose from, and what the bundle costs. */
class BundleProducts extends Feature {
  /** Options of bundles in the order of the admin: [{ option_id, parent, required, position, type, title }]. */
  async options(bundles, storeId) {
    if (!bundles.length) return [];
    const byLink = new Map(bundles.map((row) => [row.link_id, row.entity_id]));
    const rows = await this.db.select(
      `SELECT o.option_id, o.parent_id, o.required, o.position, o.type, COALESCE(s.title, d.title) AS title
       FROM catalog_product_bundle_option o
       LEFT JOIN catalog_product_bundle_option_value d ON d.option_id = o.option_id AND d.parent_product_id = o.parent_id AND d.store_id = 0
       LEFT JOIN catalog_product_bundle_option_value s ON s.option_id = o.option_id AND s.parent_product_id = o.parent_id AND s.store_id = :storeId
       WHERE o.parent_id IN (:links) ORDER BY o.position, o.option_id`,
      { links: [...byLink.keys()], storeId }
    );
    return rows.map((row) => ({ ...row, parent: byLink.get(row.parent_id) }));
  }

  /** The parts of bundles. `website_price` is set when a website has a price of its own for a part. */
  async selections(bundles, websiteId) {
    if (!bundles.length) return [];
    const byLink = new Map(bundles.map((row) => [row.link_id, row.entity_id]));
    const rows = await this.db.select(
      `SELECT s.selection_id, s.option_id, s.parent_product_id, s.product_id, s.position, s.is_default, s.selection_price_type,
              s.selection_price_value, s.selection_qty, s.selection_can_change_qty, w.selection_id AS website_price
       FROM catalog_product_bundle_selection s
       LEFT JOIN catalog_product_bundle_selection_price w ON w.selection_id = s.selection_id AND w.parent_product_id = s.parent_product_id AND w.website_id = :websiteId
       WHERE s.parent_product_id IN (:links) ORDER BY s.selection_id`,
      { links: [...byLink.keys()], websiteId }
    );
    return rows.map((row) => ({ ...row, parent: byLink.get(row.parent_product_id) }));
  }

  /** Everything about these bundles, for view(): Map(id => bundle). */
  async load(bundles, store) {
    if (!bundles.length) return new Map();
    const { products, prices, stock } = this.magento;
    const [attributes, options, selections, soldOut] = await Promise.all([
      products.attributes(bundles.map((row) => row.entity_id), ATTRIBUTES, store.store_id),
      this.options(bundles, store.store_id),
      this.selections(bundles, store.website_id),
      stock.showsSoldOut(store),
    ]);
    const ids = [...new Set(selections.map((selection) => selection.product_id))];
    const [rows, names, inWebsite, index, status, tiers, outdated] = await Promise.all([
      products.byId(ids), products.attributes(ids, ['name', 'status'], store.store_id), products.inWebsite(ids, store.website_id),
      prices.index(ids, store), stock.status(ids), prices.tiers(ids, store), prices.withOutdatedRulePrice(ids, store),
    ]);
    const byId = new Map(rows.map((row) => [row.entity_id, row]));
    const parts = new Map(bundles.map((row) => [row.entity_id, []]));
    for (const selection of selections) {
      const id = selection.product_id;
      if (!byId.has(id) || !inWebsite.has(id) || Number(names[id]?.status) !== ENABLED) continue;
      const inStock = Number(status.get(id)) === 1;
      parts.get(selection.parent).push({ ...selection, row: byId.get(id), name: names[id].name ?? null, price: index.get(id), tiers: tiers.get(id) || [], inStock, outdated: outdated.has(id) });
    }
    return new Map(bundles.map((row) => {
      const own = parts.get(row.entity_id);
      return [row.entity_id, {
        attributes: attributes[row.entity_id] || {},
        options: options.filter((option) => option.parent === row.entity_id),
        // A sold out part is left out; a shop that shows sold out products treats it in another way.
        parts: own.filter((part) => part.inStock),
        unclear: (soldOut && own.some((part) => !part.inStock)) || own.some((part) => part.website_price || part.outdated || (part.inStock && !part.price)),
      }];
    }));
  }

  // The price of a part: of the product itself, at this quantity.
  #partPrice(part, regular, discount) {
    if (regular) return round(part.price.price);
    const qty = Number(part.selection_qty);
    const best = Math.min(Number(part.price.final_price), ...part.tiers.filter((tier) => tier.quantity <= qty).map((tier) => tier.price));
    return round(round(best * discount, 4));
  }

  // Cheapest and dearest way to fill the options. `worth` compares two parts, `cost` is what one costs.
  #extremes(bundle, worth, cost, cheapestOfAll) {
    const filled = bundle.options.map((option) => ({ option, parts: bundle.parts.filter((part) => part.option_id === option.option_id) })).filter(({ parts }) => parts.length);
    const pick = (parts, better) => parts.reduce((best, part) => (better(worth(part), worth(best)) ? part : best));
    const cheapest = ({ parts }) => cost(pick(parts, (a, b) => a < b));
    const required = filled.filter(({ option }) => Number(option.required));
    let min = sum(required.map(cheapest));
    // Nothing is required: at least one part must be bought.
    if (cheapestOfAll && !bundle.options.some((option) => Number(option.required)) && filled.length) min = Math.min(...filled.map(cheapest));
    const max = sum(filled.map(({ option, parts }) => (MULTIPLE.includes(option.type) ? sum(parts.map(cost)) : cost(pick(parts, (a, b) => a > b)))));
    return { min, max };
  }

  // The sum of the parts, each at its own price.
  #ofParts(bundle, discount) {
    const qty = (part) => Number(part.selection_qty);
    const range = (regular) => this.#extremes(bundle, (part) => Number(regular ? part.price.price : part.price.final_price) * qty(part), (part) => this.#partPrice(part, regular, discount) * qty(part), true);
    return { regular: range(true), final: range(false) };
  }

  // The bundle's own price and what is added for each part.
  #ofBundle(bundle, price, discount) {
    const base = Number(price.price);
    const range = (rate) => {
      const extra = (part) => round((Number(part.selection_price_type) ? base * Number(part.selection_price_value) / 100 : Number(part.selection_price_value)) * rate, 4) * Number(part.selection_qty);
      const { min, max } = this.#extremes(bundle, extra, extra, false);
      return { min: base * rate + min, max: base * rate + max };
    };
    return { regular: range(1), final: range(discount) };
  }

  /**
   * What the bundle costs: { price, parts }, each { regular: { min, max }, final: { min, max } }. `price` is of
   * the bundle, `parts` what Magento shows at every option: always the sum of the parts, also for a fixed price.
   * Worked out as Magento does, and compared with its price index: when they differ there is something this
   * does not know (a rule, a tax), and the bundle is not answered.
   */
  #cost(row, bundle, price, tiers) {
    const a = bundle.attributes;
    if (bundle.unclear || !bundle.parts.length) throw new NotAnswered(`parts of bundle ${row.sku}`);
    // For a bundle the special price is a percentage.
    const discount = !empty(a.special_price) && isActive(a.special_from_date, a.special_to_date) ? Number(a.special_price) / 100 : 1;
    const fixed = Number(a.price_type) === FIXED_PRICE;
    if (tiers.length && (!fixed || tiers.some((tier) => tier.quantity <= 1))) throw new NotAnswered(`tier prices of ${row.sku}`);
    const parts = this.#ofParts(bundle, discount);
    const own = fixed ? this.#ofBundle(bundle, price, discount) : parts;
    // The index does not know tier prices of the parts.
    const indexed = fixed ? own : this.#ofParts({ ...bundle, parts: bundle.parts.map((part) => ({ ...part, tiers: [] })) }, discount);
    if (!same(indexed.final.min, price.min_price) || !same(indexed.final.max, price.max_price)) throw new NotAnswered(`price of bundle ${row.sku}`);
    return { price: own, parts };
  }

  #range({ regular, final }, currency) {
    return this.magento.prices.range({ regular: round(regular.min, 4), final: round(final.min, 4) }, { regular: round(regular.max, 4), final: round(final.max, 4) }, currency);
  }

  /** The fields of a BundleProduct, on top of `base`, the fields every product has. `bundle` is from load(). */
  view(row, base, bundle, tiers, settings, store) {
    const a = bundle.attributes;
    const cost = this.#cost(row, bundle, base.price, tiers);
    let described;
    const products = () => (described ||= this.magento.products.describe([...new Map(bundle.parts.map((part) => [part.product_id, part.row])).values()], settings, store, ANY_VISIBILITY).then((items) => new Map(items.map((item) => [item.id, item]))));
    const isDynamic = (value) => Number(value ?? 0) === 0;

    return {
      ...base,
      // With Multi Source Inventory Magento says this of every bundle in the catalog: it looks for the
      // parts a shopper has chosen, and there are none yet. `salable` is the truth.
      stock_status: settings.multiSource ? 'OUT_OF_STOCK' : base.stock_status,
      price_range: this.#range(cost.price, settings.currency),
      dynamic_sku: isDynamic(a.sku_type),
      dynamic_price: isDynamic(a.price_type),
      dynamic_weight: isDynamic(a.weight_type),
      price_view: Number(a.price_view ?? 0) ? 'AS_LOW_AS' : 'PRICE_RANGE',
      ship_bundle_items: Number(a.shipment_type ?? 0) ? 'SEPARATELY' : 'TOGETHER',
      items: bundle.options.map((option) => only({
        uid: uid(`bundle/${option.option_id}`),
        option_id: option.option_id,
        title: option.title,
        required: Boolean(Number(option.required)),
        type: option.type,
        position: option.position,
        sku: row.sku,
        price_range: this.#range(cost.parts, settings.currency),
        options: bundle.parts.filter((part) => part.option_id === option.option_id).map((part) => only({
          uid: uid(`bundle/${option.option_id}/${part.selection_id}/${Math.trunc(Number(part.selection_qty))}`),
          id: part.selection_id,
          quantity: Number(part.selection_qty),
          position: part.position,
          is_default: Boolean(Number(part.is_default)),
          price: Number(part.selection_price_value),
          price_type: Number(part.selection_price_type) ? 'PERCENT' : 'FIXED',
          can_change_quantity: Boolean(Number(part.selection_can_change_qty)),
          label: part.name,
          product: async () => {
            const product = (await products()).get(part.product_id);
            if (!product) throw new NotAnswered(`part of bundle ${row.sku}`);
            return product;
          },
        })),
      })),
    };
  }
}

module.exports = { BundleProducts };
