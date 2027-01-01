// SQL injection: what a visitor sends stays a value. Every place of the GraphQL server that takes text is
// given attacks that would find more rows, make the database wait or break the SQL. Only reads.
const test = require('node:test');
const assert = require('node:assert/strict');
const { getSequelize, getLiteModels, createSequelize } = require('../config/db');
const { createApp } = require('../graphql/app');
const { Magento, EAV_MODELS } = require('../magento');
const { filterValues, NotAnswered } = require('../magento/errors');
const { skipUnlessDbReachable } = require('./helpers');

const ATTACKS = [
  "' OR '1'='1", "' OR 1=1 -- ", "' OR 1=1#", '" OR ""="', "\\' OR 1=1 -- ", "\\", "'", "''", "') OR (1=1", "') OR SLEEP(2) -- ", "' OR pg_sleep(2) IS NULL -- ",
  "' UNION SELECT 1,2,3,4 -- ", "x'; SELECT SLEEP(2); -- ", "1 OR 1=1", ':ids', ':version', '?', '$1', '`', '/*', '-- ', "\u0000' OR 1=1 -- ", '\u00bf\u0027 OR 1=1 -- ', '%', '_', '$$ OR 1=1 $$',
];

// The same as text and inside a scalar, where JSON can hold anything.
const QUERIES = [
  ['route', 'query($v: String!) { route(url: $v) { type relative_url } }', (v) => ({ v }), (data) => data.route],
  ['cmsPage', 'query($v: String) { cmsPage(identifier: $v) { identifier } }', (v) => ({ v }), (data) => data.cmsPage],
  ['cmsBlocks', 'query($v: [String]) { cmsBlocks(identifiers: $v) { items { identifier } } }', (v) => ({ v: [v] }), (data) => data.cmsBlocks.items.filter(Boolean)[0]],
  ['products by SKU', 'query($v: ProductAttributeFilterInput) { products(filter: $v) { items { sku } } }', (v) => ({ v: { sku: { eq: v } } }), (data) => data.products.items[0]],
  ['products by SKUs', 'query($v: ProductAttributeFilterInput) { products(filter: $v) { items { sku } } }', (v) => ({ v: { sku: { in: ['no-such', v] } } }), (data) => data.products.items[0]],
  ['category', 'query($v: String) { categoryList(filters: { category_uid: { eq: $v } }) { uid } }', (v) => ({ v }), (data) => data.categoryList[0]],
];

let app;
async function ask(query, variables, headers = {}) {
  app ||= createApp(new Magento(getSequelize(), getLiteModels(EAV_MODELS)));
  const started = performance.now();
  const response = await app.inject({ method: 'POST', url: '/graphql', headers: { store: 'default', ...headers }, payload: { query, variables } });
  return { ...response.json(), ms: performance.now() - started };
}

for (const [name, query, variables, found] of QUERIES) {
  test(`SQL injection: ${name}`, async (t) => {
    if (!(await skipUnlessDbReachable(t))) return;
    for (const attack of ATTACKS) {
      const { data, errors, ms } = await ask(query, variables(attack));
      assert.ok(!errors?.some(({ message }) => message === 'Internal server error'), `${attack} broke the SQL`);
      if (data) assert.ok(!found(data), `${attack} found ${JSON.stringify(data)}`);
      assert.ok(ms < 1900, `${attack} took ${ms} ms`);
    }
  });
}

test('SQL injection: the Store header', async (t) => {
  if (!(await skipUnlessDbReachable(t))) return;
  for (const attack of ATTACKS.filter((value) => !/[\u0000\u00bf]/.test(value))) {
    const { data, errors, ms } = await ask('{ availableStores { store_code } }', {}, { store: attack });
    assert.equal(data, undefined);
    assert.deepEqual(errors.map(({ message }) => message), ['unknown store'], attack);
    assert.ok(ms < 1900);
  }
});

test('the product filter takes text only: 0, true, lists and objects as an SKU are not a way to the whole catalog', async (t) => {
  for (const value of [true, false, null, {}, { replace: 'x' }, ['a', 'b'], [['a', 'b']]]) assert.throws(() => filterValues({ eq: value }, 'filter'), NotAnswered);
  assert.throws(() => filterValues({ in: [{ toString: 'x' }] }, 'filter'), NotAnswered);
  assert.throws(() => filterValues({}, 'filter'), NotAnswered);
  assert.deepEqual(filterValues({ eq: 0, in: ['a', 1] }, 'filter'), ['0', 'a', '1']);
  assert.deepEqual(filterValues({ in: 'abc' }, 'filter'), ['abc']);
  if (!(await skipUnlessDbReachable(t))) return;
  const { data } = await ask(QUERIES[3][1], { v: { sku: { eq: 0 } } });
  assert.deepEqual(data.products.items, []);
});

test('quotes hold when the MySQL server runs with NO_BACKSLASH_ESCAPES', async (t) => {
  if (!(await skipUnlessDbReachable(t))) return;
  if (getSequelize().getDialect() !== 'mysql') return t.skip('MySQL only');
  const { DB_HOST: host = '127.0.0.1', DB_PORT: port, DB_NAME: database = 'magento', DB_USER: user = 'magento', DB_PASSWORD: password = 'magento' } = process.env;
  const sequelize = createSequelize({ driver: 'mysql', host, port, database, user, password });
  // Before the hook of config/db.js: a session as such a server would give it.
  sequelize.options.hooks.afterConnect.unshift((connection) => connection.promise().query("SET SESSION sql_mode = 'STRICT_TRANS_TABLES,NO_BACKSLASH_ESCAPES,NO_ENGINE_SUBSTITUTION'"));
  try {
    const [[row]] = await sequelize.query('SELECT @@SESSION.sql_mode AS mode, :value AS value', { replacements: { value: "' OR 1=1 -- " } });
    assert.ok(!row.mode.includes('NO_BACKSLASH_ESCAPES'));
    assert.equal(row.value, "' OR 1=1 -- ");
  } finally {
    await sequelize.close();
  }
});

test('a database error is not told to the visitor', async () => {
  const magento = new Magento(getSequelize(), getLiteModels(EAV_MODELS));
  magento.stores.get = async () => ({ store_id: 1 });
  magento.urlRewrites.route = async () => { throw new Error("Unknown column 'secret' in 'field list'"); };
  const log = console.error;
  console.error = () => {};
  try {
    const response = await createApp(magento).inject({ method: 'POST', url: '/graphql', payload: { query: '{ route(url: "x") { type } }' } });
    assert.deepEqual(response.json().errors.map(({ message }) => message), ['Internal server error']);
  } finally {
    console.error = log;
  }
});

test.after(async () => {
  await app?.close();
  await getSequelize().close();
});
