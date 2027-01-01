// Both formats of Magento's cache in a real Redis, the catalog cache by tag and the pages of the storefront.
// Redis: TEST_REDIS_URL (redis://127.0.0.1:6379/15); everything written has the prefix njt_ and is deleted.
const test = require('node:test');
const assert = require('node:assert/strict');
const { Redis } = require('ioredis');
const { skipUnlessDbReachable } = require('./helpers');
const { getSequelize, getModels } = require('../config/db');
const { MagentoRedisCache, CatalogCache, withCaches } = require('../cache');
const { formatOf } = require('../cache/MagentoFormat');

const PREFIX = 'njt_';
const redis = new Redis(process.env.TEST_REDIS_URL || 'redis://127.0.0.1:6379/15', { lazyConnect: true, maxRetriesPerRequest: 1 }).on('error', () => {});

async function skipUnlessRedisReachable(t) {
  try {
    if (redis.status === 'wait') await redis.connect();
    await redis.ping();
    return true;
  } catch (error) {
    t.skip(`Redis not reachable: ${error.message}`);
    return false;
  }
}

// What Magento does when something with this tag is saved: it reads the set of the tag, with its own two, and deletes the records.
async function magentoClears(format, tag) {
  const names = formatOf(format, PREFIX);
  const members = await redis.sinter([tag, 'MAGE', 'BLOCK_HTML'].map((name) => names.tagSet(name)));
  assert.ok(members.length, `${format}: no record is in the set of ${tag}`);
  await redis.del(members.map((member) => names.recordOf(member)));
}

async function tidy() {
  for (const pattern of [`${PREFIX}:*`, `zc:k:${PREFIX}*`, `zc:ti:${PREFIX}*`, `cache:tags:${PREFIX}*`, `cache:id_tags:${PREFIX}*`]) {
    const keys = await redis.keys(pattern);
    if (keys.length) await redis.del(keys);
  }
  const ours = (await redis.smembers('zc:tags')).filter((tag) => tag.startsWith(PREFIX));
  if (ours.length) await redis.srem('zc:tags', ours);
}

test('a record has the name Magento gives it in each format', () => {
  assert.equal(formatOf('zend', '69d_').record('ID'), 'zc:k:69d_ID');
  assert.equal(formatOf('zend', '69d_').tagSet('CAT_P_8'), 'zc:ti:69d_CAT_P_8');
  assert.equal(formatOf('symfony', '69d_').record('ID'), '69d_:ID');
  assert.equal(formatOf('symfony', '69d_').tagSet('CAT_P_8'), 'cache:tags:69d_CAT_P_8');
  assert.throws(() => formatOf('other', '69d_'), /zend.*symfony/);
});

test('the catalog cache in the process reads only what it does not have', async () => {
  const asked = [];
  const load = async (ids) => (asked.push(ids), Object.fromEntries(ids.map((id) => [id, { name: `Product ${id}` }])));
  const catalog = new CatalogCache({ where: 'process' });
  await catalog.tagged('cat_p', 'name', [1, 2], load);
  assert.deepEqual(await catalog.tagged('cat_p', 'name', [2, 3], load), { 2: { name: 'Product 2' }, 3: { name: 'Product 3' } });
  assert.deepEqual(asked, [[1, 2], [3]]);
  const nowhere = new CatalogCache();
  await nowhere.tagged('cat_p', 'name', [1], load);
  await nowhere.tagged('cat_p', 'name', [1], load);
  assert.equal(asked.length, 4);
  assert.throws(() => new CatalogCache({ where: 'redis' }), /CACHE_ENABLED/);
  assert.throws(() => new CatalogCache({ where: 'disk' }), /redis, process or none/);
});

for (const format of ['zend', 'symfony']) {
  test(`${format}: Magento clears the answer and the product it has saved, nothing else`, async (t) => {
    if (!(await skipUnlessRedisReachable(t))) return;
    await tidy();
    const cache = new MagentoRedisCache(redis, { prefix: PREFIX, format });
    const [one, two] = [cache.key('product', 1), cache.key('product', 2)];
    assert.equal(await cache.set(one, { value: 'first', tags: ['cat_p_1'] }, ['cat_p', 'cat_p_1']), true);
    await cache.set(two, { big: 'x'.repeat(40000) }, ['cat_p', 'cat_p_2']);
    assert.deepEqual(await cache.get(one), { value: { value: 'first', tags: ['cat_p_1'] }, stale: false });
    assert.equal((await cache.get(two)).value.big.length, 40000, 'a compressed record');

    const catalog = new CatalogCache({ where: 'redis', cache });
    const asked = [];
    const load = async (ids) => (asked.push(ids), Object.fromEntries(ids.map((id) => [id, { name: `Product ${id}` }])));
    await catalog.tagged('cat_p', 'name', [1, 2], load);
    await catalog.tagged('cat_p', 'name', [1, 2], load);
    assert.deepEqual(asked, [[1, 2]]);

    await magentoClears(format, 'CAT_P_1');
    assert.equal(await cache.get(one), undefined);
    assert.ok(await cache.get(two), 'another product stays');
    assert.deepEqual(await catalog.tagged('cat_p', 'name', [1, 2], load), { 1: { name: 'Product 1' }, 2: { name: 'Product 2' } });
    assert.deepEqual(asked, [[1, 2], [1]], 'only the cleared product is read again');

    assert.equal(await cache.clean(['cat_p_2']), 2, 'its own records of product 2');
    assert.equal(await cache.get(two), undefined);
    await tidy();
  });
}

