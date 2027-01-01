# Websites, stores, store views, settings

Class: `magento/Stores.js`.

```mermaid
erDiagram
  store_website ||--o{ store_group : "website_id"
  store_group ||--o{ store : "group_id"
  store_group }o--|| catalog_category_entity : "root_category_id"
  store_website { smallint website_id PK
    varchar code
    int default_group_id
    smallint is_default }
  store_group { smallint group_id PK
    smallint website_id
    int root_category_id
    smallint default_store_id }
  store { smallint store_id PK
    varchar code
    smallint website_id
    smallint group_id
    smallint is_active }
  core_config_data { varchar scope
    int scope_id
    varchar path
    text value }
```

| Magento's admin calls it | Table | What is decided at this level |
|---|---|---|
| Website | `store_website` | Prices, customers (when accounts are per website), stock, which products are sold (`catalog_product_website`) |
| Store | `store_group` | The root category: the catalog tree |
| Store view | `store` | Language: names, descriptions, URLs. GraphQL's `Store` header is `store.code` |

Row 0 of each table is the admin (`code = 'admin'`): it is the default scope, not a shop.

## The store of a request

```sql
-- with a Store header
SELECT s.store_id, s.website_id, s.group_id, s.code, g.root_category_id
FROM store s JOIN store_group g ON g.group_id = s.group_id
WHERE s.code = :code AND s.is_active = 1 AND s.store_id > 0

-- without: the default store view of the default store of the default website
SELECT s.store_id, s.website_id, s.group_id, s.code, g.root_category_id
FROM store_website w
JOIN store_group g ON g.group_id = w.default_group_id
JOIN store s ON s.store_id = g.default_store_id
WHERE w.is_default = 1 AND s.is_active = 1
```

`store_id`, `website_id` and `root_category_id` of this row are used by nearly every other query.

## A setting

`core_config_data` has one row per path and scope. The most specific scope wins:

```sql
SELECT scope, value FROM core_config_data WHERE path = :path
AND ((scope = 'stores' AND scope_id = :store_id)
  OR (scope = 'websites' AND scope_id = :website_id)
  OR scope = 'default')
-- take 'stores', else 'websites', else 'default', else the default of the module
```

What this does not see:

- **Defaults of modules.** A setting nobody ever saved has no row. Its default is in `etc/config.xml` of the module, so
  the reader must know it (`catalog/seo/product_url_suffix` is `.html`, for example).
- **Values locked in files.** `app/etc/env.php` and `app/etc/config.php` can hold settings (`system/default/...`), and
  they win over the table.
- **Encrypted values.** Passwords and keys are stored encrypted with Magento's key.

Settings used in this project, as examples of paths: `catalog/seo/product_url_suffix`, `catalog/seo/category_url_suffix`,
`currency/options/base`, `currency/options/default`, `currency/options/allow`, `general/locale/code`,
`cataloginventory/options/show_out_of_stock`, `catalog/frontend/default_sort_by`, `web/default/cms_home_page`,
`customer/account_share/scope`, `tax/display/type`, `tax/calculation/price_includes_tax`.
