# Search, filters, sorting

Classes: `magento/CatalogSearch.js`, `LayeredNavigation.js`.

A category page and a search page are the same thing to Magento: a query to the search engine (OpenSearch or
Elasticsearch). Which products, in which order, the total, and the filters on the left all come from it. SQL is used
afterwards, to load the products that were found.

## The index

One index per store view: `<prefix>_product_<store_id>` (an alias). The settings, with `<engine>` the value of
`catalog/search/engine` (`opensearch`, `elasticsearch7`, `elasticsearch8`):

`catalog/search/<engine>_server_hostname`, `_server_port`, `_index_prefix` (default `magento2`), `_enable_auth`,
`_username`, `_password` (encrypted).

A document is a product, with the id as `_id`. Fields that matter:

| Field | What it is |
|---|---|
| `sku`, `name`, and every searchable attribute | Text. `_search` has all searchable text together |
| `visibility` | 2, 3, 4 |
| `category_ids` | Every category the product shows in, anchors included (from `catalog_category_product_index_store<N>`) |
| `position_category_<id>` | The product's position in that category |
| `price_<group>_<website>` | The final price for a customer group and website: `price_0_1` is a guest on website 1 |
| `<attribute_code>` | For a dropdown: option ids. `<attribute_code>_value`: the labels |

Sold out products are not in the index at all unless the shop shows them.

## A page of a category

What Magento sends, in short:

```json
{
  "query": { "bool": { "must": [
    { "terms": { "visibility": [2, 4] } },
    { "terms": { "category_ids": [4] } }
  ] } },
  "sort": [ { "position_category_4": { "order": "asc" } }, { "_id": { "order": "desc" } } ],
  "from": 0, "size": 12,
  "aggs": { "categories": { "terms": { "field": "category_ids", "size": 500 } },
            "layer_color": { "terms": { "field": "color", "size": 500 } } }
}
```

A search uses `visibility` 3 and 4 and a text query: each searchable attribute weighs as much as its
`catalog_eav_attribute.search_weight`. Sorting by price uses the price field of the visitor's group and website.
The ids of the hits are then loaded from the database, and the order of the engine is kept.

The engine can be behind the database (the indexer runs on a schedule), so it can name a product that is disabled
by now. Check every hit again.

## Which attributes are filters, and which sort

```sql
-- filters of a category page (is_filterable: 1 with results, 2 also without); is_filterable_in_search for a search
SELECT a.attribute_id, a.attribute_code, a.frontend_input, c.position, c.is_filterable,
       COALESCE(NULLIF(l.value, ''), a.frontend_label) AS label
FROM eav_attribute a JOIN catalog_eav_attribute c ON c.attribute_id = a.attribute_id
LEFT JOIN eav_attribute_label l ON l.attribute_id = a.attribute_id AND l.store_id = :store_id
WHERE a.entity_type_id = 4 AND c.is_filterable > 0 ORDER BY a.attribute_id

-- what a list can be sorted by
SELECT a.attribute_code AS value, COALESCE(NULLIF(l.value, ''), a.frontend_label) AS label
FROM eav_attribute a JOIN catalog_eav_attribute c ON c.attribute_id = a.attribute_id
LEFT JOIN eav_attribute_label l ON l.attribute_id = a.attribute_id AND l.store_id = :store_id
WHERE a.entity_type_id = 4 AND c.used_for_sort_by = 1 ORDER BY a.attribute_id
```

"Position" is always a way to sort. The default is the setting `catalog/frontend/default_sort_by`.

The engine gives option ids and counts; the labels are in `eav_attribute_option_value` ([eav.md](eav.md)).
The price filter's steps are worked out from the highest price, by `catalog/layered_navigation/price_range_calculation`.

## A mistake in Magento itself

For a filter, Magento's GraphQL reads the labels of the options with a query that joins the options of *all*
attributes and picks by option id alone. With two attributes that happen to share a label, it can show an option of
another attribute ("Male" of one attribute under a filter of another). `LayeredNavigation.js` has Magento's own query,
so that the answers are the same; a new reader should join by `attribute_id` as well.

## Editions

The same in both. Adobe Commerce adds fields for Catalog Permissions, and B2B for shared catalogs, so that the engine
can leave out what a customer group may not see.
