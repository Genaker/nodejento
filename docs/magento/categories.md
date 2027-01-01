# Categories and the tree

Class: `magento/Categories.js`.

```mermaid
erDiagram
  catalog_category_entity ||--o{ catalog_category_entity : "parent_id"
  catalog_category_entity ||--o{ catalog_category_entity_varchar : "attributes (see eav.md)"
  catalog_category_entity ||--o{ catalog_category_product : "category_id"
  catalog_product_entity ||--o{ catalog_category_product : "product_id"
  catalog_category_entity ||--o{ catalog_category_product_index_storeN : "category_id"
  store_group }o--|| catalog_category_entity : "root_category_id"
  catalog_category_entity { int entity_id
    int row_id "Adobe Commerce only"
    int parent_id
    varchar path
    int level
    int position
    int children_count }
  catalog_category_product { int category_id
    int product_id
    int position }
  catalog_category_product_index_storeN { int category_id
    int product_id
    int position
    smallint is_parent
    smallint store_id
    smallint visibility }
```

## The tree

One table holds the trees of all stores. Each row knows its place in three ways:

| Column | Example | Use |
|---|---|---|
| `parent_id` | 3 | The children of a category |
| `path` | `1/2/3/14` | All ancestors, and all descendants with `LIKE '1/2/3/%'`. Ids are `entity_id`, also on Adobe Commerce |
| `level` | 3 | Depth. 0 is the one root of everything (id 1), 1 is a root category of a store, 2 is the top menu |
| `position` | | Order among the children of one parent |

A store's tree is everything under its root: `store_group.root_category_id`, usually 2. A category belongs to the
store of a request when its `path` starts with `1/<root>/`.

```sql
SELECT entity_id, parent_id, path, level, position FROM catalog_category_entity
WHERE entity_id IN (:ids)<now>

SELECT entity_id, parent_id FROM catalog_category_entity
WHERE parent_id IN (:parent_ids)<now> ORDER BY position, entity_id
```

Name, URL and settings are attributes ([eav.md](eav.md)): `name`, `is_active`, `include_in_menu`, `url_key`, `url_path`,
`is_anchor`, `display_mode`, `image`, `landing_page`, `meta_title`, `meta_description`.

Rules:

- **Switched off** (`is_active` = 0, for the store view): not listed, and its children are not reached through it.
- **Breadcrumbs** are the ancestors in `path` between the store's root and the category itself, without the
  switched-off ones.
- **`url_path`** is the stored full path (`men/tops-men/jackets-men`), without the suffix
  (`catalog/seo/category_url_suffix`, `.html` by default). It is an attribute per store view.
- `children_count` counts all descendants, not the direct children.

## Which products are in a category

Two tables, and they do not say the same.

`catalog_category_product` is what the admin entered: a product is put into a category, at a position.

`catalog_category_product_index_store<store_id>` is what the storefront uses. One table per store view. It has a row for
a product and a category when the product is enabled, visible and sold in the store's website, and

- it is put into the category itself (`is_parent` = 1), or
- the category is an **anchor** (`is_anchor` = 1, the default) and the product is in one of its descendants (`is_parent` = 0).

Every product of the store also has a row for the store's root category.

```sql
-- the categories of products, as the storefront lists them
SELECT DISTINCT i.product_id, i.category_id FROM catalog_category_product_index_store<N> i
WHERE i.product_id IN (:ids) AND i.category_id NOT IN (SELECT root_category_id FROM store_group)
ORDER BY i.product_id, i.category_id

-- how many products a category shows
SELECT COUNT(DISTINCT i.product_id) AS total FROM catalog_category_product_index_store<N> i
JOIN cataloginventory_stock_status s ON s.product_id = i.product_id AND s.stock_status = 1  -- unless sold out products are shown
WHERE i.category_id = :id AND i.visibility IN (2, 4)
```

The products of a category page, in their order, with filters and pages, come from the search engine, not from SQL
([search-and-filters.md](search-and-filters.md)). The index table above is what the search index is built from.

Old versions had one table, `catalog_category_product_index`, with a `store_id` column. It still exists, empty.

## Editions

- Adobe Commerce: `catalog_category_entity` has versions; attribute tables use `row_id`. `parent_id` and `path` hold
  `entity_id`.
- Catalog Permissions (`magento_catalogpermissions_index`) can hide a category from a customer group.
- B2B shared catalogs: `sharedcatalog_category_permissions`.
- Visual Merchandiser writes its order into `catalog_category_product.position`.
