const test = require('node:test');
const assert = require('node:assert/strict');
const { createGraphql } = require('../graphql/app');
const { fakeMagento } = require('./helpers');

// Bundles, grouped products and gift cards. No database: Magento's features (magento/) with fake reads.
// The numbers are those Magento 2.4.8 gave for products made like these.
const store = { store_id: 1, website_id: 1, code: 'default', root_category_id: 2 };
const row = (id, sku, type, prices, more = {}) => ({ id, sku, type, prices, stock: 1, a: {}, ...more });
const PRODUCTS = [
  row(1, 'BAG', 'simple', [34, 34]), row(2, 'PACK', 'simple', [32, 32]), row(3, 'BOTTLE', 'simple', [7, 7]), row(4, 'BALL', 'simple', [12, 12]),
  row(5, 'SALE', 'simple', [30, 21]), row(6, 'GONE', 'simple', [9, 9], { stock: 0 }), row(7, 'TIER', 'simple', [20, 20]),
];
const option = (id, required, type) => ({ option_id: id, required, type, position: id, title: `Option ${id}` });
const part = (id, option_id, product_id, qty = 1, price = 0, percent = 0) => ({ selection_id: id, option_id, product_id, position: id, is_default: 0, selection_price_type: percent, selection_price_value: price, selection_qty: qty, selection_can_change_qty: 1, website_price: null });

function shop(products, reads = {}, config = {}) {
  const all = new Map([...PRODUCTS, ...products].map((product) => [product.id, product]));
  const rows = (ids) => ids.filter((id) => all.has(id)).map((id) => ({ entity_id: id, link_id: id + 100, sku: all.get(id).sku, type_id: all.get(id).type }));
  return fakeMagento({
    'stores.get': async () => store,
    'stores.config': async (path, _, fallback) => config[path] ?? ({ 'web/secure/base_url': 'https://shop.test/' })[path] ?? fallback,
    'stock.count': async () => 1,
    'stock.isMultiSource': async () => true,
    'products.bySku': async (skus) => rows([...all.values()].filter((product) => skus.includes(product.sku)).map((product) => product.id)),
    'products.byId': async (ids) => rows(ids),
    'products.attributes': async (ids, codes) => Object.fromEntries(ids.map((id) => [id, Object.fromEntries(Object.entries({ name: `${all.get(id).sku}&trade;`, status: 1, visibility: 4, small_image: '/i.jpg', ...all.get(id).a }).filter(([code]) => codes.includes(code)))])),
    'products.inWebsite': async (ids) => new Set(ids),
    'prices.index': async (ids) => new Map(ids.map((id) => [id, { price: all.get(id).prices[0], final_price: all.get(id).prices[1], min_price: all.get(id).prices[2] ?? all.get(id).prices[1], max_price: all.get(id).prices[3] ?? all.get(id).prices[1] }])),
    'prices.tiers': async (ids) => new Map(ids.filter((id) => id === 7).map((id) => [id, [{ quantity: 5, price: 18, percent: null }]])),
    'prices.withOutdatedRulePrice': async () => new Set(),
    'stock.status': async (ids) => new Map(ids.map((id) => [id, all.get(id).stock])),
    'reviews.summary': async () => new Map(),
    'configurableProducts.links': async () => new Map(),
    'configurableProducts.attributes': async () => new Map(),
    'configurableProducts.optionValues': async () => new Map(),
    'bundleProducts.options': async (bundles) => bundles.flatMap((bundle) => (all.get(bundle.entity_id).options || []).map((entry) => ({ ...entry, parent: bundle.entity_id }))),
    'bundleProducts.selections': async (bundles) => bundles.flatMap((bundle) => (all.get(bundle.entity_id).parts || []).map((entry) => ({ ...entry, parent: bundle.entity_id }))),
    'linkedProducts.links': async (groups) => groups.flatMap((group) => (all.get(group.entity_id).links || []).map(([type, linked_id, position]) => ({ product_id: group.entity_id, type, linked_id, position }))),
    'giftCards.amounts': async (cards) => new Map(cards.map((card) => [card.entity_id, (all.get(card.entity_id).amounts || []).map((value, index) => ({ value_id: index + 1, website_id: 0, value, attribute_id: 135, website_value: value }))])),
    ...reads,
  }, { products: async () => { throw new Error('the search index was asked'); } });
}
const RANGE = 'price_range { minimum_price { regular_price { value } final_price { value } } maximum_price { regular_price { value } final_price { value } } }';
const prices = ({ price_range: { minimum_price: min, maximum_price: max } }) => [min.regular_price.value, min.final_price.value, max.regular_price.value, max.final_price.value];
async function ask(product, fields, ...rest) {
  const result = JSON.parse(JSON.stringify(await createGraphql(shop([product], ...rest))({ query: `{ products(filter: { sku: { eq: "${product.sku}" } }) { items { ${fields} } } }` }, 'default')));
  return result.data?.products.items[0];
}

