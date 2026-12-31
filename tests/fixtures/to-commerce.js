// Turns a copy of the Open Source demo store (MySQL) into the table layout of Adobe Commerce, so the
// row_id code runs on a real database: DB_NAME=magento_commerce node tests/fixtures/to-commerce.js
// Only what the GraphQL server reads is changed. row_id is not equal to entity_id on purpose, and
// two products get an old and a scheduled version, as content staging makes them.
const { QueryTypes } = require('sequelize');
const { getSequelize } = require('../../config/db');

const OFFSET = 5000;
const FOREVER = 2147483647;
const TYPES = ['datetime', 'decimal', 'int', 'text', 'varchar'];
// [table, column that points at the entity]; the column is renamed only when it is entity_id or page_id.
const LINKS = {
  catalog_product_entity: [
    ...TYPES.map((type) => [`catalog_product_entity_${type}`, 'entity_id']),
    ['catalog_product_entity_media_gallery_value', 'entity_id'], ['catalog_product_entity_media_gallery_value_to_entity', 'entity_id'],
    ['catalog_product_entity_tier_price', 'entity_id'], ['catalog_product_super_attribute', 'product_id'], ['catalog_product_super_link', 'parent_id'], ['catalog_product_link', 'product_id'],
  ],
  catalog_category_entity: TYPES.map((type) => [`catalog_category_entity_${type}`, 'entity_id']),
  cms_page: [['cms_page_store', 'page_id']],
};

async function main() {
  const sequelize = getSequelize();
  if (!/commerce/.test(process.env.DB_NAME || '')) throw new Error('DB_NAME must contain "commerce": this rewrites the database');
  await sequelize.transaction(async (transaction) => {
    // One connection for all of it: the checks are switched off per connection.
    const run = (sql) => sequelize.query(sql, { transaction });
    const select = (sql) => sequelize.query(sql, { transaction, type: QueryTypes.SELECT });
    await run('SET SESSION foreign_key_checks = 0');
    for (const [entity, links] of Object.entries(LINKS)) {
      const id = entity === 'cms_page' ? 'page_id' : 'entity_id';
      const keys = await select(`SELECT DISTINCT table_name AS t, constraint_name AS c FROM information_schema.key_column_usage
        WHERE table_schema = DATABASE() AND referenced_table_name = '${entity}'`);
      for (const { t, c } of keys) await run(`ALTER TABLE \`${t}\` DROP FOREIGN KEY \`${c}\``);
      const [{ type }] = await select(`SELECT column_type AS type FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = '${entity}' AND column_name = '${id}'`);
      await run(`ALTER TABLE ${entity} MODIFY ${id} ${type} NOT NULL, DROP PRIMARY KEY, ADD KEY (${id}),
        ADD COLUMN row_id INT UNSIGNED NOT NULL DEFAULT 0, ADD COLUMN created_in BIGINT UNSIGNED NOT NULL DEFAULT 1, ADD COLUMN updated_in BIGINT UNSIGNED NOT NULL DEFAULT ${FOREVER}`);
      await run(`UPDATE ${entity} SET row_id = ${id} + ${OFFSET}`);
      await run(`ALTER TABLE ${entity} MODIFY row_id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY`);
      for (const [table, column] of links) {
        await run(`UPDATE ${table} SET ${column} = ${column} + ${OFFSET} ORDER BY ${column} DESC`);
        if (['entity_id', 'page_id'].includes(column)) await run(`ALTER TABLE ${table} RENAME COLUMN ${column} TO row_id`);
      }
    }

    // 24-MB01 has a version that ended, 24-WB05 one that Magento's cron has not started yet. Their row_id is
    // lower than the active one, so the database gives them first: a read without the version fails.
    // The clock is past all of them: only Magento's flag says that the last one has not started.
    const [from, to] = [1700000000, 1700086400];
    await run(`INSERT INTO flag (flag_code, state, flag_data) VALUES ('staging', 0, '{"current_version":"${from}"}')`);
    const [name] = await select("SELECT attribute_id FROM eav_attribute WHERE entity_type_id = 4 AND attribute_code = 'name'");
    await run(`UPDATE catalog_product_entity SET created_in = ${from} WHERE sku = '24-MB01'`);
    await run(`UPDATE catalog_product_entity SET updated_in = ${to} WHERE sku = '24-WB05'`);
    for (const [row, sku, start, end, text] of [[1, '24-MB01', 1, from, 'Old version'], [2, '24-WB05', to, FOREVER, 'Scheduled version']]) {
      const [product] = await select(`SELECT entity_id, attribute_set_id FROM catalog_product_entity WHERE sku = '${sku}'`);
      await run(`INSERT INTO catalog_product_entity (row_id, entity_id, attribute_set_id, type_id, sku, created_in, updated_in)
        VALUES (${row}, ${product.entity_id}, ${product.attribute_set_id}, 'simple', '${sku}', ${start}, ${end})`);
      await run(`INSERT INTO catalog_product_entity_varchar (attribute_id, store_id, row_id, value) VALUES (${name.attribute_id}, 0, ${row}, '${text}')`);
    }
  });
  await sequelize.close();
  console.log(`${process.env.DB_NAME} has the Adobe Commerce layout now`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
