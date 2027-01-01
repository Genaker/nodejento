const test = require('node:test');
const assert = require('node:assert/strict');
const { fakeMagento } = require('./helpers');
const { MagentoRedisCache, cacheFromEnv, withCache } = require('../cache');
const { createApp } = require('../graphql/app');

// The few Redis commands used, on Maps; clean() is what Magento does for a tag: SINTER with its own two.
function fakeRedis(scope = 'MAGE') {
  const hashes = new Map();
  const sets = new Map([['zc:ti:69d_CONFIG', new Set(['69d_L_1'])], [`zc:ti:69d_${scope}`, new Set(['69d_L_1'])]]);
  const run = {
    hset: (key, value) => hashes.set(key, value),
    expire: () => {},
    sadd: (key, ...values) => sets.set(key, new Set([...(sets.get(key) || []), ...values])),
  };
  const redis = {
    hashes, sets,
    hget: async (key, field) => hashes.get(key)?.[field] ?? null,
    hmgetBuffer: async (key, ...fields) => fields.map((field) => (hashes.has(key) ? Buffer.from(Buffer.isBuffer(hashes.get(key)[field]) ? hashes.get(key)[field] : String(hashes.get(key)[field])) : null)),
    // Magento's own record of its configuration is there as long as its set is.
    exists: async (...keys) => keys.filter((key) => hashes.has(key) || (key === 'zc:k:69d_L_1' && !redis.gone)).length,
    sinter: async (first, ...others) => [...(sets.get(first) || [])].filter((id) => others.every((key) => sets.get(key)?.has(id))),
    unlink: async (...keys) => keys.filter((key) => hashes.delete(key) || sets.delete(key)).length,
    multi() {
      const steps = [];
      const chain = { exec: async () => steps.forEach((step) => step()) };
      for (const name of Object.keys(run)) chain[name] = (...args) => (steps.push(() => run[name](...args)), chain);
      return chain;
    },
    clean: (tag) => [...(sets.get(`zc:ti:${tag}`) || [])].filter((id) => [scope, 'BLOCK_HTML'].every((own) => sets.get(`zc:ti:69d_${own}`)?.has(id))).forEach((id) => hashes.delete(`zc:k:${id}`)),
  };
  return redis;
}

test("a record of Magento's own is read by its id", async () => {
  const redis = fakeRedis();
  const cache = new MagentoRedisCache(redis, { prefix: '69d_' });
  redis.hashes.set('zc:k:69d_TARGET_RULE_1_8_1_0_0', { d: '{"15":"0"}' });
  redis.hashes.set('zc:k:69d_BIG', { d: 'gz:xxxx' });
  assert.equal(await cache.magentoRecord('TARGET_RULE_1_8_1_0_0'), '{"15":"0"}');
  assert.equal(await cache.magentoRecord('BIG'), undefined);
  assert.equal(await cache.magentoRecord('NONE'), undefined);
});

test("a value is saved the way Magento saves its own, and goes when Magento cleans a tag", async () => {
  const redis = fakeRedis();
  const cache = new MagentoRedisCache(redis, { prefix: '69d_' });
  const key = cache.key('default', '{ a }');
  assert.match(key, /^zc:k:69d_NODEJENTO_[0-9A-F]{40}$/);
  assert.notEqual(cache.key('fr', '{ a }'), key);
  assert.equal(await cache.get(key), undefined);
  assert.equal(await cache.set(key, { a: 1 }, ['cat_p', 'cat_p_8', 'cms_b_footer']), true);
  assert.deepEqual((await cache.get(key)).value, { a: 1 });
  assert.equal(redis.hashes.get(key).t, '69d_MAGE,69d_BLOCK_HTML,69d_NODEJENTO,69d_CAT_P,69d_CAT_P_8,69d_CMS_B_FOOTER');
  assert.ok(redis.sets.get('zc:tags').has('69d_CAT_P_8'));
  redis.clean('69d_CAT_P_80');
  assert.deepEqual((await cache.get(key)).value, { a: 1 });
  redis.clean('69d_CAT_P_8');
  assert.equal(await cache.get(key), undefined);
});

