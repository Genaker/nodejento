// Reads the same things from a MySQL and a Postgres (PostGento) copy of one
// store and compares them. Set MYSQL_DB_NAME and POSTGRES_DB_NAME (and _HOST,
// _PORT, _USER, _PASSWORD) to run it. The last two tests write to both databases
// and run only with COMPARE_WRITES=1.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { Op, QueryTypes } = require('sequelize');
const { createSequelize } = require('../config/db');
const { createGraphql } = require('../graphql/app');
const { Magento } = require('../magento');
const initModels = require('../Models/init-models');
const { PRODUCT_VALUE_TABLES, CATEGORY_VALUE_TABLES } = require('../utils/eav');

const SKU_PREFIX = 'NODEJENTO-COMPARE-';
const IMPORTER = path.join(__dirname, '..', 'import_products.js');

// They differ between two installations of the same demo store.
const DIFFERENT = new Set([
  'created_at', 'updated_at', 'protect_code', 'store_name', 'remote_ip', 'x_forwarded_for',
]);

function settings(driver) {
  const env = (name) => process.env[`${driver.toUpperCase()}_DB_${name}`];
  return {
    driver,
    host: env('HOST') || '127.0.0.1',
    port: env('PORT'),
    database: env('NAME'),
    user: env('USER') || 'magento',
    password: env('PASSWORD') || 'magento',
  };
}

const configured = Boolean(process.env.MYSQL_DB_NAME && process.env.POSTGRES_DB_NAME);
const skip = configured ? false : 'MYSQL_DB_NAME and POSTGRES_DB_NAME are not set';
const databases = {};
if (configured) {
  ['mysql', 'postgres'].forEach((driver) => {
    const sequelize = createSequelize(settings(driver));
    databases[driver] = { sequelize, models: initModels(sequelize) };
  });
}

async function fromBoth(read) {
  const mysql = await read(databases.mysql);
  const postgres = await read(databases.postgres);
  return { mysql, postgres };
}

async function assertSame(read, minimum = 1) {
  const { mysql, postgres } = await fromBoth(read);
  const count = Object.keys(mysql).length;
  assert.ok(count >= minimum, `expected at least ${minimum} rows, got ${count}`);
  // As JSON: that is what an API built with the models sends.
  assert.deepEqual(JSON.parse(JSON.stringify(postgres)), JSON.parse(JSON.stringify(mysql)));
  return count;
}

function comparable(row) {
  return Object.fromEntries(Object.entries(row).filter(([column]) => !DIFFERENT.has(column)));
}

// { key of the entity: { 'attribute_code/store_id': value } }
async function readValues(models, entityModel, valueTables, entityTypeId, key, where = {}) {
  const attributes = await models.EavAttribute.findAll({ where: { entity_type_id: entityTypeId }, raw: true });
  const codes = Object.fromEntries(attributes.map((a) => [a.attribute_id, a.attribute_code]));
  const entities = await models[entityModel].findAll({ where, order: ['entity_id'], raw: true });
  const byId = {};
  const result = {};
  entities.forEach((e) => {
    byId[e.entity_id] = result[e[key]] = { type: e.type_id, set: e.attribute_set_id, values: {} };
  });
  for (const table of valueTables) {
    const rows = await models[table].findAll({ raw: true });
    rows.forEach((r) => {
      if (byId[r.entity_id]) byId[r.entity_id].values[`${codes[r.attribute_id]}/${r.store_id}`] = r.value;
    });
  }
  return result;
}

const readProducts = (models, where) =>
  readValues(models, 'CatalogProductEntity', PRODUCT_VALUE_TABLES, 4, 'sku', where);

// The type of every value, so that rows of two installations can be compared.
function typesOf(row) {
  const type = (value) => {
    if (value instanceof Date) return 'date';
    if (Buffer.isBuffer(value)) return 'buffer';
    if (typeof value === 'string' && /^-?\d+\.\d+$/.test(value)) return `decimal(${value.split('.')[1].length})`;
    return typeof value;
  };
  return Object.fromEntries(Object.entries(row).filter(([, v]) => v !== null).map(([k, v]) => [k, type(v)]));
}

