const { Feature } = require('./Feature');
const { NotAnswered } = require('./errors');

const SHUFFLE = 0;
const BY_ID = 1;
// Magento collects up to 40 products and shows 20.
const COLLECT = 40;
const SHOW = 20;

// Rules can compare anything with anything. Worked out here: "is in category N", one or several of them.
function categoriesOf(rule) {
  let actions;
  try {
    actions = JSON.parse(rule.actions_serialized);
  } catch {
    throw new NotAnswered(`product rule ${rule.rule_id}`);
  }
  const conditions = actions.conditions || [];
  const simple = conditions.length > 0 && String(actions.value) === '1' && (conditions.length === 1 || actions.aggregator === 'any')
    && conditions.every((c) => /Condition\\Product\\Attributes$/.test(c.type) && c.attribute === 'category_ids' && c.value_type === 'constant' && ['==', '()'].includes(c.operator) && /^[\d\s,]+$/.test(c.value));
  if (!simple || rule.from_date || rule.to_date || rule.segments) throw new NotAnswered(`product rule ${rule.rule_id}`);
  return conditions.flatMap((c) => c.value.split(',').map((id) => Number(id)).filter(Boolean));
}

function shuffled(ids) {
  const list = [...ids];
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

/**
 * Related Product Rules of Adobe Commerce (Magento_TargetRule): products added to the related, up-sell
 * and cross-sell lists by rules. The rule types are 1, 2 and 3.
 */
class TargetRules extends Feature {
  /**
   * What the rules gave for a product the last time Magento worked it out: Magento keeps that in its
   * cache (type target_rule), so with the cache connected the list is Magento's own.
   * Map(product id => Map(id => priority)) of the products that have a record.
   */
  async results(type, ids, store) {
    const result = new Map();
    const { cache } = this.magento;
    if (!cache) return result;
    await Promise.all(ids.map(async (id) => {
      const record = await cache.magentoRecord(`TARGET_RULE_${Number(type)}_${Number(id)}_${Number(store.store_id)}_${Number(store.customer_group_id || 0)}_0`);
      if (!record) return;
      try {
        result.set(id, new Map(Object.entries(JSON.parse(record)).map(([product, priority]) => [Number(product), Number(priority)])));
      } catch {
        // Not what is expected: worked out here.
      }
    }));
    return result;
  }

  /** Active rules that apply to these products, by priority; [] on Open Source. */
  async rules(ids, types) {
    if (!ids.length || !(await this.db.hasTable('magento_targetrule'))) return [];
    return this.db.select(
      `SELECT p.product_id, r.rule_id, r.apply_to, r.actions_serialized, r.positions_limit, r.sort_order, r.from_date, r.to_date,
              (SELECT COUNT(*) FROM magento_targetrule_customersegment s WHERE s.rule_id = r.rule_id) AS segments
       FROM magento_targetrule r JOIN magento_targetrule_product p ON p.rule_id = r.rule_id
       WHERE r.is_active = 1 AND r.apply_to IN (:types) AND p.product_id IN (:ids) ORDER BY r.sort_order, r.rule_id`,
      { ids, types }
    );
  }

  /**
   * Products assigned to the categories that a guest sees and can buy: [{ category_id, product_id }].
   * Magento takes the first ones without saying in which order; its index gives them by position in the root category.
   */
  async buyableInCategories(categoryIds, store) {
    if (!categoryIds.length) return [];
    const soldOut = await this.magento.stock.showsSoldOut(store);
    return this.db.select(
      `SELECT c.category_id, c.product_id FROM catalog_category_product c
       JOIN catalog_category_product_index_store${Number(store.store_id)} i ON i.product_id = c.product_id AND i.category_id = :root AND i.visibility IN (2, 4)
       JOIN catalog_product_index_price p ON p.entity_id = c.product_id AND p.website_id = :website AND p.customer_group_id = :group
       LEFT JOIN cataloginventory_stock_status s ON s.product_id = c.product_id
       WHERE c.category_id IN (:categoryIds)${soldOut ? '' : ' AND s.stock_status = 1'}
       ORDER BY i.visibility, i.is_parent, i.position, i.product_id`,
      { categoryIds, root: store.root_category_id, website: store.website_id, group: Number(store.customer_group_id || 0) }
    );
  }

  /** Is there an active rule for some customers only (Customer Segments)? */
  async hasSegments() {
    if (!(await this.db.hasTable('magento_targetrule_customersegment'))) return false;
    return Boolean(await this.db.cached('targetrulesegments', () => this.db.one('SELECT r.rule_id FROM magento_targetrule r JOIN magento_targetrule_customersegment s ON s.rule_id = r.rule_id WHERE r.is_active = 1 LIMIT 1')));
  }

  /** The setting of a list: `behavior` (chosen and rules, chosen only, rules only) and `rotation`. `name` is related, upsell or crosssell. */
  async settings(name, store) {
    const get = async (setting) => Number(await this.config(`catalog/magento_targetrule/${name}_${setting}`, store, 0));
    return { behavior: await get('position_behavior'), rotation: await get('rotation_mode') };
  }

  /**
   * The products the rules add for each product, in the order they are shown:
   * Map(rule type => Map(product id => [id])). `lists` is [{ type, rotation }].
   */
  async products(ids, lists, store) {
    // Which segments a customer is in is not known here.
    if (store.customer_group_id && lists.length && (await this.hasSegments())) throw new NotAnswered('product rules for customer segments');
    // What Magento worked out before, from its cache; the rules are read only for the other products.
    const known = new Map(await Promise.all(lists.map(async ({ type }) => [type, await this.results(type, ids, store)])));
    const unknown = ids.filter((id) => lists.some(({ type }) => !known.get(type).has(id)));
    const rules = unknown.length ? await this.rules(unknown, lists.map(({ type }) => type)) : [];
    const categories = new Map(rules.map((rule) => [rule.rule_id, categoriesOf(rule)]));
    const buyable = rules.length ? await this.buyableInCategories([...new Set([...categories.values()].flat())], store) : [];

    // As Magento: the products of the rules by priority, up to COLLECT of them. Map(id => priority).
    const matched = (id, type) => {
      const found = new Map();
      for (const rule of rules.filter((entry) => entry.product_id === id && entry.apply_to === type)) {
        if (found.size >= COLLECT) break;
        const wanted = categories.get(rule.rule_id);
        const all = new Set(buyable.filter((row) => wanted.includes(row.category_id)).map((row) => row.product_id));
        const fresh = [...all].filter((other) => other !== id && !found.has(other));
        for (const other of rule.positions_limit ? fresh.slice(0, rule.positions_limit) : fresh) found.set(other, rule.sort_order || 0);
      }
      return found;
    };

    const shown = (id, { type, rotation }) => {
      const found = new Map(known.get(type).get(id) || matched(id, type));
      found.delete(id);
      if (!found.size) return [];
      if (![SHUFFLE, BY_ID].includes(rotation)) throw new NotAnswered('weighted order of product rules');
      const order = rotation === SHUFFLE ? shuffled(found.keys()) : [...found.keys()].sort((a, b) => a - b);
      return order.sort((a, b) => found.get(a) - found.get(b)).slice(0, SHOW);
    };
    return new Map(lists.map((list) => [list.type, new Map(ids.map((id) => [id, shown(id, list)]))]));
  }
}

module.exports = { TargetRules };
