const { Feature } = require('./Feature');

/** What the attributes of products are used for in lists: filters (layered navigation), sorting, search. */
class LayeredNavigation extends Feature {
  /** Attributes of the layered navigation: [{ attribute_id, code, input, position, filterable, label }]. */
  filterable(storeId) {
    return this.db.cached(`layers:${storeId}`, async () => {
      const rows = await this.db.select(
        `SELECT a.attribute_id, a.attribute_code AS code, a.frontend_input AS input, c.position, c.is_filterable AS filterable,
                COALESCE(NULLIF(l.value, ''), a.frontend_label) AS label
         FROM eav_attribute a JOIN catalog_eav_attribute c ON c.attribute_id = a.attribute_id
         LEFT JOIN eav_attribute_label l ON l.attribute_id = a.attribute_id AND l.store_id = :storeId
         WHERE a.entity_type_id = 4 AND c.is_filterable > 0 ORDER BY a.attribute_id`,
        { storeId }
      );
      return rows.map((row) => ({ ...row, position: Number(row.position), filterable: Number(row.filterable) }));
    });
  }

  /**
   * The option values a search found, as Magento reads them (CatalogGraphQl AttributeOptionProvider):
   * [{ attribute_id, attribute_code, option_id, label, sort_order }], by sort_order and then by id.
   * The values asked for are all values of all layers together, so a row can belong to another attribute
   * than the layers have: the caller decides what to do with those.
   */
  async options(optionIds, storeId, attributeCodes) {
    if (!optionIds.length) return [];
    return this.db.select(
      `SELECT a.attribute_id, a.attribute_code, option_value.option_id, options.sort_order,
              CASE WHEN option_value_store.value_id > 0 THEN option_value_store.value ELSE option_value.value END AS label
       FROM eav_attribute AS a
       LEFT JOIN catalog_eav_attribute AS attribute_configuration ON a.attribute_id = attribute_configuration.attribute_id
       LEFT JOIN eav_attribute_option AS options ON a.attribute_id = options.attribute_id
       LEFT JOIN eav_attribute_option_value AS option_value ON options.option_id = option_value.option_id
       LEFT JOIN eav_attribute_option_value AS option_value_store ON options.option_id = option_value_store.option_id AND option_value_store.store_id = :storeId
       WHERE (a.attribute_id = options.attribute_id AND option_value.store_id = 0)
         AND (option_value.option_id IN (:optionIds) OR attribute_configuration.is_filterable = 2)
         OR (a.attribute_code IN (:attributeCodes) AND a.frontend_input IN ('boolean', 'price'))
       ORDER BY options.sort_order, option_value.option_id`,
      { optionIds: optionIds.map(Number), storeId, attributeCodes }
    );
  }

  /** Attributes a product list can be sorted by: [{ value, label }]. */
  sortable(storeId) {
    return this.db.cached(`sort:${storeId}`, () =>
      this.db.select(
        `SELECT a.attribute_code AS value, COALESCE(NULLIF(l.value, ''), a.frontend_label) AS label
         FROM eav_attribute a JOIN catalog_eav_attribute c ON c.attribute_id = a.attribute_id
         LEFT JOIN eav_attribute_label l ON l.attribute_id = a.attribute_id AND l.store_id = :storeId
         WHERE a.entity_type_id = 4 AND c.used_for_sort_by = 1 ORDER BY a.attribute_id`,
        { storeId }
      )
    );
  }

  /** Attributes a text search looks into: [{ code, input, backend, weight }]. */
  searchable() {
    return this.db.cached('searchable', () =>
      this.db.select(
        `SELECT a.attribute_code AS code, a.frontend_input AS input, a.backend_type AS backend, c.search_weight AS weight
         FROM eav_attribute a JOIN catalog_eav_attribute c ON c.attribute_id = a.attribute_id
         WHERE a.entity_type_id = 4 AND (c.is_searchable = 1 OR c.is_visible_in_advanced_search = 1 OR c.is_filterable > 0 OR c.is_filterable_in_search = 1)
         ORDER BY a.attribute_id`
      )
    );
  }
}

module.exports = { LayeredNavigation };