test('every model runs findOne() on both databases and gives the same types', { skip }, async () => {
  const names = Object.keys(databases.mysql.models);
  assert.equal(names.length, 346);
  for (const name of names) {
    const { mysql, postgres } = await fromBoth(async ({ models }) => {
      const model = models[name];
      const order = Object.keys(model.primaryKeys);
      const row = await model.findOne({ order, raw: true });
      const instance = await model.findOne({ order });
      return row && { ...typesOf(row), ...typesOf(instance.toJSON()) };
    });
    if (!mysql || !postgres) continue;
    Object.keys(mysql).forEach((column) => {
      if (column in postgres) assert.equal(postgres[column], mysql[column], `${name}.${column}`);
    });
  }
});

test('every association can be included on both databases', { skip }, async () => {
  for (const { models } of Object.values(databases)) {
    for (const model of Object.values(models)) {
      for (const association of Object.values(model.associations)) {
        await model.findOne({ include: [association] });
      }
    }
  }
});

test('products with all their attributes are the same', { skip }, async () => {
  await assertSame(({ models }) => readProducts(models), 100);
});

test('categories with their attributes and products are the same', { skip }, async () => {
  await assertSame(({ models }) => readValues(models, 'CatalogCategoryEntity', CATEGORY_VALUE_TABLES, 3, 'entity_id'));
  await assertSame(({ models }) =>
    models.CatalogCategoryProduct.findAll({
      attributes: ['category_id', 'product_id', 'position'],
      order: ['category_id', 'position', 'product_id'],
      raw: true,
    })
  );
});

test('stock and prices are the same', { skip }, async () => {
  await assertSame(async ({ models }) =>
    (await models.CataloginventoryStockItem.findAll({ order: ['product_id', 'stock_id'] })).map((item) => {
      const { item_id: id, low_stock_date: date, ...rest } = item.toJSON();
      return rest;
    })
  );
  await assertSame(({ models }) =>
    models.CatalogProductIndexPrice.findAll({ order: ['entity_id', 'customer_group_id', 'website_id'], raw: true })
  );
});

test('orders with items, addresses and payment are the same', { skip }, async () => {
  await assertSame(async ({ models }) => {
    const orders = await models.SalesOrder.findAll({
      order: ['entity_id'],
      include: [
        { model: models.SalesOrderItem, as: 'SalesOrderItems', separate: true, order: ['item_id'] },
        { model: models.SalesOrderAddress, as: 'SalesOrderAddresses', separate: true, order: ['entity_id'] },
        { model: models.SalesOrderPayment, as: 'SalesOrderPayments', separate: true, order: ['entity_id'] },
      ],
    });
    return orders.map((order) => {
      const { SalesOrderItems, SalesOrderAddresses, SalesOrderPayments, ...row } = order.toJSON();
      return [comparable(row), ...[SalesOrderItems, SalesOrderAddresses, SalesOrderPayments].map((r) => r.map(comparable))];
    });
  });
});

test('dates are read as UTC and can be used in a condition', { skip }, async () => {
  for (const { models, sequelize } of Object.values(databases)) {
    const order = await models.SalesOrder.findOne({ order: ['entity_id'] });
    const [{ text }] = await sequelize.query(
      'SELECT CAST(created_at AS CHAR(19)) AS text FROM sales_order ORDER BY entity_id LIMIT 1',
      { type: QueryTypes.SELECT }
    );
    assert.equal(order.created_at.toISOString().slice(0, 19).replace('T', ' '), text);
    const same = await models.SalesOrder.findOne({ where: { entity_id: order.entity_id, created_at: order.created_at } });
    assert.ok(same);
  }
});

