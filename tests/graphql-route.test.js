const test = require('node:test');
const assert = require('node:assert/strict');
const { fakeMagento } = require('./helpers');
const { createApp } = require('../graphql/app');
const { NotAnswered } = require('../magento/errors');

// No database: Magento's features (magento/) with fake reads.
const store = { store_id: 1, website_id: 1, code: 'default' };
const row = (request_path, target_path, entity_type, entity_id, redirect_type = 0) => ({ request_path, target_path, entity_type, entity_id, redirect_type, store_id: 1 });
function fakeDb(overrides = {}) {
  const rewrites = [
    row('gear/bags.html', 'catalog/category/view/id/4', 'category', 4),
    row('bag.html', 'catalog/product/view/id/8', 'product', 8),
    row('about-us', 'cms/page/view/page_id/5', 'cms-page', 5),
    row('homepage', 'cms/page/view/page_id/2', 'cms-page', 2),
    row('old-bag.html', 'bag.html', 'product', 8, 301),
    row('older-bag.html', 'old-bag.html', 'custom', 0, 302),
    row('promo', 'https://example.com/sale', 'custom', 0, 301),
    row('hidden', 'cms/page/view/page_id/9', 'cms-page', 9),
    row('odd.html', 'catalog/product/view/id/7', 'product', 7),
  ];
  return {
    'stores.get': async (code) => (!code || code === 'default' ? store : null),
    'stores.homePageIdentifier': async () => 'homepage',
    'urlRewrites.byRequestPath': async (paths) => rewrites.filter((rewrite) => paths.includes(rewrite.request_path)),
    'urlRewrites.byTargetPath': async (path) => rewrites.find((rewrite) => rewrite.target_path === path) || null,
    'products.forRoute': async (id) => ({ 8: { sku: '24-WB01', type_id: 'configurable', page_layout: '1column' }, 7: { sku: 'X', type_id: 'subscription' } })[id] || null,
    'stores.config': async (path, _, fallback) => fallback,
    'categories.rows': async (ids) => ids.filter((id) => id === 4).map((id) => ({ entity_id: id, parent_id: 3, path: '1/2/3/4', level: 3, position: 1 })),
    'categories.attributes': async (ids) => Object.fromEntries(ids.map((id) => [id, { display_mode: 'PRODUCTS', is_active: 1 }])),
    'cms.pageById': async (id) => ({ 5: { identifier: 'about-us', page_layout: '1column', is_active: 1 }, 2: { identifier: 'homepage', page_layout: null, is_active: 1 }, 9: { identifier: 'hidden', is_active: 0 } })[id] || null,
    ...overrides,
  };
}
const route = (url, db = fakeDb()) => fakeMagento(db).urlRewrites.route(url, store);

test('a category, a product and a CMS page', async () => {
  const { __typename, uid, display_mode, page_layout, relative_url, redirect_code, type } = await route('gear/bags.html');
  assert.deepEqual({ __typename, uid, display_mode, page_layout, relative_url, redirect_code, type }, {
    __typename: 'CategoryTree', uid: 'NA==', display_mode: 'PRODUCTS', page_layout: null,
    relative_url: 'gear/bags.html', redirect_code: 0, type: 'CATEGORY',
  });
  assert.deepEqual(await route('bag.html'), {
    __typename: 'ConfigurableProduct', uid: 'OA==', sku: '24-WB01', page_layout: '1column',
    relative_url: 'bag.html', redirect_code: 0, type: 'PRODUCT',
  });
  assert.deepEqual(await route('about-us'), {
    __typename: 'CmsPage', page_id: 5, identifier: 'about-us', page_layout: '1column',
    relative_url: 'about-us', redirect_code: 0, type: 'CMS_PAGE',
  });
});

test('an unknown URL is null', async () => {
  assert.equal(await route('no-such-page'), null);
  assert.equal(await route('GEAR/BAGS.HTML'), null);
});

test('"/" is the home page of the store', async () => {
  assert.equal((await route('/')).identifier, 'homepage');
});

