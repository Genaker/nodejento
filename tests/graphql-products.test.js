const test = require('node:test');
const assert = require('node:assert/strict');
const { fakeMagento } = require('./helpers');
const { createGraphql } = require('../graphql/app');

// No database: Magento's features (magento/) with fake reads. One simple product, one configurable with three variants.
const store = { store_id: 1, website_id: 1, code: 'default', root_category_id: 2 };
const products = {
  1: { sku: 'BAG', type_id: 'simple', a: { name: 'Bag&trade;', url_key: 'bag', status: 1, visibility: 4, small_image: '/b/a/bag.jpg', image: '/b/a/bag.jpg', meta_title: 'A bag' } },
  2: { sku: 'TEE', type_id: 'configurable', a: { name: 'Tee', url_key: 'tee', status: 1, visibility: 4, small_image: '/t/e/tee.jpg', small_image_label: 'A tee' } },
  21: { sku: 'TEE-S-RED', type_id: 'simple', a: { name: 'Tee-S-Red', status: 1, visibility: 1, small_image: '/t/e/s-red.jpg', color: 50, size: 60 } },
  22: { sku: 'TEE-M-RED', type_id: 'simple', a: { name: 'Tee-M-Red', status: 1, visibility: 1, small_image: '/t/e/m-red.jpg', color: 50, size: 61 } },
  23: { sku: 'TEE-M-BLUE', type_id: 'simple', a: { name: 'Tee-M-Blue', status: 2, visibility: 1, small_image: '/t/e/m-blue.jpg', color: 51, size: 61 } },
  8: { sku: 'SEARCHONLY', type_id: 'simple', a: { name: 'Search only', status: 1, visibility: 3, small_image: '/s.jpg' } },
  3: { sku: 'HIDDEN', type_id: 'simple', a: { name: 'Hidden', status: 1, visibility: 1, small_image: '/h.jpg' } },
  4: { sku: 'OFF', type_id: 'simple', a: { name: 'Off', status: 2, visibility: 4, small_image: '/o.jpg' } },
  5: { sku: 'FILE', type_id: 'downloadable', a: { name: 'File', status: 1, visibility: 4, small_image: '/k.jpg' } },
  6: { sku: 'NOIMAGE', type_id: 'simple', a: { name: 'No image', status: 1, visibility: 4, small_image: 'no_selection' } },
  7: { sku: 'TIERS', type_id: 'simple', a: { name: 'Tiers', status: 1, visibility: 4, small_image: '/t.jpg' } },
};
const prices = { 1: [32, 25.6], 2: [0, 0], 21: [20, 20], 22: [25, 22], 23: [30, 30], 3: [1, 1], 4: [1, 1], 5: [0, 0], 6: [1, 1], 7: [9, 9], 8: [1, 1] };
function fakeDb(overrides = {}, config = {}) {
  const rows = (ids) => ids.filter((id) => products[id]).map((id) => ({ entity_id: id, link_id: id + 100, sku: products[id].sku, type_id: products[id].type_id }));
  return {
    'stores.get': async () => store,
    'stores.config': async (path, _, fallback) => config[path] ?? ({ 'web/secure/base_url': 'https://shop.test/' })[path] ?? fallback,
    'stock.count': async () => 1,
    'stock.isMultiSource': async () => true,
    'products.bySku': async (skus) => rows(Object.keys(products).map(Number).filter((id) => skus.includes(products[id].sku))),
    'products.byId': async (ids) => rows(ids),
    'products.attributes': async (ids, codes) => Object.fromEntries(ids.map((id) => [id, Object.fromEntries(codes.filter((code) => code in products[id].a).map((code) => [code, products[id].a[code]]))])),
    'products.inWebsite': async (ids) => new Set(ids),
    'prices.index': async (ids) => new Map(ids.map((id) => [id, { price: prices[id][0], final_price: prices[id][1], min_price: 20, max_price: 22, tier_price: null }])),
    'stock.status': async (ids) => new Map(ids.map((id) => [id, id === 22 ? 0 : 1])),
    'prices.tiers': async () => new Map([[7, [{ quantity: 5, price: 8, percent: null }, { quantity: 10, price: 6.75, percent: 25 }]]]),
    'prices.withOutdatedRulePrice': async () => new Set(),
    'reviews.summary': async () => new Map([[1, { rating_summary: 67, reviews_count: 3 }]]),
    'configurableProducts.links': async () => new Map([[2, [21, 22, 23]]]),
    'configurableProducts.attributes': async () => new Map([[2, [
      { attribute_id: 93, code: 'color', position: 1, frontend_input: 'select', swatch_input_type: 'visual', label: 'Color' },
      { attribute_id: 155, code: 'size', position: 0, frontend_input: 'select', swatch_input_type: null, label: 'Size' },
    ]]]),
    'configurableProducts.optionValues': async () => new Map([
      [50, { label: 'Red', sort_order: 2, swatch_type: 1, swatch_value: '#ff0000' }], [51, { label: 'Blue', sort_order: 1, swatch_type: 1, swatch_value: '#0000ff' }],
      [60, { label: 'S', sort_order: 1, swatch_type: null }], [61, { label: 'M', sort_order: 2, swatch_type: null }],
    ]),
    ...overrides,
  };
}
const price = 'price_range { minimum_price { regular_price { value currency } final_price { value } } maximum_price { regular_price { value } final_price { value } } }';
const plain = (value) => JSON.parse(JSON.stringify(value));
// These tests need no search index.
const search = { products: async () => { throw new Error('the search index was asked'); } };
const ask = async (skus, fields, { db = fakeDb(), currency, args = '' } = {}) =>
  plain(await createGraphql(fakeMagento(db, search))({ query: `query q($skus: [String]) { products(filter: { sku: { in: $skus } }${args}) { items { ${fields} } } }`, variables: { skus } }, 'default', currency));
