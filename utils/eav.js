const { Op, QueryTypes } = require('sequelize');

const PRODUCT_ENTITY_TYPE_ID = 4;
const CATEGORY_ENTITY_TYPE_ID = 3;

const PRODUCT_VALUE_TABLES = [
  'CatalogProductEntityVarchar',
  'CatalogProductEntityInt',
  'CatalogProductEntityDecimal',
  'CatalogProductEntityText',
  'CatalogProductEntityDatetime',
];

const CATEGORY_VALUE_TABLES = [
  'CatalogCategoryEntityVarchar',
  'CatalogCategoryEntityInt',
  'CatalogCategoryEntityDecimal',
  'CatalogCategoryEntityText',
  'CatalogCategoryEntityDatetime',
];

// Keyed by entityTypeId -- 'name' has a different attribute_id for products
// (entity_type_id=4) than for categories (entity_type_id=3), and each type
// has its own set of *_entity_varchar/int/... value tables. An earlier
// version of this file had one shared cache and one shared flatten()
// reused for both products and categories; since product and category
// entity_ids overlap numerically, that silently returned a *product's*
// "name" for a category page instead of failing loudly.
const attributeIdCacheByType = { [PRODUCT_ENTITY_TYPE_ID]: {}, [CATEGORY_ENTITY_TYPE_ID]: {} };

async function resolveAttributeIds(models, codes, entityTypeId) {
  const cache = attributeIdCacheByType[entityTypeId];
  const uncached = codes.filter((c) => !(c in cache));
  if (uncached.length) {
    const rows = await models.EavAttribute.findAll({
      where: { entity_type_id: entityTypeId, attribute_code: { [Op.in]: uncached } },
      attributes: ['attribute_id', 'attribute_code'],
      raw: true,
    });
    rows.forEach((r) => {
      cache[r.attribute_code] = r.attribute_id;
    });
  }
  return codes.map((c) => cache[c]).filter((id) => id !== undefined);
}

const ENTITY_TABLES = {
  [PRODUCT_ENTITY_TYPE_ID]: 'catalog_product_entity',
  [CATEGORY_ENTITY_TYPE_ID]: 'catalog_category_entity',
};
const hasRowIdByDb = new WeakMap();

// Adobe Commerce links EAV values by row_id (content staging), Open Source by entity_id.
function usesRowId(sequelize) {
  if (!hasRowIdByDb.has(sequelize)) {
    const check = sequelize
      .getQueryInterface()
      .describeTable(ENTITY_TABLES[PRODUCT_ENTITY_TYPE_ID])
      .then((columns) => 'row_id' in columns);
    check.catch(() => hasRowIdByDb.delete(sequelize));
    hasRowIdByDb.set(sequelize, check);
  }
  return hasRowIdByDb.get(sequelize);
}

const versionByDb = new WeakMap();

// The content staging version that Magento shows: its cron moves it on when a scheduled update
// starts, so it is not simply the time now. Asked again after a second; 1 before the first update.
function currentVersion(sequelize) {
  const known = versionByDb.get(sequelize);
  if (known && known.until > Date.now()) return known.version;
  const version = sequelize
    .query("SELECT flag_data FROM flag WHERE flag_code = 'staging'", { type: QueryTypes.SELECT })
    .then(([row]) => Number(JSON.parse(row?.flag_data || '{}').current_version) || 1);
  version.catch(() => versionByDb.delete(sequelize));
  versionByDb.set(sequelize, { version, until: Date.now() + 1000 });
  return version;
}

// Same row shape as findAll() below; only the version Magento shows is read.
async function findValuesByRowId(model, entityTypeId, entityIds, attributeIds, storeIds) {
  return model.sequelize.query(
    `SELECT e.entity_id, v.attribute_id, v.store_id, v.value
     FROM ${ENTITY_TABLES[entityTypeId]} e
     JOIN ${model.getTableName()} v ON v.row_id = e.row_id
     WHERE e.entity_id IN (:entityIds) AND e.created_in <= :version AND e.updated_in > :version
       AND v.attribute_id IN (:attributeIds) AND v.store_id IN (:storeIds)`,
    {
      replacements: { entityIds, attributeIds, storeIds, version: await currentVersion(model.sequelize) },
      type: QueryTypes.SELECT,
    }
  );
}

async function flattenEntities(models, entityIds, codes, { entityTypeId, valueTables, storeId }) {
  const result = {};
  if (!entityIds.length) return result;
  entityIds.forEach((id) => {
    result[id] = {};
  });

  const attributeIds = await resolveAttributeIds(models, codes, entityTypeId);
  if (!attributeIds.length) return result;
  const cache = attributeIdCacheByType[entityTypeId];
  const byRowId = await usesRowId(models[valueTables[0]].sequelize);

  // One query per EAV value table for the whole batch of entityIds, never
  // one query per entity -- the N+1 shape found (and fixed) in laragento's
  // CategoryController is exactly what this guards against here.
  for (const modelName of valueTables) {
    const rows = byRowId
      ? await findValuesByRowId(models[modelName], entityTypeId, entityIds, attributeIds, [0, storeId])
      : await models[modelName].findAll({
          where: {
            entity_id: { [Op.in]: entityIds },
            attribute_id: { [Op.in]: attributeIds },
            store_id: { [Op.in]: [0, storeId] },
          },
          raw: true,
        });
    rows.forEach((row) => {
      const code = Object.keys(cache).find((c) => cache[c] === row.attribute_id);
      if (!code) return;
      // store-specific values win over the store_id=0 default, matching
      // Magento's own EAV fallback rule.
      if (row.store_id === storeId || result[row.entity_id][code] === undefined) {
        result[row.entity_id][code] = row.value;
      }
    });
  }
  return result;
}

function flattenProducts(models, entityIds, codes, storeId = 0) {
  return flattenEntities(models, entityIds, codes, {
    entityTypeId: PRODUCT_ENTITY_TYPE_ID,
    valueTables: PRODUCT_VALUE_TABLES,
    storeId,
  });
}

function flattenCategories(models, entityIds, codes, storeId = 0) {
  return flattenEntities(models, entityIds, codes, {
    entityTypeId: CATEGORY_ENTITY_TYPE_ID,
    valueTables: CATEGORY_VALUE_TABLES,
    storeId,
  });
}

async function flattenProduct(models, entityId, codes, storeId = 0) {
  const all = await flattenProducts(models, [entityId], codes, storeId);
  return all[entityId] || {};
}

async function flattenCategory(models, entityId, codes, storeId = 0) {
  const all = await flattenCategories(models, [entityId], codes, storeId);
  return all[entityId] || {};
}

module.exports = {
  currentVersion,
  flattenProducts,
  flattenProduct,
  flattenCategories,
  flattenCategory,
  PRODUCT_VALUE_TABLES,
  CATEGORY_VALUE_TABLES,
};
