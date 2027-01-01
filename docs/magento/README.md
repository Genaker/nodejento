# Magento's data, by topic

How Magento 2 keeps its main data in the database, and which SQL gives the same answers Magento gives.
Written for whoever builds the next thing that reads a Magento database: another library, another language, or a tool.

It is not a copy of the schema. The tables and columns can be read from the database itself (`information_schema`) and from
`etc/db_schema.xml` of each Magento module. What is here is what the schema does not say: which rows count, in which order
values win, and where Open Source and Adobe Commerce differ.

| File | Topic |
|---|---|
| [overview.md](overview.md) | The whole database in one picture: the main tables and how they point at each other |
| [editions.md](editions.md) | Open Source (CE), Adobe Commerce (EE) and B2B: what is different in the database |
| [stores-and-config.md](stores-and-config.md) | Websites, stores, store views, and the settings of the admin |
| [eav.md](eav.md) | Attributes (EAV): where a value is, and which one wins for a store view |
| [products.md](products.md) | Products, images and links |
| [product-types.md](product-types.md) | Simple, virtual, downloadable, configurable, bundle, grouped, gift card: what each changes in price, stock, cart and order |
| [prices.md](prices.md) | The price index, tier prices, catalog price rules, currencies |
| [inventory.md](inventory.md) | Stock: the old tables and Multi Source Inventory |
| [categories.md](categories.md) | Categories, the tree, and which products are in a category |
| [urls.md](urls.md) | URL rewrites: from a path to a product, category or CMS page |
| [search-and-filters.md](search-and-filters.md) | The search engine, layered navigation, sorting |
| [customers.md](customers.md) | Customers, groups, addresses, tokens |
| [orders.md](orders.md) | Carts (quotes), orders, invoices, shipments, credit memos |
| [reviews.md](reviews.md) | Reviews, ratings, and how the stars are worked out |
| [product-options.md](product-options.md) | Custom options of a product, downloadable links |
| [promotions.md](promotions.md) | Catalog price rules and cart price rules, coupons |
| [tax.md](tax.md) | Tax classes, rates, rules, fixed product tax |
| [customer-lists.md](customer-lists.md) | Wish list, compare list, alerts, newsletter |
| [payments-and-shipping.md](payments-and-shipping.md) | Payment transactions, saved cards, shipping rates, countries and regions |
| [indexers-and-cron.md](indexers-and-cron.md) | Indexers, changelog tables, cron, queues: why an index is behind |
| [admin-and-content.md](admin-and-content.md) | Admin users and rights, attribute sets, widgets, emails, translations, design, reports |
| [gift-cards-and-credit.md](gift-cards-and-credit.md) | Gift card accounts, store credit, reward points, company credit: balances, history, and what they do to an order |
| [adobe-commerce.md](adobe-commerce.md) | What else only Adobe Commerce has: scheduled changes, segments, returns, permissions, private sales, gift registry, gift wrapping |
| [b2b.md](b2b.md) | Companies, shared catalogs, company credit, negotiable quotes, purchase orders |
| [system-tables.md](system-tables.md) | What is installed, flags, caches, report tables, small tables of the core, PayPal, Adobe's services |
| [tables.md](tables.md) | Every table of Magento, by module, with the file that describes it |

## How to read the SQL

- `:name` is a value of the request. `(:ids)` is a list.
- `<link>` is the column other tables point at: `entity_id` on Open Source, `row_id` on Adobe Commerce. See [editions.md](editions.md).
- `<now>` is the condition that keeps the version of a row Magento shows now. Empty on Open Source;
  ` AND created_in <= :version AND updated_in > :version` on Adobe Commerce.
- Every query here is read-only. Magento writes its data through its own code (indexers, plugins, observers);
  writing to these tables from outside leaves the indexes and caches wrong.

Each file says which class of `magento/` runs the queries, where there is one. Those queries are tested against
Magento's own answers. The other files (orders, options, promotions, tax, and what only Adobe Commerce has) are
written from Magento's schema files and code: their table and column names are checked, their queries are not run by
any test here.

## Three rules that come back everywhere

1. **Scope.** Most things have a value per store view, per website, or for all. The most specific one wins.
   Settings: store view, then website, then default. Attributes: store view, then `store_id = 0`.
2. **Indexes.** What the storefront shows (prices, stock, products of a category, search) is read from index tables
   that Magento fills, not from the tables the admin writes to. An index can be behind.
3. **Editions.** Adobe Commerce adds versions of rows (Content Staging). Ids of products, categories, CMS pages and
   rules are then not the key other tables use.

Checked against the databases of Magento Open Source 2.4.9 (MySQL 8.4) and Adobe Commerce 2.4.8 (MariaDB 11.4), and
the schema files of Adobe Commerce 2.4.7 with B2B.
