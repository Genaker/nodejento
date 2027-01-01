const test = require('node:test');
const assert = require('node:assert/strict');
const { fakeMagento } = require('./helpers');
const { createGraphql } = require('../graphql/app');

// No database: Magento's features (magento/) with fake reads, a small tree.
//   2 root > 3 Gear (anchor) > 4 Bags, 5 Watches (off) ; 2 > 7 Collections (off) > 8 New ; 9 other root
const store = { store_id: 1, website_id: 1, code: 'default', root_category_id: 2 };
const tree = {
  2: { parent_id: 1, path: '1/2', position: 1, a: { name: 'Default Category', is_active: 1 } },
  3: { parent_id: 2, path: '1/2/3', position: 4, a: { name: 'Gear', is_active: 1, is_anchor: 1, url_path: 'gear', url_key: 'gear', display_mode: 'PAGE' } },
  4: { parent_id: 3, path: '1/2/3/4', position: 2, a: { name: 'Bags', is_active: 1, is_anchor: 0, url_path: 'gear/bags', url_key: 'bags', meta_title: 'Bags!' } },
  5: { parent_id: 3, path: '1/2/3/5', position: 1, a: { name: 'Watches', is_active: 0, url_path: 'gear/watches', url_key: 'watches' } },
  7: { parent_id: 2, path: '1/2/7', position: 2, a: { name: 'Collections', is_active: 0, url_path: 'collections', url_key: 'collections' } },
  8: { parent_id: 7, path: '1/2/7/8', position: 1, a: { name: 'New', is_active: 1, url_path: 'collections/new', url_key: 'new' } },
  9: { parent_id: 1, path: '1/9', position: 2, a: { name: 'Other store', is_active: 1 } },
  10: { parent_id: 3, path: '1/2/3/10', position: 3, a: { name: 'Rich', is_active: 1, description: '<div data-content-type="row"></div>', image: 'a.jpg', landing_page: 5 } },
};
function fakeDb(config = {}) {
  return {
    'stores.get': async () => store,
    'stores.config': async (path, _, fallback) => config[path] ?? fallback,
    'categories.rows': async (ids) => ids.filter((id) => tree[id]).map((id) => ({ entity_id: id, level: tree[id].path.split('/').length - 1, ...tree[id] })),
    'categories.children': async (parents) =>
      Object.entries(tree).filter(([, node]) => parents.includes(node.parent_id)).sort((a, b) => a[1].position - b[1].position).map(([id, node]) => ({ entity_id: Number(id), parent_id: node.parent_id })),
    'categories.attributes': async (ids, codes) => Object.fromEntries(ids.filter((id) => tree[id]).map((id) => [id, Object.fromEntries(codes.filter((code) => code in tree[id].a).map((code) => [code, tree[id].a[code]]))])),
    'categories.productCount': async (id) => ({ 4: 14, 3: 34 })[id] || 0,
  };
}
const uid = (id) => Buffer.from(String(id)).toString('base64');
// graphql-js builds objects without a prototype; JSON gives plain ones to compare.
const plain = (value) => JSON.parse(JSON.stringify(value));
const ask = async (fields, filters, db = fakeDb()) => plain(await createGraphql(fakeMagento(db))({ query: `query q($filters: CategoryFilterInput) { categoryList(filters: $filters) { ${fields} } }`, variables: { filters } }, 'default'));
const one = async (fields, id, db) => (await ask(fields, { category_uid: { eq: uid(id) } }, db)).data.categoryList[0];

test('a category with its attributes, in Magento\'s types', async () => {
  assert.deepEqual(await one('uid name meta_title meta_description display_mode is_anchor url_path url_key url_suffix relative_url canonical_url image cms_block { identifier }', 4), {
    uid: 'NA==', name: 'Bags', meta_title: 'Bags!', meta_description: null, display_mode: null, is_anchor: 0, url_path: 'gear/bags', url_key: 'bags',
    url_suffix: '.html', relative_url: null, canonical_url: null, image: null, cms_block: null,
  });
  assert.equal((await one('url_suffix', 4, fakeDb({ 'catalog/seo/category_url_suffix': '/' }))).url_suffix, '/');
});