test('auto: the format is the one Magento writes here, and zend until Magento has written', async (t) => {
  if (!(await skipUnlessRedisReachable(t))) return;
  await tidy();
  const save = async (cache) => {
    const key = cache.key('a');
    await cache.set(key, 1, ['cat_p_1']);
    return key;
  };
  assert.match(await save(new MagentoRedisCache(redis, { prefix: PREFIX })), /^zc:k:/, 'nothing of Magento yet');
  await redis.sadd(formatOf('zend', PREFIX).tagSet('MAGE'), 'L_1');
  assert.match(await save(new MagentoRedisCache(redis, { prefix: PREFIX })), /^zc:k:/);

  // Magento 2.4.9 after an upgrade: the old sets are still there.
  await redis.sadd(formatOf('symfony', PREFIX).tagSet('MAGE'), 'L_1');
  const cache = new MagentoRedisCache(redis, { prefix: PREFIX });
  const early = cache.key('a');
  assert.equal(await cache.set(early, 1, ['cat_p_1']), false, 'a key made before the format was found is not saved');
  assert.equal(await cache.get(early), undefined);
  const key = cache.key('a');
  assert.equal(key, formatOf('symfony', PREFIX).record(key.slice(PREFIX.length + 1)));
  assert.equal(await cache.set(key, 2, ['cat_p_1']), true);
  assert.deepEqual(await cache.get(key), { value: 2, stale: false });
  await magentoClears('symfony', 'CAT_P_1');
  assert.equal(await cache.get(key), undefined);
  assert.equal(new MagentoRedisCache(redis, { prefix: PREFIX, format: 'zend' }).key('a').startsWith('zc:k:'), true, 'a set format stays');
  await tidy();
});

test('the shop: pages and names are kept, a price is read every time, Magento clears what it saves', async (t) => {
  if (!(await skipUnlessDbReachable(t)) || !(await skipUnlessRedisReachable(t))) return;
  await tidy();
  const cache = new MagentoRedisCache(redis, { prefix: PREFIX, format: 'symfony' });
  await withCaches({ cache, pages: cache, catalog: new CatalogCache({ where: 'redis', cache }) }, async () => {
    const { flattenProducts } = require('../utils/eav');
    const app = require('../server');
    const models = getModels();
    const sequelize = getSequelize();
    const product = await models.CatalogProductEntity.findOne({ where: { sku: '24-MB01' }, raw: true });
    const link = await models.CatalogCategoryProduct.findOne({ where: { product_id: product.entity_id }, raw: true });
    let queries = [];
    sequelize.options.logging = (sql) => queries.push(sql);
    const counted = async (work) => ((queries = []), { output: await work(), queries });
    const get = (url, headers = {}) => app.inject({ method: 'GET', url, headers });
    // The answer is sent before it is saved.
    const saved = () => new Promise((resolve) => setTimeout(resolve, 150));

    const first = await counted(() => flattenProducts(models, [product.entity_id], ['name', 'price']));
    const again = await counted(() => flattenProducts(models, [product.entity_id], ['name', 'price']));
    assert.deepEqual(again.output, first.output);
    assert.ok(again.output[product.entity_id].name && again.output[product.entity_id].price);
    assert.ok(!again.queries.some((sql) => /_varchar/.test(sql)), 'the name comes from Redis');
    assert.ok(again.queries.some((sql) => /_decimal/.test(sql)), 'the price is read from the database');

    const [page, list] = [`/product/${product.entity_id}`, `/category/${link.category_id}`];
    const made = await get(page);
    await get(list);
    await saved();
    const kept = await counted(() => get(page));
    assert.equal(made.statusCode, 200);
    assert.equal(made.headers['x-nodejento-cache'], 'MISS');
    assert.equal(made.headers['x-magento-tags'], `cat_p,cat_p_${product.entity_id}`);
    assert.equal(kept.output.headers['x-nodejento-cache'], 'HIT');
    assert.equal(kept.output.body, made.body);
    assert.match(kept.output.headers['content-type'], /text\/html/);
    assert.equal(kept.queries.length, 0, 'a kept page asks the database nothing');
    assert.equal((await get(list)).headers['x-nodejento-cache'], 'HIT');
    assert.equal((await get(page, { 'hx-request': 'true' })).headers['x-nodejento-cache'], 'MISS', 'a piece for HTMX has a key of its own');
    assert.equal((await get(page, { authorization: 'Bearer x' })).headers['x-nodejento-cache'], undefined, 'made for somebody');
    assert.equal((await get('/product/999999999')).statusCode, 404);
    assert.equal((await get('/product/999999999')).headers['x-nodejento-cache'], 'MISS', 'an unknown product is not kept');

    await magentoClears('symfony', `CAT_P_${product.entity_id}`);
    assert.equal((await get(page)).headers['x-nodejento-cache'], 'MISS', 'Magento has saved the product');
    assert.equal((await get(list)).headers['x-nodejento-cache'], 'MISS', 'the list shows that product');
    await saved();
    await magentoClears('symfony', `CAT_C_P_${link.category_id}`);
    assert.equal((await get(list)).headers['x-nodejento-cache'], 'MISS', 'a product joined the category');
    assert.equal((await get(page)).headers['x-nodejento-cache'], 'HIT');

    await withCaches({ cache, pages: undefined, catalog: new CatalogCache() }, async () => {
      assert.equal((await get(page)).headers['x-nodejento-cache'], undefined, 'CACHE_PAGES=0');
    });
    sequelize.options.logging = false;
  });
  await tidy();
});

test.after(async () => {
  redis.disconnect();
  await getSequelize().close();
});
