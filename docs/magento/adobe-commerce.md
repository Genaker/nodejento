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

## Gift cards, store credit, reward points

In full: [gift-cards-and-credit.md](gift-cards-and-credit.md). The product type `giftcard`: [product-types.md](product-types.md).

## Returns (RMA)

`magento_rma` (`increment_id`, `order_id`, `status`, `customer_id`), `magento_rma_item_entity` (per order item:
`qty_requested`, `qty_authorized`, `qty_returned`, `qty_approved`, `status`; it is an EAV entity with
`magento_rma_item_entity_*`), `magento_rma_status_history`, `magento_rma_shipping_label`.
Whether a product can be returned: the attribute `is_returnable`.

The return item's own attributes (reason, condition, resolution, and any the merchant adds) are EAV:
`magento_rma_item_eav_attribute` with `_website`, `magento_rma_item_form_attribute` (which form shows which), and
the values in `magento_rma_item_entity_int`, `_varchar`, `_text`, `_decimal`, `_datetime`. `magento_rma_grid` is the
admin's list, a copy.

## Related product rules

`magento_targetrule` and its index tables ([products.md](products.md), `TargetRules.js`).

The index is a cache filled on demand, not by an indexer: `magento_targetrule_index` says for a product, store view,
customer group and segment that its lists were worked out; `magento_targetrule_index_related`, `_upsell`,
`_crosssell` point to a set (`product_set_id`), and `magento_targetrule_index_related_product`, `_upsell_product`,
`_crosssell_product` hold the products of the set. Empty rows mean "not asked yet", not "none".

## Catalog permissions

`magento_catalogpermissions`: per category, website and customer group (NULL: all), three grants:
`grant_catalog_category_view`, `grant_catalog_product_price`, `grant_checkout_items`. Values: -1 allow, -2 deny,
0 use the parent. The index `magento_catalogpermissions_index` (per category) and `_index_product` (per product and
store) hold the result after inheritance. Defaults for what has no row: `catalog/magento_catalogpermissions/*`.

## Private sales (catalog events)

`magento_catalogevent_event`: a category is on sale between `date_start` and `date_end`. `status`: `upcoming`,
`open`, `closed` (set by cron). `display_state`: a sum of 1 (a countdown on the category page) and 2 (on product pages).
Outside the dates its products cannot be bought. `quote_item.event_id` and `sales_order_item.event_id` keep which
event an item was bought in. Images per store view: `magento_catalogevent_event_image`.

## Gift registry

`magento_giftregistry_type` (wedding, baby: the form is XML in `meta_xml`, labels in `_type_info`, `_label`),
`magento_giftregistry_entity` (a registry of a customer: `url_key` for the public link, `is_public`,
`shipping_address` as JSON), `magento_giftregistry_person` (the registrants), `magento_giftregistry_item`
(`product_id`, `qty`, `qty_fulfilled`) with `_item_option`, and `magento_giftregistry_data` (dates and place).
An order item bought from a registry names it in its options, and `qty_fulfilled` goes up.

## Gift wrapping

`magento_giftwrapping` (`base_price`, `image`, `status`), its name per store view
(`magento_giftwrapping_store_attributes.design`) and its websites. Carts and orders get `gw_*` columns: `gw_id` (the
wrapping of the whole order, or of an item), `gw_price`, `gw_items_price`, `gw_add_card` and `gw_card_price` (a
printed card), `gw_allow_gift_receipt`, each with tax and base twins. The attribute `gift_wrapping_available` says
whether a product can be wrapped.

## Invitations and reminders

`magento_invitation` (a customer invites an email; `status` `new`, `sent`, `accepted`, `canceled`; `referral_id` the
account that was made), with `_status_history` and `_track`. Reward points can depend on it.

`magento_reminder_rule` (email customers who left a cart or a wish list: `conditions_serialized`, `condition_sql`,
`salesrule_id` for a coupon to send), `_website`, `_template` per store view, `_coupon` and `_log` (what was sent).

## Also

| Feature | Tables |
|---|---|
| Multiple wish lists | `wishlist.name`, `wishlist.visibility` |
| CMS hierarchy | `magento_versionscms_hierarchy_node`, `_metadata`, `_lock`; `magento_versionscms_increment` |
| Visual Merchandiser | `visual_merchandiser_rule` |
| Admin action log | `magento_logging_event`, `magento_logging_event_changes`; `magento_login_as_customer_log` |
| Scheduled import and export | `magento_scheduled_operations` |
| Sales archive | `magento_sales_order_grid_archive`, `magento_sales_invoice_grid_archive`, `magento_sales_shipment_grid_archive`, `magento_sales_creditmemo_grid_archive` |
| Coupon codes for search | `magento_salesrule_filter` |
| Several coupons in one cart | `quote_coupons` (2.4.7 and later) |
| Customer and address attributes | `customer_eav_attribute` rows added by the merchant, copied into `magento_customercustomattributes_sales_flat_*` |
| Support tools | `support_backup`, `support_report` |
