# Reviews and ratings

Class: `magento/Reviews.js` (the summary of a product and the first page of its reviews).

```mermaid
erDiagram
  review ||--|| review_detail : "review_id"
  review ||--o{ review_store : "review_id"
  review }o--|| review_status : "status_id"
  review }o--|| review_entity : "entity_id"
  review ||--o{ rating_option_vote : "review_id"
  rating ||--o{ rating_option : "rating_id"
  rating ||--o{ rating_store : "rating_id"
  rating ||--o{ rating_title : "rating_id"
  rating_option ||--o{ rating_option_vote : "option_id"
  catalog_product_entity ||--o{ review : "entity_pk_value"
  catalog_product_entity ||--o{ review_entity_summary : "entity_pk_value"
  review { bigint review_id PK
    timestamp created_at
    smallint entity_id "what kind of thing"
    int entity_pk_value "its id"
    smallint status_id }
  review_detail { bigint review_id
    smallint store_id "where it was written"
    varchar title
    text detail
    varchar nickname
    int customer_id "NULL for a guest" }
  rating_option_vote { bigint vote_id PK
    int option_id
    bigint review_id
    smallint rating_id
    int entity_pk_value
    smallint percent
    smallint value }
  review_entity_summary { bigint entity_pk_value
    smallint entity_type
    smallint store_id
    smallint reviews_count
    smallint rating_summary }
```

## The pieces

| Table | What it is |
|---|---|
| `review_entity` | What can be reviewed: 1 `product`, 2 `customer`, 3 `category`. In practice only products. `review.entity_id` is this id, **not** a product id |
| `review` | One review. `entity_pk_value` is the product's `entity_id` |
| `review_status` | 1 Approved, 2 Pending, 3 Not Approved. A new review is Pending |
| `review_detail` | The text. `store_id`: the store view it was written in. `customer_id` is NULL for a guest |
| `review_store` | The store views a review is shown in. Always also a row for store 0 |
| `rating` | A question: "Quality", "Price", "Value". `entity_id` here points at `rating_entity` (1 `product`) |
| `rating_store`, `rating_title` | Which store views ask this question, and its name there |
| `rating_option` | The five answers of a rating: `value` 1 to 5 |
| `rating_option_vote` | One answer of one review: `value` 1 to 5 and `percent` 20 to 100 |
| `review_entity_summary` | The index: per product and store view, how many approved reviews and the average in percent |
| `rating_option_vote_aggregated` | The same per rating |

A review without any vote is possible (ratings are optional), and a shop can have no ratings at all.

## Read

```sql
-- the stars of products in a list
SELECT entity_pk_value, rating_summary, reviews_count FROM review_entity_summary
WHERE entity_type = 1 AND store_id = :store_id AND entity_pk_value IN (:product_ids)

-- the reviews of a product, the newest first
SELECT r.review_id, d.title, d.detail, d.nickname, r.created_at
FROM review r
JOIN review_detail d ON d.review_id = r.review_id
JOIN review_store s ON s.review_id = r.review_id AND s.store_id = :store_id
WHERE r.entity_id = 1 AND r.entity_pk_value = :product_id AND r.status_id = 1
ORDER BY r.created_at DESC, r.review_id

-- the average of each of these reviews, over the ratings of the store view
SELECT v.review_id, SUM(v.percent) AS total, COUNT(*) AS votes FROM rating_option_vote v
JOIN rating_store s ON s.rating_id = v.rating_id AND s.store_id = :store_id
WHERE v.review_id IN (:review_ids) GROUP BY v.review_id

-- each answer of a review, with the question's name
SELECT v.review_id, v.rating_id, COALESCE(ts.value, td.value, g.rating_code) AS name, v.value, v.percent
FROM rating_option_vote v JOIN rating g ON g.rating_id = v.rating_id
LEFT JOIN rating_title ts ON ts.rating_id = g.rating_id AND ts.store_id = :store_id
LEFT JOIN rating_title td ON td.rating_id = g.rating_id AND td.store_id = 0
WHERE v.review_id IN (:review_ids) ORDER BY g.position, g.rating_id
```

## How the summary is worked out

Magento does this when a review is saved or its status changes (`Review::aggregate`):

- `reviews_count`: the approved reviews of the product that have a row in `review_store` for the store view;
- `rating_summary`: the sum of `percent` of all votes of those reviews, for ratings the store view asks, divided by
  the number of votes, rounded. 80 is four stars. 0 when nobody voted.

So the summary is an average of votes, not of reviews: a review with three ratings weighs three times.
It is not rebuilt by an indexer. Rows changed in SQL leave it wrong until some review of the product is saved again.

## Settings

`catalog/review/active` (reviews on or off), `catalog/review/allow_guest` (may a guest write one).

## Editions

The same in both. Reviews point at a product's `entity_id`, never `row_id`.
