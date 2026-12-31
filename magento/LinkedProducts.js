const { Feature } = require('./Feature');
const { NotAnswered } = require('./errors');

/** By GraphQL field: the link type of catalog_product_link, and the type and setting name of the rules. */
const LINKED = {
  related_products: { link: 1, rule: 1, setting: 'related' },
  upsell_products: { link: 4, rule: 2, setting: 'upsell' },
  crosssell_products: { link: 5, rule: 3, setting: 'crosssell' },
};
const CHOSEN_AND_RULES = 0;
const CHOSEN_ONLY = 1;
const RULES_ONLY = 2;

/**
 * Products shown next to a product: related, up-sell and cross-sell. The ones chosen in the admin and,
 * on Adobe Commerce, the ones the Related Product Rules add (TargetRules).
 */
class LinkedProducts extends Feature {
  /** Links of products to others in the order of the admin: [{ product_id, type, linked_id, position }]. */
  async links(products, types) {
    if (!products.length) return [];
    const byLink = new Map(products.map((row) => [row.link_id, row.entity_id]));
    const rows = await this.db.select(
      `SELECT l.product_id, l.link_type_id AS type, l.linked_product_id AS linked_id, p.value AS position FROM catalog_product_link l
       LEFT JOIN catalog_product_link_attribute a ON a.link_type_id = l.link_type_id AND a.product_link_attribute_code = 'position'
       LEFT JOIN catalog_product_link_attribute_int p ON p.link_id = l.link_id AND p.product_link_attribute_id = a.product_link_attribute_id
       WHERE l.product_id IN (:links) AND l.link_type_id IN (:types) ORDER BY p.value, l.link_id`,
      { links: [...byLink.keys()], types }
    );
    return rows.map((row) => ({ ...row, product_id: byLink.get(row.product_id) }));
  }

  /**
   * For every field of `fields` a Map(product id => { byRules: [id], chosen: [id] }), in the order they are
   * shown. The chosen ones may be hidden or sold out; the others are products a guest can buy.
   */
  async ids(rows, fields, store) {
    const { targetRules } = this.magento;
    const lists = await Promise.all(fields.map(async (field) => ({ field, ...LINKED[field], ...(await targetRules.settings(LINKED[field].setting, store)) })));
    const ofRules = lists.filter(({ behavior }) => [CHOSEN_AND_RULES, RULES_ONLY].includes(behavior));
    const [links, byRules] = await Promise.all([
      this.links(rows, lists.map(({ link }) => link)),
      targetRules.products(rows.map((row) => row.entity_id), ofRules.map(({ rule, rotation }) => ({ type: rule, rotation })), store),
    ]);
    return new Map(lists.map((list) => [list.field, new Map(rows.map((row) => [row.entity_id, {
      byRules: byRules.get(list.rule)?.get(row.entity_id) || [],
      chosen: [CHOSEN_AND_RULES, CHOSEN_ONLY].includes(list.behavior) ? links.filter((link) => link.product_id === row.entity_id && link.type === list.link).map((link) => link.linked_id) : [],
    }]))]));
  }

  /** How many of the products chosen in the admin are shown; 0: all of them, as Magento does. */
  async chosenLimit() {
    return 0;
  }

  /** For every field a Map(product id => [products as GraphQL values]). `settings` are Products.settings(). */
  async of(rows, fields, settings, store) {
    const { products, stock } = this.magento;
    const ids = await this.ids(rows, fields, store);
    const all = [...new Set([...ids.values()].flatMap((byProduct) => [...byProduct.values()].flatMap(({ byRules, chosen }) => [...byRules, ...chosen])))];
    const [limit, soldOut, found] = await Promise.all([
      this.chosenLimit(store),
      stock.showsSoldOut(store),
      products.byId(all),
    ]);
    const described = new Map((all.length ? await products.describe(found, settings, store) : []).map((item) => [item.id, item]));
    const available = (item) => item.salable;
    const pick = ({ byRules, chosen }) => {
      if (byRules.some((id) => !described.has(id))) throw new NotAnswered('product of a rule');
      let own = chosen.filter((id) => described.has(id)).map((id) => described.get(id));
      if (!soldOut) own = own.filter(available);
      if (Number(limit)) own = own.slice(0, Number(limit));
      // A product can be there twice: chosen, and added by a rule. So it is in Magento.
      return [...byRules.map((id) => described.get(id)), ...own.filter(available)];
    };
    return new Map([...ids].map(([field, byProduct]) => [field, new Map([...byProduct].map(([id, both]) => [id, pick(both)]))]));
  }
}

module.exports = { LinkedProducts, LINKED };
