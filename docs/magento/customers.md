# Customers

Class: `magento/Customers.js`. This project needs one thing of a customer, the group; the rest is described for the
next reader.

```mermaid
erDiagram
  customer_entity }o--|| customer_group : "group_id"
  customer_entity }o--|| store_website : "website_id"
  customer_entity ||--o{ customer_address_entity : "parent_id"
  customer_entity ||--o{ customer_entity_varchar : "custom attributes"
  customer_entity ||--o| jwt_auth_revoked : "user_id"
  customer_entity ||--o{ quote : "customer_id"
  customer_entity ||--o{ sales_order : "customer_id"
  customer_entity { int entity_id PK
    smallint website_id
    varchar email
    smallint group_id
    smallint store_id
    smallint is_active
    varchar firstname
    varchar lastname
    varchar password_hash
    int default_billing
    int default_shipping }
  customer_group { int customer_group_id PK
    varchar customer_group_code
    int tax_class_id }
  customer_address_entity { int entity_id PK
    int parent_id
    varchar firstname
    varchar lastname
    text street
    varchar city
    varchar postcode
    varchar country_id
    int region_id
    varchar telephone }
```

## The customer

Unlike products, the usual fields are plain columns of `customer_entity` (name, email, date of birth, gender, tax
number). The attribute tables `customer_entity_{int,varchar,...}` hold only attributes added later; they have no
`store_id`. Addresses: the same, in `customer_address_entity` and `customer_address_entity_*`. `street` is one text
with a line break between the lines.

- **Email is unique per website**, or for the whole shop: the setting `customer/account_share/scope` (1: per website,
  the default; 0: global). With 1, the customer of one website is nobody on another.
- **`store_id`** is the store view the account was made in: the language of its emails, not where it may shop.
- `default_billing` and `default_shipping` are ids of `customer_address_entity`.
- `customer_grid_flat` is an index for the admin's grid. Do not read it for the storefront: it can be behind.

## The group

`customer_entity.group_id`. It decides the price ([prices.md](prices.md)), the tax class, and which catalog and cart
rules apply. Group 0, "NOT LOGGED IN", is every guest; 1 is "General", the default for a new account.

```sql
SELECT c.group_id, c.website_id, c.is_active, r.revoke_before,
       (SELECT 1 FROM customer_group_excluded_website x
        WHERE x.customer_group_id = c.group_id AND x.website_id = :website_id LIMIT 1) AS excluded
FROM customer_entity c
LEFT JOIN jwt_auth_revoked r ON r.user_id = c.entity_id AND r.user_type_id = 3
WHERE c.entity_id = :id
```

`customer_group_excluded_website` (newer versions only: check that the table exists): a group can be shut out of a website.

## Who is asking: tokens

GraphQL and REST get `Authorization: Bearer <token>`.

| Kind | Where | How to check |
|---|---|---|
| JWT (the default since 2.4.4) | Not stored. Signed with Magento's encryption key (`crypt/key` in `app/etc/env.php`) | The signature, with the key. The claims: `uid` the customer's id, `utypid` 3 for a customer (2 is an admin), `iat`, `exp` |
| Opaque token (before, and still for integrations) | `oauth_token`: `token`, `customer_id`, `revoked`, `created_at` | Look it up; its lifetime is the setting `oauth/access_token_lifetime/customer` (hours) |

A valid signature is not enough. On every request Magento also checks:

- `jwt_auth_revoked.revoke_before`: tokens issued (`iat`) at or before this time are dead. Written when the customer
  signs out everywhere or changes the password.
- the customer still exists and `is_active` = 1;
- with accounts per website, the customer's website is the website of the request.

`Customers.js` does not hold Magento's key. It shows a new token to Magento once and remembers the answer until the
token expires; the three checks above it does itself, for every request.

Passwords: `password_hash` is `hash:salt:version` (Argon2id in current versions, SHA-256 in old ones). There is no
reason for a reader to touch it.

## Editions

- Adobe Commerce: customer segments (`magento_customersegment_customer`: which customer is in which segment, per
  website), store credit, reward points, and attributes a merchant adds (`customer_eav_attribute`,
  `magento_customercustomattributes_*`).
- B2B: `company_advanced_customer_entity` (`customer_id`, `company_id`, `job_title`, `status`) ties a customer to a
  company; the company's shared catalog decides the customer's group.
