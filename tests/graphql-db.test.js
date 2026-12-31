// The GraphQL server on a real database: the Luma demo store that CI loads, as it is (Open Source,
// entity_id) and in the layout of Adobe Commerce (row_id, tests/fixtures/to-commerce.js).
// Without a database these tests are skipped; with another store they are skipped too.
const test = require('node:test');
const assert = require('node:assert/strict');
const { QueryTypes } = require('sequelize');
const { getSequelize, getLiteModels } = require('../config/db');
const { createApp } = require('../graphql/app');
const { Magento, EAV_MODELS } = require('../magento');
const { skipUnlessDbReachable } = require('./helpers');

let app;
const select = (sql) => getSequelize().query(sql, { type: QueryTypes.SELECT });
const uid = (id) => Buffer.from(String(id)).toString('base64');

// Through HTTP, as a gateway asks.
async function ask(query, variables, headers = {}) {
  app ||= createApp(new Magento(getSequelize(), getLiteModels(EAV_MODELS)));
  const response = await app.inject({ method: 'POST', url: '/graphql', headers: { store: 'default', ...headers }, payload: { query, variables } });
  assert.equal(response.statusCode, 200);
  return response.json();
}

function onDemoStore(name, run) {
  test(name, async (t) => {
    if (!(await skipUnlessDbReachable(t))) return;
    const [{ total }] = await select("SELECT COUNT(DISTINCT sku) AS total FROM catalog_product_entity WHERE sku IN ('24-MB01', 'MH01')");
    if (Number(total) !== 2) {
      t.skip('not the Luma demo store');
      return;
    }
    await run();
  });
}

const ROUTE = `query route($url: String!) { route(url: $url) { __typename type relative_url redirect_code
  ... on CategoryTree { uid } ... on CmsPage { identifier } ${['Simple', 'Configurable', 'Bundle', 'Downloadable', 'Grouped'].map((type) => `... on ${type}Product { uid sku }`).join(' ')} } }`;

onDemoStore('route: every URL of the store leads to its entity', async () => {
  const rows = await select('SELECT request_path, entity_type, entity_id FROM url_rewrite WHERE store_id = 1 AND redirect_type = 0 ORDER BY url_rewrite_id');
  assert.ok(rows.length > 200, `only ${rows.length} URLs`);
  for (const row of rows) {
    const { data, errors } = await ask(ROUTE, { url: row.request_path });
    assert.equal(errors, undefined, `${row.request_path}: ${JSON.stringify(errors)}`);
    assert.equal(data.route.type, row.entity_type.toUpperCase().replace('-', '_'));
    assert.equal(data.route.relative_url, row.request_path);
    assert.equal(data.route.redirect_code, 0);
    if (row.entity_type !== 'cms-page') assert.equal(data.route.uid, uid(row.entity_id));
  }
});

onDemoStore('route: the home page, an unknown URL, the last slash, an unknown store', async () => {
  assert.equal((await ask(ROUTE, { url: '/' })).data.route.identifier, 'home');
  assert.deepEqual(await ask(ROUTE, { url: 'no-such-page' }), { data: { route: null } });
  const slash = (await ask(ROUTE, { url: 'gear/bags.html/' })).data.route;
  assert.deepEqual([slash.redirect_code, slash.relative_url, slash.uid], [301, 'gear/bags.html', uid(4)]);
  assert.equal('data' in (await ask(ROUTE, { url: 'gear/bags.html' }, { store: 'nope' })), false);
});

onDemoStore('categoryList: the tree, the breadcrumbs and the product counts', async () => {
  const { data } = await ask(`query c($uid: String) { categoryList(filters: { category_uid: { eq: $uid } }) {
    uid name url_path url_suffix children_count breadcrumbs { category_url_path } children { name products { total_count } } } }`, { uid: uid(3) });
  assert.deepEqual(data.categoryList, [{
    uid: uid(3), name: 'Gear', url_path: 'gear', url_suffix: '.html', children_count: '3', breadcrumbs: null,
    children: [
      { name: 'Bags', products: { total_count: 14 } },
      { name: 'Fitness Equipment', products: { total_count: 11 } },
      { name: 'Watches', products: { total_count: 9 } },
    ],
  }]);
});