const FIXED = row(50, 'FIXED', 'bundle', [50, 50, 55, 78.5], {
  a: { price_type: 1, sku_type: 1, weight_type: 1 },
  options: [option(1, 1, 'select'), option(2, 0, 'checkbox'), option(3, 0, 'multi')],
  parts: [part(1, 1, 1, 1, 5), part(2, 1, 2, 1, 10, 1), part(3, 2, 3, 2, 3), part(4, 2, 4, 1, 20, 1), part(5, 3, 1, 1, 0), part(6, 3, 2, 3, 2.5)],
});
const DYNAMIC = row(51, 'DYNAMIC', 'bundle', [0, 0, 34, 71], { a: { price_type: 0 }, options: [option(1, 1, 'radio'), option(2, 0, 'checkbox')], parts: [part(1, 1, 1), part(2, 1, 2, 2), part(3, 2, 3)] });

test('a bundle with a fixed price: its own price, and fixed or percent additions for the parts', async () => {
  const bundle = await ask(FIXED, `__typename stock_status ${RANGE} ... on BundleProduct { dynamic_price dynamic_sku price_view ship_bundle_items items { uid title required type options { uid quantity price price_type can_change_quantity label product { sku name stock_status } } } }`);
  assert.deepEqual(prices(bundle), [55, 55, 78.5, 78.5]);
  // Multi Source Inventory: Magento says this of every bundle in the catalog.
  assert.deepEqual([bundle.__typename, bundle.stock_status, bundle.dynamic_price, bundle.dynamic_sku, bundle.price_view, bundle.ship_bundle_items], ['BundleProduct', 'OUT_OF_STOCK', false, false, 'PRICE_RANGE', 'TOGETHER']);
  assert.deepEqual(bundle.items.map((item) => [item.uid, item.title, item.required, item.type, item.options.length]), [['YnVuZGxlLzE=', 'Option 1', true, 'select', 2], ['YnVuZGxlLzI=', 'Option 2', false, 'checkbox', 2], ['YnVuZGxlLzM=', 'Option 3', false, 'multi', 2]]);
  // The label is the name as it is stored, the product has it decoded.
  assert.deepEqual(bundle.items[1].options[0], { uid: Buffer.from('bundle/2/3/2').toString('base64'), quantity: 2, price: 3, price_type: 'FIXED', can_change_quantity: true, label: 'BOTTLE&trade;', product: { sku: 'BOTTLE', name: 'BOTTLE™', stock_status: 'IN_STOCK' } });
  assert.equal(bundle.items[1].options[1].price_type, 'PERCENT');
});

test('a bundle with a dynamic price costs what its parts cost', async () => {
  assert.deepEqual(prices(await ask(DYNAMIC, RANGE)), [34, 34, 71, 71]);
  assert.equal((await ask(DYNAMIC, 'stock_status', { 'stock.isMultiSource': async () => false })).stock_status, 'IN_STOCK');
  // A special price is a percentage, also of a fixed price and its additions.
  const special = { ...DYNAMIC, prices: [0, 0, 30.6, 34.2], a: { price_type: 0, special_price: 90 }, options: [option(1, 1, 'select')], parts: [part(1, 1, 1), { ...part(2, 1, 5), product_id: 8 }] };
  assert.deepEqual(prices(await ask({ ...special, parts: [part(1, 1, 1)], prices: [0, 0, 30.6, 30.6] }, RANGE)), [34, 30.6, 34, 30.6]);
  const fixed = { ...FIXED, prices: [50, 40, 40, 44], a: { price_type: 1, special_price: 80 }, options: [option(1, 1, 'radio')], parts: [part(1, 1, 1, 1, 5), part(2, 1, 2)] };
  assert.deepEqual(prices(await ask(fixed, RANGE)), [50, 40, 55, 44]);
  // At every option Magento shows the sum of the parts, also for a fixed price.
  assert.deepEqual(prices((await ask(fixed, `... on BundleProduct { items { ${RANGE} } }`)).items[0]), [32, 25.6, 34, 27.2]);
});

test('a bundle: sold out parts are left out, nothing required still costs one part, a part has its tier price', async () => {
  const mix = { ...DYNAMIC, prices: [0, 0, 7, 49], options: [option(1, 1, 'select')], parts: [part(1, 1, 6), part(2, 1, 3), part(3, 1, 5, 2)] };
  const bundle = await ask({ ...mix, prices: [0, 0, 7, 42] }, `${RANGE} ... on BundleProduct { items { options { product { sku } } } }`);
  assert.deepEqual(prices(bundle), [7, 7, 60, 42]);
  assert.deepEqual(bundle.items[0].options.map((entry) => entry.product.sku), ['BOTTLE', 'SALE']);
  const optional = { ...DYNAMIC, prices: [0, 0, 7, 46], options: [option(1, 0, 'radio'), option(2, 0, 'checkbox')], parts: [part(1, 1, 4), part(2, 1, 3), part(3, 2, 1)] };
  assert.deepEqual(prices(await ask(optional, RANGE)), [7, 7, 46, 46]);
  // The index does not know that five of TIER cost 18 each.
  const tier = { ...DYNAMIC, prices: [0, 0, 34, 100], options: [option(1, 1, 'radio')], parts: [part(1, 1, 7, 5), part(2, 1, 1)] };
  assert.deepEqual(prices(await ask(tier, RANGE)), [34, 34, 100, 90]);
});

