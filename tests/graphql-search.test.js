const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { createClient } = require('../magento/CatalogSearch');
const { fakeMagento } = require('./helpers');
const { NotAnswered } = require('../magento/errors');

// No search engine: `client` records the request and gives a prepared answer.
const store = { store_id: 1, website_id: 3, root_category_id: 2 };
const LAYERS = [
  { attribute_id: 77, code: 'price', input: 'price', position: 0, filterable: 1, label: 'Price' },
  { attribute_id: 93, code: 'color', input: 'select', position: 2, filterable: 1, label: 'Colour' },
  { attribute_id: 95, code: 'sale', input: 'boolean', position: 1, filterable: 1, label: 'Sale' },
  { attribute_id: 96, code: 'size', input: 'select', position: 0, filterable: 2, label: 'Size' },
];
const option = (attribute_id, attribute_code, option_id, label, sort_order) => ({ attribute_id, attribute_code, option_id, label, sort_order });
const OPTIONS = [option(93, 'color', 50, 'Red', 1), option(93, 'color', 49, 'Black', 2), option(93, 'color', 51, 'Blue', 3), option(96, 'size', 60, 'S', 1), option(96, 'size', 61, 'M', 2)];
const db = (overrides = {}, config = {}) => ({
  'stores.config': async (path, _, fallback) => config[path] ?? fallback,
  'layeredNavigation.filterable': async () => LAYERS,
  'layeredNavigation.options': async () => OPTIONS,
  'categories.children': async () => [{ entity_id: 4, parent_id: 3 }, { entity_id: 5, parent_id: 3 }],
  'categories.rows': async (ids) => ids.map((id) => ({ entity_id: id, path: id === 9 ? '1/8/9' : id === 2 ? '1/2' : `1/2/${id}` })),
  'categories.attributes': async (ids) => Object.fromEntries(ids.map((id) => [id, { name: `Category ${id}`, is_active: id === 5 ? 0 : 1 }])),
  ...overrides,
});
const bucket = (key, doc_count) => ({ key, doc_count });
const histogram = (range, ...rows) => ({ [`price_${range}`]: { buckets: rows.map(([key, count]) => bucket(key, count)) } });
const answer = (aggregations = {}, total = 3) => ({
  hits: { total: { value: total }, hits: [{ _id: '8' }, { _id: '4' }] },
  aggregations: {
    price_max: { value: 59 }, ...histogram(1), ...histogram(10, [20, 1], [50, 2]), ...histogram(100, [0, 3]), categories: { buckets: [bucket(2, 3), bucket(3, 3), bucket(4, 2), bucket(5, 1), bucket(9, 1)] },
    layer_color: { buckets: [bucket(49, 2), bucket(50, 1), bucket(999, 1)] }, layer_sale: { buckets: [bucket(1, 1)] }, layer_size: { buckets: [bucket(61, 1)] }, ...aggregations,
  },
});
async function run(args, { reply = answer(), database = db() } = {}) {
  let sent;
  const { search } = fakeMagento(database);
  search.client = async (_, body) => {
    sent = body;
    return reply;
  };
  const page = await search.products({ pageSize: 12, currentPage: 1, withLayers: true, ...args }, store);
  return { page, sent };
}
const gear = { category_uid: { eq: 'Mw==' } };

test('the query is the one Magento sends', async () => {
  const { page, sent } = await run({ filter: { ...gear, color: { in: ['49', '50'] }, price: { from: '20', to: '40' } }, sort: { price: 'DESC' }, currentPage: 3 });
  assert.deepEqual(sent.query.bool.must, [{ terms: { visibility: [2, 4] } }, { terms: { category_ids: [3] } }, { terms: { color: ['49', '50'] } }, { range: { price_0_3: { gte: 20, lte: 40 } } }]);
  assert.deepEqual([sent.from, sent.size, sent.sort[0], sent.sort[1]._script.order], [24, 12, { price_0_3: { order: 'desc' } }, 'desc']);
  assert.deepEqual([page.ids, page.total, page.categories], [[8, 4], 3, [3]]);
});

