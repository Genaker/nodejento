# Attributes (EAV)

Code: `utils/eav.js` (`flattenProducts`, `flattenCategories`).

Products, categories, customers and customer addresses keep most of their fields as attributes: one row per entity,
attribute and store view, in a table chosen by the type of the value.

```mermaid
erDiagram
  eav_entity_type ||--o{ eav_attribute : "entity_type_id"
  eav_attribute ||--o| catalog_eav_attribute : "attribute_id"
  eav_attribute ||--o{ eav_attribute_option : "attribute_id"
  eav_attribute_option ||--o{ eav_attribute_option_value : "option_id"
  eav_attribute ||--o{ catalog_product_entity_varchar : "attribute_id"
  catalog_product_entity ||--o{ catalog_product_entity_varchar : "entity_id or row_id"
  eav_attribute { smallint attribute_id PK
    smallint entity_type_id
    varchar attribute_code
    varchar backend_type
    varchar frontend_input }
  catalog_eav_attribute { smallint attribute_id PK
    smallint is_global
    smallint is_filterable
    smallint is_searchable
    smallint used_for_sort_by }
  catalog_product_entity_varchar { int value_id PK
    smallint attribute_id
    smallint store_id
    int entity_id
    varchar value }
```

Entity types (`eav_entity_type`): 1 customer, 2 customer_address, 3 catalog_category, 4 catalog_product, 5 order,
6 invoice, 7 creditmemo, 8 shipment. Only 1 to 4 really use attribute tables; orders are plain tables.

The same `attribute_code` has a different `attribute_id` per entity type: `name` of a product is not `name` of a
category. Always look an attribute up with its `entity_type_id`.

## Where a value is

`eav_attribute.backend_type` says which table:

| `backend_type` | Table (products) | Examples |
|---|---|---|
| `static` | a column of `catalog_product_entity` itself | `sku`, `type_id`, `attribute_set_id`, `created_at` |
| `varchar` | `catalog_product_entity_varchar` | `name`, `url_key`, `image`, `meta_title` |
| `int` | `catalog_product_entity_int` | `status`, `visibility`, `tax_class_id`, every dropdown (`color`: an `option_id`) |
| `decimal` | `catalog_product_entity_decimal` | `price`, `special_price`, `weight` |
| `text` | `catalog_product_entity_text` | `description`, `short_description`; a multiselect (option ids with commas) |
| `datetime` | `catalog_product_entity_datetime` | `special_from_date`, `news_from_date` |

Categories: the same with `catalog_category_entity_*`. Customers: `customer_entity_*`, without `store_id`.

## Which value wins for a store view

A value table has `store_id`. 0 is the default; a row with the store view's id replaces it for that store view.

```sql
SELECT v.entity_id, v.attribute_id, v.store_id, v.value
FROM catalog_product_entity_varchar v
WHERE v.entity_id IN (:ids) AND v.attribute_id IN (:attribute_ids) AND v.store_id IN (0, :store_id)
-- per entity and attribute: the row of :store_id when there is one, else the row of store 0
```

On Adobe Commerce the value tables point at `row_id`, and only the version shown now is read:

```sql
SELECT e.entity_id, v.attribute_id, v.store_id, v.value
FROM catalog_product_entity e
JOIN catalog_product_entity_varchar v ON v.row_id = e.row_id
WHERE e.entity_id IN (:ids) AND e.created_in <= :version AND e.updated_in > :version
  AND v.attribute_id IN (:attribute_ids) AND v.store_id IN (0, :store_id)
```

Things to know:

- **A store view row with NULL** also replaces the default: the field is empty for that store view.
- **Scope of an attribute** is `catalog_eav_attribute.is_global`: 0 store view (`name`, `url_key`, `visibility`),
  1 global (`price`, `is_anchor`), 2 website (`status`; `price` too when `catalog/price/scope` = 1). A website-scoped
  value is saved once per store view of the website, and a global one at store 0 only, so the rule above works for all three.
- **Dropdown and multiselect** values are ids of `eav_attribute_option`. The label:

  ```sql
  SELECT o.option_id, COALESCE(vs.value, vd.value) AS label
  FROM eav_attribute_option o
  LEFT JOIN eav_attribute_option_value vs ON vs.option_id = o.option_id AND vs.store_id = :store_id
  LEFT JOIN eav_attribute_option_value vd ON vd.option_id = o.option_id AND vd.store_id = 0
  WHERE o.attribute_id IN (:attribute_ids)
  ```

  Swatches (colors, images) are in `eav_attribute_option_swatch`, by the same store rule.
- **The label of the attribute itself** for a store view is in `eav_attribute_label`, else `eav_attribute.frontend_label`.
- **Flat tables** (`catalog_product_flat_<store>`) are an old index with attributes as columns. Off by default and
  not recommended by Adobe; do not depend on them.
