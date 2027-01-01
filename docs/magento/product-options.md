# Custom options and downloads

What a shopper fills in or picks on a product page, beyond the product itself. Not to be confused with the options of
a configurable product (those are attributes, [products.md](products.md)) or of a bundle.

`Products.hasCustomOptions()` only checks whether a product has any; a product with custom options is not answered.

## Custom options

```mermaid
erDiagram
  catalog_product_entity ||--o{ catalog_product_option : "product_id = link"
  catalog_product_option ||--o{ catalog_product_option_title : "option_id"
  catalog_product_option ||--o{ catalog_product_option_price : "option_id"
  catalog_product_option ||--o{ catalog_product_option_type_value : "option_id"
  catalog_product_option_type_value ||--o{ catalog_product_option_type_title : "option_type_id"
  catalog_product_option_type_value ||--o{ catalog_product_option_type_price : "option_type_id"
  catalog_product_option { int option_id PK
    int product_id
    varchar type
    smallint is_require
    varchar sku
    int max_characters
    varchar file_extension
    int sort_order }
  catalog_product_option_type_value { int option_type_id PK
    int option_id
    varchar sku
    int sort_order }
```

`catalog_product_option.type`:

| Group | Types | Where its price and title are |
|---|---|---|
| text | `field`, `area` | `catalog_product_option_price`, `_title` |
| file | `file` | the same |
| date | `date`, `date_time`, `time` | the same |
| select | `drop_down`, `radio`, `checkbox`, `multiple` | The option has only a title. Each choice is a row of `catalog_product_option_type_value`, with its own `_type_title` and `_type_price` |

```sql
SELECT o.option_id, o.type, o.is_require, o.sku, o.sort_order, o.max_characters, o.file_extension,
       COALESCE(ts.title, td.title) AS title,
       COALESCE(ps.price, pd.price) AS price, COALESCE(ps.price_type, pd.price_type) AS price_type
FROM catalog_product_option o
LEFT JOIN catalog_product_option_title td ON td.option_id = o.option_id AND td.store_id = 0
LEFT JOIN catalog_product_option_title ts ON ts.option_id = o.option_id AND ts.store_id = :store_id
LEFT JOIN catalog_product_option_price pd ON pd.option_id = o.option_id AND pd.store_id = 0
LEFT JOIN catalog_product_option_price ps ON ps.option_id = o.option_id AND ps.store_id = :store_id
WHERE o.product_id IN (:links) ORDER BY o.sort_order, o.option_id

SELECT v.option_type_id, v.option_id, v.sku, v.sort_order,
       COALESCE(ts.title, td.title) AS title,
       COALESCE(ps.price, pd.price) AS price, COALESCE(ps.price_type, pd.price_type) AS price_type
FROM catalog_product_option_type_value v
LEFT JOIN catalog_product_option_type_title td ON td.option_type_id = v.option_type_id AND td.store_id = 0
LEFT JOIN catalog_product_option_type_title ts ON ts.option_type_id = v.option_type_id AND ts.store_id = :store_id
LEFT JOIN catalog_product_option_type_price pd ON pd.option_type_id = v.option_type_id AND pd.store_id = 0
LEFT JOIN catalog_product_option_type_price ps ON ps.option_type_id = v.option_type_id AND ps.store_id = :store_id
WHERE v.option_id IN (:option_ids) ORDER BY v.sort_order, v.option_type_id
```

Rules:

- `price_type` is `fixed` (added to the price) or `percent` (of the product's final price).
- A price for a store view exists only when prices are per website (`catalog/price/scope` = 1).
- `sku` of an option or choice is appended to the product's SKU in the cart and on the order (`24-MB01-gold`).
- `catalog_product_entity.has_options` = 1 when there is any; `required_options` = 1 when one is required. A product
  with a required option cannot be added to the cart from a list.
- `product_id` is a link: `row_id` on Adobe Commerce.

What the shopper chose is kept with the cart and the order, not here: `quote_item_option` (`code` = `option_<id>`,
and `info_buyRequest` with the whole request as JSON) and `sales_order_item.product_options` (JSON).

## Downloadable products

`type_id` = `downloadable`. The files to buy are links; samples are free.

```mermaid
erDiagram
  catalog_product_entity ||--o{ downloadable_link : "product_id"
  catalog_product_entity ||--o{ downloadable_sample : "product_id"
  downloadable_link ||--o{ downloadable_link_title : "link_id"
  downloadable_link ||--o{ downloadable_link_price : "link_id"
  sales_order_item ||--o| downloadable_link_purchased : "order_item_id"
  downloadable_link_purchased ||--o{ downloadable_link_purchased_item : "purchased_id"
  downloadable_link { int link_id PK
    int product_id
    int number_of_downloads
    smallint is_shareable
    varchar link_type
    varchar link_url
    varchar link_file }
  downloadable_link_purchased_item { int item_id PK
    int purchased_id
    varchar link_hash
    int number_of_downloads_bought
    int number_of_downloads_used
    varchar status }
```

- `downloadable_link.product_id` and `downloadable_sample.product_id` are links: `row_id` on Adobe Commerce.
- `link_type` is `file` (`link_file`, a path under `pub/media/downloadable/files/links`) or `url` (`link_url`).
- Titles are per store view (`downloadable_link_title`), prices per website (`downloadable_link_price`, `website_id` 0
  is the default). The attribute `links_purchased_separately` says whether a shopper picks links or gets all.
- `number_of_downloads` 0 means unlimited. `is_shareable`: 1 yes, 0 no, 2 use the shop's setting.
- After the order: one `downloadable_link_purchased` per order item, one `downloadable_link_purchased_item` per link.
  The download URL carries `link_hash`. `status`: `pending`, `pending_payment`, `payment_review`, `available`,
  `expired`. It becomes `available` when the order item reaches the status set in
  `catalog/downloadable/order_item_status` (invoiced, by default).
