# Products

Classes: `magento/Products.js`, `ConfigurableProducts.js`, `BundleProducts.js`, `GroupedProducts.js`, `GiftCards.js`,
`MediaGallery.js`, `LinkedProducts.js`, `TargetRules.js`, `Reviews.js`.

```mermaid
erDiagram
  catalog_product_entity ||--o{ catalog_product_entity_varchar : "attributes (see eav.md)"
  catalog_product_entity ||--o{ catalog_product_website : "product_id"
  catalog_product_entity ||--o{ catalog_category_product : "product_id"
  catalog_product_entity ||--o{ catalog_product_super_link : "parent_id = link"
  catalog_product_entity ||--o{ catalog_product_super_attribute : "product_id = link"
  catalog_product_entity ||--o{ catalog_product_bundle_option : "parent_id = link"
  catalog_product_bundle_option ||--o{ catalog_product_bundle_selection : "option_id"
  catalog_product_entity ||--o{ catalog_product_link : "product_id = link"
  catalog_product_entity ||--o{ catalog_product_entity_media_gallery_value_to_entity : "link"
  catalog_product_entity_media_gallery ||--o{ catalog_product_entity_media_gallery_value_to_entity : "value_id"
  catalog_product_entity ||--o{ catalog_product_index_price : "entity_id"
  catalog_product_entity ||--o| cataloginventory_stock_status : "product_id"
  catalog_product_entity { int entity_id
    int row_id "Adobe Commerce only"
    varchar sku
    varchar type_id
    smallint attribute_set_id
    smallint has_options }
```

"link" is `entity_id` on Open Source and `row_id` on Adobe Commerce ([editions.md](editions.md)).

## The row

```sql
SELECT entity_id, <link> AS link_id, sku, type_id FROM catalog_product_entity
WHERE sku IN (:skus)<now>
```

`type_id`: `simple`, `virtual`, `downloadable`, `configurable`, `bundle`, `grouped`, and `giftcard` on Adobe Commerce.
What each type changes in price, stock, cart and order: [product-types.md](product-types.md).
Everything else about a product is an attribute ([eav.md](eav.md)), an index ([prices.md](prices.md),
[inventory.md](inventory.md)) or one of the tables below.

## Is a product shown?

All of these must hold. Magento checks them in different places, so they are easy to miss.

| Rule | Where |
|---|---|
| Enabled | attribute `status` = 1 (2 is disabled), for the store view |
| Visible | attribute `visibility`: 1 not visible, 2 catalog, 3 search, 4 both. A list of a category wants 2 or 4, a search 3 or 4, a product page any but 1 |
| Sold in this website | a row in `catalog_product_website` |
| Has a price | a row in `catalog_product_index_price` for the website and the customer group |
| In stock, or sold out products are shown | `cataloginventory_stock_status` and the setting `cataloginventory/options/show_out_of_stock` |
| In a category of this store | `catalog_category_product_index_store<N>` ([categories.md](categories.md)) |

```sql
SELECT product_id FROM catalog_product_website WHERE product_id IN (:ids) AND website_id = :website_id
```

A variant of a configurable product usually has `visibility` = 1: it is found through its parent only.

## Configurable products

The parent has no stock and no price of its own. Its variants are simple products.

```sql
-- the variants
SELECT parent_id, product_id FROM catalog_product_super_link
WHERE parent_id IN (:links) ORDER BY link_id

-- the attributes a shopper chooses (color, size), with the label for the store view
SELECT s.product_id, s.attribute_id, s.position, a.attribute_code, a.frontend_input,
       COALESCE(ls.value, ld.value, al.value, a.frontend_label) AS label
FROM catalog_product_super_attribute s
JOIN eav_attribute a ON a.attribute_id = s.attribute_id
LEFT JOIN catalog_product_super_attribute_label ls
       ON ls.product_super_attribute_id = s.product_super_attribute_id AND ls.store_id = :store_id
LEFT JOIN catalog_product_super_attribute_label ld
       ON ld.product_super_attribute_id = s.product_super_attribute_id AND ld.store_id = 0
LEFT JOIN eav_attribute_label al ON al.attribute_id = s.attribute_id AND al.store_id = :store_id
WHERE s.product_id IN (:links) ORDER BY s.attribute_id
```

`parent_id` and `s.product_id` hold the parent's link; `catalog_product_super_link.product_id` is the `entity_id` of a variant.
The value a variant has for each attribute is an ordinary attribute of the variant (an `option_id` in
`catalog_product_entity_int`). A variant counts only when it is enabled, in the website and (unless sold out products
are shown) in stock. The options to show are the values the remaining variants have.

The price of the parent in the index is the range of its variants: `min_price` is the cheapest one that can be bought.

`catalog_product_relation` (`parent_id`, `child_id`) has the same pairs for all composite types; Magento's indexers use it.

## Bundle products

