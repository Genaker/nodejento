# Money that is not a payment: gift cards, store credit, reward points, company credit

Four ways to pay less with something the shop itself gave out. All of Adobe Commerce; company credit of B2B.
Open Source has none of them.

What they share:

- each has a **balance** table and a **history** table with every change;
- each is a **total** of the cart, taken off the grand total after discounts, tax and shipping, not a payment method
  and not a cart price rule (company credit is the exception: it is a payment method);
- each adds columns to `quote`, `quote_address`, `sales_order`, `sales_invoice` and `sales_creditmemo`, in the order
  and the base currency;
- an order can be paid in full this way. Then `grand_total` is 0, the payment method is `free`, and the order is
  still a real sale: reports that add up `grand_total` miss it.

| | Balance | History | Columns on the order |
|---|---|---|---|
| Gift card | `magento_giftcardaccount.balance` | `magento_giftcardaccount_history` | `gift_cards`, `gift_cards_amount`, `gift_cards_invoiced`, `gift_cards_refunded` |
| Store credit | `magento_customerbalance.amount` | `magento_customerbalance_history` | `customer_balance_amount`, `customer_balance_invoiced`, `customer_balance_refunded`, `customer_bal_total_refunded` |
| Reward points | `magento_reward.points_balance` | `magento_reward_history` | `reward_points_balance`, `reward_currency_amount`, `rwrd_currency_amount_invoiced`, `rwrd_crrncy_amnt_refunded` |
| Company credit | `company_credit.balance` | `company_credit_history` | none: the payment method `companycredit` |

Each column has a `base_` twin (some shortened: `base_customer_bal_amount_used`, `bs_customer_bal_total_refunded`,
`base_rwrd_crrncy_amt_invoiced`).

## Gift cards

```mermaid
erDiagram
  sales_order_item ||--o{ magento_giftcardaccount : "makes, by code in its options"
  magento_giftcardaccount ||--o{ magento_giftcardaccount_history : "giftcardaccount_id"
  magento_giftcardaccount_pool ||--o| magento_giftcardaccount : "code"
  store_website ||--o{ magento_giftcardaccount : "website_id"
  magento_giftcardaccount { int giftcardaccount_id PK
    varchar code
    smallint status
    smallint state
    date date_created
    date date_expires
    smallint website_id
    decimal balance
    smallint is_redeemable }
  magento_giftcardaccount_history { int history_id PK
    int giftcardaccount_id
    smallint action
    decimal balance_amount
    decimal balance_delta
    varchar additional_info }
```

Two different things have this name: the **product** a shopper buys ([product-types.md](product-types.md)) and the
**account** with a code and a balance that results from it. An admin can also make accounts by hand, without any
product or order.

### From a purchase to a code

1. The gift card product is ordered. Nothing exists yet but the order item and its options.
2. When the order item is invoiced (or ordered: the setting `giftcard/general/order_item_status`), Magento makes one
   account per card bought: takes a free code from `magento_giftcardaccount_pool` (`status` 0 free, 1 used), writes
   `magento_giftcardaccount` with the amount as `balance`, and adds the codes to the order item's options
   (`giftcard_created_codes`).
3. A virtual or combined card is emailed to the recipient.

The pool is filled ahead of time by an hourly cron job and a button in the admin: `pool_size` codes of the format in
`giftcard/giftcardaccount_general/*`, refilled when fewer than `pool_threshold` are free. With an empty pool a card
is sold and no code can be made.

### The account

| Column | Values |
|---|---|
| `status` | 1 enabled, 0 disabled |
| `state` | 0 available, 1 used (part of it is spent), 2 redeemed (moved to store credit), 3 expired |
| `website_id` | A card works in one website |
| `date_expires` | NULL: never. A nightly cron job sets `state` to 3 |
| `is_redeemable` | 1: the owner may move the balance to their store credit |

`balance` is in the base currency of the website. A card is not tied to a customer: whoever has the code has the money.

```sql
SELECT giftcardaccount_id, balance, date_expires FROM magento_giftcardaccount
WHERE code = :code AND website_id = :website_id AND status = 1 AND state IN (0, 1)
  AND balance > 0 AND (date_expires IS NULL OR date_expires >= :today)
```

`magento_giftcardaccount_history.action`: 0 created, 1 used, 2 sent, 3 redeemed, 4 expired, 5 updated.

### Spending one

The cards applied to a cart are in `quote.gift_cards`, as serialized JSON: a list of
`{"i": account id, "c": code, "a": amount used, "ba": amount used in the base currency, "authorized": balance}`.
Several cards can be applied; they are used up in order. `gift_cards_amount` is the sum.

