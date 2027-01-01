// The GraphQL server: node graphql/server.js (PORT, default 4100; DB_* as for the other servers).
require('dotenv').config();
const { getSequelize, getLiteModels } = require('../config/db');
const { createApp } = require('./app');
const { Magento, EAV_MODELS } = require('../magento');
const { cacheFromEnv } = require('../cache');
const { loadExtensions } = require('../extensions');
const { timeQueries } = require('../utils/timing');

const sequelize = getSequelize();
const cache = cacheFromEnv();
const timing = process.env.SERVER_TIMING !== '0';
if (timing) timeQueries(sequelize);
const port = Number(process.env.GRAPHQL_PORT || process.env.PORT) || 4100;

sequelize
  .authenticate()
  .then(() => createApp(new Magento(sequelize, getLiteModels(EAV_MODELS), { cache, url: process.env.MAGENTO_GRAPHQL_URL || undefined, extensions: loadExtensions() }), { cache, timing }).listen({ port, host: process.env.HOST || '0.0.0.0' }))
  .then(() => console.log(`NodeJento GraphQL listening at http://localhost:${port}/graphql`))
  .catch((error) => {
    console.error('Unable to connect to the database:', error.message);
    process.exit(1);
  });