onDemoStore('products: every simple and configurable product that is visible', async () => {
  const link = 'row_id' in (await getSequelize().getQueryInterface().describeTable('catalog_product_entity')) ? 'row_id' : 'entity_id';
  const rows = await select(`SELECT e.sku, e.type_id, p.price, p.final_price, p.min_price FROM catalog_product_entity e
    JOIN catalog_product_entity_int v ON v.${link} = e.${link} AND v.store_id = 0 AND v.value <> 1
    JOIN eav_attribute a ON a.attribute_id = v.attribute_id AND a.entity_type_id = 4 AND a.attribute_code = 'visibility'
    JOIN catalog_product_index_price p ON p.entity_id = e.entity_id AND p.customer_group_id = 0 AND p.website_id = 1
    WHERE e.type_id IN ('simple', 'configurable') ORDER BY e.entity_id`);
  assert.ok(rows.length > 150, `only ${rows.length} products`);
  const query = `query p($skus: [String]) { products(filter: { sku: { in: $skus } }, pageSize: 50) { items { __typename sku name url_key small_image { url }
    price_range { minimum_price { regular_price { value currency } final_price { value } } }
    ... on ConfigurableProduct { configurable_options { attribute_code values { label } } variants { attributes { code label } product { sku } } } } } }`;
  for (let i = 0; i < rows.length; i += 50) {
    const batch = rows.slice(i, i + 50);
    const { data, errors } = await ask(query, { skus: batch.map((row) => row.sku) });
    assert.equal(errors, undefined, JSON.stringify(errors));
    const items = new Map(data.products.items.map((item) => [item.sku, item]));
    for (const row of batch) {
      const item = items.get(row.sku);
      assert.ok(item, `${row.sku} is missing`);
      assert.ok(item.name && item.url_key, row.sku);
      assert.match(item.small_image.url, /^http:\/\/localhost\/media\/catalog\/product\/cache\/[0-9a-f]{32}\/.+/);
      const { regular_price: regular, final_price: final } = item.price_range.minimum_price;
      assert.equal(regular.currency, 'USD');
      if (row.type_id === 'simple') assert.deepEqual([regular.value, final.value], [Number(row.price), Number(row.final_price)], row.sku);
      else {
        assert.equal(final.value, Number(row.min_price), row.sku);
        assert.ok(item.variants.length, row.sku);
        for (const variant of item.variants) assert.equal(variant.attributes.length, item.configurable_options.length, variant.product.sku);
      }
    }
  }
});

onDemoStore('products: the name is the one of the version active now', async () => {
  const { data } = await ask('{ products(filter: { sku: { in: ["24-MB01", "24-WB05"] } }) { items { sku name } } }');
  assert.deepEqual(data.products.items.sort((a, b) => a.sku.localeCompare(b.sku)), [{ sku: '24-MB01', name: 'Joust Duffle Bag' }, { sku: '24-WB05', name: 'Savvy Shoulder Tote' }]);
});

onDemoStore('products: galleries and breadcrumbs of the product page', async () => {
  const { data } = await ask('{ products(filter: { sku: { eq: "MH01" } }) { items { media_gallery { url position ... on ProductImage { types } } categories { breadcrumbs { category_url_path } } ... on ConfigurableProduct { variants { product { media_gallery { url } } } } } } }');
  const [hoodie] = data.products.items;
  assert.deepEqual(hoodie.media_gallery.map((image) => [/mh01-gray_[a-z]+1?/.exec(image.url)[0], image.position]), [['mh01-gray_main', 1], ['mh01-gray_alt1', 2], ['mh01-gray_back', 3]]);
  assert.deepEqual(hoodie.media_gallery[0].types, ['image', 'small_image', 'thumbnail']);
  assert.ok(hoodie.variants.every((variant) => variant.product.media_gallery.length));
  const crumbs = hoodie.categories.map((category) => (category.breadcrumbs || []).map((crumb) => crumb.category_url_path).join(' > '));
  assert.ok(crumbs.includes('men > men/tops-men'), crumbs.join(' | '));
});

