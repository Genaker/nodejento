# Stock

Class: `magento/Stock.js`.

Magento has two stock systems, and a shop can have either: the old one (`cataloginventory_*`, module CatalogInventory)
and Multi Source Inventory, MSI (`inventory_*`). MSI is in Open Source and Adobe Commerce since 2.3, but it can be
left out or switched off. Check for the table `inventory_stock`.

```mermaid
erDiagram
  catalog_product_entity ||--o| cataloginventory_stock_item : "product_id"
  catalog_product_entity ||--o| cataloginventory_stock_status : "product_id"
  inventory_source ||--o{ inventory_source_item : "source_code"
  inventory_source ||--o{ inventory_source_stock_link : "source_code"
  inventory_stock ||--o{ inventory_source_stock_link : "stock_id"
  inventory_stock ||--o{ inventory_stock_sales_channel : "stock_id"
  inventory_stock ||--o{ inventory_reservation : "stock_id"
  cataloginventory_stock_item { int product_id
    decimal qty
    smallint is_in_stock
    smallint manage_stock
    smallint backorders
    decimal min_qty }
  cataloginventory_stock_status { int product_id PK
    smallint website_id PK
    smallint stock_id PK
    decimal qty
    smallint stock_status }
  inventory_source_item { varchar source_code
    varchar sku
    decimal quantity
    smallint status }
  inventory_reservation { int stock_id
    varchar sku
    decimal quantity
    varchar metadata }
  inventory_stock_sales_channel { varchar type
    varchar code
    int stock_id }
```

## The old system

| Table | What it is |
|---|---|
| `cataloginventory_stock_item` | What the admin enters: quantity, "in stock" switch, backorders, minimum and maximum per order. Each setting has a `use_config_*` twin: 1 means "use the shop's setting" (`cataloginventory/item_options/*`) |
| `cataloginventory_stock_status` | The index: can it be bought? `website_id` is 0 and `stock_id` is 1 |

```sql
SELECT product_id, stock_status FROM cataloginventory_stock_status WHERE product_id IN (:ids)
-- stock_status: 1 in stock, 0 sold out
```

For a configurable, bundle or grouped product the index says whether enough of its parts can be bought.

## Multi Source Inventory

| Table | What it is |
|---|---|
| `inventory_source`, `inventory_source_item` | Warehouses, and how many of a SKU each has |
| `inventory_stock`, `inventory_source_stock_link` | A stock is a set of sources |
| `inventory_stock_sales_channel` | Which stock a website sells from: `type` = `website`, `code` = the website's code |
| `inventory_reservation` | Quantities promised to orders and not shipped yet: negative when an order is placed, positive when it is shipped or cancelled |
| `inventory_stock_<id>` | The index per stock: `sku`, `quantity`, `is_salable` |

MSI works with `sku`, not with product ids.

What can be sold: `quantity` of the index, plus the sum of the reservations (they are negative), minus the minimum
quantity of the product.

```sql
SELECT stock_id FROM inventory_stock_sales_channel WHERE type = 'website' AND code = :website_code

SELECT i.sku, i.quantity + COALESCE(SUM(r.quantity), 0) AS salable, i.is_salable
FROM inventory_stock_<id> i
LEFT JOIN inventory_reservation r ON r.sku = i.sku AND r.stock_id = :stock_id
WHERE i.sku IN (:skus) GROUP BY i.sku, i.quantity, i.is_salable
```

**The default stock is special.** `inventory_stock_1` is a view on the old index:

```sql
-- the view Magento creates
SELECT DISTINCT s.product_id, s.website_id, s.stock_id, s.qty AS quantity, s.stock_status AS is_salable, p.sku
FROM cataloginventory_stock_status s JOIN catalog_product_entity p ON p.entity_id = s.product_id
```

So with one stock, `cataloginventory_stock_status` is right with MSI and without it. With more than one stock it is
right only for websites on the default stock. `Stock.count()` counts the stocks, and `Products.settings()` does not
answer when there are several.

## What happens to stock when an order is placed

- Old system: `cataloginventory_stock_item.qty` goes down at once.
- MSI: a negative row in `inventory_reservation`; `inventory_source_item.quantity` goes down only when the order is
  shipped, with a positive reservation to balance it. Rows that add up to zero are cleaned by cron.

## More of MSI

| Table | What it is |
|---|---|
| `inventory_source_carrier_link` | Which carriers a source ships with |
| `inventory_shipment_source` | Which source a shipment left from |
| `inventory_low_stock_notification_configuration` | Per source and SKU: below which quantity the admin is told |
| `inventory_order_notification` | Orders whose customer was told about a pickup |
| `inventory_pickup_location_order`, `inventory_pickup_location_quote_address` | Store pickup: the source an order or a cart is picked up at |
| `inventory_geoname` | Postcodes with coordinates, for "the nearest source" |
| `inventory_cl` | The changelog of the `inventory` indexer ([indexers-and-cron.md](indexers-and-cron.md)) |

`cataloginventory_stock` (one row, "Default") and `cataloginventory_stock_item.stock_id` are left from a design for
several stocks that the old system never finished.

Settings per product still come from `cataloginventory_stock_item` with MSI too: manage stock, backorders, minimum
and maximum quantity, quantity steps. Only the quantity and the "in stock" switch moved to `inventory_source_item`.
A product with `manage_stock` = 0 can always be bought, whatever the quantities say.

## Sold out products in lists

The setting `cataloginventory/options/show_out_of_stock`. With 0 (the default) a sold out product is in no list and no
count; its own page still opens.

## Editions

The same in Open Source and Adobe Commerce. The stock tables use `product_id` (an `entity_id`) or `sku`, never `row_id`.
