# System tables, reports, and small tables

Tables that hold no shop data of their own: what is installed, flags, caches, the report tables, and the tables of
Adobe's services. A reader of a Magento database seldom needs them, but should know what they are and not take them
for data.

## What is installed

| Table | What |
|---|---|
| `setup_module` | One row per module: `schema_version`, `data_version`. Magento compares them with the code and asks for `setup:upgrade` when they differ. The list of modules that are **on** is not here: it is in the file `app/etc/config.php` |
| `patch_list` | `patch_name`: the class of each data and schema patch that has run. A patch runs once |
| `flag` | Named values the code keeps between requests: `flag_code`, `state`, `flag_data` (JSON), `last_update`. Examples: `config_hash` and `system_config_snapshot` (was the configuration imported), `staging` (the current version of scheduled changes, Adobe Commerce), report refresh times (`report_order_aggregated` and others) |

These three, and the three below, are not in any `db_schema.xml`: the framework makes them.

## Caches and sessions, when they are in the database

`cache` (`id`, `data`, `expire_time`) and `cache_tag` (`tag`, `cache_id`), and `session` (`session_id`,
`session_expires`, `session_data`). Empty when the shop keeps its cache and sessions in Redis or in files, which is
almost always. [indexers-and-cron.md](indexers-and-cron.md)

## Flat tables for the admin's grids

| Table | Made from | Indexer |
|---|---|---|
| `customer_grid_flat` | `customer_entity`, its attributes, and the default billing and shipping addresses (`billing_*`, `shipping_full`) | `customer_grid` |
| `design_config_grid_flat` | Which theme each website, store and store view uses | `design_config_grid` |

A copy for searching and sorting. Never the source: read `customer_entity`. The sales grids (`sales_order_grid` and
the others) are the same idea: [orders.md](orders.md).

## Reports

The admin's reports do not read orders. They read tables that cron fills at night, and that the admin's "Refresh
statistics" fills by hand. Until then a report is out of date, and the `flag` table says when each was last filled.

| Tables | What a row is |
|---|---|
| `sales_order_aggregated_created`, `_updated` | Per day (`period`), store view and `order_status`: the number of orders and sums (`total_income_amount`, `total_revenue_amount`, `total_profit_amount`, tax, shipping, discount, refunded, canceled). `_created` puts an order on the day it was made, `_updated` on the day it last changed |
| `sales_invoiced_aggregated`, `sales_refunded_aggregated`, `sales_shipping_aggregated`, each with `_order` | The same for invoices, refunds and shipping. Without `_order`: by the day of the invoice or credit memo. With it: by the day of the order |
| `tax_order_aggregated_created`, `_updated` | Per day, store view, tax `code` and `percent` |
| `salesrule_coupon_aggregated`, `_order`, `_updated` | Per day, store view and `coupon_code`: uses and sums |
| `sales_bestsellers_aggregated_daily`, `_monthly`, `_yearly` | Per period, store view and product: `qty_ordered`, and its place (`rating_pos`) |
| `report_viewed_product_aggregated_daily`, `_monthly`, `_yearly` | The same for views (`views_num`), made from `report_event` |

`store_id` 0 is all store views together. The product's name and price are copied in, as they were when the row was made.

Live counters behind them: `report_event` (a view, a compare, a cart add, a wish list add; the kinds are in
`report_event_types`: 1 `catalog_product_view`, 2 `sendfriend_product`, 3 `catalog_product_compare_add_product`,
4 `checkout_cart_add_product`, 5 `wishlist_add_product`, 6 `wishlist_share`), `report_viewed_product_index` and
`report_compared_product_index` (the "recently viewed" and "recently compared" lists of a visitor or customer).
They are off unless `reports/options/enabled` is 1 (0 as installed), because every page view would write a row.

`reporting_orders`, `reporting_users`, `reporting_counts`, `reporting_module_status`, `reporting_system_updates`:
counters for New Relic Reporting, empty unless it is on.

## Small tables of the core

