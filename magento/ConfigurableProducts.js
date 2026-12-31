const { Feature, uid, empty } = require('./Feature');
const { NotAnswered } = require('./errors');

const ENABLED = 1;
const SWATCH_TYPES = { 0: 'TextSwatchData', 1: 'ColorSwatchData' };

/** Configurable products: their variants, options and swatches. */
class ConfigurableProducts extends Feature {
  /** More fields of a configurable option: none in Magento itself. */
  optionFields() {
    return {};
  }

  /** Variants of configurable products: Map(parent id => [child id]). */
  async links(parents) {
    const result = new Map();
    if (!parents.length) return result;
    const byLink = new Map(parents.map((row) => [row.link_id, row.entity_id]));
    const rows = await this.db.select('SELECT parent_id, product_id FROM catalog_product_super_link WHERE parent_id IN (:links) ORDER BY link_id', { links: [...byLink.keys()] });
    for (const row of rows) {
      const parent = byLink.get(row.parent_id);
      if (!result.has(parent)) result.set(parent, []);
      result.get(parent).push(row.product_id);
    }
    return result;
  }

  /** Options of configurable products: Map(parent id => [{ attribute_id, code, position, label, frontend_input, swatch_input_type }]). */
  async attributes(parents, storeId) {
    const result = new Map();
    if (!parents.length) return result;
    const byLink = new Map(parents.map((row) => [row.link_id, row.entity_id]));
    const rows = await this.db.select(
      `SELECT s.product_id, s.attribute_id, s.position, a.attribute_code, a.frontend_input, a.frontend_label, c.additional_data,
              ls.value AS store_label, ls.use_default AS store_use_default, ld.value AS default_label, ld.use_default AS default_use_default,
              al.value AS attribute_store_label
       FROM catalog_product_super_attribute s
       JOIN eav_attribute a ON a.attribute_id = s.attribute_id
       LEFT JOIN catalog_eav_attribute c ON c.attribute_id = s.attribute_id
       LEFT JOIN catalog_product_super_attribute_label ls ON ls.product_super_attribute_id = s.product_super_attribute_id AND ls.store_id = :storeId
       LEFT JOIN catalog_product_super_attribute_label ld ON ld.product_super_attribute_id = s.product_super_attribute_id AND ld.store_id = 0
       LEFT JOIN eav_attribute_label al ON al.attribute_id = s.attribute_id AND al.store_id = :storeId
       WHERE s.product_id IN (:links) ORDER BY s.attribute_id`,
      { links: [...byLink.keys()], storeId }
    );
    for (const row of rows) {
      const parent = byLink.get(row.product_id);
      const own = row.store_label !== null ? { value: row.store_label, useDefault: row.store_use_default } : { value: row.default_label, useDefault: row.default_use_default };
      let swatch = null;
      try {
        swatch = JSON.parse(row.additional_data || '{}').swatch_input_type || null;
      } catch {
        swatch = null;
      }
      if (!result.has(parent)) result.set(parent, []);
      result.get(parent).push({
        attribute_id: row.attribute_id,
        code: row.attribute_code,
        position: row.position,
        frontend_input: row.frontend_input,
        swatch_input_type: swatch,
        label: own.value !== null && !Number(own.useDefault) ? own.value : row.attribute_store_label ?? row.frontend_label,
      });
    }
    return result;
  }

  /** Option values of attributes: Map(option id => { label, sort_order, swatch_type, swatch_value }). */
  async optionValues(attributeIds, storeId) {
    if (!attributeIds.length) return new Map();
    const rows = await this.db.select(
      `SELECT o.option_id, o.sort_order, COALESCE(vs.value, vd.value) AS label,
              COALESCE(ss.type, sd.type) AS swatch_type, COALESCE(ss.value, sd.value) AS swatch_value
       FROM eav_attribute_option o
       LEFT JOIN eav_attribute_option_value vs ON vs.option_id = o.option_id AND vs.store_id = :storeId
       LEFT JOIN eav_attribute_option_value vd ON vd.option_id = o.option_id AND vd.store_id = 0
       LEFT JOIN eav_attribute_option_swatch ss ON ss.option_id = o.option_id AND ss.store_id = :storeId
       LEFT JOIN eav_attribute_option_swatch sd ON sd.option_id = o.option_id AND sd.store_id = 0
       WHERE o.attribute_id IN (:attributeIds)`,
      { attributeIds, storeId }
    );
    return new Map(rows.map((row) => [row.option_id, row]));
  }

  /**
   * A configurable product from `base`, the fields every product has. `data` holds what was loaded for
   * all products at once; `asSimple(row, attributes)` describes a variant.
   */
  view(row, base, data, settings, asSimple) {
    const options = data.options.get(row.entity_id) || [];
    const children = (data.links.get(row.entity_id) || [])
      .map((id) => data.children.get(id))
      .filter((child) => child && Number(child.attributes.status) === ENABLED && data.prices.has(child.row.entity_id));
    for (const option of options) if (!option.code) throw new NotAnswered(`option of ${row.sku}`);

    const label = (option, value) => {
      const found = data.optionValues.get(Number(value));
      if (!found) throw new NotAnswered(`option value ${value} of ${row.sku}`);
      return found;
    };
    const variants = children.map((child) => ({
      attributes: options.map((option) => {
        const value = Number(child.values[option.code]);
        return { uid: uid(`configurable/${option.attribute_id}/${value}`), code: option.code, value_index: value, label: label(option, value).label };
      }),
      product: asSimple(child.row, child.attributes),
    }));

    // Regular and final price of the cheapest and of the dearest variant that can be bought.
    const offers = variants.filter((variant) => variant.product.stock_status === 'IN_STOCK').map((variant) => variant.product.price);
    const pick = (compare) => offers.reduce((best, price) => (compare(Number(price.final_price), Number(best.final_price)) ? price : best), offers[0]);
    const range = offers.length
      ? this.magento.prices.range(...[pick((a, b) => a < b), pick((a, b) => a > b)].map((price) => ({ regular: price.price, final: price.final_price })), settings.currency)
      : this.magento.prices.range(...[base.price.min_price, base.price.max_price].map((value) => ({ regular: value, final: value })), settings.currency);

    return {
      ...base,
      price_range: range,
      variants,
      configurable_options: options.map((option) => {
        const used = [...new Set(variants.map((variant) => variant.attributes.find((a) => a.code === option.code).value_index))];
        const values = used.map((value) => ({ value, ...label(option, value) })).sort((a, b) => a.sort_order - b.sort_order || a.value - b.value);
        return {
          uid: uid(`configurable/${row.link_id}/${option.attribute_id}`),
          attribute_uid: uid(option.attribute_id),
          attribute_id: String(option.attribute_id),
          attribute_code: option.code,
          position: option.position,
          ...this.optionFields(option),
          label: option.label,
          values: values.map((value) => ({
            uid: uid(`configurable/${option.attribute_id}/${value.value}`),
            label: value.label,
            value_index: value.value,
            use_default_value: true,
            swatch_data: () => {
              if (empty(value.swatch_type)) return null;
              const typename = SWATCH_TYPES[value.swatch_type];
              if (!typename) throw new NotAnswered('image swatch');
              return { __typename: typename, value: value.swatch_value };
            },
          })),
        };
      }),
    };
  }
}

module.exports = { ConfigurableProducts };
