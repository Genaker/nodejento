# The admin side: users, rights, content, design

What a reader of the storefront rarely needs, and should know exists.

## Admin users and rights

```mermaid
erDiagram
  admin_user ||--o{ authorization_role : "user_id"
  authorization_role ||--o{ authorization_role : "parent_id"
  authorization_role ||--o{ authorization_rule : "role_id"
  admin_user { int user_id PK
    varchar username
    varchar email
    varchar password
    smallint is_active
    int failures_num
    timestamp lock_expires }
  authorization_role { int role_id PK
    int parent_id
    varchar role_type
    int user_id
    varchar user_type
    varchar role_name }
  authorization_rule { int rule_id PK
    int role_id
    varchar resource_id
    varchar permission }
```

- `authorization_role.role_type`: `G` a role ("group"), `U` a user's membership in it (`parent_id` is the role).
  `user_type`: 2 an admin, 1 an integration.
- `authorization_rule`: `resource_id` such as `Magento_Sales::sales` or `Magento_Backend::all`; `permission` `allow` or `deny`.
- `admin_user_session`, `admin_passwords` (old hashes), `tfa_user_config` (two-factor), `admin_adobe_ims_webapi`
  (sign-in with Adobe): security of the admin.
- Integrations: `integration`, `oauth_consumer`, `oauth_token` (their tokens are rows here, unlike customers' JWT).

Adobe Commerce adds an action log (`magento_logging_event`) and can limit an admin role to websites or stores.

## Attribute sets

```mermaid
erDiagram
  eav_entity_type ||--o{ eav_attribute_set : "entity_type_id"
  eav_attribute_set ||--o{ eav_attribute_group : "attribute_set_id"
  eav_attribute_group ||--o{ eav_entity_attribute : "attribute_group_id"
  eav_attribute ||--o{ eav_entity_attribute : "attribute_id"
  catalog_product_entity }o--|| eav_attribute_set : "attribute_set_id"
```

A product has one attribute set ("Bag", "Top"): the attributes it can have. `eav_entity_attribute` says which
attribute is in which set and group (a tab of the admin's form), in which order.

```sql
SELECT a.attribute_code, g.attribute_group_name, ea.sort_order
FROM eav_entity_attribute ea
JOIN eav_attribute a ON a.attribute_id = ea.attribute_id
JOIN eav_attribute_group g ON g.attribute_group_id = ea.attribute_group_id
WHERE ea.attribute_set_id = :set_id ORDER BY g.sort_order, ea.sort_order
```

A value can stay in the tables after its attribute left the set; Magento ignores it.
Which attributes a product page shows ("More information"): `catalog_eav_attribute.is_visible_on_front`.
For customers and addresses, which form shows an attribute: `customer_form_attribute`; per website:
`customer_eav_attribute_website`.

## Content

| Table | What it is |
|---|---|
| `cms_page`, `cms_block` | Pages and blocks ([urls.md](urls.md)) |
| `widget_instance`, `widget_instance_page`, `layout_update`, `layout_link` | A block or a list of products placed on pages by the admin, as layout XML per theme and store |
| `variable`, `variable_value` | Custom variables used inside content (`{{customVar code=...}}`), per store view |
| `email_template` | Email templates changed in the admin. The ones not changed are files of the modules |
| `translation` | "Inline" translations made in the admin: `string`, `translate`, `locale`, `store_id`. Most translations are CSV files of the modules and language packs, not here |
| `media_gallery_asset*` | The admin's media library: images with titles and keywords |
| `sitemap` | Which XML sitemaps are made, where |

## Design

`theme` (the installed themes, a tree by `parent_id`), `design_change` (a theme for a store during dates), and the
settings `design/theme/theme_id`, `design/header/*`, `design/footer/*`, which the admin edits as "design
configuration". A headless storefront ignores the theme, but image sizes and the image cache path come from it
([products.md](products.md)).

## Import, export, and acting for a customer

`import_history` (what was imported, by whom, with the file), `importexport_importdata` (the rows of a running import).
`login_as_customer` (an admin signs in as a customer: a secret, the customer, the admin, when) and
`login_as_customer_assistance_allowed` (customers who allowed it).
`eav_form_type`, `_type_entity`, `_fieldset`, `_fieldset_label`, `_element`: form definitions left from Magento 1 (a few
rows are installed). Which attribute is on which customer form is in `customer_form_attribute`, not here.

## Search terms

`search_query`: what shoppers searched (`query_text`, `num_results`, `popularity`, `redirect`: a URL to go to instead
of results), per store view. `search_synonyms`: groups of words that mean the same.

## Reports

`report_event`, `report_viewed_product_*`, `sales_*_aggregated*`, `sales_bestsellers_aggregated_*`,
`tax_order_aggregated_*`, `salesrule_coupon_aggregated*`: totals for the admin's reports, refreshed by hand or by
cron. Never a source of truth.