```sql
SELECT o.option_id, o.parent_id, o.required, o.position, o.type, COALESCE(s.title, d.title) AS title
FROM catalog_product_bundle_option o
LEFT JOIN catalog_product_bundle_option_value d
       ON d.option_id = o.option_id AND d.parent_product_id = o.parent_id AND d.store_id = 0
LEFT JOIN catalog_product_bundle_option_value s
       ON s.option_id = o.option_id AND s.parent_product_id = o.parent_id AND s.store_id = :store_id
WHERE o.parent_id IN (:links) ORDER BY o.position, o.option_id

SELECT s.selection_id, s.option_id, s.parent_product_id, s.product_id, s.position, s.is_default,
       s.selection_price_type, s.selection_price_value, s.selection_qty, s.selection_can_change_qty,
       w.selection_id AS website_price
FROM catalog_product_bundle_selection s
LEFT JOIN catalog_product_bundle_selection_price w
       ON w.selection_id = s.selection_id AND w.parent_product_id = s.parent_product_id AND w.website_id = :website_id
WHERE s.parent_product_id IN (:links) ORDER BY s.selection_id
```

`parent_id` and `parent_product_id` hold the bundle's link; `product_id` is the `entity_id` of a part. When prices are per
website (`catalog/price/scope` = 1), a row of `catalog_product_bundle_selection_price` replaces the price of a part for
that website.

Attributes of the bundle decide how it is priced: `price_type` (0 dynamic: the sum of the parts; 1 fixed: its own price
plus what each part adds, a sum or a percent by `selection_price_type`), `sku_type`, `weight_type`, `price_view`,
`shipment_type`.

## Grouped products

The parts are rows of `catalog_product_link` with `link_type_id` = 3. A grouped product costs what its cheapest part costs.

## Related, up-sell, cross-sell

```sql
SELECT l.product_id, l.link_type_id AS type, l.linked_product_id AS linked_id, p.value AS position
FROM catalog_product_link l
LEFT JOIN catalog_product_link_attribute a
       ON a.link_type_id = l.link_type_id AND a.product_link_attribute_code = 'position'
LEFT JOIN catalog_product_link_attribute_int p
       ON p.link_id = l.link_id AND p.product_link_attribute_id = a.product_link_attribute_id
WHERE l.product_id IN (:links) AND l.link_type_id IN (:types) ORDER BY p.value, l.link_id
```

`link_type_id`: 1 related, 3 grouped (super), 4 up-sell, 5 cross-sell. `product_id` is a link, `linked_product_id` an `entity_id`.

On Adobe Commerce, Related Product Rules add more (`magento_targetrule`, `magento_targetrule_product`): `TargetRules.js`.
A rule can be for a customer segment (`magento_targetrule_customersegment`); then the list depends on the customer.

## Images

```sql
SELECT l.<link> AS link_id, g.value_id, g.value, g.media_type,
       COALESCE(s.label, d.label) AS label, COALESCE(s.position, d.position) AS position,
       COALESCE(s.disabled, d.disabled) AS hidden
FROM catalog_product_entity_media_gallery_value_to_entity l
JOIN catalog_product_entity_media_gallery g ON g.value_id = l.value_id
LEFT JOIN catalog_product_entity_media_gallery_value s
       ON s.value_id = g.value_id AND s.<link> = l.<link> AND s.store_id = :store_id
LEFT JOIN catalog_product_entity_media_gallery_value d
       ON d.value_id = g.value_id AND d.<link> = l.<link> AND d.store_id = 0
WHERE l.<link> IN (:links) AND g.disabled = 0 ORDER BY position, g.value_id
```

`g.value` is a path under `pub/media/catalog/product`, such as `/m/b/mb01-blue-0.jpg`. Which image is the main one is an
attribute: `image`, `small_image`, `thumbnail` (the same path, or `no_selection`).

The storefront does not link to the file itself but to a resized copy:
`<media URL>catalog/product/cache/<md5 of the image's parameters>/m/b/mb01-blue-0.jpg`. The parameters (size, quality,
background, watermark) come from the theme's `view.xml` and from settings; `MediaGallery.cacheUrl()` builds the one
GraphQL uses.

## Videos

A gallery entry with `media_type` = `external-video` has a row in `catalog_product_entity_media_gallery_value_video`
(`provider`, `url`, `title`, `description`, per store view); its `value` is the preview image.

## Custom options and downloads

In full: [product-options.md](product-options.md). In short:

`catalog_product_option` (`product_id` is a link), with titles and prices in `catalog_product_option_title`,
`catalog_product_option_price`, and the choices in `catalog_product_option_type_value*`.
`catalog_product_entity.has_options` and `required_options` say whether a product has any.

## Reviews

In full: [reviews.md](reviews.md). In short:

```sql
SELECT entity_pk_value, rating_summary, reviews_count FROM review_entity_summary
WHERE entity_type = 1 AND store_id = :store_id AND entity_pk_value IN (:ids)

SELECT r.review_id, d.title, d.detail, d.nickname, r.created_at
FROM review r JOIN review_detail d ON d.review_id = r.review_id
JOIN review_store s ON s.review_id = r.review_id AND s.store_id = :store_id
WHERE r.entity_id = 1 AND r.entity_pk_value = :product_id AND r.status_id = 1
ORDER BY r.created_at DESC, r.review_id
```

`status_id` 1 is approved. `rating_summary` is 0 to 100: 80 is four stars.