| Table | What |
|---|---|
| `catalog_product_link_type` | The kinds of product link: 1 `relation`, 3 `super` (grouped), 4 `up_sell`, 5 `cross_sell`. `catalog_product_link_attribute` with `_int`, `_decimal`, `_varchar`: extra values of a link, such as its position and a grouped part's default quantity |
| `catalog_product_index_website` | Per website: today's date there (`website_date`) and the currency `rate`, used when the price index is built |
| `catalog_product_index_tier_price` | The lowest tier price per product, customer group and website, a step of the price index |
| `catalog_product_index_eav_decimal` | Like `catalog_product_index_eav`, for decimal attributes used as filters |
| `catalog_product_bundle_price_index`, `catalog_product_bundle_stock_index` | Steps of the price and stock indexes for bundles |
| `quote_address_item` | Checkout with several addresses: which cart item, and how many, goes to which address |
| `sales_order_coupons` | One row per coupon of an order, with its discount, when several coupons are allowed (2.4.7 and later) |
| `sales_order_status_change_history` | The status an order changed to, and when |
| `sales_order_confirm_cancel` | A guest asked to cancel an order: the key from the email, and the reason |
| `sales_creditmemo_comment`, `sales_shipment_comment` | Comments on a credit memo and a shipment, like `sales_invoice_comment` |
| `customer_log` | The last sign-in and sign-out of a customer |
| `password_reset_request_event` | Each request to reset a password, by account and IP, to limit how often |
| `captcha_log` | Failed attempts per form and login or IP: when to show a CAPTCHA |
| `oauth_nonce`, `oauth_token_request_log` | One-time values of OAuth 1 requests; failed token requests per user, and until when the user is locked |
| `directory_country_format` | An address layout per country, when it differs from the shop's |
| `sendfriend_log` | "Email to a friend": who sent, by IP, to limit it |
| `ui_bookmark` | An admin's saved view of a grid: columns, filters, sorting (`config` as JSON), per `user_id` and grid (`namespace`) |
| `theme_file` | CSS and JavaScript files an admin added to a theme |
| `widget_instance_page_layout` | Which layout update belongs to which place of a widget |
| `adminnotification_inbox`, `admin_system_messages` | Messages for admins |
| `admin_user_expiration` | The date an admin account stops working |
| `admin_analytics_usage_version_log`, `release_notification_viewer_log` | Which "what's new" notice an admin has seen |
| `magento_acknowledged_bulk` | Bulk operations whose result an admin has dismissed |
| `queue_lock` | A message being handled, so that two consumers do not take it |
| `queue_poison_pill` | A version; when it changes, running consumers restart to load new settings |
| `media_gallery_keyword`, `media_gallery_asset_keyword` | Keywords of the images in the media gallery |
| `media_content_asset` | Which image is used in which field of which product, category, page or block |
| `tfa_country_codes` | Phone codes for two-factor sign-in by SMS |
| `eav_entity`, `eav_entity_int`, `_varchar`, `_decimal`, `_text`, `_datetime`, `eav_entity_store` | A general EAV entity and increment numbers, left from Magento 1. Products, categories and customers have their own tables; order numbers come from `sequence_*` |
| `googleoptimizer_code` | A Google Optimize script per product, category or page. The service was closed in 2023 |
| `catalogsearch_recommendations` | Search terms related to a search term (`query_id`, `relation_id` of `search_query`) |

## PayPal

`paypal_billing_agreement` and `paypal_billing_agreement_order` (a customer's standing permission to charge, and the
orders paid with it), `paypal_payment_transaction` (Payflow answers), `paypal_cert` (API certificates per website),
`paypal_settlement_report` and `paypal_settlement_report_row` (settlement files fetched from PayPal: one row per
transaction, with the fee).

## Adobe's services

A shop connected to Adobe's cloud services sends them copies of its data. These tables are the waiting room, not data:

| Tables | What |
|---|---|
| `stores_data_exporter`, `sales_data_exporter_orders`, `sales_data_exporter_order_statuses`, `data_exporter_uuid` | Feeds for the services: `feed_data` is the JSON to send, `modified_at` when it changed; the UUID given to each order, item and so on |
| `payment_services_*_submitted_hash` | Payment Services: a hash of what was sent last (`identifier`, `feed_hash`, `submitted_at`), for production and sandbox, so that the same data is not sent twice |
| `event_data`, `event_provider` | Adobe I/O Events: events waiting to be sent (`event_code`, `event_data`, `status`, `retries_count`), and where to |
| `webhooks_log` | Calls made to outside webhooks, and their result |
| `admin_ui_sdk_*`, `adobe_stock_*`, `adobe_user_profile` | Admin UI extensions; images licensed from Adobe Stock and the admin's Adobe account |
| `pagebuilder_template` | Saved Page Builder layouts (`template` is the HTML) |
| `support_backup`, `support_backup_item`, `support_report` | Adobe Commerce support tools: a code and database dump, a system report |

## Tables of extensions

A database of a real shop has more tables than Magento's: payment, shipping, search and marketing extensions add
their own. They are not described here. To tell them apart: a table of Magento is in [tables.md](tables.md), or is
made as Magento runs (the patterns are at the top of that file). Anything else belongs to an extension, and its
prefix usually names the vendor.