test('a bundle that is not understood is left to Magento', async () => {
  // Another price in the index than the one worked out: a rule, a tax, something unknown.
  assert.equal(await ask({ ...DYNAMIC, prices: [0, 0, 30, 71] }, 'sku'), undefined);
  assert.equal(await ask({ ...DYNAMIC, parts: [] }, 'sku'), undefined);
  assert.equal(await ask({ ...DYNAMIC, parts: DYNAMIC.parts.map((entry) => ({ ...entry, website_price: 1 })) }, 'sku'), undefined);
  // A shop that shows sold out products treats a sold out part in another way.
  const soldOut = { ...DYNAMIC, parts: [...DYNAMIC.parts, part(4, 2, 6)] };
  assert.equal((await ask(soldOut, 'sku')).sku, 'DYNAMIC');
  assert.equal(await ask(soldOut, 'sku', {}, { 'cataloginventory/options/show_out_of_stock': '1' }), undefined);
});

test('a grouped product: the cheapest part, sold out parts left out, links by type', async () => {
  const group = row(60, 'GROUP', 'grouped', [null, null], { links: [[1, 1, 1], [3, 1, 1], [3, 6, 2], [3, 5, 3], [5, 2, null], [4, 3, 0]] });
  const found = await ask(group, `stock_status ${RANGE} ... on GroupedProduct { items { product { sku ${RANGE} } } product_links { linked_product_sku position link_type } }`);
  // The cheapest regular and the cheapest final price can be of two parts.
  assert.deepEqual(prices(found), [30, 21, 30, 21]);
  assert.deepEqual(found.items.map((item) => item.product.sku), ['BAG', 'SALE']);
  assert.deepEqual(found.product_links.map((link) => [link.linked_product_sku, link.position, link.link_type]), [['BAG', 1, 'related'], ['PACK', 0, 'crosssell'], ['BOTTLE', 0, 'upsell'], ['BAG', 1, 'associated'], ['SALE', 3, 'associated']]);
  assert.equal(await ask({ ...group, links: [[3, 6, 1]] }, 'sku'), undefined);
});

test('gift cards: amounts, an open amount, and the fields a shopper fills in', async () => {
  const FIELDS = `${RANGE} ... on GiftCardProduct { giftcard_type allow_message is_redeemable is_returnable message_max_length allow_open_amount open_amount_min open_amount_max giftcard_amounts { value website_value } gift_card_options { __typename uid title sort_order required } }`;
  const card = (a, amounts) => row(70, 'CARD', 'giftcard', [null, 25], { a, amounts });
  const physical = await ask(card({ giftcard_type: 1, allow_open_amount: 0, allow_message: 0, is_returnable: 2 }, [25, 50]), FIELDS);
  assert.deepEqual(prices(physical), [0, 25, 0, 25]);
  assert.deepEqual([physical.giftcard_type, physical.allow_message, physical.is_redeemable, physical.is_returnable, physical.message_max_length, physical.allow_open_amount, physical.open_amount_min], ['PHYSICAL', false, null, '2', 255, false, null]);
  assert.deepEqual(physical.gift_card_options.map((entry) => entry.title), ['Sender Name', 'Sender Email', 'Message']);
  const open = await ask(card({ giftcard_type: 2, allow_open_amount: 1, open_amount_min: '10.0000' }, [40]), FIELDS);
  assert.deepEqual([prices(open), open.open_amount_min, open.gift_card_options.at(-1)], [[0, 40, 0, 40], 10, { __typename: 'CustomizableFieldOption', uid: Buffer.from('giftcard/custom_giftcard_amount').toString('base64'), title: 'Custom Giftcard Amount', sort_order: 5, required: false }]);
  // One amount and nothing to type in: the card has a price of its own.
  assert.deepEqual(prices(await ask(card({ giftcard_type: 0 }, [15]), FIELDS)), [15, 15, 15, 15]);
  const none = await ask(card({ giftcard_type: 0, allow_open_amount: 1 }, []), FIELDS, {}, { 'giftcard/general/allow_message': '0' });
  assert.deepEqual([prices(none), none.gift_card_options.map((entry) => [entry.title, entry.required]).slice(-2)], [[0, 0, 0, 0], [['Recipient Email', true], ['Custom Giftcard Amount', true]]]);
});
