# What a customer keeps: wish list, compare, alerts, newsletter

Not read by this project. Small tables, each with one trap.

## Wish list

```mermaid
erDiagram
  customer_entity ||--o{ wishlist : "customer_id"
  wishlist ||--o{ wishlist_item : "wishlist_id"
  wishlist_item ||--o{ wishlist_item_option : "wishlist_item_id"
  catalog_product_entity ||--o{ wishlist_item : "product_id"
  wishlist { int wishlist_id PK
    int customer_id
    smallint shared
    varchar sharing_code }
  wishlist_item { int wishlist_item_id PK
    int wishlist_id
    int product_id
    smallint store_id
    decimal qty
    text description }
```

- One wish list per customer on Open Source (`customer_id` is unique). Guests have none.
- `sharing_code` is the secret in the link of a shared wish list.
- `wishlist_item.store_id`: the store view it was added in. The list shows items of all store views of the website.
- `wishlist_item_option`: what was chosen (`code` = `info_buyRequest`, the request as JSON; `attributes` for a
  configurable). Without it a configurable item is only the parent.
- An item stays when its product is disabled or deleted from the website; filter by the rules of
  [products.md](products.md) when showing it.
- Adobe Commerce, multiple wish lists: `wishlist` gets `name` and `visibility`, and a customer can have several.

```sql
SELECT i.wishlist_item_id, i.product_id, i.qty, i.description, i.added_at
FROM wishlist w JOIN wishlist_item i ON i.wishlist_id = w.wishlist_id
WHERE w.customer_id = :customer_id AND i.store_id IN (:store_ids_of_the_website)
ORDER BY i.added_at DESC
```

## Compare list

`catalog_compare_item`: `product_id` with a `customer_id` (signed in) or a `visitor_id` (a guest's session, a row of
`customer_visitor`), per `store_id`. GraphQL uses `catalog_compare_list`: `list_id_mask` is the id the client holds,
and items point at it with `list_id`. Guest rows are cleaned by cron.

## Product alerts

`product_alert_price` (tell me when it gets cheaper; `price` is what it cost then) and `product_alert_stock` (tell me
when it is back). Per customer, product and website. `status` 0 waiting, 1 sent. Cron sends the emails. Switched on
with `catalog/productalert/allow_price` and `allow_stock`.

## Recently viewed and compared

`catalog_product_frontend_action` (`type_id` = `recently_viewed_product` or `recently_compared_product`, by
`visitor_id` or `customer_id`) when the setting to keep them on the server is on; otherwise they live in the browser.
`report_viewed_product_index` and `report_event` are for the admin's reports.

## Newsletter

`newsletter_subscriber`: `subscriber_email`, `store_id`, `customer_id` (0 for a guest), `subscriber_status`
(1 subscribed, 2 not activated, 3 unsubscribed, 4 unconfirmed), `subscriber_confirm_code`.
A customer and a guest with the same email are matched by email when the account is created.
Most shops send newsletters with an outside service and only sync this table.

Magento's own sending: `newsletter_template`, `newsletter_queue` (a mailing, with its start time and status),
`newsletter_queue_link` (who gets it and when it was sent), `newsletter_queue_store_link`, `newsletter_problem` (failures).

## Carts that remember

`persistent_session` ("remember me"): a `key` in a cookie brings back the customer's cart after the session ended,
without signing them in.
