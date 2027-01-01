// Everything about caching, apart from the business logic:
//   CacheTags          which tags an answer has (made from its data)
//   MagentoRedisCache  keeps answers in Magento's Redis as records of their own
//   MagentoTagIndex    puts them into Magento's tag sets, so that Magento deletes them there
//   MagentoFormat      how Magento's cache looks in Redis: zend (2.4.8 and earlier) or symfony (2.4.9 and later)
//   CatalogCache       keeps what was read of one product or category, under its tag; never a price
//   compress           makes big records small (Brotli)
//   withCache          asks the cache first, then the business logic, and saves its answer
//   clean.js           the command `npm run cache:clean`
const { CacheTags } = require('./CacheTags');
const { MagentoRedisCache, cacheFromEnv } = require('./MagentoRedisCache');
const { CatalogCache } = require('./CatalogCache');
const { timed } = require('../utils/timing');

// Part of the key. Change it with the shape of a record, so that a new release does not read old ones.
const FORMAT = 2;

// What is being made right now: cache => Map(id => promise that ends when the answer is saved).
const running = new WeakMap();

// The answer comes before it is saved; who waits for the same one waits until it is saved.
function make(cache, id, answer) {
  if (!running.has(cache)) running.set(cache, new Map());
  const mine = running.get(cache);
  const saved = answer
    .then(({ value, tags }) => (tags.length ? cache.set(id, { value, tags }, tags) : false), () => false)
    .finally(() => mine.get(id) === saved && mine.delete(id));
  mine.set(id, saved);
  return answer;
}

/**
 * `load(cacheTags)` makes the answer and hands its data to `cacheTags`. Without a `cache` it is only
 * called. `fresh`: do not read the cache, but save the new answer. `keep(value)`: is it good enough to save?
 * Gives { value, tags, state }: state is HIT, STALE or MISS, or undefined without a cache.
 *
 * - An answer past its time is given once more (STALE) while a new one is made. What Magento cleared
 *   is gone from Redis, so an answer that is known to be wrong is never given.
 * - Many requests for the same thing at once: the first one makes it, the others wait and read it.
 */
async function withCache(cache, { key, fresh = false, keep = () => true }, load) {
  const answer = async () => {
    const cacheTags = new CacheTags();
    const value = await load(cacheTags);
    // Without tags (an unknown URL, for example) nobody could clear the answer: nobody may keep it.
    return { value, tags: keep(value) ? cacheTags.getTags() : [] };
  };
  if (!cache) return answer();
  const id = cache.key(FORMAT, ...key);
  if (!fresh) {
    let kept = await cache.get(id);
    const other = running.get(cache)?.get(id);
    if (!kept && other) {
      await timed('shared', () => other);
      // Read it again instead of taking it over: Magento may have cleared it in the meantime.
      kept = await cache.get(id);
    }
    if (kept?.stale && !other) make(cache, id, answer()).catch((error) => console.warn(`[cache] ${error.message}`));
    if (kept) return { ...kept.value, state: kept.stale ? 'STALE' : 'HIT' };
  }
  return { ...(await make(cache, id, answer())), state: 'MISS' };
}

let shared;

/**
 * The caches of this process, from the environment, made once:
 *   cache    Magento's Redis (CACHE_ENABLED=1), or undefined
 *   pages    the same for whole pages of the storefront, undefined with CACHE_PAGES=0
 *   catalog  CACHE_CATALOG: redis (the default with CACHE_ENABLED=1), process or none (the default without)
 */
function caches(env = process.env) {
  if (shared) return shared;
  const cache = cacheFromEnv(env);
  const memorySeconds = env.CACHE_MEMORY_SECONDS === undefined ? 60 : Number(env.CACHE_MEMORY_SECONDS);
  const catalog = new CatalogCache({ where: env.CACHE_CATALOG || (cache ? 'redis' : 'none'), cache, memorySeconds });
  return (shared = { cache, pages: env.CACHE_PAGES === '0' ? undefined : cache, catalog });
}

/** Other caches for the code that runs in `work`: for tests. */
async function withCaches(other, work) {
  const before = shared;
  shared = other;
  try {
    return await work();
  } finally {
    shared = before;
  }
}

module.exports = { CacheTags, MagentoRedisCache, CatalogCache, cacheFromEnv, withCache, caches, withCaches };