The balance goes down when the order is placed, not when the code is typed in: two carts can hold the same card, and
the second order fails. The order keeps its own copy of `gift_cards`. Cancelling the order gives the amount back
to the card. A credit memo does not: the part of an order paid by gift card is refunded to the customer's store
credit (`customer_bal_total_refunded`), so for a guest it cannot be refunded this way.

## Store credit

```mermaid
erDiagram
  customer_entity ||--o{ magento_customerbalance : "customer_id"
  magento_customerbalance ||--o{ magento_customerbalance_history : "balance_id"
  magento_customerbalance { int balance_id PK
    int customer_id
    smallint website_id
    decimal amount
    varchar base_currency_code }
  magento_customerbalance_history { int history_id PK
    int balance_id
    smallint action
    decimal balance_amount
    decimal balance_delta
    varchar additional_info }
```

Money the shop owes a customer, to spend in the shop. One row per customer and website. A guest has none.

```sql
SELECT amount, base_currency_code FROM magento_customerbalance
WHERE customer_id = :customer_id AND website_id = :website_id
```

`magento_customerbalance_history.action`: 1 updated (by an admin), 2 created, 3 used (an order), 4 refunded (a credit
memo), 5 reverted (an order was cancelled). `balance_amount` is the balance after the change.

Where it comes from: a refund "to store credit" on a credit memo (`sales_creditmemo.customer_bal_total_refunded`),
a gift card that was redeemed, or an admin. In the cart: `quote.use_customer_balance` = 1 and
`customer_balance_amount_used`. Settings: `customer/magento_customerbalance/*`.

## Reward points

```mermaid
erDiagram
  customer_entity ||--o{ magento_reward : "customer_id"
  magento_reward ||--o{ magento_reward_history : "reward_id"
  store_website ||--o{ magento_reward_rate : "website_id"
  customer_group ||--o{ magento_reward_rate : "customer_group_id"
  magento_reward { int reward_id PK
    int customer_id
    smallint website_id
    int points_balance }
  magento_reward_history { int history_id PK
    int reward_id
    smallint action
    int points_balance
    int points_delta
    int points_used
    datetime expired_at_static
    smallint is_expired }
  magento_reward_rate { int rate_id PK
    smallint website_id
    int customer_group_id
    smallint direction
    int points
    decimal currency_amount }
```

Points are earned and then turned into money at a rate.

- `magento_reward_rate.direction`: 1 points to money (100 points are 1.00), 2 money to points (1.00 spent earns 1
  point). Per website (0: all) and customer group (0: all); the most specific row wins.
- `magento_reward_history.action`, how points were earned or lost: 0 an admin, 1 an order paid with points,
  2 registering, 3 subscribing to the newsletter, 4 an invited friend registered, 5 an invited friend ordered,
  6 a review, 8 points for an order's total, 9 a refund, 10 a cart price rule (`magento_reward_salesrule.points_delta`),
  11 a cancelled order, 12 a voided refund.
- Points can expire: each earning row has its own date (`expired_at_static`), `points_used` says how much of that row
  is spent, and cron marks `is_expired`. So the balance is not simply a number that goes up and down: it is spent
  oldest first.
- In the cart: `quote.use_reward_points` = 1, `reward_points_balance` (points to spend), `reward_currency_amount`
  (what they are worth).
- Settings: `magento_reward/general/*` (on or off, the least balance that can be spent, the most per order),
  `magento_reward/points/*` (how many points each action earns).

## Company credit (B2B)

`company_credit`: `credit_limit`, `balance` (negative when the company owes), `currency_code`, `exceed_limit`
(may an order go over the limit). What can be spent: `credit_limit + balance`.

`company_credit_history.type`: 1 allocated (a limit was set), 2 updated, 3 purchased, 4 reimbursed (the company
paid), 5 refunded, 6 reverted. Each row keeps the `balance`, `credit_limit` and `available_credit` after it.

Unlike the three above, this is a payment method ("Payment on Account", `sales_order_payment.method` =
`companycredit`): the order's `grand_total` stays what it is, and the debt is in `company_credit`.

## The order of the totals

After the subtotal, discounts (cart price rules), shipping and tax: gift cards, then store credit, then reward
points (the order is set in each module's `etc/sales.xml`, and an extension can change it). Each takes at most what
is left.

When reading an order, what the customer paid with real money is `grand_total`. What the goods were worth to the
shop is `grand_total + gift_cards_amount + customer_balance_amount + reward_currency_amount`.

## Refunds

A credit memo says how much goes back each way: `gift_cards_amount`, `customer_balance_amount`,
`reward_points_balance_refund` (points given back) and `customer_bal_total_refunded` (refunded to store credit
instead of to the payment method). The order adds them up in its `*_refunded` columns.
