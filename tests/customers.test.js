const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { createApp } = require('../graphql/app');
const { fakeMagento } = require('./helpers');

// Customers who are signed in: Magento is a small server that takes the tokens in `accepted`.
const now = () => Math.floor(Date.now() / 1000);
const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
const tokenOf = (claims, signature = 'sig') => `${encode({ alg: 'HS256', kid: '1' })}.${encode({ uid: 5, utypid: 3, iat: now() - 100, exp: now() + 1000, ...claims })}.${signature}`;

async function setup(t, { customers, accepted, reads = {}, config = {}, cache, url } = {}) {
  const asked = [];
  const server = http.createServer((req, res) => {
    asked.push(req.headers);
    const ok = accepted.includes(String(req.headers.authorization).slice(7));
    res.writeHead(ok ? 200 : 401, { 'content-type': 'application/json' }).end(JSON.stringify(ok ? { data: { customer: { email: 'a@b.c' } } } : { errors: [{ message: 'no' }] }));
  }).listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(() => server.close());
  const groups = [];
  const magento = fakeMagento({
    'stores.get': async (code) => (code === 'nope' ? null : { store_id: 1, website_id: 1, code: code || 'default', root_category_id: 2 }),
    'stores.config': async (path, _, fallback) => config[path] ?? fallback,
    'customers.row': async (id) => customers[id] || null,
    // What the prices are read with.
    'products.list': async (_, store) => (groups.push(store.customer_group_id), { items: [], total_count: store.customer_group_id }),
    ...reads,
  });
  magento.url = url === undefined ? `http://127.0.0.1:${server.address().port}/graphql` : url;
  const app = createApp(magento, { cache });
  const ask = async (authorization, headers = {}) => {
    const response = await app.inject({ method: 'POST', url: '/graphql', headers: { store: 'default', ...(authorization === undefined ? {} : { authorization }), ...headers }, payload: { query: '{ products(filter: { sku: { eq: "A" } }) { total_count } }' } });
    return { group: response.json().data?.products.total_count, error: response.json().errors?.[0].message, headers: response.headers };
  };
  return { ask, asked, groups };
}
const customer = (more = {}) => ({ group_id: 2, website_id: 1, is_active: 1, revoke_before: null, ...more });

test('a customer gets the prices of the group; Magento is asked about a token once', async (t) => {
  const token = tokenOf({});
  const { ask, asked } = await setup(t, { customers: { 5: customer() }, accepted: [token] });
  assert.equal((await ask()).group, 0);
  assert.equal(asked.length, 0);
  const [first, second] = await Promise.all([ask(`Bearer ${token}`), ask(`bearer ${token}`)]);
  assert.deepEqual([first.group, second.group, asked.length, asked[0].store], [2, 2, 1, 'default']);
  // A cache in front does not know the group.
  assert.deepEqual([first.headers['cache-control'], first.headers['x-magento-tags']], ['private, no-store', undefined]);
  // Another store may be another website: asked again.
  await ask(`Bearer ${token}`, { store: 'fr' });
  assert.equal(asked.length, 2);
});

test('a token that is not certain is not answered', async (t) => {
  const real = tokenOf({});
  const { ask, asked } = await setup(t, { customers: { 5: customer(), 6: customer({ group_id: 3 }) }, accepted: [real] });
  // Another id or a longer life under the old signature: Magento does not take it.
  // The same token both times: a new one made a second later would be another token.
  const unsigned = tokenOf({}, 'other');
  for (const forged of [tokenOf({ uid: 6 }), tokenOf({ exp: now() + 99999 }), unsigned]) assert.equal((await ask(`Bearer ${forged}`)).error, 'customer token');
  const before = asked.length;
  await ask(`Bearer ${unsigned}`);
  assert.equal(asked.length, before, 'a refused token is not asked about again at once');
  // These do not even get to Magento.
  for (const other of [tokenOf({ exp: now() - 1 }), tokenOf({ utypid: 2 }), 'abc', 'a.b.c', '']) assert.equal((await ask(`Bearer ${other}`)).error, 'customer token', other);
  assert.equal((await ask(`Basic ${real}`)).error, 'customer token');
  assert.equal(asked.length, before);
  assert.equal((await ask(`Bearer ${real}`)).group, 2);
  // Without the address of Magento nobody is a customer here.
  const alone = await setup(t, { customers: { 5: customer() }, accepted: [real], url: '' });
  assert.equal((await alone.ask(`Bearer ${real}`)).error, 'customer token');
});

