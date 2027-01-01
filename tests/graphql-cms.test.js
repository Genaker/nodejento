const test = require('node:test');
const assert = require('node:assert/strict');
const { fakeMagento } = require('./helpers');
const { createGraphql } = require('../graphql/app');

const json = (text) => `<input id="pb-output-content-json" value='[{"component":"Html","props":[],"content":"${text}"}]'>`;
const blocks = [{ block_id: 1, identifier: 'footer', title: 'Footer', content: json('f') }, { block_id: 2, identifier: 'promo', title: 'Promo', content: 'plain' }, { block_id: 3, identifier: 'twice', title: 'A' }, { block_id: 4, identifier: 'twice', title: 'B' }];
const db = {
  'stores.get': async () => ({ store_id: 1, website_id: 1 }),
  'stores.config': async (path, _, fallback) => fallback,
  'cms.blockStores': async () => new Map(),
  'cms.pageByIdentifier': async (identifier) => (identifier === 'home' ? { identifier: 'home', title: 'Home', content: json('h'), content_heading: '', page_layout: '1column', meta_title: null, meta_description: 'd', meta_keywords: null } : null),
  'cms.blocksByIdentifier': async (identifiers) => blocks.filter((block) => identifiers.includes(block.identifier)),
};
const ask = async (query) => JSON.parse(JSON.stringify(await createGraphql(fakeMagento(db, {}))({ query }, 'default')));

test('a CMS page', async () => {
  assert.deepEqual((await ask('{ cmsPage(identifier: "home") { identifier url_key title content_heading page_layout meta_title meta_description meta_keywords } }')).data.cmsPage, {
    identifier: 'home', url_key: 'home', title: 'Home', content_heading: '', page_layout: '1column', meta_title: null, meta_description: 'd', meta_keywords: null,
  });
});

test('CMS blocks in the order asked', async () => {
  assert.deepEqual((await ask('{ cmsBlocks(identifiers: ["promo", "footer", "promo"]) { items { identifier title } } }')).data.cmsBlocks.items, [
    { identifier: 'promo', title: 'Promo' }, { identifier: 'footer', title: 'Footer' },
  ]);
});

test('an unknown page or block, one with several versions, ids and other fields are left to Magento', async () => {
  for (const query of ['{ cmsPage(identifier: "nope") { title } }', '{ cmsPage(id: 1) { title } }', '{ cmsPage(identifier: "home") { relative_url } }', '{ cmsBlocks(identifiers: ["footer", "nope"]) { items { title } } }', '{ cmsBlocks(identifiers: ["twice"]) { items { title } } }', '{ cmsBlocks(identifiers: ["1"]) { items { title } } }', '{ cmsBlocks(identifiers: []) { items { title } } }']) {
    assert.equal('data' in (await ask(query)), false, query);
  }
});
