# Product types

`catalog_product_entity.type_id`. The type decides what else a product has, how it is priced and stocked, and what
happens to it in a cart and on an order. The tables of each type are in [products.md](products.md) and
[product-options.md](product-options.md); this file is about the differences.

| `type_id` | Has its own price | Has its own stock | Shipped | Other tables |
|---|---|---|---|---|
| `simple` | yes | yes | yes | none |
| `virtual` | yes | yes | **no** | none |
| `downloadable` | yes (and per link) | yes | **no** | `downloadable_link*`, `downloadable_sample*` |
| `configurable` | no: its variants' | no: its variants' | its variant is | `catalog_product_super_link`, `_super_attribute` |
| `bundle` | fixed, or the sum of its parts | no: its parts' | together or apart | `catalog_product_bundle_option`, `_selection` |
| `grouped` | no: each part is bought by itself | no | each part | `catalog_product_link` (type 3) |
| `giftcard` (Adobe Commerce) | amounts, or any amount | yes | only a physical card | `magento_giftcard_amount` |

An extension can add types. GraphQL's `__typename` is the type with `Product`: `SimpleProduct`, `VirtualProduct`,
`DownloadableProduct`, `ConfigurableProduct`, `BundleProduct`, `GroupedProduct`, `GiftCardProduct`.

## Simple

Everything is on the product itself: attributes, a row in the price index, a row in the stock index. The other types
are described by what they do differently.

## Virtual

A service, a warranty, a subscription: something that is not sent.

In the tables a virtual product is a simple product with another `type_id`. It has no extra table. The differences
are in behaviour:

| | Simple | Virtual |
|---|---|---|
| Weight | the attribute `weight` | none; the admin's "This item has no weight" switch is what turns a simple product into a virtual one |
| In the cart | `quote_item.is_virtual` = 0 | = 1 |
| Shipping | needs an address and a method | none |
| Stock | counted | counted too: a virtual product can be sold out, unless `manage_stock` is off |

A cart with only virtual, downloadable or virtual gift card items is a **virtual cart** (`quote.is_virtual` = 1), and
that changes the order:

- there is no shipping address and no shipping method; `sales_order.shipping_address_id` is NULL,
  `shipping_method` is NULL, `shipping_amount` is 0;
- the totals of the cart are on the **billing** address (`quote_address` with `address_type` = `billing`), not the
  shipping one; tax is worked out from the billing address;
- there is never a shipment. The order is `complete` as soon as it is fully invoiced, where an order with goods
  waits for the shipment;
- `sales_order.is_virtual` = 1, and per item `sales_order_item.is_virtual`.

A mixed cart is not virtual: the virtual items just have no weight and are not on the shipment.

As a variant of a configurable product or a part of a bundle or a group, a virtual product works like a simple one.
A configurable product whose chosen variant is virtual is a virtual item.

## Downloadable

A virtual product with files ([product-options.md](product-options.md)). `is_virtual` is 1 as long as it has links;
the shopper may have to choose links (the attribute `links_purchased_separately`), each with a price on top of the
product's. After payment the customer gets rows in `downloadable_link_purchased*`. A shop can also ask for an
account to buy one (`catalog/downloadable/disable_guest_checkout`).

## Configurable

The parent is what is shown; a variant is what is bought.

- The parent's `price` attribute means nothing. Its row in the price index is the range of its variants.
- In the cart and on the order it is two rows: the parent carries the price, the name and the options; the child
  (`parent_item_id`) carries the SKU that leaves the warehouse. Stock is taken from the child.
- The parent is in stock when at least one enabled variant is.
- A variant must be `simple` or `virtual` (or `downloadable`), with one value for each of the parent's attributes.

## Bundle

Attributes of the bundle set the rules:

| Attribute | Values |
|---|---|
| `price_type` | 0 dynamic: the price is the sum of the chosen parts. 1 fixed: the bundle's own price, plus what each part adds |
| `sku_type` | 0 dynamic: the SKU on the order is the bundle's plus the parts'. 1 fixed |
| `weight_type` | 0 dynamic: the sum of the parts. 1 fixed |
| `shipment_type` | 0 together: one line on the shipment. 1 separately: each part can be shipped by itself |
| `price_view` | 0 show a range, 1 show "as low as" |

In the cart and on the order: one parent row and one child row per chosen part. With a dynamic price the children
carry the prices and the parent has none; with a fixed price it is the other way round. So the sum over all rows
counts nothing twice, but which rows have the money depends on `price_type`.

A bundle is in stock when every required option has a part that is. Tier prices on a bundle are a percent off.

## Grouped

A page that lists several products with a quantity box each. Nothing of the grouped product itself gets into the
cart: each chosen part is an item of its own, with the option `product_type` = `grouped` and the group's id in
`super_product_config`, so that the cart can show where it came from. There is no parent row on the order.

## Gift card (Adobe Commerce)

Attributes of the product:

| Attribute | Meaning |
|---|---|
| `giftcard_type` | 0 virtual (sent by email), 1 physical (shipped), 2 combined (both) |
| `giftcard_amounts` | The amounts to choose from: rows of `magento_giftcard_amount`, per website (0: all), by `row_id` |
| `allow_open_amount`, `open_amount_min`, `open_amount_max` | May the buyer type an amount, and within which limits |
| `is_redeemable`, `lifetime`, `allow_message`, `email_template` | Can the card's balance be moved to store credit; days until it expires; may the buyer add a message. Each has a `use_config_*` twin: 1 means the shop's setting under `giftcard/general/*` |

It has no ordinary price: `price` in the index is the lowest amount. A virtual gift card is a virtual item, a
physical or combined one is shipped.

The buyer's choices are options of the cart and order item: `giftcard_amount`, `giftcard_sender_name`,
`giftcard_sender_email`, `giftcard_recipient_name`, `giftcard_recipient_email`, `giftcard_message`. After the card
was made, the order item's options also have `giftcard_created_codes`.

What happens after the purchase, and how a card is spent: [gift-cards-and-credit.md](gift-cards-and-credit.md).

## In an order item

`sales_order_item.product_type` keeps the type as it was when ordered; `is_virtual` says whether the row is shipped.
To list what must be packed: rows with `is_virtual` = 0 and no child rows of their own, except a bundle shipped
together, where the parent is the line.