test('a leading slash, a query string and a fragment', async () => {
  assert.equal((await route('/gear/bags.html')).relative_url, 'gear/bags.html');
  assert.equal((await route('gear/bags.html?p=2&x=1#top')).relative_url, 'gear/bags.html?p=2&x=1');
  assert.equal((await route('gear%2Fbags.html')).relative_url, 'gear/bags.html');
});

test('only the last slash differs: a 301 to the stored path', async () => {
  for (const url of ['gear/bags.html/', 'about-us/']) {
    const found = await route(url);
    assert.equal(found.redirect_code, 301);
    assert.equal(found.relative_url, url.slice(0, -1));
    assert.ok(found.type);
  }
});

test('redirects are followed to the end', async () => {
  assert.deepEqual(await route('old-bag.html'), {
    __typename: 'ConfigurableProduct', uid: 'OA==', sku: '24-WB01', page_layout: '1column',
    relative_url: 'bag.html', redirect_code: 301, type: 'PRODUCT',
  });
  const twice = await route('older-bag.html');
  assert.equal(twice.redirect_code, 302);
  assert.equal(twice.relative_url, 'bag.html');
  assert.equal(twice.type, 'PRODUCT');
});

test('the internal path of an entity finds it too', async () => {
  assert.equal((await route('catalog/category/view/id/4')).relative_url, 'gear/bags.html');
});

test('what Magento answers with an error is left to Magento', async () => {
  for (const url of ['', ' ', '0', 'https://example.com/a', '//host/a', '?a=1', 'hidden', 'odd.html']) {
    await assert.rejects(route(url), NotAnswered, url);
  }
  const loop = fakeDb({ 'urlRewrites.byRequestPath': async (paths) => [row(paths[0], `${paths[0]}x`, 'custom', 0, 301)] });
  await assert.rejects(route('a', loop), NotAnswered);
});

async function serve(db, run) {
  const app = createApp(fakeMagento(db));
  await app.listen({ port: 0, host: '127.0.0.1' });
  try {
    await run(`http://127.0.0.1:${app.server.address().port}/graphql`);
  } finally {
    app.server.closeAllConnections();
    await app.close();
  }
}
const query = 'query route($url: String!) { route(url: $url) { __typename relative_url redirect_code type ... on CmsPage { identifier } ... on GiftCardProduct { sku } } }';

test('GET and POST give the same answer, in Magento\'s shape', async () => {
  await serve(fakeDb(), async (url) => {
    const expected = { data: { route: { __typename: 'CmsPage', relative_url: 'about-us', redirect_code: 0, type: 'CMS_PAGE', identifier: 'about-us' } } };
    const get = await fetch(`${url}?${new URLSearchParams({ store: 'default', query, variables: JSON.stringify({ url: 'about-us' }), operationName: 'route' })}`);
    assert.deepEqual(await get.json(), expected);
    const post = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', store: 'default' }, body: JSON.stringify({ query, variables: { url: 'about-us' } }) });
    assert.deepEqual(await post.json(), expected);
    const missing = await fetch(`${url}?${new URLSearchParams({ query, variables: JSON.stringify({ url: 'nope' }) })}`);
    assert.deepEqual(await missing.json(), { data: { route: null } });
  });
});

test('an answer with errors has no data, so the gateway asks Magento', async () => {
  await serve(fakeDb(), async (url) => {
    const ask = async (params, headers = {}) => (await fetch(`${url}?${new URLSearchParams(params)}`, { headers })).json();
    const cases = [
      [{ query, variables: JSON.stringify({ url: 'hidden' }) }],
      [{ query, variables: JSON.stringify({ url: 'about-us' }) }, { store: 'unknown' }],
      [{ query: '{ route(url: "about-us") { relative_url meta_title } }' }],
      [{ query: '{ products { total_count } }' }],
      [{ query: '{ route(' }],
      [{ query, variables: '{broken' }],
      [{}],
    ];
    for (const [params, headers] of cases) {
      const body = await ask(params, headers);
      assert.ok(body.errors.length, JSON.stringify(params));
      assert.equal('data' in body, false, JSON.stringify(params));
    }
  });
});
