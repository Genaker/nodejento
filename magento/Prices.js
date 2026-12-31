const { Feature } = require('./Feature');
const { NotAnswered } = require('./errors');

const money = (value, currency) => ({ value: Number(value), currency });
// PHP round(): 1.005 is 1.01.
const round = (value, digits = 2) => Number(`${Math.round(Number(`${Number(value).toFixed(8)}e${digits}`))}e-${digits}`);

// The group of the visitor, see Customers.storeFor(). 0 is a guest.
const groupOf = (store) => Number(store.customer_group_id || 0);

/**
 * Prices from Magento's own price index (catalog_product_index_price), for the website and the customer
 * group of `store`.
 */
class Prices extends Feature {
  /** Map(id => { price, final_price, min_price, max_price, tier_price }). */
  async index(ids, store) {
    if (!ids.length) return new Map();
    const rows = await this.db.select(
      'SELECT entity_id, price, final_price, min_price, max_price, tier_price FROM catalog_product_index_price WHERE entity_id IN (:ids) AND website_id = :websiteId AND customer_group_id = :group',
      { ids, websiteId: store.website_id, group: groupOf(store) }
    );
    return new Map(rows.map((row) => [row.entity_id, row]));
  }

  /**
   * Tier prices of the group, the smallest quantity first: Map(id => [{ quantity, price, percent }]). `percent`
   * is set when the admin gave a discount instead of a price.
   */
  async tiers(ids, store) {
    const result = new Map();
    if (!ids.length) return result;
    const link = await this.magento.staging.linkField('catalog_product_entity');
    const { staging } = this.magento;
    const rows = await this.db.select(
      `SELECT e.entity_id, t.qty, t.value, t.percentage_value, p.price FROM catalog_product_entity_tier_price t
       JOIN catalog_product_entity e ON e.${link} = t.${link}
       LEFT JOIN catalog_product_index_price p ON p.entity_id = e.entity_id AND p.website_id = :websiteId AND p.customer_group_id = :group
       WHERE e.entity_id IN (:ids) AND t.website_id IN (0, :websiteId) AND (t.all_groups = 1 OR t.customer_group_id = :group)${await staging.now('catalog_product_entity', 'e')}
       ORDER BY t.qty, t.value_id`,
      { ids, websiteId: store.website_id, group: groupOf(store), version: await staging.version() }
    );
    for (const row of rows) {
      const percent = Number(row.percentage_value) || null;
      const price = percent ? Number(row.price) * (1 - percent / 100) : Number(row.value);
      result.set(row.entity_id, [...(result.get(row.entity_id) || []), { quantity: Number(row.qty), price: round(price), percent }]);
    }
    return result;
  }

  /** GraphQL's `price_tiers` of a product with this regular price. */
  tierPrices(tiers, regular, currency) {
    // Two for one quantity (of the group and for everybody, for example): the lower one counts.
    const lowest = new Map();
    for (const tier of tiers) {
      const other = lowest.get(tier.quantity);
      if (other?.second) throw new NotAnswered('three tier prices for one quantity');
      lowest.set(tier.quantity, other ? { ...(tier.price < other.price ? tier : other), second: true } : tier);
    }
    const base = Number(regular);
    return [...lowest.values()].map(({ quantity, price, percent }) => {
      const amount = percent ? round(base * percent / 100) : Math.max(0, round(base - price));
      return { quantity, final_price: money(price, currency), discount: { amount_off: amount, percent_off: percent ?? (amount && base ? round((amount / base) * 100) : 0) } };
    });
  }

  /**
   * Products whose price in the index cannot be trusted: a catalog price rule gave them a price, but not
   * for these days. Magento reads the rule's price of today, the index keeps the last one it worked out
   * (its cron did not run). Magento shows another price for them than the index has.
   */
  async withOutdatedRulePrice(ids, store) {
    if (!ids.length) return new Set();
    // Magento keeps the rule prices of yesterday, today and tomorrow, by the time of the shop.
    const day = new Date(Date.now() - 2 * 86400000).toISOString().slice(0, 10);
    const rows = await this.db.select(
      'SELECT product_id FROM catalogrule_product_price WHERE product_id IN (:ids) AND website_id = :websiteId AND customer_group_id = :group GROUP BY product_id HAVING MAX(rule_date) < :day',
      { ids, websiteId: store.website_id, group: groupOf(store), day }
    );
    return new Set(rows.map((row) => row.product_id));
  }

  /** The currency prices are shown in. Converted prices and prices with tax are not worked out here. */
  async currency(store, currencyHeader) {
    const [base, display, taxDisplay, taxIncluded] = await Promise.all([
      this.config('currency/options/base', store, 'USD'),
      this.config('currency/options/default', store, 'USD'),
      this.config('tax/display/type', store, '1'),
      this.config('tax/calculation/price_includes_tax', store, '0'),
    ]);
    if (display !== base || (currencyHeader && currencyHeader !== base)) throw new NotAnswered('converted prices');
    if (String(taxDisplay) !== '1' || String(taxIncluded) !== '0') throw new NotAnswered('prices with tax');
    return base;
  }

  /** GraphQL's PriceRange from the cheapest and the dearest { regular, final }. */
  range(min, max, currency) {
    const side = (row) => ({ regular_price: money(row.regular, currency), final_price: money(row.final, currency) });
    return { minimum_price: side(min), maximum_price: side(max) };
  }
}

module.exports = { Prices, round };