const items = async (...args) => (await ask(...args)).data.products.items;

test('a simple product: attributes, price from the index, stock, reviews, image', async () => {
  assert.deepEqual(await items(['BAG'], `__typename uid id sku name url_key url_suffix stock_status short_description { html } rating_summary review_count small_image { url label } price_tiers { quantity } ${price}`), [{
    __typename: 'SimpleProduct', uid: 'MQ==', id: 1, sku: 'BAG', name: 'Bag™', url_key: 'bag', url_suffix: '.html', stock_status: 'IN_STOCK',
    short_description: { html: '' }, rating_summary: 67, review_count: 3,
    // The cache folder is the md5 Magento makes for an image without a size; the label is the stored name.
    small_image: { url: 'https://shop.test/media/catalog/product/cache/74c1057f7991b4edb2bc7bdaa94de933/b/a/bag.jpg', label: 'Bag&trade;' },
    price_tiers: [],
    price_range: { minimum_price: { regular_price: { value: 32, currency: 'USD' }, final_price: { value: 25.6 } }, maximum_price: { regular_price: { value: 32 }, final_price: { value: 25.6 } } },
  }]);
});

test('a configurable product: options, enabled variants, the price of what can be bought', async () => {
  const [tee] = await items(['TEE'], `sku small_image { label } ${price} ... on ConfigurableProduct { configurable_options { uid attribute_uid attribute_id attribute_code position label values { uid label value_index use_default_value swatch_data { __typename value } } } variants { attributes { uid code value_index label } product { sku stock_status ${price} } } }`);
  assert.equal(tee.small_image.label, 'A tee');
  // TEE-M-BLUE is switched off; TEE-M-RED is out of stock and does not count for the price.
  assert.deepEqual(tee.variants.map((variant) => [variant.product.sku, variant.product.stock_status]), [['TEE-S-RED', 'IN_STOCK'], ['TEE-M-RED', 'OUT_OF_STOCK']]);
  assert.deepEqual(tee.price_range.minimum_price, { regular_price: { value: 20, currency: 'USD' }, final_price: { value: 20 } });
  assert.deepEqual(tee.variants[1].attributes, [
    { uid: 'Y29uZmlndXJhYmxlLzkzLzUw', code: 'color', value_index: 50, label: 'Red' },
    { uid: Buffer.from('configurable/155/61').toString('base64'), code: 'size', value_index: 61, label: 'M' },
  ]);
  assert.deepEqual(tee.configurable_options.map((option) => [option.attribute_code, option.attribute_id, option.position, option.label]), [
    ['color', '93', 1, 'Color'], ['size', '155', 0, 'Size'],
  ]);
  assert.equal(tee.configurable_options[0].uid, Buffer.from('configurable/102/93').toString('base64'));
  // Only the values the variants use, in the order of the options.
  assert.deepEqual(tee.configurable_options[0].values, [{ uid: 'Y29uZmlndXJhYmxlLzkzLzUw', label: 'Red', value_index: 50, use_default_value: true, swatch_data: { __typename: 'ColorSwatchData', value: '#ff0000' } }]);
  assert.deepEqual(tee.configurable_options[1].values.map((value) => [value.label, value.swatch_data]), [['S', null], ['M', null]]);
});

