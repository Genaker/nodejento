# Indexers, cron, queues

Why the tables the storefront reads can be behind the tables the admin writes, and how to see it.

## Indexers

An indexer turns source tables into the tables the storefront reads.

| Indexer | Reads | Writes |
|---|---|---|
| `catalog_product_price` | price attributes, tier prices, rule prices | `catalog_product_index_price` |
| `cataloginventory_stock` | `cataloginventory_stock_item` | `cataloginventory_stock_status` |
| `inventory` (MSI) | `inventory_source_item` | `inventory_stock_<id>` |
| `catalog_category_product`, `catalog_product_category` | `catalog_category_product`, the tree | `catalog_category_product_index_store<N>` |
| `catalog_product_attribute` | dropdown attributes | `catalog_product_index_eav` (which option a product has, for filters) |
| `catalogrule_rule`, `catalogrule_product` | `catalogrule` | `catalogrule_product`, `catalogrule_product_price` |
| `catalogsearch_fulltext` | all of the above | the search engine |
| `customer_grid`, `design_config_grid` | | grids of the admin |
| `catalog_product_flat`, `catalog_category_flat` | attributes | flat tables, off by default |

Order grids (`sales_order_grid`) are not indexers; they have their own cron.

```sql
SELECT indexer_id, status, updated FROM indexer_state
-- status: valid, invalid (must be rebuilt in full), working

SELECT view_id, mode, status, updated, version_id FROM mview_state
-- mode: enabled ("Update by Schedule"), disabled ("Update on Save")
```

### Update by Schedule

The usual mode in production. Database triggers on the source tables write the ids of changed rows into a changelog
table per indexer, `<view_id>_cl` (`version_id`, `entity_id`): `catalog_product_price_cl`,
`cataloginventory_stock_cl`, `catalogsearch_fulltext_cl`. Cron (`indexer_update_all_views`, every minute) reads the
rows after `mview_state.version_id`, reindexes those ids, and moves `version_id` on.

How far behind an indexer is:

```sql
SELECT (SELECT MAX(version_id) FROM catalog_product_price_cl) -
       (SELECT version_id FROM mview_state WHERE view_id = 'catalog_product_price') AS waiting
```

Consequences for a reader:

- A change in the admin shows on the storefront a minute or more later, or never if cron is down.
- Writing to a source table with SQL fires the triggers too, so the index follows. Writing to an index table is
  overwritten by the next run.
- With "Update on Save" there are no triggers: a change made in SQL is never indexed.

### Tables next to an index

`*_idx` and `*_tmp` are work tables of a run. `*_replica` is the copy a full reindex fills and then swaps with the real
table, so that the storefront never reads a half-built index. Read none of them.

## Cron

```sql
SELECT job_code, status, scheduled_at, executed_at, finished_at, messages FROM cron_schedule
WHERE job_code = :job ORDER BY scheduled_at DESC LIMIT 20
-- status: pending, running, success, missed, error
```

Rows are made ahead of time and cleaned after a while, so the table is a window, not a history.
No `success` rows in the last minutes means cron is not running, and with it: indexers by schedule, rule prices,
emails, order grids, sitemaps, currency rates, the staging version of Adobe Commerce.

## Message queues

With the database as the queue (no RabbitMQ): `queue` (names), `queue_message` (`topic_name`, `body`),
`queue_message_status` (`status`: 2 new, 3 in progress, 4 complete, 5 retry, 6 error, 7 to be deleted).
Bulk actions of the admin and the asynchronous API: `magento_bulk`, `magento_operation`.
Consumers are started by cron (`consumers_runner`).

## Caches

Not in the database, as a rule: Redis or files. Worth knowing: the config cache means a row changed in
`core_config_data` with SQL is not seen by Magento until the cache is cleaned. A reader that goes to the table sees
the new value first.