test('clean() takes only its own records: by tag, or all', async () => {
  const redis = fakeRedis();
  const cache = new MagentoRedisCache(redis, { prefix: '69d_' });
  const [product, block] = [cache.key('product'), cache.key('block')];
  await cache.set(product, 1, ['cat_p', 'cat_p_1']);
  await cache.set(block, 1, ['cms_b', 'cms_b_1']);
  redis.hashes.set('zc:k:69d_MAGENTOS_OWN', {});
  redis.sets.get('zc:ti:69d_CAT_P_1').add('69d_MAGENTOS_OWN');
  assert.equal(await cache.clean(['cat_p_1']), 1);
  assert.deepEqual([await cache.get(product), (await cache.get(block)).value], [undefined, 1]);
  assert.equal(await cache.clean(), 1);
  assert.equal(await cache.get(block), undefined);
  assert.equal(redis.hashes.size, 1);
});

test('a big record is compressed, a small one is not; both kinds are always read', async () => {
  const redis = fakeRedis();
  const cache = new MagentoRedisCache(redis, { prefix: '69d_' });
  const plain = new MagentoRedisCache(redis, { prefix: '69d_', compression: false });
  const big = { text: 'Сумка для йоги, 24-WB01 '.repeat(2000) };
  const size = (key) => redis.hashes.get(key).d.length;
  await cache.set('zc:k:69d_BIG', big, ['cat_p']);
  await cache.set('zc:k:69d_SMALL', { a: 1 }, ['cat_p']);
  await plain.set('zc:k:69d_PLAIN', big, ['cat_p']);
  assert.ok(size('zc:k:69d_BIG') < size('zc:k:69d_PLAIN') / 10);
  assert.equal(String(redis.hashes.get('zc:k:69d_SMALL').d), '{"a":1}');
  for (const reader of [cache, plain]) for (const key of ['zc:k:69d_BIG', 'zc:k:69d_PLAIN']) assert.deepEqual((await reader.get(key)).value, big);
});

test('nothing is saved without tags', async () => {
  const redis = fakeRedis();
  const cache = new MagentoRedisCache(redis, { prefix: '69d_' });
  assert.equal(await cache.set(cache.key('a'), 1, []), false);
  assert.equal(redis.hashes.size, 0);
});

test('the scope tag of Magento can be another one', async () => {
  const redis = fakeRedis('MAGE2');
  const cache = new MagentoRedisCache(redis, { prefix: '69d_', scopeTag: 'MAGE2' });
  const key = cache.key('a');
  assert.equal(await cache.set(key, 1, ['cat_p_1']), true);
  redis.clean('69d_CAT_P_1');
  assert.equal(await cache.get(key), undefined);
});

test('a Redis that is down is a miss', async () => {
  const down = async () => {
    throw new Error('connection refused');
  };
  const cache = new MagentoRedisCache({ hmgetBuffer: down, sinter: down }, { prefix: '' });
  assert.equal(await cache.get('k'), undefined);
  assert.equal(await cache.set('k', 1, ['cat_p']), false);
});

test('a Magento that is quiet or was flushed is no error: the cache goes on', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1e12 });
  const warnings = t.mock.method(console, 'warn', () => {});
  const redis = fakeRedis();
  const cache = new MagentoRedisCache(redis, { prefix: '69d_' });
  const key = cache.key('a');
  assert.equal(await cache.set(key, 1, ['cat_p_1']), true);
  // cache:flush, and nobody asks Magento for a day.
  redis.hashes.clear();
  redis.sets.clear();
  redis.gone = true;
  t.mock.timers.tick(86400000);
  assert.equal(await cache.get(key), undefined);
  assert.equal(await cache.set(key, 2, ['cat_p_1']), true);
  assert.equal((await cache.get(key)).value, 2);
  redis.clean('69d_CAT_P_1');
  assert.equal(await cache.get(key), undefined);
  assert.equal(warnings.mock.callCount(), 0);
});

