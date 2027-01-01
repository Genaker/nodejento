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

### An example

Product 41 costs 100. A change is scheduled: 80 from 26 December. It now has two rows with the same `entity_id`:

| `entity_id` | `row_id` | `created_in` | `updated_in` | Its values say |
|---|---|---|---|---|
| 41 | 41 | 1 | 1798304058 | price 100 |
| 41 | 49 | 1798304058 | 2147483647 | price 80 |

- The version numbers are Unix times: 1798304058 is the start of the change, and the id of its row in
  `staging_update`.
- Every value of the product is copied under the new `row_id`, not only the price: row 49 has its own name,
  description, images, options and links.
- Before the start the first row is shown, from the start the second. No row is changed or deleted at that moment:
  only the current version in `flag` moves.
- A change with an end has a third row, a copy of the first that starts at the end. In `staging_update` the
  change points at it (`rollback_id`), and that row has `is_rollback` = 1.
- Everything outside still says 41: the URL, the price and stock indexes, the cart, the order.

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

## How to handle it in code

One code for both editions, in four steps. `ContentStaging.js` is this, as a class.

1. **Ask the database once**, at start, and keep the answer: does `catalog_product_entity` have `row_id`? Do not
   ask the edition's name and do not trust a setting: a database says what it is.
2. **Have a name for the link column** instead of writing `entity_id`: `row_id` when staged, `entity_id` when not.
   In this documentation it is written `<link>`.
3. **Join in two hops on Adobe Commerce.** From an id the outside world knows (an `entity_id`: in a URL, an index,
   a cart, an order) to its values:

```sql
-- Open Source
SELECT v.value FROM catalog_product_entity_varchar v
WHERE v.entity_id = :id AND v.attribute_id = :attribute_id AND v.store_id IN (0, :store_id)

-- Adobe Commerce: first the row that is shown now, then its values
SELECT v.value FROM catalog_product_entity e
JOIN catalog_product_entity_varchar v ON v.row_id = e.row_id
WHERE e.entity_id = :id AND e.created_in <= :version AND e.updated_in > :version
  AND v.attribute_id = :attribute_id AND v.store_id IN (0, :store_id)
```

   And back: a `row_id` found in a link table (a configurable's parent, a bundle's parent) is turned into an
   `entity_id` through `catalog_product_entity` before it is given out or compared with an index.
4. **Filter by the version in every read of a staged table**, and read the version (`flag`) per request or every
   few seconds, not once: cron changes it.

What goes wrong, and how it looks:

| Mistake | What is seen |
|---|---|
| Joining values by `entity_id = row_id` | Right on a fresh database, then another product's name or price after the first scheduled update |
| No version filter | A product twice in a list, or a future price shown today |
| Giving a `row_id` out as the product's id | Links, carts and the search index do not find it |
| The version read once at start | A scheduled sale does not begin until a restart |

### Writing

A new product on Adobe Commerce is three steps, where Open Source has one insert:

1. `INSERT INTO sequence_product () VALUES ()`: the new number is the `entity_id`. On Adobe Commerce `entity_id` is
   not auto-increment, `row_id` is.
2. Insert into `catalog_product_entity` with that `entity_id`, `created_in` = 1, `updated_in` = 2147483647. The
   database gives the `row_id`.
3. Insert the values, links and options with that `row_id`; websites, categories, stock and URLs with the `entity_id`.

An update changes the row that is shown now. A scheduled change is different: a row in `staging_update`, a second
row of the product with a new `row_id` and `created_in` at the start, copies of all its values under that `row_id`,
and the old row's `updated_in` moved to the start. Leave that to Magento.

The same goes for categories (`sequence_catalog_category`), CMS pages and blocks, and both kinds of price rule.
Customers, orders and carts have no versions in any edition.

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
