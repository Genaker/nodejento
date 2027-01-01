const test = require('node:test');
const assert = require('node:assert/strict');
const { flattenProducts } = require('../utils/eav');

// No database: the models are fakes that record what was asked.
function fakeModels(columns, valueRows, flag = []) {
  const queries = [];
  const finds = [];
  const sequelize = {
    getQueryInterface: () => ({ describeTable: async () => columns }),
    query: async (sql, options) => {
      if (sql.includes('FROM flag')) return flag;
      queries.push({ sql, replacements: options.replacements });
      return sql.includes('catalog_product_entity_varchar') ? valueRows : [];
    },
  };
  const valueModel = (table) => ({
    sequelize,
    getTableName: () => table,
    findAll: async (options) => {
      finds.push({ table, where: options.where });
      return table.endsWith('varchar') ? valueRows : [];
    },
  });
  const models = { EavAttribute: { findAll: async () => [{ attribute_id: 73, attribute_code: 'name' }] } };
  for (const type of ['Varchar', 'Int', 'Decimal', 'Text', 'Datetime']) {
    models[`CatalogProductEntity${type}`] = valueModel(`catalog_product_entity_${type.toLowerCase()}`);
  }
  return { models, queries, finds };
}

const rows = [
  { entity_id: 7, attribute_id: 73, store_id: 0, value: 'Default name' },
  { entity_id: 7, attribute_id: 73, store_id: 1, value: 'Store name' },
];

test('Adobe Commerce: values are joined by row_id, only the version Magento shows', async () => {
  const { models, queries, finds } = fakeModels({ entity_id: {}, row_id: {}, created_in: {} }, rows, [{ flag_data: '{"current_version":"1798304032"}' }]);
  const result = await flattenProducts(models, [7], ['name'], 1);
  assert.deepEqual(result, { 7: { name: 'Store name' } });
  assert.equal(finds.length, 0);
  assert.equal(queries.length, 5);
  assert.match(queries[0].sql, /v\.row_id = e\.row_id/);
  assert.match(queries[0].sql, /created_in <= :version AND e\.updated_in > :version/);
  // Not the time now: Magento's cron says which scheduled update has started.
  assert.equal(queries[0].replacements.version, 1798304032);
  assert.deepEqual(queries[0].replacements.entityIds, [7]);
  assert.deepEqual(queries[0].replacements.storeIds, [0, 1]);
});

test('Adobe Commerce: the first version before any scheduled update', async () => {
  const { models, queries } = fakeModels({ entity_id: {}, row_id: {} }, rows);
  await flattenProducts(models, [7], ['name']);
  assert.equal(queries[0].replacements.version, 1);
});

test('Magento Open Source: values are still read by entity_id', async () => {
  const { models, queries, finds } = fakeModels({ entity_id: {}, sku: {} }, rows);
  const result = await flattenProducts(models, [7], ['name']);
  assert.deepEqual(result, { 7: { name: 'Default name' } });
  assert.equal(queries.length, 0);
  assert.equal(finds.length, 5);
  assert.ok('entity_id' in finds[0].where);
});
