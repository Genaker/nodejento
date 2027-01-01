const test = require('node:test');
const assert = require('node:assert/strict');
const { fakeMagento } = require('./helpers');
const { createGraphql } = require('../graphql/app');
const { CacheTags } = require('../cache');

// No database: Magento's features (magento/) with fake reads. BAG is the product asked for; the others are next to it.
const store = { store_id: 1, website_id: 1, code: 'default', root_category_id: 2 };
const products = { 1: 'BAG', 2: 'STRAP', 3: 'BOTTLE', 4: 'SOLD-OUT', 5: 'HIDDEN', 6: 'MAT', 7: 'BALL', 8: 'KIT' };
const rule = (id, apply, categories, more = {}) => ({
  product_id: 1, rule_id: id, apply_to: apply, positions_limit: 0, sort_order: 0, from_date: null, to_date: null, segments: 0,
  actions_serialized: JSON.stringify({ value: '1', aggregator: 'all', conditions: [{ type: 'Magento\\TargetRule\\Model\\Actions\\Condition\\Product\\Attributes', attribute: 'category_ids', operator: '==', value: categories, value_type: 'constant' }] }),
  ...more,
});

function fakeDb({ links = [], rules = [], known = {}, config = {}, inCategories = [] } = {}) {
  const rows = (ids) => ids.filter((id) => products[id]).map((id) => ({ entity_id: id, link_id: id + 100, sku: products[id], type_id: id === 8 ? 'downloadable' : 'simple' }));
  const calls = { rules: 0 };
  return {
    calls,
    'stores.get': async () => store,
    'stores.config': async (path, _, fallback) => config[path] ?? ({ 'web/secure/base_url': 'https://shop.test/', 'catalog/magento_targetrule/related_rotation_mode': 1 })[path] ?? fallback,
    'stock.count': async () => 1,
    'stock.isMultiSource': async () => true,
    'products.bySku': async (skus) => rows(Object.keys(products).map(Number).filter((id) => skus.includes(products[id]))),
    'products.byId': async (ids) => rows(ids),
    'products.attributes': async (ids, codes) => Object.fromEntries(ids.map((id) => [id, Object.fromEntries(Object.entries({ name: products[id], status: 1, visibility: id === 5 ? 1 : 4, small_image: '/i.jpg' }).filter(([code]) => codes.includes(code)))])),
    'products.inWebsite': async (ids) => new Set(ids),
    'prices.index': async (ids) => new Map(ids.map((id) => [id, { price: 10, final_price: 10, min_price: 10, max_price: 10, tier_price: null }])),
    'stock.status': async (ids) => new Map(ids.map((id) => [id, id === 4 ? 0 : 1])),
    'prices.tiers': async () => new Map(),
    'prices.withOutdatedRulePrice': async () => new Set(),
    'reviews.summary': async () => new Map(),
    'configurableProducts.links': async () => new Map(),
    'configurableProducts.attributes': async () => new Map(),
    'configurableProducts.optionValues': async () => new Map(),
    'linkedProducts.links': async (asked, types) => links.filter(([type]) => types.includes(type)).map(([type, linked]) => ({ product_id: asked[0].entity_id, type, linked_id: linked })),
    'targetRules.results': async (type) => new Map(known[type] ? [[1, new Map(Object.entries(known[type]).map(([id, priority]) => [Number(id), priority]))]] : []),
    'targetRules.rules': async (ids, types) => (calls.rules++, rules.filter((entry) => types.includes(entry.apply_to))),
    'targetRules.buyableInCategories': async (categories) => inCategories.filter(([category]) => categories.includes(category)).map(([category, product]) => ({ category_id: category, product_id: product })),
  };
}
const search = { products: async () => { throw new Error('the search index was asked'); } };
const FIELDS = 'related_products { sku } upsell_products { sku } crosssell_products { sku }';
async function ask(db, fields = FIELDS) {
  const cacheTags = new CacheTags();
  const result = JSON.parse(JSON.stringify(await createGraphql(fakeMagento(db, search))({ query: `{ products(filter: { sku: { eq: "BAG" } }) { items { ${fields} } } }` }, 'default', undefined, cacheTags)));
  const item = result.data?.products.items[0];
  return { result, tags: cacheTags.getTags(), lists: item && Object.fromEntries(Object.entries(item).filter(([, list]) => Array.isArray(list)).map(([field, list]) => [field, list.map((product) => product.sku)])) };
}

