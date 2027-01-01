# Payments, shipping, checkout extras

Mostly settings and PHP. The tables below are what is left in the database.

## Payment

| Table | What it is |
|---|---|
| `quote_payment`, `sales_order_payment` | The chosen method (`method`: `checkmo`, `paypal_express`, `braintree`, ...) and its data. One row per cart and per order ([orders.md](orders.md)) |
| `sales_payment_transaction` | What happened at the payment provider: `txn_id`, `parent_txn_id`, `txn_type` (`order`, `authorization`, `capture`, `void`, `refund`, `payment`), `is_closed`, `additional_information` (JSON) |
| `vault_payment_token` | A saved card: `customer_id`, `payment_method_code`, `type` (`card`, `account`), `gateway_token` (the provider's reference, not a card number), `details` (JSON: last four digits, brand, expiry), `public_hash` (what the storefront uses), `expires_at`, `is_active`, `is_visible` |
| `vault_payment_token_order_payment_link` | Which token paid which order |
| `paypal_billing_agreement*`, `paypal_settlement_report*` | PayPal only |

Which methods a shop offers is configuration: `payment/<method>/active`, `title`, `allowspecific`, `specificcountry`,
`min_order_total`, `max_order_total`. A method also decides for itself in PHP whether it fits a cart.
Card numbers are never stored. Passwords and API keys of methods are encrypted in `core_config_data`.

## Shipping

Carriers are configuration too: `carriers/<code>/active`, `title`, `name`, `price`, `sallowspecific`,
`specificcountry`. The rates of a cart are asked live (from a carrier's API or worked out) and kept in
`quote_shipping_rate` (`carrier`, `method`, `code` = `<carrier>_<method>`, `price`) for the shipping address.
The order keeps `shipping_method` (the code), `shipping_description`, `shipping_amount`.

`shipping_tablerate` is the one carrier with a table: a price per website, country, region, postcode and a threshold
(`condition_name`: `package_weight`, `package_value_with_discount` or `package_qty`; `condition_value`: from this
much). The row with the highest `condition_value` not above the cart's value, and the most specific place, wins.

With MSI, `inventory_shipment_source` says which source a shipment left from, and store pickup adds
`inventory_pickup_location_order` and `inventory_pickup_location_quote_address`.

## Countries and regions

```sql
SELECT r.region_id, r.code, COALESCE(n.name, r.default_name) AS name
FROM directory_country_region r
LEFT JOIN directory_country_region_name n ON n.region_id = r.region_id AND n.locale = :locale
WHERE r.country_id = :country ORDER BY name
```

`directory_country` has the codes only; names of countries come from PHP's locale data. Which countries a store sells
to: `general/country/allow`; where a region is required: `general/region/state_required`. Addresses keep `country_id`
(two letters), `region_id` and `region` as text for countries without a list.

## Terms and conditions

`checkout_agreement` (`content`, `checkbox_text`, `is_html`, `mode` 0 automatic or 1 manual) and
`checkout_agreement_store`. Switched on with `checkout/options/enable_agreements`.

## Gift messages

`gift_message` (`sender`, `recipient`, `message`); carts, orders and their items point at it with `gift_message_id`.
Adobe Commerce adds gift wrapping (`magento_giftwrapping`, and `gw_*` columns on carts and orders).
