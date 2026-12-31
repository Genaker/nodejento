require('dotenv').config();
const { Sequelize, DataTypes } = require('sequelize');
const { preparePostgres } = require('./postgres');

let sequelizeInstance = null;
let modelsInstance = null;
const liteModelsCache = {};

const DIALECTS = {
  mysql: 'mysql',
  mariadb: 'mysql',
  postgres: 'postgres',
  postgresql: 'postgres',
  pgsql: 'postgres',
};
const DEFAULT_PORTS = { mysql: 3306, postgres: 5432 };

function getDialect(driver) {
  const dialect = DIALECTS[String(driver || 'mysql').toLowerCase()];
  if (!dialect) throw new Error(`Unknown DB_DRIVER "${driver}", use mysql or postgres`);
  return dialect;
}

// MySQL 8 without TLS sends its public key at login; taking it from the network is off unless asked for.
function getDialectOptions(dialect) {
  return dialect === 'mysql' && process.env.DB_ALLOW_PUBLIC_KEY_RETRIEVAL === '1' ? { allowPublicKeyRetrieval: true } : {};
}

// Takes { driver, host, port, database, user, password }: the DB_* variables,
// or what getConnectionSettings() of config.js reads from app/etc/env.php.
function createSequelize(settings) {
  const dialect = getDialect(settings.driver);
  const sequelize = new Sequelize(settings.database, settings.user, settings.password, {
    host: settings.host,
    port: Number(settings.port) || DEFAULT_PORTS[dialect],
    dialect,
    freezeTableName: true,
    logging: false,
    dialectOptions: getDialectOptions(dialect),
    pool: { max: 15, min: 2, acquire: 30000, idle: 10000 },
    // Postgres cuts names after 63 characters, and the aliases of included
    // models are longer.
    minifyAliases: dialect === 'postgres',
  });
  if (dialect === 'postgres') return preparePostgres(sequelize);
  // Sequelize escapes quotes with a backslash: under NO_BACKSLASH_ESCAPES that would let a value out of its quotes.
  sequelize.addHook('afterConnect', (connection) => connection.promise().query("SET SESSION sql_mode = REPLACE(@@SESSION.sql_mode, 'NO_BACKSLASH_ESCAPES', '')"));
  return sequelize;
}

function getSequelize() {
  if (!sequelizeInstance) {
    sequelizeInstance = createSequelize({
      driver: process.env.DB_DRIVER,
      host: process.env.DB_HOST || '127.0.0.1',
      port: process.env.DB_PORT,
      database: process.env.DB_NAME || 'magento',
      user: process.env.DB_USER || 'magento',
      password: process.env.DB_PASSWORD || 'magento',
    });
  }
  return sequelizeInstance;
}

// The full graph: `Models/init-models.js` requires all 347
// sequelize-auto-generated files and sequelize.define()s + associates every
// one of them, whether or not the caller touches them -- measured at ~1.7s
// (428ms require + 1.3s define/associate) on this project's Models/
// directory. That's a fixed cost worth paying once for a long-lived process
// (the storefront in server.js loads it once and keeps it in memory for the
// life of the process), but it's dead weight paid on *every* invocation of
// a short-lived CLI process like import_products.js, which only ever
// touches 7 of the 347 tables.
function getModels() {
  if (!modelsInstance) {
    const initModels = require('../Models/init-models');
    modelsInstance = initModels(getSequelize());
  }
  return modelsInstance;
}

// Defines only the named models directly from their individual
// sequelize-auto files (each is a self-contained `(sequelize, DataTypes) =>
// sequelize.define(...)` factory with no cross-file requires), skipping
// init-models.js and its association wiring entirely. Verified this drops
// model-loading from ~1.7s to ~25ms for the 7 tables import_products.js
// needs. No associations are defined this way -- fine for code that
// queries with explicit `where` clauses (as the importer and utils/eav.js
// do), not for code that calls relationship methods like
// `product.getCatalogProductEntityVarchars()`.
function getLiteModels(names) {
  const sequelize = getSequelize();
  const result = {};
  names.forEach((name) => {
    if (!liteModelsCache[name]) {
      liteModelsCache[name] = require(`../Models/${name}`)(sequelize, DataTypes);
    }
    result[name] = liteModelsCache[name];
  });
  return result;
}

module.exports = { createSequelize, getDialectOptions, getSequelize, getModels, getLiteModels };
