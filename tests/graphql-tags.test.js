const test = require('node:test');
const assert = require('node:assert/strict');
const { fakeMagento } = require('./helpers');
const { createApp } = require('../graphql/app');
const { CacheTags } = require('../cache');

const db = {
  'stores.get': async () => ({ store_id: 1, website_id: 1 }),
  'stores.config': async (path, _, fallback) => fallback,
  'cms.blockStores': async () => new Map(),
  'urlRewrites.byRequestPath': async () => [],
  'urlRewrites.byTargetPath': async () => null,
  'cms.pageByIdentifier': async (identifier) => (identifier === 'home' ? { page_id: 7, identifier, title: 'Home', content: '' } : null),
  'cms.blocksByIdentifier': async (identifiers) => identifiers.map((identifier, i) => ({ block_id: i + 1, identifier, title: 't', content: '' })),
};
const tagsOf = async (query) => {
  const response = await createApp(fakeMagento(db)).inject({ method: 'POST', url: '/graphql', payload: { query } });
  return response.headers['x-magento-tags'];
};

const uid = (id) => Buffer.from(String(id)).toString('base64');
const made = (fill) => {
  const tags = new CacheTags();
  fill(tags);
  return tags.getTags().join(',');
};

test('tags are the kind and each id, once, as in Magento', () => {
  assert.equal(made((tags) => tags.products({ items: [{ id: 8 }, { id: 1 }, { id: 8 }] }, { sku: { eq: 'x' } })), 'cat_p,cat_p_8,cat_p_1');
  assert.equal(made((tags) => tags.categories([{ uid: uid(3) }, { uid: uid(4) }])), 'cat_c,cat_c_3,cat_c_4');
  assert.equal(made((tags) => (tags.cmsPage({ page_id: 2 }), tags.cmsBlocks({ items: [{ block_id: 5, identifier: 'footer' }] }))), 'cms_p,cms_p_2,cms_b,cms_b_5,cms_b_footer');
  assert.equal(made(() => {}), '');
});

test('a product list has its category, an empty one too', () => {
  const filter = { category_uid: { eq: uid(4) } };
  assert.equal(made((tags) => tags.products({ items: [{ id: 8 }] }, filter)), 'cat_c,cat_c_4,cat_c_p,cat_c_p_4,cat_p,cat_p_8');
  assert.equal(made((tags) => tags.products({ items: [] }, filter)), 'cat_c,cat_c_4,cat_c_p,cat_c_p_4,cat_p');
  assert.equal(made((tags) => tags.products({ items: [] }, { sku: { eq: 'x' } })), '');
});

test('a route has the tag of what it leads to', () => {
  assert.equal(made((tags) => tags.route({ type: 'PRODUCT', uid: uid(8) })), 'cat_p,cat_p_8');
  assert.equal(made((tags) => tags.route({ type: 'CATEGORY', uid: uid(4) })), 'cat_c,cat_c_4');
  assert.equal(made((tags) => tags.route({ type: 'CMS_PAGE', page_id: 2 })), 'cms_p,cms_p_2');
  assert.equal(made((tags) => tags.route(null)), '');
});

test('an answer carries X-Magento-Tags', async () => {
  assert.equal(await tagsOf('{ cmsPage(identifier: "home") { title } }'), 'cms_p,cms_p_7');
  assert.equal(await tagsOf('{ cmsBlocks(identifiers: ["footer", "promo"]) { items { title } } }'), 'cms_b,cms_b_1,cms_b_footer,cms_b_2,cms_b_promo');
});

test('no tags on an unknown URL or an error', async () => {
  assert.equal(await tagsOf('{ route(url: "nope") { type } }'), undefined);
  assert.equal(await tagsOf('{ cmsPage(identifier: "nope") { title } }'), undefined);
});