test('the product page: meta data, galleries and breadcrumbs, each read once', async () => {
  const calls = { gallery: 0, categories: 0 };
  const attributes = { 3: { name: 'Gear', url_path: 'gear', url_key: 'gear', is_active: 1 }, 4: { name: 'Bags', url_path: 'gear/bags', url_key: 'bags', is_active: 1 } };
  const db = fakeDb({
    'mediaGallery.ofProducts': async () => {
      calls.gallery++;
      return new Map([
        [1, [{ value: '/b/a/bag.jpg', media_type: 'image', label: null, position: 1, disabled: 0 }, { value: '/b/a/back.jpg', media_type: 'image', label: '', position: 2, disabled: 1 }]],
        [21, [{ value: '/t/e/s-red.jpg', media_type: 'image', label: 'Red', position: 1, disabled: 0 }]],
        [3, [{ value: '/v.jpg', media_type: 'external-video', label: null, position: 1, disabled: 0 }]],
      ]);
    },
    'categories.idsOfProducts': async () => {
      calls.categories++;
      return new Map([[1, [4]], [2, [3, 4]]]);
    },
    'categories.rows': async (ids) => ids.map((id) => ({ entity_id: id, path: id === 3 ? '1/2/3' : '1/2/3/4', level: id - 1, position: 1 })),
    'categories.attributes': async (ids) => Object.fromEntries(ids.map((id) => [id, attributes[id]])),
  });
  const gallery = 'media_gallery { __typename url label position disabled ... on ProductImage { types } }';
  const found = await items(['BAG', 'TEE'], `sku meta_title meta_description ${gallery} categories { uid breadcrumbs { category_name category_url_path } } ... on ConfigurableProduct { variants { product { sku ${gallery} } } }`, { db });
  const [tee, bag] = found;
  assert.deepEqual([bag.meta_title, bag.meta_description], ['A bag', null]);
  const base = 'https://shop.test/media/catalog/product/cache/74c1057f7991b4edb2bc7bdaa94de933';
  assert.deepEqual(bag.media_gallery, [
    { __typename: 'ProductImage', url: `${base}/b/a/bag.jpg`, label: 'Bag&trade;', position: 1, disabled: false, types: ['image', 'small_image'] },
    { __typename: 'ProductImage', url: `${base}/b/a/back.jpg`, label: '', position: 2, disabled: true, types: [] },
  ]);
  assert.deepEqual(tee.variants[0].product.media_gallery.map((image) => [image.label, image.types]), [['Red', ['small_image']]]);
  assert.deepEqual(bag.categories, [{ uid: 'NA==', breadcrumbs: [{ category_name: 'Gear', category_url_path: 'gear' }] }]);
  assert.equal(tee.categories.length, 2);
  assert.deepEqual(calls, { gallery: 1, categories: 1 });
  // A list that does not ask for them does not read them.
  await items(['BAG'], 'sku name', { db });
  assert.deepEqual(calls, { gallery: 1, categories: 1 });
});

