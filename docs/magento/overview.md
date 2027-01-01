# The whole database in one picture

The main tables of Magento and how they point at each other. Each box is the head of a group: the tables around it
(values, indexes, grids, history) are in the file of that topic. Columns and the rules are there too.

```mermaid
erDiagram
  store_website ||--o{ store_group : "website_id"
  store_group ||--o{ store : "group_id"
  store_group }o--|| catalog_category_entity : "root_category_id"
  store_website ||--o{ core_config_data : "scope_id"
  store ||--o{ core_config_data : "scope_id"

  eav_entity_type ||--o{ eav_attribute : "entity_type_id"
  eav_attribute ||--o{ eav_attribute_option : "attribute_id"
  eav_attribute ||--o{ catalog_product_entity_varchar : "attribute_id"
  eav_attribute_set ||--o{ catalog_product_entity : "attribute_set_id"

  catalog_product_entity ||--o{ catalog_product_entity_varchar : "values, per store view"
  catalog_product_entity ||--o{ catalog_product_website : "product_id"
  store_website ||--o{ catalog_product_website : "website_id"
  catalog_product_entity ||--o{ catalog_product_super_link : "parent and variant"
  catalog_product_entity ||--o{ catalog_product_bundle_option : "parent_id"
  catalog_product_entity ||--o{ catalog_product_link : "related, up-sell, cross-sell, grouped"
  catalog_product_entity ||--o{ catalog_product_option : "custom options"
  catalog_product_entity ||--o{ catalog_product_entity_media_gallery_value : "images"
  catalog_product_entity ||--o{ catalog_product_index_price : "price per website and group"
  customer_group ||--o{ catalog_product_index_price : "customer_group_id"
  catalog_product_entity ||--o{ catalog_product_entity_tier_price : "tier prices"
  catalog_product_entity ||--o{ cataloginventory_stock_item : "product_id"
  catalog_product_entity ||--o{ inventory_source_item : "by sku"
  inventory_source ||--o{ inventory_source_item : "source_code"
  inventory_stock ||--o{ inventory_source_stock_link : "stock_id"
  inventory_source ||--o{ inventory_source_stock_link : "source_code"
  inventory_stock ||--o{ inventory_stock_sales_channel : "website code"
  catalog_product_entity ||--o{ inventory_reservation : "by sku"

  catalog_category_entity ||--o{ catalog_category_entity : "parent_id"
  catalog_category_entity ||--o{ catalog_category_product : "category_id"
  catalog_product_entity ||--o{ catalog_category_product : "product_id"
  catalog_category_entity ||--o{ catalog_category_product_index : "with parents, per store"
  catalog_product_entity ||--o{ url_rewrite : "entity_id, entity_type product"
  catalog_category_entity ||--o{ url_rewrite : "entity_id, entity_type category"
  cms_page ||--o{ url_rewrite : "entity_id, entity_type cms-page"
  store ||--o{ url_rewrite : "store_id"

  catalog_product_entity ||--o{ review : "entity_pk_value"
  review ||--|| review_detail : "review_id"
  review ||--o{ rating_option_vote : "review_id"

  customer_group ||--o{ customer_entity : "group_id"
  store_website ||--o{ customer_entity : "website_id"
  customer_entity ||--o{ customer_address_entity : "parent_id"
  customer_entity ||--o{ wishlist : "customer_id"
  customer_entity ||--o{ newsletter_subscriber : "customer_id"

  customer_entity ||--o{ quote : "customer_id"
  store ||--o{ quote : "store_id"
  quote ||--o{ quote_item : "quote_id"
  quote ||--o{ quote_address : "quote_id"
  quote ||--|| quote_payment : "quote_id"
  catalog_product_entity ||--o{ quote_item : "product_id"

  quote ||--o| sales_order : "quote_id"
  customer_entity ||--o{ sales_order : "customer_id"
  store ||--o{ sales_order : "store_id"
  sales_order ||--o{ sales_order_item : "order_id"
  sales_order ||--o{ sales_order_address : "parent_id"
  sales_order ||--|| sales_order_payment : "parent_id"
  sales_order ||--o{ sales_order_status_history : "parent_id"
  sales_order ||--o{ sales_invoice : "order_id"
  sales_order ||--o{ sales_shipment : "order_id"
  sales_order ||--o{ sales_creditmemo : "order_id"
  sales_shipment ||--o{ sales_shipment_track : "parent_id"
  sales_order_payment ||--o{ sales_payment_transaction : "payment_id"

  salesrule ||--o{ salesrule_coupon : "rule_id"
  salesrule }o--o{ sales_order : "applied_rule_ids, a list in a column"
  catalogrule ||--o{ catalogrule_product_price : "worked out per product and day"
  catalog_product_entity ||--o{ catalogrule_product_price : "product_id"
  tax_class ||--o{ tax_calculation : "product and customer class"
  tax_calculation_rule ||--o{ tax_calculation : "tax_calculation_rule_id"
  tax_calculation_rate ||--o{ tax_calculation : "tax_calculation_rate_id"

  admin_user ||--o{ authorization_role : "user_id"
  authorization_role ||--o{ authorization_rule : "role_id"
```

## How to read it

- **The shop's shape** (`store_website`, `store_group`, `store`) is on top of everything: most data is per website or
  per store view. [stores-and-config.md](stores-and-config.md)
- **The catalog** is EAV: a product or a category is one row, and its values are in `*_entity_int`, `_varchar`,
  `_decimal`, `_text`, `_datetime`, per store view. The picture shows one of them. [eav.md](eav.md)
- **The storefront reads indexes**, not the tables an admin writes: `catalog_product_index_price`,
  `catalog_category_product_index`, the stock index, the search engine. [indexers-and-cron.md](indexers-and-cron.md)
- **A link by a value, not by an id**: stock is by `sku`, a stock is found by the website's `code`, rules on an order
  are a list of ids in a text column. The database has no foreign key for these.
- **A cart is a quote; an order is a copy.** Nothing in `sales_*` depends on the catalog still having the product:
  names, prices and addresses were copied. [orders.md](orders.md)
- On **Adobe Commerce** the catalog, CMS and rule tables are linked by `row_id` and not `entity_id`.
  [editions.md](editions.md)

## What is not in the picture

| Group | File |
|---|---|
| Adobe Commerce: staging, segments, returns, gift cards, store credit, rewards | [adobe-commerce.md](adobe-commerce.md), [gift-cards-and-credit.md](gift-cards-and-credit.md) |
| B2B: companies, shared catalogs, negotiable quotes, purchase orders | [b2b.md](b2b.md) |
| Cron, queues, changelog tables, caches, what is installed | [indexers-and-cron.md](indexers-and-cron.md), [system-tables.md](system-tables.md) |
| Report tables | [system-tables.md](system-tables.md) |
| Every other table, by name | [tables.md](tables.md) |
