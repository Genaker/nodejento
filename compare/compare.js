// NodeJento against Magento on one shop: the same queries to both, for every product, category and URL,
// and the answers compared by value (values.js). Used by tests/graphql-magento.test.js and by run.js.
//
// NODEJENTO_GRAPHQL_URL (http://127.0.0.1:4100/graphql), STORE (the default store), MAX (requests of a
// kind), TOLERANCE (0.0001), STRICT_ORDER=1, CUSTOMER_EMAIL and CUSTOMER_PASSWORD (as that customer),
// QUERIES_DIR (the queries of a storefront in place of queries.js) with QUERY_NAMES (their operation names).
const fs = require('node:fs');
const path = require('node:path');
const { print } = require('graphql');
const { differences } = require('./values');
const own = require('./queries');

const MAGENTO = process.env.MAGENTO_GRAPHQL_URL;
const NODEJENTO = process.env.NODEJENTO_GRAPHQL_URL || 'http://127.0.0.1:4100/graphql';
const options = { tolerance: Number(process.env.TOLERANCE ?? 0.0001), strictOrder: process.env.STRICT_ORDER === '1' };
const max = Number(process.env.MAX) || Infinity;
const headers = { 'content-type': 'application/json', 'cache-control': 'no-cache', ...(process.env.STORE && { store: process.env.STORE }) };

async function ask(url, query, variables) {
  const started = performance.now();
  try {
    const response = await fetch(url, { method: 'POST', headers, body: JSON.stringify({ query, variables }), signal: AbortSignal.timeout(60000) });
    return { body: await response.json(), ms: performance.now() - started };
  } catch (error) {
    return { body: { errors: [{ message: `request failed: ${error.message}` }] }, ms: performance.now() - started };
  }
}

// The queries a storefront sends: the documents of its graphql-codegen files (*.generated.ts), by operation name.
// QUERY_NAMES: kind:operation pairs, as in product:getProduct,list:getProducts. Without it the kind is the name.
function storefrontQueries(dir) {
  const found = {};
  for (const file of fs.readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((name) => name.endsWith('.generated.ts'))) {
    for (const [, json] of fs.readFileSync(path.join(dir, file), 'utf8').matchAll(/^export const \w+ = (\{"kind":"Document".*\}) as unknown as DocumentNode/gm)) {
      const document = JSON.parse(json);
      const name = document.definitions.find((definition) => definition.kind === 'OperationDefinition')?.name?.value;
      if (name) found[name] = print(document);
    }
  }
  const names = Object.fromEntries((process.env.QUERY_NAMES || '').split(',').filter(Boolean).map((pair) => pair.trim().split(':')));
  const pick = (kind) => found[names[kind] || kind] || (console.log(`${names[kind] || kind} is not a query in ${dir}: ${kind} skipped`), undefined);
  return Object.fromEntries(['route', 'product', 'linked', 'list', 'categories', 'page', 'menu'].map((kind) => [kind, pick(kind)]));
}

const short = (value) => { const text = JSON.stringify(value); return text.length > 70 ? `${text.slice(0, 70)}…` : text; };

