# Adobe Commerce: what is only there

[editions.md](editions.md) says how to tell the editions apart and what Content Staging does to keys. This file is
about the data of the other features. None of these tables exist on Open Source. Table names start with `magento_`
(the old "Enterprise" modules).

## Scheduled changes (Content Staging)

```mermaid
erDiagram
  staging_update ||--o{ catalog_product_entity : "id = created_in"
  staging_update ||--o| staging_update : "rollback_id"
  staging_update { bigint id PK
    datetime start_time
    varchar name
    bigint rollback_id
    smallint is_campaign
    smallint is_rollback
    bigint moved_to }
```

A scheduled change ("update", or "campaign" when it covers several things) is a row of `staging_update`. Its `id` is
the Unix time it starts, and that number is the `created_in` of the rows it brings. An update with an end has a second
row, the rollback (`is_rollback` = 1), whose `id` is the `updated_in` of those rows.

```sql
-- what is scheduled for a product
SELECT u.id, u.name, u.start_time, r.start_time AS end_time
FROM catalog_product_entity e
JOIN staging_update u ON u.id = e.created_in
LEFT JOIN staging_update r ON r.id = u.rollback_id
WHERE e.entity_id = :id AND e.created_in > :current_version ORDER BY e.created_in
```

The current version is in `flag` ([editions.md](editions.md)); cron moves it. Staged: products, categories, CMS pages
and blocks, catalog price rules, cart price rules, and banners.

## Customer segments

`magento_customersegment_segment` (`conditions_serialized`, and `condition_sql`: the conditions as SQL, built by
Magento), `magento_customersegment_website`, and the index `magento_customersegment_customer`
(`segment_id`, `customer_id`, `website_id`): who is in which segment now. `apply_to`: 0 visitors and customers,
1 customers, 2 visitors; a guest's segments are worked out per session and are in no table.

```sql
SELECT segment_id FROM magento_customersegment_customer WHERE customer_id = :id AND website_id = :website_id
```

Used by cart price rules, related product rules and dynamic blocks. Whatever depends on a segment depends on the
customer, not only on the group: it cannot be cached per group.

## Dynamic blocks (banners)

`magento_banner`, `magento_banner_content` (HTML per store view), tied to segments
(`magento_banner_customersegment`) and to rules (`magento_banner_catalogrule`, `magento_banner_salesrule`): shown
only while the rule applies.

## Gift cards

The product type `giftcard`: amounts in `magento_giftcard_amount` (by `row_id` and website), attributes
`giftcard_type` (0 virtual, 1 physical, 2 both), `allow_open_amount`, `open_amount_min`, `open_amount_max`.

The cards themselves: `magento_giftcardaccount` (`code`, `balance`, `website_id`, `date_expires`, `status` 1 enabled,
`state` 0 available, 1 used, 2 redeemed, 3 expired, `is_redeemable`), `magento_giftcardaccount_history`, and
`magento_giftcardaccount_pool` (codes made ahead). A cart and an order keep the cards used as JSON in `gift_cards`,
with `gift_cards_amount` and `base_gift_cards_amount`.

## Store credit and reward points

| Table | What it is |
|---|---|
| `magento_customerbalance` | Credit of a customer per website: `amount` in `base_currency_code` |
| `magento_customerbalance_history` | Every change, with `balance_delta` |
| `magento_reward` | Points of a customer per website: `points_balance` |
| `magento_reward_history` | Every change: `points_delta`, `action`, `expired_at_static` |
| `magento_reward_rate` | The exchange, per website and group: `direction` 1 points to money, 2 money to points |

On carts, orders, invoices and credit memos: `customer_balance_amount`, `reward_points_balance`,
`reward_currency_amount` and their `base_` twins.

## Returns (RMA)

`magento_rma` (`increment_id`, `order_id`, `status`, `customer_id`), `magento_rma_item_entity` (per order item:
`qty_requested`, `qty_authorized`, `qty_returned`, `qty_approved`, `status`; it is an EAV entity with
`magento_rma_item_entity_*`), `magento_rma_status_history`, `magento_rma_shipping_label`.
Whether a product can be returned: the attribute `is_returnable`.

## Related product rules

`magento_targetrule` and its index tables ([products.md](products.md), `TargetRules.js`).

## Catalog permissions

`magento_catalogpermissions`: per category, website and customer group (NULL: all), three grants:
`grant_catalog_category_view`, `grant_catalog_product_price`, `grant_checkout_items`. Values: -1 allow, -2 deny,
0 use the parent. The index `magento_catalogpermissions_index` (per category) and `_index_product` (per product and
store) hold the result after inheritance. Defaults for what has no row: `catalog/magento_catalogpermissions/*`.

## Also

| Feature | Tables |
|---|---|
| Gift registry | `magento_giftregistry_entity`, `_item`, `_person`, `_type` |
| Multiple wish lists | `wishlist.name`, `wishlist.visibility` |
| Invitations | `magento_invitation` |
| Email reminders | `magento_reminder_rule` |
| CMS hierarchy | `magento_versionscms_hierarchy_node`, `_metadata` |
| Visual Merchandiser | `visual_merchandiser_rule` |
| Admin action log | `magento_logging_event`, `magento_logging_event_changes` |
| Scheduled import and export | `magento_scheduled_operations` |
| Sales archive | `magento_sales_order_grid_archive` and the same for invoices, shipments, credit memos |
| Customer and address attributes | `customer_eav_attribute` rows added by the merchant, copied into `magento_customercustomattributes_sales_flat_*` |
