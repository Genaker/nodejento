# Carts and orders

No class reads these tables in this project: placing and showing orders is left to Magento. The tables are described
so that the next reader knows them.

```mermaid
erDiagram
  quote ||--o{ quote_item : "quote_id"
  quote ||--o{ quote_address : "quote_id"
  quote ||--o| quote_payment : "quote_id"
  quote ||--o| quote_id_mask : "quote_id"
  quote ||--o| sales_order : "quote_id"
  sales_order ||--o{ sales_order_item : "order_id"
  sales_order ||--o{ sales_order_address : "parent_id"
  sales_order ||--|| sales_order_payment : "parent_id"
  sales_order ||--o{ sales_order_status_history : "parent_id"
  sales_order ||--o{ sales_invoice : "order_id"
  sales_order ||--o{ sales_shipment : "order_id"
  sales_order ||--o{ sales_creditmemo : "order_id"
  sales_invoice ||--o{ sales_invoice_item : "parent_id"
  sales_shipment ||--o{ sales_shipment_item : "parent_id"
  sales_shipment ||--o{ sales_shipment_track : "parent_id"
  sales_creditmemo ||--o{ sales_creditmemo_item : "parent_id"
  sales_order_item ||--o{ sales_order_item : "parent_item_id"
  sales_order { int entity_id PK
    varchar increment_id
    varchar state
    varchar status
    smallint store_id
    int customer_id
    smallint customer_is_guest
    int customer_group_id
    varchar customer_email
    int quote_id
    decimal grand_total
    decimal base_grand_total
    varchar order_currency_code }
  sales_order_item { int item_id PK
    int order_id
    int parent_item_id
    int product_id
    varchar product_type
    varchar sku
    varchar name
    decimal qty_ordered
    decimal price
    decimal row_total
    text product_options }
```

## The cart is a quote

| Table | What it is |
|---|---|
| `quote` | One cart. `is_active` = 1 while it is a cart; 0 once it became an order. `customer_id` is empty for a guest. `reserved_order_id` is the order number it will get |
| `quote_item`, `quote_item_option` | The products in it. A configurable product is two rows: the parent, and the chosen variant with `parent_item_id` |
| `quote_address` | Billing and shipping (`address_type`). The totals of the cart are on the shipping address (the billing one for a virtual cart) |
| `quote_shipping_rate`, `quote_payment` | The offered shipping rates, the chosen payment |
| `quote_id_mask` | `masked_id`: the long random id a guest's cart has in GraphQL and REST, instead of its number |

A signed-in customer has one active quote per store. Nothing in a quote is final: prices are worked out again each
time the cart is loaded.

## The order is a copy

Placing an order copies the quote into `sales_order*`, and from then on nothing is read from the catalog again. The
order keeps the name, SKU, price and tax of each product as they were; the product can change or be deleted.

- `sales_order_item.product_id` is an `entity_id`, without a foreign key: the product may be gone.
- `product_options` is JSON with what was chosen (options of a configurable, parts of a bundle, custom options).
- Composite products are several rows, as in the quote: the parent and its children by `parent_item_id`. Which of them
  carries the price and which is shipped depends on the type, so a sum over all rows counts things twice.
- `sales_order_address`: two rows per order (`address_type` billing, shipping), copies as well. A virtual order has
  no shipping address.
- `sales_order_payment`: one row; `method` is the code of the payment method, `additional_information` is JSON of that method.
- A guest's order has `customer_id` NULL, `customer_is_guest` = 1 and the email on the order.

### Amounts come twice

Every amount has a twin with `base_`: `grand_total` is in the currency the shopper paid in (`order_currency_code`),
`base_grand_total` in the base currency of the website (`base_currency_code`). Reports and refunds work with
`base_*`. `base_to_order_rate` is the rate used. Most amounts also come in stages: `subtotal`, `subtotal_invoiced`,
`subtotal_refunded`, `subtotal_canceled`.

### State and status

| Column | Meaning |
|---|---|
| `state` | What Magento's code works with. Fixed: `new`, `pending_payment`, `payment_review`, `processing`, `complete`, `closed`, `canceled`, `holded` |
| `status` | What the merchant and the customer see. A merchant can add statuses and tie them to a state (`sales_order_status`, `sales_order_status_state`, labels per store view in `sales_order_status_label`) |

Logic must use `state`. Nobody sets `complete` or `closed` by hand: an order is `complete` when everything is
invoiced and shipped, `closed` when everything is refunded.

### The order number

`increment_id` is what people see (`000000012`); `entity_id` is the key. The number comes from a sequence table per
store view and kind of document: `sales_sequence_meta` (`entity_type` order, invoice, shipment, creditmemo; `store_id`;
`sequence_table`) and `sales_sequence_profile` (`prefix`, `suffix`, `start_value`, `step`). The number is the prefix,
the next value of `sequence_order_<store_id>` padded to nine digits, and the suffix. Numbers can have gaps.

## What follows an order

| Document | Tables | What it does |
|---|---|---|
| Invoice | `sales_invoice`, `sales_invoice_item`, `sales_invoice_comment` | Money taken. Raises `qty_invoiced` of the order items and `total_paid` of the order |
| Shipment | `sales_shipment`, `sales_shipment_item`, `sales_shipment_track` | Goods sent, with tracking numbers. Raises `qty_shipped`. Takes the stock out of the source with MSI ([inventory.md](inventory.md)) |
| Credit memo | `sales_creditmemo`, `sales_creditmemo_item` | Money given back. Raises `qty_refunded`, `total_refunded` |
| History | `sales_order_status_history` | Comments and status changes; `is_visible_on_front` for the customer |
| Tax | `sales_order_tax`, `sales_order_tax_item` | Which tax rates made up the tax |

An order can have several of each: partly shipped, partly refunded.

## The grids

`sales_order_grid`, `sales_invoice_grid`, `sales_shipment_grid`, `sales_creditmemo_grid` are flat copies for the
admin's lists, with names and addresses as text. They are filled right away or by cron
(`dev/grid/async_indexing`), so they can be behind. Good for listing and searching; the truth is in `sales_order`.

## Reading a customer's orders

```sql
SELECT entity_id, increment_id, created_at, state, status, grand_total, order_currency_code
FROM sales_order
WHERE customer_id = :customer_id AND store_id IN (:store_ids_of_the_website)
ORDER BY created_at DESC, entity_id DESC LIMIT :size OFFSET :from

SELECT item_id, parent_item_id, sku, name, product_type, qty_ordered, qty_shipped, qty_refunded, price, row_total
FROM sales_order_item WHERE order_id IN (:order_ids) ORDER BY item_id
```

Which statuses a customer may see: `sales_order_status_state.visible_on_front` = 1.

## Editions

- Adobe Commerce: more totals on all of these tables (gift cards `gift_cards_amount`, store credit
  `customer_balance_amount`, reward points `reward_currency_amount`, gift wrapping `gw_*`). Old orders can be moved out
  of `sales_order_grid` into `magento_sales_order_grid_archive`; `sales_order` keeps them. Returns are `magento_rma*`.
- B2B: `company_order_entity` (which company), `negotiable_quote*` (a quote with agreed prices is still a `quote` row),
  `purchase_order*` (an order that waits for approval is not a `sales_order` row yet).
- Orders are not staged: no `row_id` here.