test('sorting: by position without a wish, products of the same place by id', async () => {
  const sort = async (args) => (await run(args)).sent.sort.map((entry) => (entry._script ? `id ${entry._script.order}` : `${Object.keys(entry)[0]} ${Object.values(entry)[0].order}`));
  assert.deepEqual(await sort({ filter: gear }), ['position_category_3 asc', 'id desc']);
  assert.deepEqual(await sort({ filter: gear, sort: { position: 'DESC' } }), ['position_category_3 desc', 'id desc']);
  assert.deepEqual(await sort({ filter: gear, sort: { name: 'ASC' } }), ['name.sort_name asc', 'id asc']);
  assert.deepEqual(await sort({ filter: { sku: { eq: 'A' } } }), ['id desc']);
});

test('the layers: prices, categories, attributes', async () => {
  const { page } = await run({ filter: gear });
  const layers = Object.fromEntries((await page.aggregations(false)).map((layer) => [layer.attribute_code, layer]));
  assert.deepEqual(Object.keys(layers), ['price', 'category_uid', 'color', 'sale', 'size']);
  assert.deepEqual(layers.price.options, [{ label: '20-30', value: '20_30', count: 1 }, { label: '50-60', value: '50_60', count: 2 }]);
  // Not the root, not a category of another store.
  assert.deepEqual(layers.category_uid.options.map((option) => option.label), ['Category 3', 'Category 4', 'Category 5']);
  assert.equal(layers.category_uid.position, null);
  // In the order of the admin; an option that is gone from the database is shown by its id.
  assert.deepEqual(layers.color, { attribute_code: 'color', label: 'Colour', position: 2, count: 3, options: [{ label: 'Red', value: '50', count: 1 }, { label: 'Black', value: '49', count: 2 }, { label: '999', value: '999', count: 1 }] });
  assert.deepEqual(layers.sale.options, [{ label: 'Yes', value: '1', count: 1 }]);
  // "Filterable (no results)" shows options without products too.
  assert.deepEqual(layers.size.options, [{ label: 'S', value: '60', count: 0 }, { label: 'M', value: '61', count: 1 }]);
  // Only direct children, only active ones.
  const children = (await page.aggregations(true)).find((layer) => layer.attribute_code === 'category_uid');
  assert.deepEqual(children.options.map((option) => option.label), ['Category 4']);
});

test('price ranges are the largest power of ten that gives two of them', async () => {
  const prices = async (aggregations) => (await (await run({ filter: gear }, { reply: answer(aggregations) })).page.aggregations(false)).find((layer) => layer.attribute_code === 'price').options.map((option) => option.value);
  assert.deepEqual(await prices({ price_max: { value: 250 }, ...histogram(100, [0, 5], [200, 1]) }), ['0_100', '200_300']);
  assert.deepEqual(await prices({ price_max: { value: 150 }, ...histogram(100, [100, 6]), ...histogram(10, [110, 5], [150, 1]) }), ['110_120', '150_160']);
  assert.deepEqual(await prices({ price_max: { value: 7 }, ...histogram(1, [7, 1]) }), ['7_8']);
});

test('a text search has the relevance of Magento', async () => {
  const attributes = [{ code: 'name', input: 'text', backend: 'varchar', weight: 5 }, { code: 'sku', input: 'text', backend: 'static', weight: 6 }, { code: 'price', input: 'price', backend: 'decimal', weight: 1 }, { code: 'color', input: 'select', backend: 'int', weight: 1 }];
  const database = db({ 'layeredNavigation.searchable': async () => attributes });
  const { sent, page } = await run({ term: 'a bag for The gym', filter: { color: { eq: '50' } }, sort: { relevance: 'DESC' } }, { database });
  const { should, must, minimum_should_match: minimum } = sent.query.bool;
  assert.deepEqual(should.map((clause) => {
    const [[type, fields]] = Object.entries(clause);
    const [[field, { query, boost }]] = Object.entries(fields);
    return `${type} ${field} ${boost} ${query}`;
  }), [
    'match sku 2 bag The gym', 'match _search 2 bag The gym', 'match name 6 bag The gym', 'match sku 7 bag The gym', 'match color_value 2 bag The gym', 'match _search 2 bag The gym',
    'match_phrase_prefix name 6 bag The gym', 'match_phrase_prefix sku 7 bag The gym',
  ]);
  assert.deepEqual([minimum, must[0].terms.visibility, page.visibilities, Object.keys(sent.sort[0])], [1, [3, 4], [3, 4], ['_score']]);
  assert.deepEqual((await run({ term: 'bag', filter: {}, sort: { price: 'ASC' } }, { database })).sent.sort[0], { price_0_3: { order: 'asc' } });
  for (const term of ['34', '"yoga strap"', 'the', 'x'.repeat(129)]) await assert.rejects(run({ term, filter: {} }, { database }), NotAnswered, term);
  for (const config of [{ 'general/locale/code': 'fr_FR' }, { 'catalog/search/engine': 'opensearch', 'catalog/search/opensearch_minimum_should_match': '75%' }]) await assert.rejects(run({ term: 'bag', filter: {} }, { database: db({ 'layeredNavigation.searchable': async () => attributes }, config) }), NotAnswered);
});

