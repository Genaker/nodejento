# B2B

A set of modules on top of Adobe Commerce. Each part is switched on per website in
`btob/website_configuration/*` (`company_active`, `sharedcatalog_active`, `negotiablequote_active`,
`quickorder_active`, `requisition_list_active`).

```mermaid
erDiagram
  company ||--o{ company_advanced_customer_entity : "company_id"
  customer_entity ||--|| company_advanced_customer_entity : "customer_id"
  company ||--o{ company_structure : "company_id"
  company ||--o{ company_roles : "company_id"
  company ||--o| company_credit : "company_id"
  company }o--|| customer_group : "customer_group_id"
  shared_catalog ||--|| customer_group : "customer_group_id"
  shared_catalog ||--o{ shared_catalog_product_item : "customer_group_id"
  company ||--o{ company_order_entity : "company_id"
  sales_order ||--o| company_order_entity : "order_id"
  quote ||--o| negotiable_quote : "quote_id"
  company { int entity_id PK
    smallint status
    varchar company_name
    int customer_group_id
    int super_user_id
    int sales_representative_id }
  company_advanced_customer_entity { int customer_id PK
    int company_id
    varchar job_title
    smallint status }
  shared_catalog { int entity_id PK
    varchar name
    int customer_group_id
    smallint type }
```

## Companies

- `company.status`: 0 pending, 1 approved, 2 rejected, 3 blocked. `super_user_id` is the customer who administers
  it; `sales_representative_id` an admin user.
- A customer belongs to at most one company: `company_advanced_customer_entity` (`status` 1 active, 0 inactive).
- `company_structure` is the tree of the company: nodes are customers (`entity_type` 0) and teams (1, rows of
  `company_team`), with `parent_id`, `path` and `level` like categories.
- Rights inside a company: `company_roles`, `company_user_roles`, `company_permissions` (`resource_id`, `permission`).
- **The company decides the customer group.** `company.customer_group_id` is put on every member
  (`customer_entity.group_id`). So prices and catalog for a company user follow from the ordinary group rules.

## Shared catalogs

A shared catalog is a customer group with a list of products and prices.

- `shared_catalog.type`: 1 the public catalog (guests and customers without a company; there is exactly one),
  0 a custom one.
- `shared_catalog_product_item` (`customer_group_id`, `sku`): which products the group sees. A product not listed
  does not exist for that group: not in lists, not in search, not by its URL.
- Its prices are tier prices for that group with `qty` = 1 in `catalog_product_entity_tier_price`, so
  `catalog_product_index_price` already has them.
- Categories: `sharedcatalog_category_permissions`, which feeds the catalog permissions of
  [adobe-commerce.md](adobe-commerce.md).

```sql
SELECT 1 FROM shared_catalog_product_item WHERE customer_group_id = :group_id AND sku = :sku
```

## Company credit ("payment on account")

`company_credit` (`credit_limit`, `balance`, `currency_code`, `exceed_limit`) and `company_credit_history` (every
purchase, refund and repayment). Available credit is `credit_limit + balance`; `balance` is negative when the company owes.

## Negotiable quotes

A negotiable quote is an ordinary `quote` row with `is_active` = 0, plus a row of `negotiable_quote` with the same
`quote_id`: `status` (`draft_by_customer`, `draft_by_admin`, `created`, `submitted_by_customer`, `processing_by_admin`,
`submitted_by_admin`, `processing_by_customer`, `ordered`, `expired`, `declined`, `closed`), `negotiated_price_type` (1 percent off, 2 amount off, 3 a proposed total),
`negotiated_price_value`, `expiration_period`, and `snapshot` (the cart as it was when submitted, as JSON).
Per item: `negotiable_quote_item` (`original_price` and so on). The talk: `negotiable_quote_comment`,
`negotiable_quote_history`.

Do not treat every inactive quote as an abandoned cart on a B2B shop.

Around a negotiable quote:

| Table | What |
|---|---|
| `negotiable_quote_comment`, `negotiable_quote_comment_attachment` | The talk between buyer and seller, with files (`file_name`, `file_path`) |
| `negotiable_quote_item_note` | A note on one line of the quote (`creator_type`: buyer or seller; `is_draft`) |
| `negotiable_quote_history` | Each change, as a snapshot |
| `negotiable_quote_grid` | The admin's list: a copy with the company's and the sales representative's names |
| `negotiable_quote_company_config` | `is_quote_enabled` per company |
| `negotiable_quote_purged_content` | What is kept of a quote after its company or customer was deleted |
| `negotiable_quote_template`, `negotiable_quote_template_grid`, `negotiable_quote_template_reference_document_link`, `negotiable_template_generated_quote` | Quote templates (2.4.7 and later): an agreed quote to order from again and again, with `min_orders`, `max_orders`, `expiration_date`, linked documents, and the quotes made from it |
| `company_quote_link` | The company of a quote |

## Purchase orders

When a company needs approval, checkout makes a `purchase_order` instead of an order: `quote_id`, `status`
(`pending`, `approval_required`, `approved`, `order_in_progress`, `order_placed`, `order_failed`, `rejected`,
`canceled`, `approved_pending_payment`), `snapshot`, and `order_id` once it became a real order. Approval rules:
`purchase_order_rule*`. Until then nothing is in `sales_order`, and no stock is reserved.

Around a purchase order:

| Table | What |
|---|---|
| `purchase_order_company_config` | `is_purchase_order_enabled` per company |
| `purchase_order_rule_applies_to`, `purchase_order_rule_approver` | For an approval rule: the roles it is for, and who must approve (`role_id`, or `requires_admin_approval`, `requires_manager_approval`) |
| `purchase_order_applied_rule`, `purchase_order_applied_rule_approver` | The rules that caught this purchase order, and each approver's answer (`status`, `customer_id`) |
| `purchase_order_approved_by` | Who approved it |
| `purchase_order_comment`, `purchase_order_log` | Comments, and the history (`activity_type`, `request_log`) |

## Payment and shipping methods of a company

`company_payment`: `applicable_payment_method` (0 the B2B settings, 1 all enabled methods, 2 the ones listed),
`available_payment_methods` (codes with commas), `use_config_settings`. `company_shipping` is the same with
`applicable_shipping_method` and `available_shipping_methods`. So which methods a
checkout offers can depend on the company, on top of the shop's settings.

`company_relation` (`company_id`, `parent_id`: a parent company and its children).

## Orders of a company

`company_order_entity` (`order_id`, `company_id`, `company_name`). The order itself is an ordinary order.

## Requisition lists

`requisition_list` (per customer, with a `name`) and `requisition_list_item` (`sku`, `qty`, `options` as JSON, by
`store_id`): lists to reorder from. Like a wish list, by SKU instead of product id.