test('breadcrumbs are the parents below the root, without a switched-off one', async () => {
  const fields = 'breadcrumbs { category_id category_uid category_level category_name category_url_path category_url_key }';
  assert.deepEqual((await one(fields, 4)).breadcrumbs, [
    { category_id: 3, category_uid: 'Mw==', category_level: 2, category_name: 'Gear', category_url_path: 'gear', category_url_key: 'gear' },
  ]);
  // Its only parent is switched off.
  assert.equal((await one('breadcrumbs { category_id category_level }', 8)).breadcrumbs, null);
  assert.equal((await one('breadcrumbs { category_id }', 2)).breadcrumbs, null);
});

test('children are the active ones, in tree order, with their product counts', async () => {
  const root = await one('children_count children { uid name products { total_count } children { uid name children { uid } } }', 2);
  assert.equal(root.children_count, '1');
  assert.deepEqual(root.children, [{
    uid: 'Mw==', name: 'Gear', products: { total_count: 34 },
    children: [{ uid: 'NA==', name: 'Bags', children: [] }, { uid: 'MTA=', name: 'Rich', children: [] }],
  }]);
  assert.equal((await one('children_count', 4)).children_count, '0');
});

test('a switched-off or unknown category is not listed; several come in tree order', async () => {
  assert.deepEqual((await ask('uid', { category_uid: { eq: uid(5) } })).data, { categoryList: [] });
  assert.deepEqual((await ask('uid', { category_uid: { eq: uid(999) } })).data, { categoryList: [] });
  assert.deepEqual((await ask('uid', { category_uid: { in: [uid(3), uid(999), uid(4), uid(5)] } })).data.categoryList.map((c) => c.uid), [uid(4), uid(3)]);
});

test('what needs media or CMS blocks is left to Magento, only when asked for', async () => {
  assert.equal((await one('name url_key', 10)).name, 'Rich');
  for (const field of ['image', 'cms_block { identifier }']) {
    const answer = await ask(`name ${field}`, { category_uid: { eq: uid(10) } });
    assert.ok(answer.errors.length, field);
    assert.equal('data' in answer, false, field);
  }
});

test('other filters, bad uids, another store\'s category and canonical URLs are left to Magento', async () => {
  const cases = [{}, { ids: { eq: '4' } }, { category_uid: { in: [] } }, { category_uid: { eq: 'zzz' } }, { category_uid: { eq: uid(4) }, name: { match: 'Bag' } }, { category_uid: { eq: uid(9) } }];
  for (const filters of cases) assert.equal('data' in (await ask('uid', filters)), false, JSON.stringify(filters));
  assert.equal('data' in (await ask('uid', { category_uid: { eq: uid(4) } }, fakeDb({ 'catalog/seo/category_canonical_tag': '1' }))), false);
});

test('route gives the same category fields', async () => {
  const db = {
    ...fakeDb(),
    'stores.homePageIdentifier': async () => 'home',
    'urlRewrites.byRequestPath': async (paths) => (paths[0] !== 'gear/bags.html' ? [] : [{ request_path: 'gear/bags.html', target_path: 'catalog/category/view/id/4', entity_type: 'category', entity_id: 4, redirect_type: 0, store_id: 1 }]),
    'urlRewrites.byTargetPath': async () => null,
  };
  const answer = await createGraphql(fakeMagento(db))({ query: '{ route(url: "gear/bags.html") { type relative_url redirect_code ... on CategoryTree { uid name url_key display_mode } } }' }, 'default');
  assert.equal(answer.errors, undefined, JSON.stringify(answer.errors));
  assert.deepEqual(plain(answer.data.route), { type: 'CATEGORY', relative_url: 'gear/bags.html', redirect_code: 0, uid: 'NA==', name: 'Bags', url_key: 'bags', display_mode: null });
});
