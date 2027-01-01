# Editions: Open Source, Adobe Commerce, B2B

The same core tables in all of them. Adobe Commerce (EE) adds modules, and one of them, Content Staging, changes
how core tables are keyed. B2B is a set of modules on top of Adobe Commerce.

How to tell, without asking Magento:

| Question | Check |
|---|---|
| Is Content Staging there? | `catalog_product_entity` has the columns `row_id`, `created_in`, `updated_in` |
| Is Multi Source Inventory there? | the table `inventory_stock` exists (both editions can have it, or not) |
| Related Product Rules? | the table `magento_targetrule` exists |
| B2B? | the tables `company`, `shared_catalog` exist |

`ContentStaging.js` does the first check once and keeps the answer (`isStaged`, `linkField`, `now`).

## Content Staging: rows have versions

On Adobe Commerce a product, a category, a CMS page, a CMS block, a catalog price rule and a cart price rule can have
several rows: one per scheduled change.

| Column | Meaning |
|---|---|
| `entity_id` (or `page_id`, `block_id`, `rule_id`) | The thing itself. The same in all its versions. Comes from a sequence table (`sequence_product`, `sequence_catalog_category`, `sequence_cms_page`, `sequence_cms_block`, `sequence_catalogrule`, `sequence_salesrule`; and `sequence_product_bundle_option`, `sequence_product_bundle_selection` for a bundle's parts) |
| `row_id` | One version of it. The primary key. **Other tables point at this** |
| `created_in` | The version from which this row is shown |
| `updated_in` | The version from which it is not shown any more (2147483647: for ever) |

The version Magento shows now is in the table `flag`:

```sql
SELECT flag_data FROM flag WHERE flag_code = 'staging'
-- {"current_version": 1710000000}  (a Unix time); no row: 1
```

Magento's cron moves it on when a scheduled change starts. The row to read:

```sql
SELECT ... FROM catalog_product_entity
WHERE entity_id = :id AND created_in <= :version AND updated_in > :version
```

### Which tables use `row_id`

They have a column named `row_id` instead of `entity_id`:

- `catalog_product_entity_{int,varchar,decimal,text,datetime}`, `catalog_product_entity_gallery`
- `catalog_product_entity_tier_price`
- `catalog_product_entity_media_gallery_value`, `catalog_product_entity_media_gallery_value_to_entity`
- `catalog_category_entity_{int,varchar,decimal,text,datetime}`
- `cms_page_store`, `cms_block_store`
- `catalogrule_website`, `catalogrule_customer_group`, `salesrule_website`, `salesrule_customer_group`, `salesrule_label`, `salesrule_product_attribute`

They keep their column name, but the value in it is a `row_id`:

- `catalog_product_super_link.parent_id`, `catalog_product_super_attribute.product_id` (configurable)
- `catalog_product_bundle_option.parent_id`, `catalog_product_bundle_selection.parent_product_id`, and
  `parent_product_id` of `catalog_product_bundle_option_value` and `catalog_product_bundle_selection_price` (bundle)
- `catalog_product_link.product_id` (related, up-sell, cross-sell, grouped). `linked_product_id` is an `entity_id`
- `catalog_product_relation.parent_id`. `child_id` is an `entity_id`
- `catalog_product_option.product_id` (custom options)
- `downloadable_link.product_id`, `downloadable_sample.product_id`
- `magento_reward_salesrule.rule_id` (a `row_id` of `salesrule`)
- `magento_giftcard_amount.row_id`

They use `entity_id`, in both editions:

- every index: `catalog_product_index_price`, `cataloginventory_stock_status`, `catalog_category_product_index*`
- `catalog_category_product`, `catalog_product_website`, `url_rewrite`, `review*`, `catalogrule_product*`
- `catalog_category_entity.parent_id` and `path`

The database says so itself: these columns have a foreign key to `row_id`.

```sql
SELECT table_name, column_name, referenced_table_name FROM information_schema.key_column_usage
WHERE table_schema = DATABASE() AND referenced_column_name = 'row_id' AND column_name <> 'row_id'
```

Do not look for staging by the column name `created_in` alone: `customer_entity.created_in` exists in every edition
and is the name of the store view an account was made in.

The mistake this leads to: on a database where nothing was ever scheduled, `row_id` equals `entity_id` for every row, so
a wrong join gives right answers until the first scheduled update.

## What else Adobe Commerce adds

| Feature | Tables | What it changes for a reader |
|---|---|---|
| Related Product Rules | `magento_targetrule*` | More products in related, up-sell and cross-sell than `catalog_product_link` has |
| Customer Segments | `magento_customersegment_*` | Rules and banners by segment: the answer depends on the customer, not only the group |
| Catalog Permissions | `magento_catalogpermissions*` | A category or its prices can be hidden from a customer group. Setting `catalog/magento_catalogpermissions/enabled` |
| Gift cards | `magento_giftcard_amount`, `magento_giftcardaccount*` | The product type `giftcard`, with amounts instead of a price |
| Visual Merchandiser | `visual_merchandiser_rule` | Positions of products in a category by rule; the result is in `catalog_category_product.position` |
| CMS hierarchy | `magento_versionscms_hierarchy_*` | A tree of CMS pages with their own URLs |
| Sales archive | `magento_sales_*_grid_archive` | Old orders leave `sales_order_grid`; `sales_order` keeps them |
| Store credit, reward points | `magento_customerbalance*`, `magento_reward*` | More totals columns on `quote`, `sales_order`, `sales_invoice`, `sales_creditmemo` |
| Returns | `magento_rma*` | |
| Customer attributes | `magento_customercustomattributes_*` | Attributes the merchant adds to customers and addresses, copied to quotes and orders |

## B2B

| Feature | Tables | What it changes for a reader |
|---|---|---|
| Companies | `company`, `company_advanced_customer_entity`, `company_structure`, `company_roles` | A customer belongs to a company, with a role |
| Shared catalogs | `shared_catalog`, `shared_catalog_product_item`, `sharedcatalog_category_permissions` | Each shared catalog is a customer group. Which products a group sees is in `shared_catalog_product_item`; its prices are tier prices of that group. Setting `btob/website_configuration/sharedcatalog_active` |
| Negotiable quotes | `negotiable_quote*` | A cart with prices agreed with the seller |
| Purchase orders | `purchase_order*` | An order waits for approval inside the company |
| Company orders | `company_order_entity` | Which company an order belongs to |

`Products.settings()` and `Categories` do not answer when catalog permissions or shared catalogs are switched on: what a
visitor may see is then decided by rules this project does not read.