test('without records of Magento the cache works, and the log says so once an hour', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1e12 });
  const warnings = t.mock.method(console, 'warn', () => {});
  const cache = new MagentoRedisCache(fakeRedis(), { prefix: 'abc_' });
  const key = cache.key('a');
  const settled = () => new Promise(setImmediate);
  for (let minute = 0; minute < 59; minute++) {
    assert.equal(await cache.set(key, minute, ['cat_p']), true);
    assert.equal((await cache.get(key)).value, minute);
    await settled();
    t.mock.timers.tick(60000);
  }
  assert.equal(warnings.mock.callCount(), 1);
  assert.match(warnings.mock.calls[0].arguments[0], /no records of Magento in this Redis \(prefix "abc_"/);
  t.mock.timers.tick(60000);
  await cache.set(key, 1, ['cat_p']);
  await settled();
  assert.equal(warnings.mock.callCount(), 2);
});

test('a record that did not get all of its tags is removed', async (t) => {
  t.mock.method(console, 'warn', () => {});
  const redis = fakeRedis();
  const cache = new MagentoRedisCache(redis, { prefix: '69d_' });
  const multi = redis.multi;
  redis.multi = () => {
    const chain = multi();
    const { exec } = chain;
    chain.exec = async () => (await exec(), [[null, 1], [new Error('WRONGTYPE')]]);
    return chain;
  };
  const key = cache.key('a');
  assert.equal(await cache.set(key, 1, ['cat_p']), false);
  assert.equal(await cache.get(key), undefined);
});

test('a Redis that does not save is logged once an hour', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1e12 });
  const warnings = t.mock.method(console, 'warn', () => {});
  const redis = fakeRedis();
  redis.multi = () => { throw new Error('OOM command not allowed'); };
  const cache = new MagentoRedisCache(redis, { prefix: '69d_' });
  for (let i = 0; i < 5; i++) assert.equal(await cache.set(cache.key('a'), 1, ['cat_p']), false);
  assert.equal(warnings.mock.callCount(), 1);
  assert.match(warnings.mock.calls[0].arguments[0], /OOM/);
  t.mock.timers.tick(3600000);
  await cache.set(cache.key('a'), 1, ['cat_p']);
  assert.equal(warnings.mock.callCount(), 2);
});

test('it is off unless switched on, and needs its settings', () => {
  assert.equal(cacheFromEnv({ CACHE_REDIS_URL: 'redis://x' }), undefined);
  assert.equal(cacheFromEnv({ CACHE_ENABLED: '0', CACHE_REDIS_URL: 'redis://x' }), undefined);
  assert.throws(() => cacheFromEnv({ CACHE_ENABLED: '1' }), /CACHE_REDIS_URL/);
});

test('the GraphQL server answers from it, except for a request that wants a new answer', async () => {
  let reads = 0;
  const db = { 'stores.get': async () => ({ store_id: 1 }), 'cms.pageByIdentifier': async () => ({ page_id: 7, title: `read ${++reads}` }) };
  const redis = fakeRedis();
  const app = createApp(fakeMagento(db), { cache: new MagentoRedisCache(redis, { prefix: '69d_' }) });
  const ask = async (headers = {}) => {
    const response = await app.inject({ method: 'POST', url: '/graphql', headers, payload: { query: '{ cmsPage(identifier: "home") { title } }' } });
    return [response.json().data.cmsPage.title, response.headers['x-nodejento-cache'], response.headers['x-magento-tags']];
  };
  assert.deepEqual(await ask(), ['read 1', 'MISS', 'cms_p,cms_p_7']);
  assert.deepEqual(await ask(), ['read 1', 'HIT', 'cms_p,cms_p_7']);
  assert.deepEqual(await ask({ store: 'fr' }), ['read 2', 'MISS', 'cms_p,cms_p_7']);
  assert.deepEqual(await ask({ 'cache-control': 'no-cache' }), ['read 3', 'MISS', 'cms_p,cms_p_7']);
  assert.deepEqual(await ask(), ['read 3', 'HIT', 'cms_p,cms_p_7']);
  redis.clean('69d_CMS_P_7');
  assert.deepEqual(await ask(), ['read 4', 'MISS', 'cms_p,cms_p_7']);
});

