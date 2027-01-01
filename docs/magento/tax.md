# Tax

Prices in Magento's tables are usually without tax ([prices.md](prices.md)). Tax is worked out for a cart, from
who buys, what, and where it goes.

```mermaid
erDiagram
  tax_calculation_rule ||--o{ tax_calculation : "tax_calculation_rule_id"
  tax_calculation_rate ||--o{ tax_calculation : "tax_calculation_rate_id"
  tax_class ||--o{ tax_calculation : "customer_tax_class_id"
  tax_class ||--o{ tax_calculation : "product_tax_class_id"
  tax_calculation_rate ||--o{ tax_calculation_rate_title : "tax_calculation_rate_id"
  customer_group }o--|| tax_class : "tax_class_id"
  tax_class { smallint class_id PK
    varchar class_name
    varchar class_type }
  tax_calculation_rate { int tax_calculation_rate_id PK
    varchar tax_country_id
    int tax_region_id
    varchar tax_postcode
    varchar code
    decimal rate
    smallint zip_is_range
    int zip_from
    int zip_to }
  tax_calculation_rule { int tax_calculation_rule_id PK
    varchar code
    int priority
    int position
    int calculate_subtotal }
```

| Piece | Where |
|---|---|
| Tax class of a product | the attribute `tax_class_id` (0: none). Also in `catalog_product_index_price.tax_class_id` |
| Tax class of a customer | `customer_group.tax_class_id` |
| A rate | `tax_calculation_rate`: a percent for a country, a region (0: any) and a postcode (`*`: any; `90*`: a prefix; or a range with `zip_is_range` = 1) |
| A rule | `tax_calculation_rule`; `tax_calculation` has one row per combination of rule, rate, customer class and product class |

`tax_class.class_type` is `CUSTOMER` or `PRODUCT`.

## The rates for one item

```sql
SELECT r.tax_calculation_rule_id, r.priority, r.position, r.calculate_subtotal,
       t.tax_calculation_rate_id, t.code, t.rate, COALESCE(n.value, t.code) AS title
FROM tax_calculation c
JOIN tax_calculation_rule r ON r.tax_calculation_rule_id = c.tax_calculation_rule_id
JOIN tax_calculation_rate t ON t.tax_calculation_rate_id = c.tax_calculation_rate_id
LEFT JOIN tax_calculation_rate_title n
       ON n.tax_calculation_rate_id = t.tax_calculation_rate_id AND n.store_id = :store_id
WHERE c.customer_tax_class_id = :customer_class AND c.product_tax_class_id = :product_class
  AND t.tax_country_id = :country AND t.tax_region_id IN (0, :region_id)
  AND (t.tax_postcode = '*' OR t.tax_postcode = :postcode OR :postcode LIKE REPLACE(t.tax_postcode, '*', '%')
       OR (t.zip_is_range = 1 AND :postcode BETWEEN t.zip_from AND t.zip_to))
ORDER BY r.priority, r.tax_calculation_rule_id, t.tax_country_id DESC, t.tax_region_id DESC, t.tax_postcode DESC
```

This is the idea of `Tax\Model\ResourceModel\Calculation::_getRates`; Magento's own query has more cases for
postcodes (US ZIP+4, ranges written as `1000-1999`). Then:

- within one rule, only the most specific rate counts;
- rules of the same `priority` are added: 5 % and 2 % are 7 %;
- rules of different priorities compound: the later one is charged on the price with the earlier tax
  (unless `calculate_subtotal` = 1).

## Which address

Settings: `tax/calculation/based_on` (`shipping`, `billing` or `origin`), and for a visitor without an address
`tax/defaults/country`, `region`, `postcode`. The shop's own address: `shipping/origin/*`.

Other settings that change every number: `tax/calculation/price_includes_tax` (are catalog prices entered with tax),
`tax/calculation/shipping_includes_tax`, `tax/calculation/apply_after_discount`, `tax/calculation/algorithm`
(per unit, per row, or on the total: they round differently), `tax/display/type` (1 without, 2 with, 3 both).

## Fixed product tax

`weee_tax`: a fixed amount per product, country and region (an eco fee, for example), for attributes of the type
"Fixed Product Tax". Switched on with `tax/weee/enable`. Shown next to the price, and it has its own columns on quote
and order items (`weee_tax_applied*`).

## What an order keeps

`sales_order.tax_amount`, `base_tax_amount`, `shipping_tax_amount`; per item `tax_percent`, `tax_amount`,
`price_incl_tax`, `row_total_incl_tax`. Which rates made it up: `sales_order_tax` (one row per rate: `code`, `title`,
`percent`, `amount`) and `sales_order_tax_item` (per order item; `taxable_item_type` is `product` or `shipping`).
As always on an order, these are copies.

## Editions

The same in both. Many shops do not use Magento's own tax at all but a service (Avalara, Vertex, TaxJar): then these
tables are empty or unused and the order's tax columns are the only record.
