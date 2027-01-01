// The demo store's catalog rule prices are of the days it was saved; Magento's cron renews them every
// night, and prices older than that are left to Magento. This moves them to today, as the cron would:
// DB_NAME=magento_node node tests/fixtures/rule-prices-today.js
const { QueryTypes } = require('sequelize');
const { getSequelize } = require('../../config/db');

const FAR = 100000;

async function main() {
  const sequelize = getSequelize();
  const [{ last }] = await sequelize.query('SELECT MAX(rule_date) AS last FROM catalogrule_product_price', { type: QueryTypes.SELECT });
  if (!last) return sequelize.close();
  // The last day is tomorrow.
  const days = Math.round((Date.now() + 86400000 - new Date(last).getTime()) / 86400000);
  const move = (by) => (sequelize.getDialect() === 'postgres' ? `rule_date + ${by}` : `DATE_ADD(rule_date, INTERVAL ${by} DAY)`);
  // Away first: a date must not meet one that is not moved yet.
  await sequelize.query(`UPDATE catalogrule_product_price SET rule_date = ${move(FAR)}`);
  await sequelize.query(`UPDATE catalogrule_product_price SET rule_date = ${move(days - FAR)}`);
  console.log(`catalog rule prices moved by ${days} days`);
  return sequelize.close();
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
