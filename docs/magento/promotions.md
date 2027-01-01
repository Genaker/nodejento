# Promotions: catalog price rules and cart price rules

Two kinds of rules that look alike in the admin and work in opposite ways.

| | Catalog price rule | Cart price rule |
|---|---|---|
| Tables | `catalogrule*` | `salesrule*` |
| Changes | The price of a product, before it is in the cart | The totals of a cart |
| Worked out | Ahead of time, by an indexer, into tables | For each cart, in PHP |
| Can be read with SQL | Yes: the result is a price | Only which rules could apply; the conditions are a tree in JSON |
| Coupons | No | Yes |

## Catalog price rules

```mermaid
erDiagram
  catalogrule ||--o{ catalogrule_website : "rule_id"
  catalogrule ||--o{ catalogrule_customer_group : "rule_id"
  catalogrule ||--o{ catalogrule_product : "rule_id"
  catalog_product_entity ||--o{ catalogrule_product : "product_id"
  catalog_product_entity ||--o{ catalogrule_product_price : "product_id"
  catalogrule { int rule_id PK
    date from_date
    date to_date
    smallint is_active
    mediumtext conditions_serialized
    varchar simple_action
    decimal discount_amount
    smallint stop_rules_processing
    int sort_order }
  catalogrule_product { int rule_id
    int product_id
    smallint website_id
    int customer_group_id
    int from_time
    int to_time
    varchar action_operator
    decimal action_amount
    smallint action_stop
    int sort_order }
  catalogrule_product_price { date rule_date
    int product_id
    smallint website_id
    int customer_group_id
    decimal rule_price }
```

| Table | What it is |
|---|---|
| `catalogrule` | The rule as the admin wrote it. `conditions_serialized`: which products, as a JSON tree |
| `catalogrule_product` | The rule applied: one row per matching product, website and group. `from_time`, `to_time` are Unix times (0: open) |
| `catalogrule_product_price` | The answer: the price of a product on a day, after all its rules in `sort_order`, until one with `action_stop` |
| `catalogrule_group_website` | Which pairs of group and website have any active rule at all |

`simple_action` / `action_operator`: `by_percent` (minus a percent), `by_fixed` (minus an amount), `to_percent`
(to a percent of the price), `to_fixed` (to an amount).

```sql
SELECT rule_price FROM catalogrule_product_price
WHERE product_id = :id AND website_id = :website_id AND customer_group_id = :group_id AND rule_date = :today
```

`:today` is the date in the time zone of the website. The table holds yesterday, today and tomorrow; cron refills it
once a day. The price index then takes the lower of this and the product's own price ([prices.md](prices.md), where
the case of a stopped cron is described).

A rule on a configurable product applies to its variants. Adobe Commerce: the rule has versions (`row_id`,
`created_in`), and `catalogrule_website` and `catalogrule_customer_group` point at `row_id`.

## Cart price rules

```mermaid
erDiagram
  salesrule ||--o{ salesrule_website : "rule_id"
  salesrule ||--o{ salesrule_customer_group : "rule_id"
  salesrule ||--o{ salesrule_coupon : "rule_id"
  salesrule ||--o{ salesrule_label : "rule_id"
  salesrule ||--o{ salesrule_customer : "rule_id"
  salesrule_coupon ||--o{ salesrule_coupon_usage : "coupon_id"
  customer_entity ||--o{ salesrule_customer : "customer_id"
  customer_entity ||--o{ salesrule_coupon_usage : "customer_id"
  salesrule { int rule_id PK
    date from_date
    date to_date
    smallint is_active
    smallint coupon_type
    varchar simple_action
    decimal discount_amount
    decimal discount_qty
    int discount_step
    smallint apply_to_shipping
    smallint stop_rules_processing
    int sort_order
    int uses_per_customer
    int uses_per_coupon
    int times_used }
  salesrule_coupon { int coupon_id PK
    int rule_id
    varchar code
    int usage_limit
    int usage_per_customer
    int times_used
    datetime expiration_date
    smallint type }
```

- `coupon_type`: 1 no coupon (applies by itself), 2 a specific coupon, 3 generated coupons.
- `simple_action`: `by_percent`, `by_fixed` (per item), `cart_fixed` (once for the cart), `buy_x_get_y`
  (`discount_step` is X, `discount_amount` is Y). Adobe Commerce adds more.
- `conditions_serialized` decides whether the cart qualifies; `actions_serialized` decides which items get the discount.
- `salesrule_label`: the text the shopper sees, per store view (0: default).
- `salesrule_product_attribute`: the product attributes the conditions use, so that the cart loads them.

### Which rules can apply to a cart

```sql
SELECT r.*, c.code FROM salesrule r
JOIN salesrule_website w ON w.rule_id = r.rule_id AND w.website_id = :website_id
JOIN salesrule_customer_group g ON g.rule_id = r.rule_id AND g.customer_group_id = :group_id
LEFT JOIN salesrule_coupon c ON c.rule_id = r.rule_id AND c.code = :coupon_code
WHERE r.is_active = 1
  AND (r.from_date IS NULL OR r.from_date <= :today) AND (r.to_date IS NULL OR r.to_date >= :today)
  AND (r.coupon_type = 1 OR c.code IS NOT NULL)
ORDER BY r.sort_order, r.rule_id
```

Then, per rule, in this order (`SalesRule\Model\Utility::canProcessRule`):

1. The coupon: not past `expiration_date`; `times_used` below `usage_limit`; for a customer, the row of
   `salesrule_coupon_usage` below `usage_per_customer`.
2. `uses_per_customer` of the rule against `salesrule_customer.times_used`.
3. The conditions, against the cart's address and items. This is PHP: products, categories, totals, attributes,
   combined with all/any. It cannot be answered from the tables alone.

Rules apply in `sort_order`; after one with `stop_rules_processing` no later rule applies to that item.
A cart takes one coupon code (more with Adobe Commerce 2.4.7 and later).

### What an order keeps

`sales_order.coupon_code`, `applied_rule_ids` (ids with commas), `discount_amount`, `discount_description`; the same
per item on `sales_order_item`. The counters (`times_used` in the three tables) go up when the order is placed and
down when it is cancelled. A rule can be deleted later; the order still names its id.

### Editions

Adobe Commerce: rules have versions (`row_id`; `salesrule_website`, `salesrule_customer_group`, `salesrule_label`,
`salesrule_product_attribute` point at it; `salesrule_coupon.rule_id` is the `rule_id`). Conditions can use customer
segments. Reward points and gift cards are separate totals, not rules.
