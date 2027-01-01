// Clears NodeJento's own records in Magento's Redis, nothing of Magento's:
//   npm run cache:clean                     all of them
//   npm run cache:clean cat_p_1 cms_b_1     those of product 1 and CMS block 1
require('dotenv').config({ quiet: true });
const { cacheFromEnv } = require('./MagentoRedisCache');

async function main() {
  const cache = cacheFromEnv({ ...process.env, CACHE_ENABLED: '1' }, { enableOfflineQueue: true, commandTimeout: 10000 });
  console.log(`Cleared: ${await cache.clean(process.argv.slice(2))}`);
  await cache.close();
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
