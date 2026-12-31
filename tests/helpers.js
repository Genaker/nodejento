const { getSequelize } = require('../config/db');
const { Magento } = require('../magento');

async function skipUnlessDbReachable(t) {
  try {
    await getSequelize().authenticate();
    return true;
  } catch (err) {
    t.skip(`Database not reachable: ${err.message}`);
    return false;
  }
}

/**
 * Magento's features without a database: `reads` replaces what would read a table, by feature and
 * method, e.g. { 'prices.index': async (ids) => new Map() }. `search` replaces the catalog search.
 * `extensions`: what loadExtensions() gives.
 */
function fakeMagento(reads = {}, search, extensions) {
  const magento = new Magento(null, null, { extensions });
  for (const [name, read] of Object.entries(reads)) {
    const [feature, method] = name.split('.');
    if (!method) continue;
    if (typeof magento[feature]?.[method] !== 'function') throw new Error(`Magento has no ${name}`);
    magento[feature][method] = read;
  }
  if (search) magento.search = search;
  return magento;
}

module.exports = { skipUnlessDbReachable, fakeMagento };