onDemoStore('products: reviews', async () => {
  const { data, errors } = await ask('{ products(filter: { sku: { eq: "24-MB01" } }) { items { staged reviews { items { nickname created_at average_rating } } } } }');
  assert.equal(errors, undefined, JSON.stringify(errors));
  const [bag] = data.products.items;
  assert.deepEqual(bag.reviews.items.map((review) => [review.nickname, review.average_rating]).sort(), [['Chi', 40], ['Filiberto', 60]]);
  assert.match(bag.reviews.items[0].created_at, /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/);
});

onDemoStore('CMS pages and blocks', async () => {
  const pages = await select('SELECT DISTINCT identifier, title FROM cms_page WHERE is_active = 1');
  assert.ok(pages.length >= 5, `only ${pages.length} pages`);
  for (const { identifier, title } of pages) {
    const { data, errors } = await ask('query p($id: String) { cmsPage(identifier: $id) { identifier url_key title page_layout } }', { id: identifier });
    assert.equal(errors, undefined, `${identifier}: ${JSON.stringify(errors)}`);
    assert.deepEqual([data.cmsPage.identifier, data.cmsPage.url_key, data.cmsPage.title], [identifier, identifier, title]);
  }
  const blocks = (await select('SELECT identifier FROM cms_block WHERE is_active = 1 ORDER BY block_id')).map((row) => row.identifier).slice(0, 3).reverse();
  const { data } = await ask('query b($ids: [String]) { cmsBlocks(identifiers: $ids) { items { identifier title } } }', { ids: blocks });
  assert.deepEqual(data.cmsBlocks.items.map((item) => item.identifier), blocks);
  assert.equal('data' in (await ask('{ cmsPage(identifier: "no-such-page") { title } }')), false);
  assert.equal('data' in (await ask('{ cmsBlocks(identifiers: ["no-such-block"]) { items { title } } }')), false);
});

onDemoStore('products: a grouped product in a list', async () => {
  const { data } = await ask('{ products(filter: { sku: { eq: "24-WG085_Group" } }) { items { __typename sku price_range { minimum_price { final_price { value } } maximum_price { final_price { value } } } } } }');
  assert.deepEqual(data.products.items[0], { __typename: 'GroupedProduct', sku: '24-WG085_Group', price_range: { minimum_price: { final_price: { value: 14 } }, maximum_price: { final_price: { value: 14 } } } });
});

onDemoStore('products: a special price, the options of a hoodie, what is left out', async () => {
  const query = `query p($skus: [String]) { products(filter: { sku: { in: $skus } }) { items { sku review_count rating_summary
    price_range { minimum_price { regular_price { value } final_price { value } } }
    ... on ConfigurableProduct { variants { product { sku } } configurable_options { attribute_code label values { label swatch_data { __typename value } } } } } } }`;
  const [bag] = (await ask(query, { skus: ['24-WB05'] })).data.products.items;
  assert.deepEqual(bag.price_range.minimum_price, { regular_price: { value: 32 }, final_price: { value: 24 } });
  const [hoodie] = (await ask(query, { skus: ['MH01'] })).data.products.items;
  assert.equal(hoodie.variants.length, 15);
  assert.deepEqual(hoodie.configurable_options.map((option) => [option.attribute_code, option.values.length]), [['color', 3], ['size', 5]]);
  assert.deepEqual(hoodie.configurable_options[0].values[0], { label: 'Black', swatch_data: { __typename: 'ColorSwatchData', value: '#000000' } });
  // A variant is not sold on its own; a downloadable product is left to Magento.
  assert.deepEqual(await ask(query, { skus: ['MH01-XS-Black', 'nope'] }), { data: { products: { items: [] } } });
  assert.equal('data' in (await ask(query, { skus: ['240-LV04'] })), false);
});

test.after(async () => {
  await app?.close();
  await getSequelize().close();
});