test('the products chosen in the admin, in their order, each kind on its own', async () => {
  const { lists, tags } = await ask(fakeDb({ links: [[1, 3], [1, 2], [4, 6], [5, 7]] }));
  assert.deepEqual(lists, { related_products: ['BOTTLE', 'STRAP'], upsell_products: ['MAT'], crosssell_products: ['BALL'] });
  // Every product of the answer can clear it.
  assert.deepEqual(tags, ['cat_p', 'cat_p_1', 'cat_p_3', 'cat_p_2', 'cat_p_6', 'cat_p_7']);
});

test('what a guest cannot see or buy is left out; sold out stays when the shop shows it', async () => {
  const links = [[1, 4], [1, 5], [1, 2]];
  assert.deepEqual((await ask(fakeDb({ links }), 'related_products { sku }')).lists.related_products, ['STRAP']);
  // Magento's own resolver asks whether it can be bought, whatever the setting says.
  assert.deepEqual((await ask(fakeDb({ links, config: { 'cataloginventory/options/show_out_of_stock': '1' } }), 'related_products { sku }')).lists.related_products, ['STRAP']);
});

test('products of the rules come first, by priority and id, without the product itself', async () => {
  const db = fakeDb({
    links: [[1, 2]],
    rules: [rule(10, 1, '7', { sort_order: 2 }), rule(11, 1, '8', { sort_order: 1, positions_limit: 1 })],
    inCategories: [[7, 3], [7, 1], [7, 6], [8, 7], [8, 6]],
  });
  assert.deepEqual((await ask(db, 'related_products { sku }')).lists.related_products, ['BALL', 'BOTTLE', 'MAT', 'STRAP']);
});

test("with Magento's cache its own list is taken and the rules are not read", async () => {
  const db = fakeDb({ rules: [rule(10, 1, '7')], inCategories: [[7, 3]], known: { 1: { 6: 0, 7: 0 }, 2: { 2: 0 }, 3: { 3: 0 } } });
  assert.deepEqual((await ask(db)).lists, { related_products: ['MAT', 'BALL'], upsell_products: ['STRAP'], crosssell_products: ['BOTTLE'] });
  assert.equal(db.calls.rules, 0);
});

test('"chosen only" reads no rules, "rules only" no chosen products', async () => {
  const setup = { links: [[1, 2]], rules: [rule(10, 1, '7')], inCategories: [[7, 3]] };
  const behavior = (value) => ({ 'catalog/magento_targetrule/related_position_behavior': value });
  assert.deepEqual((await ask(fakeDb({ ...setup, config: behavior(1) }), 'related_products { sku }')).lists.related_products, ['STRAP']);
  assert.deepEqual((await ask(fakeDb({ ...setup, config: behavior(2) }), 'related_products { sku }')).lists.related_products, ['BOTTLE']);
});

test('what is not reproduced is not answered: other rules, a weighted order, a downloadable product in the list', async () => {
  const unanswered = async (db) => assert.equal('data' in (await ask(db, 'related_products { sku }')).result, false);
  const inCategories = [[7, 3]];
  for (const more of [{ from_date: '2026-01-01' }, { segments: 1 }, { actions_serialized: '{"value":"1","aggregator":"all","conditions":[{"type":"Magento\\\\TargetRule\\\\Model\\\\Actions\\\\Condition\\\\Product\\\\Attributes","attribute":"price","operator":">","value":"5","value_type":"constant"}]}' }]) {
    await unanswered(fakeDb({ rules: [rule(10, 1, '7', more)], inCategories }));
  }
  await unanswered(fakeDb({ rules: [rule(10, 1, '7')], inCategories, config: { 'catalog/magento_targetrule/related_rotation_mode': 2 } }));
  await unanswered(fakeDb({ links: [[1, 8]] }));
});

test('a list that is not asked for is not read', async () => {
  const db = fakeDb({ links: [[1, 2]] });
  db['linkedProducts.links'] = async () => { throw new Error('links were read'); };
  assert.deepEqual((await ask(db, 'sku')).result.data.products.items, [{ sku: 'BAG' }]);
});