test('tinyint(1) columns take true and false in a condition', { skip }, async () => {
  await assertSame(({ models }) =>
    models.SalesSequenceProfile.findAll({ where: { is_active: true }, attributes: ['is_active'] })
  );
});

const LONG = 'x'.repeat(300);
const FIRST_FILE = [
  'sku,name,description,color,status,price,weight,special_from_date',
  `${SKU_PREFIX}1,First,"Quote ' and "" and \\ and ? and :name and $1",100,1,9.99,0.5,2026-01-01`,
  `${SKU_PREFIX}2,Їжак 🦔,"Two\nlines",101,2,1000000.123456,,2026-02-03 04:05:06`,
  `${SKU_PREFIX}3,Third,${LONG},,1,0,1,`,
];
const SECOND_FILE = [
  FIRST_FILE[0],
  `${SKU_PREFIX}2,Changed,,102,1,5,2,`,
  `${SKU_PREFIX}4,New,New,100,1,7.5,1,2026-01-01`,
  `${SKU_PREFIX}1,Twice first,,100,1,1,1,`,
  `${SKU_PREFIX}1,Twice last,,100,1,2,1,`,
];

function runImport(driver, file) {
  const s = settings(driver);
  return execFileSync(process.execPath, [IMPORTER, file], {
    encoding: 'utf8',
    env: {
      ...process.env,
      DB_DRIVER: s.driver,
      DB_HOST: s.host,
      DB_PORT: s.port || '',
      DB_NAME: s.database,
      DB_USER: s.user,
      DB_PASSWORD: s.password,
    },
  }).match(/\d+ created, \d+ updated/)[0];
}

test('the GraphQL server gives the same answers on both databases', { skip }, async () => {
  const variants = 'configurable_options { uid label position values { uid label swatch_data { value } } } variants { attributes { uid label } product { sku stock_status price_range { minimum_price { final_price { value } } } } }';
  const product = `__typename uid sku name url_key stock_status review_count rating_summary small_image { url label } media_gallery { url label position disabled } categories { uid breadcrumbs { category_url_path } } reviews { items { nickname text average_rating } } price_range { minimum_price { regular_price { value } final_price { value } } maximum_price { final_price { value } } } ... on ConfigurableProduct { ${variants} }`;
  await assertSame(async ({ sequelize, models }) => {
    const graphql = createGraphql(new Magento(sequelize, models));
    const rows = (sql) => sequelize.query(sql, { type: QueryTypes.SELECT });
    const answers = {};
    for (const { request_path: url } of await rows('SELECT request_path FROM url_rewrite WHERE store_id = 1 ORDER BY request_path')) {
      answers[`route ${url}`] = await graphql({ query: '{ route(url: ' + JSON.stringify(url) + ') { __typename type relative_url redirect_code } }' });
    }
    for (const { entity_id: id } of await rows('SELECT entity_id FROM catalog_category_entity WHERE level > 0 ORDER BY entity_id')) {
      const uid = Buffer.from(String(id)).toString('base64');
      answers[`category ${id}`] = await graphql({ query: `{ categoryList(filters: { category_uid: { eq: "${uid}" } }) { uid name url_path is_anchor display_mode children_count breadcrumbs { category_url_path } children { uid products { total_count } } } }` });
    }
    for (const { sku } of await rows("SELECT sku FROM catalog_product_entity WHERE type_id = 'configurable' OR sku LIKE '24-%' ORDER BY entity_id")) {
      const answer = JSON.parse(JSON.stringify(await graphql({ query: 'query p($sku: String) { products(filter: { sku: { eq: $sku } }) { items { ' + product + ' } } }', variables: { sku } })));
      // Newest first, and the two copies of the store have other dates.
      answer.data?.products.items.forEach((item) => item.reviews.items.sort((a, b) => (a.nickname + a.text < b.nickname + b.text ? -1 : 1)));
      answers[`product ${sku}`] = answer;
    }
    const { layeredNavigation, cms } = new Magento(sequelize, models);
    const layers = await layeredNavigation.filterable(1);
    answers.layers = [layers, (await layeredNavigation.options((await sequelize.query('SELECT option_id FROM eav_attribute_option', { type: QueryTypes.SELECT })).map((row) => row.option_id), 1, layers.map((layer) => layer.code))).map((option) => JSON.stringify(option)).sort(), await layeredNavigation.sortable(1), [...(await cms.blockStores([1, 2, 3]))]];
    return answers;
  }, 400);
});

