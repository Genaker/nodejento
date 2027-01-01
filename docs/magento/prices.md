# Prices

Class: `magento/Prices.js`; `Currencies.js` for the currencies.

```mermaid
erDiagram
  catalog_product_entity ||--o{ catalog_product_entity_decimal : "price, special_price (link)"
  catalog_product_entity ||--o{ catalog_product_entity_tier_price : "link"
  catalog_product_entity ||--o{ catalogrule_product_price : "product_id"
  catalog_product_entity ||--o{ catalog_product_index_price : "entity_id"
  customer_group ||--o{ catalog_product_index_price : "customer_group_id"
  store_website ||--o{ catalog_product_index_price : "website_id"
  catalog_product_index_price { int entity_id PK
    int customer_group_id PK
    smallint website_id PK
    smallint tax_class_id
    decimal price
    decimal final_price
    decimal min_price
    decimal max_price
    decimal tier_price }
```

## Where a price comes from

| Source | Table | Scope |
|---|---|---|
| Regular price | attribute `price` (`catalog_product_entity_decimal`) | global, or per website when `catalog/price/scope` = 1 |
| Special price | attributes `special_price`, `special_from_date`, `special_to_date` | the same |
| Tier and group prices | `catalog_product_entity_tier_price` | website (0: all) and customer group (`all_groups` = 1: all) |
| Catalog price rules | `catalogrule_product_price` | website, customer group and day |
| Shared catalog (B2B) | tier prices of the shared catalog's customer group | |

Cart price rules (`salesrule`, coupons) are not prices of a product: they apply in the cart.

## Read the index, not the sources

Magento works all of the above out into `catalog_product_index_price`: one row per product, website and customer
group. The storefront, the search engine and GraphQL read this table.

```sql
SELECT entity_id, price, final_price, min_price, max_price, tier_price
FROM catalog_product_index_price
WHERE entity_id IN (:ids) AND website_id = :website_id AND customer_group_id = :group_id
```

| Column | Meaning |
|---|---|
| `price` | The regular price |
| `final_price` | The lowest of regular, special (if its dates are now), the tier price for a quantity of 1, and the rule price |
| `min_price`, `max_price` | For a simple product the same as `final_price`. For a configurable, bundle or grouped product: the cheapest and the dearest way to buy it |
| `tier_price` | The lowest tier price of the group, if any |

`customer_group_id` 0 is a guest ("NOT LOGGED IN"). A product without a row for the website and group is not sold to them.

The prices are in the base currency of the website, without tax unless the catalog prices include it
(`tax/calculation/price_includes_tax`). What the storefront shows can add tax (`tax/display/type`) and convert the
currency; `Prices.currency()` does not answer those cases.

## When the index is wrong: catalog price rules

`catalogrule_product_price` has a price per rule day. Magento's cron fills it for yesterday, today and tomorrow (by the
time of the shop). The price index is only as new as its last run. When the cron stopped, the index keeps the last rule
price; Magento's product page reads the rule table for today, finds nothing, and shows the regular price. The two differ.

```sql
-- products whose rule prices are all older than the days Magento keeps
SELECT product_id FROM catalogrule_product_price
WHERE product_id IN (:ids) AND website_id = :website_id AND customer_group_id = :group_id
GROUP BY product_id HAVING MAX(rule_date) < :two_days_ago
```

`Prices.withOutdatedRulePrice()` finds them, and the product is then not answered from the index.

## Tier prices

```sql
SELECT e.entity_id, t.qty, t.value, t.percentage_value, p.price
FROM catalog_product_entity_tier_price t
JOIN catalog_product_entity e ON e.<link> = t.<link>
LEFT JOIN catalog_product_index_price p
       ON p.entity_id = e.entity_id AND p.website_id = :website_id AND p.customer_group_id = :group_id
WHERE e.entity_id IN (:ids) AND t.website_id IN (0, :website_id)
  AND (t.all_groups = 1 OR t.customer_group_id = :group_id)<now>
ORDER BY t.qty, t.value_id
```

A row has either a price (`value`) or a discount in percent of the regular price (`percentage_value`).
Two rows for one quantity (one for the group, one for everybody): the lower price counts. A tier with `qty` = 1 is
what older versions called a group price.

## Currencies

```sql
SELECT currency_to, rate FROM directory_currency_rate WHERE currency_from = :base
```

Settings: `currency/options/base` (what prices are stored in), `currency/options/default` (what is shown),
`currency/options/allow` (what a shopper may switch to; GraphQL's `Content-Currency` header).
A converted price is the base price times the rate, rounded to two places the way PHP's `round()` does (1.005 is 1.01).

## Editions

- Adobe Commerce: tier prices point at `row_id`; catalog price rules have versions (`catalogrule.row_id`, `created_in`).
- Catalog Permissions can hide prices of a category from a customer group.
- B2B shared catalogs: custom prices are tier prices of the catalog's own customer group, so the index already has them.