test('signing out, a new group and a closed account count at once', async (t) => {
  const token = tokenOf({});
  const customers = { 5: customer() };
  const { ask, asked } = await setup(t, { customers, accepted: [token] });
  assert.equal((await ask(`Bearer ${token}`)).group, 2);
  customers[5] = customer({ group_id: 3 });
  assert.equal((await ask(`Bearer ${token}`)).group, 3);
  customers[5] = customer({ revoke_before: String(now()) });
  assert.equal((await ask(`Bearer ${token}`)).error, 'revoked customer token');
  customers[5] = customer({ is_active: 0 });
  assert.equal((await ask(`Bearer ${token}`)).error, 'customer');
  customers[5] = customer({ website_id: 2 });
  assert.equal((await ask(`Bearer ${token}`)).error, 'customer of another website');
  customers[5] = customer({ excluded: 1 });
  assert.equal((await ask(`Bearer ${token}`)).error, 'customer group excluded from the website');
  assert.equal(asked.length, 1);
  customers[5] = customer({ website_id: 2 });
  const shared = await setup(t, { customers, accepted: [token], config: { 'customer/account_share/scope': '0' } });
  assert.equal((await shared.ask(`Bearer ${token}`)).group, 2);
});

test('an error inside is not told, and many unknown tokens do not all go to Magento', async (t) => {
  const tokens = Array.from({ length: 40 }, (_, i) => tokenOf({ uid: 100 + i }));
  const { ask, asked } = await setup(t, { customers: {}, accepted: [], reads: { 'customers.row': async () => { throw new Error('ER_ACCESS_DENIED for user magento@10.0.0.5'); } } });
  const answers = await Promise.all(tokens.map((token) => ask(`Bearer ${token}`)));
  assert.ok(answers.every((answer) => answer.error === 'customer token'));
  assert.equal(asked.length, 20);
  const real = tokenOf({});
  const broken = await setup(t, { customers: {}, accepted: [real], reads: { 'customers.row': async () => { throw new Error('ER_ACCESS_DENIED for user magento@10.0.0.5'); } } });
  t.mock.method(console, 'error', () => {});
  assert.equal((await broken.ask(`Bearer ${real}`)).error, 'Internal server error');
});

test('the cache is by group, and read only after the token was checked', async (t) => {
  const kept = new Map();
  const cache = { key: (...parts) => JSON.stringify(parts), get: async (key) => (kept.has(key) ? { value: kept.get(key), stale: false } : undefined), set: async (key, value) => kept.set(key, value) };
  const [two, three] = [tokenOf({ uid: 5 }), tokenOf({ uid: 6 })];
  const customers = { 5: customer(), 6: customer({ group_id: 3 }), 7: customer() };
  const { ask, groups } = await setup(t, {
    customers, accepted: [two, three], cache,
    reads: { 'products.list': async (_, store) => (groups.push(store.customer_group_id), { items: [{ id: 1 }], total_count: store.customer_group_id }) },
  });
  for (let i = 0; i < 2; i++) assert.deepEqual([(await ask()).group, (await ask(`Bearer ${two}`)).group, (await ask(`Bearer ${three}`)).group], [0, 2, 3]);
  assert.deepEqual(groups, [0, 2, 3]);
  customers[5] = customer({ revoke_before: String(now()) });
  assert.equal((await ask(`Bearer ${two}`)).group, undefined);
});
