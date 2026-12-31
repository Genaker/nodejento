const test = require('node:test');
const assert = require('node:assert/strict');
const { fakeMagento } = require('./helpers');
const { createGraphql } = require('../graphql/app');
const { CacheTags } = require('../cache');

const store = (id, code, more = {}) => ({ store_id: id, website_id: 1, group_id: 1, code, name: code.toUpperCase(), sort_order: id, group_code: 'main', group_name: 'Main', default_store_id: 1, website_code: 'base', website_name: 'Base', default_group_id: 1, website_groups: 1, ...more });
const settings = { 'currency/options/allow': 'USD,EUR,GBP', 'general/locale/code:2': 'fr_FR', 'currency/options/default:2': 'EUR' };
const db = (more = {}) => ({
  'stores.get': async (code) => ({ store_id: code === 'fr' ? 2 : 1, website_id: 1, group_id: 1 }),
  'stores.config': async (path, { store_id: id }, fallback) => settings[`${path}:${id}`] ?? settings[path] ?? fallback,
  'stores.websiteStores': async (_, currentGroup) => (currentGroup ? [store(1, 'default')] : [store(1, 'default'), store(2, 'fr')]),
  'currencies.rates': async () => new Map([['EUR', 0.7067], ['GBP', 0.5]]),
  ...more,
});
const ask = async (query, reads = db(), code = 'default') => {
  const tags = new CacheTags();
  const answer = JSON.parse(JSON.stringify(await createGraphql(fakeMagento(reads, {}))({ query }, code, undefined, tags)));
  return { ...answer, tags: tags.getTags() };
};

test('the store views of the website, with the settings of each', async () => {
  const { data, tags } = await ask('{ availableStores { store_code store_name is_default_store is_default_store_group locale default_display_currency_code welcome } }');
  assert.deepEqual(data.availableStores, [
    { store_code: 'default', store_name: 'DEFAULT', is_default_store: true, is_default_store_group: true, locale: 'en_US', default_display_currency_code: 'USD', welcome: 'Default welcome msg!' },
    { store_code: 'fr', store_name: 'FR', is_default_store: false, is_default_store_group: true, locale: 'fr_FR', default_display_currency_code: 'EUR', welcome: 'Default welcome msg!' },
  ]);
  assert.deepEqual(tags, ['gql_store_config', 'gql_store_config_1', 'gql_store_config_2', 'gql_store_config_website_1']);
});

test('the stores of one group out of several have the tag of the group', async () => {
  const reads = db({ 'stores.websiteStores': async () => [store(1, 'default', { website_groups: 2 })] });
  assert.deepEqual((await ask('{ availableStores(useCurrentGroup: true) { store_code } }', reads)).tags, ['gql_store_config', 'gql_store_config_1', 'gql_store_config_website_1group_1']);
});

test('the currencies of the store with their rates; the symbols are English ones in every store', async () => {
  const { data, tags } = await ask('{ currency { base_currency_code base_currency_symbol default_display_currency_code default_display_currency_symbol available_currency_codes exchange_rates { currency_to rate } } }', db(), 'fr');
  assert.deepEqual(data.currency, {
    base_currency_code: 'USD', base_currency_symbol: '$', default_display_currency_code: 'EUR', default_display_currency_symbol: '€', available_currency_codes: ['USD', 'EUR', 'GBP'],
    exchange_rates: [{ currency_to: 'USD', rate: 1 }, { currency_to: 'EUR', rate: 0.7067 }, { currency_to: 'GBP', rate: 0.5 }],
  });
  assert.deepEqual(tags, ['gql_currency', 'gql_currency_2']);
});

test('a symbol the admin set; a rate that is missing is left to Magento', async () => {
  settings['currency/options/customsymbol'] = '{"USD":"US$"}';
  assert.equal((await ask('{ currency { base_currency_symbol } }')).data.currency.base_currency_symbol, 'US$');
  delete settings['currency/options/customsymbol'];
  assert.equal('data' in (await ask('{ currency { base_currency_code } }', db({ 'currencies.rates': async () => new Map() }))), false);
});

test('other fields of a store are left to Magento', async () => {
  assert.equal('data' in (await ask('{ availableStores { timezone } }')), false);
});