/** What is compared on this shop: [{ name, query, cases }], read from Magento. Signs in first when a customer is given. */
async function prepare(log = () => {}) {
  if (!MAGENTO) throw new Error('MAGENTO_GRAPHQL_URL is not set');
  const queries = process.env.QUERIES_DIR ? storefrontQueries(process.env.QUERIES_DIR) : own;
  if (process.env.CUSTOMER_EMAIL) {
    const { body } = await ask(MAGENTO, 'mutation($email: String!, $password: String!) { generateCustomerToken(email: $email, password: $password) { token } }', { email: process.env.CUSTOMER_EMAIL, password: process.env.CUSTOMER_PASSWORD });
    if (!body.data?.generateCustomerToken?.token) throw new Error('the customer could not sign in');
    headers.authorization = `Bearer ${body.data.generateCustomerToken.token}`;
  }

  // What the shop has, from Magento.
  const skus = [];
  const urls = new Set(['/', 'no-such-page']);
  for (let page = 1; ; page++) {
    const { body } = await ask(MAGENTO, 'query($page: Int) { products(filter: { price: { from: "0" } }, pageSize: 100, currentPage: $page) { page_info { total_pages } items { sku url_key url_suffix } } }', { page });
    if (!body.data) throw new Error(`Magento does not answer: ${body.errors?.[0]?.message}`);
    for (const item of body.data.products.items) (skus.push(item.sku), urls.add(item.url_key + (item.url_suffix || '')));
    if (page >= body.data.products.page_info.total_pages) break;
  }
  const categories = [];
  const child = (depth) => `uid url_path url_suffix${depth ? ` children { ${child(depth - 1)} }` : ''}`;
  const walk = (category) => { categories.push(category.uid); if (category.url_path) urls.add(category.url_path + (category.url_suffix || '')); (category.children || []).forEach(walk); };
  ((await ask(MAGENTO, `{ categoryList(filters: {}) { ${child(5)} } }`)).body.data?.categoryList || []).forEach(walk);
  const pages = ((await ask(MAGENTO, '{ storeConfig { cms_home_page cms_no_route } }')).body.data?.storeConfig || {});
  log(`${MAGENTO} against ${NODEJENTO}${headers.authorization ? ', as a customer' : ''}: ${skus.length} products, ${categories.length} categories, ${urls.size} URLs`);

  const bySku = skus.map((sku) => ({ filters: { sku: { eq: sku } } }));
  const list = (more) => categories.map((uid) => ({ filters: { category_uid: { eq: uid } }, pageSize: 12, currentPage: 1, ...more }));
  return [
    ['URLs', queries.route, [...urls].map((url) => ({ url }))],
    ['product pages', queries.product, bySku],
    ['related, up-sell, cross-sell', queries.linked, bySku],
    ['category lists', queries.list, list({ sort: { position: 'ASC' } })],
    ['category lists by price', queries.list, list({ sort: { price: 'ASC' } })],
    ['search', queries.list, (process.env.SEARCH || 'bag,tee,yoga,watch,jacket').split(',').map((search) => ({ search, filters: {}, pageSize: 12, currentPage: 1, sort: { relevance: 'DESC' } }))],
    ['categories', queries.categories, categories.map((uid) => ({ filters: { category_uid: { eq: uid } } }))],
    ['CMS pages', queries.page, [...new Set([pages.cms_home_page, pages.cms_no_route, 'no-such-page'].filter(Boolean))].map((identifier) => ({ identifier }))],
    ['stores and currencies', queries.stores, [{}]],
    ['top menu', queries.menu, [{}]],
  ].filter(([, query]) => query).map(([name, query, cases]) => ({ name, query, cases: cases.slice(0, max) }));
}

/**
 * One kind of request to both: { requests, same, different, notAnswered, magentoFailed, why, shown, magentoMs, nodejentoMs }.
 * `notAnswered`: NodeJento left it to Magento, which is not a difference. `shown`: the first differences.
 */
async function compareKind({ query, cases }) {
  const result = { requests: cases.length, same: 0, different: 0, notAnswered: 0, magentoFailed: 0, why: {}, shown: [] };
  const times = { magento: [], nodejento: [] };
  let next = 0;
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (next < cases.length) {
      const variables = cases[next++];
      const [magento, nodejento] = await Promise.all([ask(MAGENTO, query, variables), ask(NODEJENTO, query, variables)]);
      if (!nodejento.body.data) {
        result.notAnswered++;
        const reason = String(nodejento.body.errors?.[0]?.message).slice(0, 60);
        result.why[reason] = (result.why[reason] || 0) + 1;
      } else if (!magento.body.data) result.magentoFailed++;
      else {
        times.magento.push(magento.ms);
        times.nodejento.push(nodejento.ms);
        const found = differences(magento.body, nodejento.body, options);
        if (!found.length) result.same++;
        else if (++result.different <= 3) result.shown.push({ variables, found });
      }
    }
  }));
  const median = (list) => (list.length ? Math.round(list.sort((a, b) => a - b)[list.length >> 1]) : null);
  return { ...result, magentoMs: median(times.magento), nodejentoMs: median(times.nodejento) };
}

/** The result of compareKind() as lines of text. */
function report(name, result) {
  const ms = (value) => (value === null ? '-' : `${value} ms`);
  const lines = [`${result.different ? 'FAIL' : 'ok  '} ${name}: ${result.requests} requests, same ${result.same}, different ${result.different}, left to Magento ${result.notAnswered}${result.magentoFailed ? `, Magento failed ${result.magentoFailed}` : ''} | Magento ${ms(result.magentoMs)}, NodeJento ${ms(result.nodejentoMs)}`];
  for (const [reason, number] of Object.entries(result.why)) lines.push(`       left to Magento: ${reason} (${number})`);
  for (const { variables, found } of result.shown) {
    lines.push(`     ${short(variables)}: ${found.length} different`);
    for (const { path: where, magento, nodejento } of found.slice(0, 5)) lines.push(`       ${where}: Magento ${short(magento)}, NodeJento ${short(nodejento)}`);
  }
  return lines.join('\n');
}

module.exports = { prepare, compareKind, report };