test('the product page: reviews and custom options', async () => {
  const asked = [];
  const db = fakeDb({
    'reviews.ofProduct': async (...args) => {
      asked.push(args);
      return [{ nickname: 'Chi', title: 'Good', detail: 'Text', created_at: '2026-12-26 16:53:57', average: 66.666 }];
    },
    'products.hasCustomOptions': async () => true,
  });
  const [bag] = await items(['BAG'], 'staged reviews { items { nickname summary text created_at average_rating } }', { db });
  assert.deepEqual(bag, {
    staged: false,
    reviews: { items: [{ nickname: 'Chi', summary: 'Good', text: 'Text', created_at: '2026-12-26 16:53:57', average_rating: 66.67 }] },
  });
  assert.deepEqual(asked, [[1, 1, 20]]);
  assert.deepEqual((await items(['BAG'], 'reviews { items { nickname } }', { db: fakeDb({}, { 'catalog/review/active': '0' }) }))[0].reviews, { items: [] });
});

test('a text search: products by relevance, those visible in search', async () => {
  const asked = [];
  const found = { products: async (args) => { asked.push(args); return { ids: [8, 1], total: 2, categories: [], visibilities: [3, 4], aggregations: () => [] }; } };
  const query = '{ products(search: "bag", filter: {}, sort: { relevance: DESC }) { total_count suggestions { search } items { sku } } }';
  assert.deepEqual(plain(await createGraphql(fakeMagento(fakeDb(), found))({ query }, 'default')).data.products, { total_count: 2, suggestions: [], items: [{ sku: 'SEARCHONLY' }, { sku: 'BAG' }] });
  assert.equal(asked[0].term, 'bag');
  // Nothing found: Magento may have suggestions.
  const nothing = { products: async () => ({ ids: [], total: 0, categories: [], visibilities: [3, 4], aggregations: () => [] }) };
  assert.equal('data' in (await createGraphql(fakeMagento(fakeDb(), nothing))({ query }, 'default')), false);
});

test('only products a shopper can see are listed', async () => {
  assert.deepEqual((await items(['HIDDEN', 'BAG', 'OFF', 'NOPE', 'SEARCHONLY'], 'sku')).map((item) => item.sku), ['BAG']);
  assert.deepEqual(await items(['BAG'], 'sku', { db: fakeDb({ 'products.inWebsite': async () => new Set() }) }), []);
});

test('what is not reproduced exactly is left to Magento', async () => {
  const left = async (...args) => assert.equal('data' in (await ask(...args)), false, JSON.stringify(args[0]));
  await left(['FILE', 'BAG'], 'sku');
  await left(['NOIMAGE'], 'sku small_image { url }');
  assert.deepEqual(await items(['NOIMAGE'], 'sku'), [{ sku: 'NOIMAGE' }]);
  // A price of a catalog rule that Magento's cron did not renew: the index still has it, Magento does not show it.
  await left(['BAG'], 'sku', { db: fakeDb({ 'prices.withOutdatedRulePrice': async () => new Set([1]) }) });
  await left(['BAG'], 'sku', { currency: 'EUR' });
  await left(['BAG'], 'sku', { db: fakeDb({}, { 'tax/display/type': '2' }) });
  await left(['BAG'], 'sku', { db: fakeDb({}, { 'currency/options/default': 'EUR' }) });
  await left(['BAG'], 'sku', { db: fakeDb({ 'stock.count': async () => 2 }) });
  await left(['BAG'], 'sku', { args: ', pageSize: 0' });
  await left(['BAG'], 'sku country_of_manufacture');
  await left(['BAG'], 'sku', { db: fakeDb({}, { 'catalog/magento_catalogpermissions/enabled': '1' }) });
  await left(['BAG'], 'sku', { db: fakeDb({}, { 'btob/website_configuration/sharedcatalog_active': '1' }) });
  const found = await createGraphql(fakeMagento(fakeDb(), search))({ query: '{ products(search: "", filter: { sku: { eq: "BAG" } }) { items { sku } } }' }, 'default');
  assert.equal('data' in found, false);
});