test('no products, no layers', async () => {
  assert.deepEqual(await (await run({ filter: gear }, { reply: answer({}, 0) })).page.aggregations(true), []);
});

test('what is not reproduced is left to Magento', async () => {
  const cases = [
    { filter: { nope: { eq: '1' } } }, { filter: { color: { match: 'red' } } }, { filter: { price: { from: 'x' } } }, { filter: { category_uid: { eq: 'zzz' } } }, { filter: { category_uid: { in: [] } } },
    { filter: gear, sort: { relevance: 'DESC' } }, { filter: gear, sort: { name: 'ASC', price: 'ASC' } }, { filter: { category_uid: { in: ['Mw==', 'NA=='] } }, sort: { position: 'ASC' } },
  ];
  for (const args of cases) await assert.rejects(run(args), NotAnswered, JSON.stringify(args));
  await assert.rejects(run({ filter: gear }, { database: db({}, { 'catalog/layered_navigation/price_range_calculation': 'manual' }) }), NotAnswered);
  await assert.rejects(run({ filter: gear }, { database: db({ 'layeredNavigation.filterable': async () => [{ code: 'weight', input: 'text' }] }) }), NotAnswered);
});

test("options with the same sort_order keep the order read; those of another attribute with the same code are left out", async () => {
  const layers = async (rows) => (await run({ filter: gear }, { database: db({ 'layeredNavigation.options': async () => rows }) })).page.aggregations(false);
  // Red and Black have the same sort_order: Magento's database decides which is first, here it is the order read.
  const color = (await layers([option(93, 'color', 49, 'Black', 1), option(93, 'color', 50, 'Red', 1), option(96, 'size', 60, 'S', 1), option(96, 'size', 61, 'M', 2)])).find((layer) => layer.attribute_code === 'color');
  assert.deepEqual(color.options.map((entry) => entry.label), ['Black', 'Red', '999']);
  // Magento shows this one too: an option of a customer attribute that has the same code.
  assert.deepEqual(await layers([option(7, 'color', 1, 'Male', 0), ...OPTIONS]), await layers(OPTIONS));
});

test('the client: address and index from Magento\'s settings or OPENSEARCH_URL, trouble is not an answer', async () => {
  const seen = [];
  let status = 200;
  const server = http.createServer((req, res) => {
    seen.push([req.url, req.headers.authorization]);
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end('{"ok":true}');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const config = { 'catalog/search/engine': 'opensearch', 'catalog/search/opensearch_server_hostname': '127.0.0.1', 'catalog/search/opensearch_server_port': String(port), 'catalog/search/opensearch_index_prefix': 'shop' };
  try {
    assert.deepEqual(await createClient(db({}, config)['stores.config'], undefined)(store, {}), { ok: true });
    await createClient(db({}, { ...config, 'catalog/search/opensearch_enable_auth': '1' })['stores.config'], `http://user:p%40ss@127.0.0.1:${port}`)(store, {});
    assert.deepEqual(seen, [['/shop_product_1/_search', undefined], ['/shop_product_1/_search', `Basic ${Buffer.from('user:p@ss').toString('base64')}`]]);
    await assert.rejects(createClient(db({}, { ...config, 'catalog/search/opensearch_enable_auth': '1' })['stores.config'], undefined)(store, {}), NotAnswered);
    status = 500;
    await assert.rejects(createClient(db({}, config)['stores.config'], undefined)(store, {}), NotAnswered);
  } finally {
    server.closeAllConnections();
    server.close();
  }
  await assert.rejects(createClient(db({}, config)['stores.config'], undefined)(store, {}), NotAnswered);
});