test('withCache() wraps any function; without a cache it only calls it', async () => {
  let calls = 0;
  const load = async (cacheTags) => {
    cacheTags.cmsPage({ page_id: 7 });
    return { call: ++calls };
  };
  const cache = new MagentoRedisCache(fakeRedis(), { prefix: '69d_' });
  const ask = (options = {}, on = cache) => withCache(on, { key: ['page', 7], ...options }, load);
  assert.deepEqual(await ask({}, null), { value: { call: 1 }, tags: ['cms_p', 'cms_p_7'] });
  assert.deepEqual(await ask({ keep: () => false }), { value: { call: 2 }, tags: [], state: 'MISS' });
  assert.deepEqual(await ask(), { value: { call: 3 }, tags: ['cms_p', 'cms_p_7'], state: 'MISS' });
  // The answer does not wait until it is saved.
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual(await ask(), { value: { call: 3 }, tags: ['cms_p', 'cms_p_7'], state: 'HIT' });
  assert.equal((await ask({ fresh: true })).value.call, 4);
});

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('many requests at once: one makes the answer, the others read it', async () => {
  let calls = 0;
  const load = async (cacheTags) => {
    calls++;
    await wait(20);
    cacheTags.cmsPage({ page_id: 7 });
    return calls;
  };
  const redis = fakeRedis();
  const cache = new MagentoRedisCache(redis, { prefix: '69d_' });
  const ask = (key = 'a') => withCache(cache, { key: [key] }, load);
  const answers = await Promise.all(Array.from({ length: 50 }, () => ask()));
  assert.equal(calls, 1);
  assert.deepEqual([answers.filter(({ state }) => state === 'MISS').length, answers.filter(({ state }) => state === 'HIT').length], [1, 49]);
  await Promise.all([ask('b'), ask('c')]);
  assert.equal(calls, 3);
});

test('an answer that may not be kept, or an error, does not block the others', async () => {
  const cache = new MagentoRedisCache(fakeRedis(), { prefix: '69d_' });
  let calls = 0;
  const untagged = () => withCache(cache, { key: ['u'] }, async () => ++calls);
  assert.equal((await Promise.all([untagged(), untagged(), untagged()])).length, 3);
  assert.equal(calls, 3);
  const failing = () => withCache(cache, { key: ['f'] }, async () => {
    throw new Error('database');
  });
  const results = await Promise.allSettled([failing(), failing()]);
  assert.deepEqual(results.map(({ status, reason }) => [status, reason.message]), [['rejected', 'database'], ['rejected', 'database']]);
});

test('past its time an answer is given once more while a new one is made; a cleared one never', async () => {
  let calls = 0;
  const load = async (cacheTags) => {
    cacheTags.cmsPage({ page_id: 7 });
    return ++calls;
  };
  const redis = fakeRedis();
  const cache = new MagentoRedisCache(redis, { prefix: '69d_', ttl: 60 });
  const ask = async () => {
    const { value, state } = await withCache(cache, { key: ['a'] }, load);
    await wait(10);
    return [value, state];
  };
  const age = (seconds) => redis.hashes.forEach((record) => (record.m -= seconds));
  assert.deepEqual([await ask(), await ask()], [[1, 'MISS'], [1, 'HIT']]);
  age(100);
  assert.deepEqual([await ask(), await ask()], [[1, 'STALE'], [2, 'HIT']]);
  age(100);
  redis.clean('69d_CMS_P_7');
  assert.deepEqual(await ask(), [3, 'MISS']);
});