test('the image URL: one base URL is enough, two different ones are left to Magento', async () => {
  const url = async (config) => {
    const answer = await ask(['BAG'], 'small_image { url }', { db: fakeDb({}, { 'web/secure/base_url': '', ...config }) });
    return answer.data?.products.items[0].small_image.url.split('/cache/')[0];
  };
  assert.equal(await url({ 'web/unsecure/base_url': 'http://shop.test/' }), 'http://shop.test/media/catalog/product');
  assert.equal(await url({ 'web/unsecure/base_url': 'http://shop.test/', 'web/unsecure/base_media_url': 'http://cdn.test/' }), 'http://cdn.test/catalog/product');
  assert.equal(await url({ 'web/secure/base_url': 'https://shop.test/', 'web/unsecure/base_url': 'http://shop.test/' }), undefined);
  assert.equal(await url({ 'web/unsecure/base_url': '{{base_url}}' }), undefined);
  assert.equal(await url({}), undefined);
});

test('route does not answer product fields it does not load', async () => {
  const db = {
    ...fakeDb(),
    'stores.homePageIdentifier': async () => 'home',
    'urlRewrites.byRequestPath': async (paths) => (paths[0] !== 'bag.html' ? [] : [{ request_path: 'bag.html', target_path: 'catalog/product/view/id/1', entity_type: 'product', entity_id: 1, redirect_type: 0, store_id: 1 }]),
    'urlRewrites.byTargetPath': async () => null,
    'products.forRoute': async () => ({ sku: 'BAG', type_id: 'simple' }),
  };
  const good = await createGraphql(fakeMagento(db))({ query: '{ route(url: "bag.html") { type relative_url ... on SimpleProduct { uid sku page_layout } } }' }, 'default');
  assert.deepEqual(plain(good.data.route), { type: 'PRODUCT', relative_url: 'bag.html', uid: 'MQ==', sku: 'BAG', page_layout: null });
  const more = await createGraphql(fakeMagento(db))({ query: '{ route(url: "bag.html") { ... on SimpleProduct { sku name } } }' }, 'default');
  assert.equal('data' in more, false);
});

test('tier prices: a price or a percentage, for the regular price', async () => {
  assert.deepEqual((await items(['TIERS'], 'price_tiers { quantity final_price { value currency } discount { amount_off percent_off } }'))[0].price_tiers, [
    { quantity: 5, final_price: { value: 8, currency: 'USD' }, discount: { amount_off: 1, percent_off: 11.11 } },
    { quantity: 10, final_price: { value: 6.75, currency: 'USD' }, discount: { amount_off: 2.25, percent_off: 25 } },
  ]);
  // One for everybody and one for the group: the lower one counts, whichever is first.
  const five = (...list) => fakeDb({ 'prices.tiers': async () => new Map([[7, list.map((value) => ({ quantity: 5, price: value, percent: null }))]]) });
  for (const list of [[8, 7], [7, 8]]) assert.deepEqual((await items(['TIERS'], 'price_tiers { quantity final_price { value } }', { db: five(...list) }))[0].price_tiers, [{ quantity: 5, final_price: { value: 7 } }]);
  assert.equal('data' in (await ask(['TIERS'], 'price_tiers { quantity }', { db: five(8, 7, 6) })), false);
});