const writeSkip = skip || (process.env.COMPARE_WRITES ? false : 'COMPARE_WRITES is not set (it writes to both databases)');

test('models create, update, upsert and delete rows on both databases', { skip: writeSkip }, async () => {
  const sku = `${SKU_PREFIX}MODEL`;
  const where = { sku };
  for (const { models } of Object.values(databases)) {
    await models.CatalogProductEntity.destroy({ where });
    const product = await models.CatalogProductEntity.create({ sku, attribute_set_id: 4 });
    try {
      await product.reload();
      assert.equal(product.type_id, 'simple');
      assert.ok(Math.abs(Date.now() - product.created_at) < 60000, 'the default date is the time now, in UTC');
      await product.update({ has_options: 1 });
      const key = { entity_id: product.entity_id, attribute_id: 97, store_id: 0 };
      for (const value of [1, 2]) {
        await models.CatalogProductEntityInt.upsert({ ...key, value }, { conflictFields: Object.keys(key) });
      }
      const rows = await models.CatalogProductEntityInt.findAll({ where: { entity_id: product.entity_id }, raw: true });
      assert.deepEqual(rows.map((r) => r.value), [2]);
    } finally {
      assert.equal(await models.CatalogProductEntity.destroy({ where }), 1);
    }
  }
});

test('the import writes the same products to both databases', { skip: writeSkip }, async () => {
  const where = { sku: { [Op.like]: `${SKU_PREFIX}%` } };
  const clean = () => fromBoth(({ models }) => models.CatalogProductEntity.destroy({ where }));
  const file = path.join(os.tmpdir(), `nodejento-compare-${process.pid}.csv`);
  const imported = async (lines, message) => {
    fs.writeFileSync(file, `${lines.join('\n')}\n`);
    ['mysql', 'postgres'].forEach((driver) => assert.equal(runImport(driver, file), message, driver));
    await assertSame(({ models }) => readProducts(models, where), 3);
    return readProducts(databases.postgres.models, where);
  };
  await clean();
  try {
    const first = await imported(FIRST_FILE, '3 created, 0 updated');
    assert.equal(first[`${SKU_PREFIX}1`].values['price/0'], '9.990000');
    const second = await imported(SECOND_FILE, '1 created, 3 updated');
    assert.equal(second[`${SKU_PREFIX}1`].values['name/0'], 'Twice last');
    assert.equal(second[`${SKU_PREFIX}2`].values['name/0'], 'Changed');
  } finally {
    fs.rmSync(file, { force: true });
    await clean();
  }
});

test.after(async () => {
  await Promise.all(Object.values(databases).map(({ sequelize }) => sequelize.close()));
});

test('the public key of MySQL is taken from the network only when asked for', () => {
  const { getDialectOptions } = require('../config/db');
  const before = process.env.DB_ALLOW_PUBLIC_KEY_RETRIEVAL;
  try {
    delete process.env.DB_ALLOW_PUBLIC_KEY_RETRIEVAL;
    assert.deepEqual(getDialectOptions('mysql'), {});
    process.env.DB_ALLOW_PUBLIC_KEY_RETRIEVAL = '1';
    assert.deepEqual(getDialectOptions('mysql'), { allowPublicKeyRetrieval: true });
    assert.deepEqual(getDialectOptions('postgres'), {});
  } finally {
    if (before === undefined) delete process.env.DB_ALLOW_PUBLIC_KEY_RETRIEVAL;
    else process.env.DB_ALLOW_PUBLIC_KEY_RETRIEVAL = before;
  }
});
