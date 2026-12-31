// A cache in Magento's own Redis, in the format of Magento's cache (Cm_Cache_Backend_Redis: 2.4.8 and
// earlier). When something is saved, Magento deletes every record with its tags there, so it
// clears these records too, without a request and without knowing of them.
const crypto = require('node:crypto');
const { pack, unpack } = require('./compress');

const KEY = 'zc:k:';
const TAG = 'zc:ti:';
const TAGS = 'zc:tags';
// Magento clears what has the tag and its scope tag (MAGE), or these and BLOCK_HTML; `cache:clean block_html`
// what has the last two. The scope tag is set in Magento's app/etc/di.xml, `scopeTag` here.
const TYPE = 'BLOCK_HTML';
// On every record of this class, to find them among Magento's.
const OWN = 'NODEJENTO';

class MagentoCache {
  #redis;
  #prefix;
  #ttl;
  #expire;
  #compression;
  #scopeTag;
  #known = false;
  #complained = 0;

  /** `prefix` is `id_prefix` of the default cache in Magento's app/etc/env.php; `ttl`: seconds a record is fresh; `expire`: until it is deleted. */
  constructor(redis, { prefix, ttl = 3600, expire = 86400, compression = true, scopeTag = 'MAGE' }) {
    this.#redis = redis;
    this.#prefix = prefix;
    this.#ttl = ttl;
    this.#expire = Math.max(expire, ttl);
    this.#compression = compression;
    this.#scopeTag = scopeTag;
  }

  key(...parts) {
    return `${KEY}${this.#prefix}NODEJENTO_${crypto.createHash('sha1').update(JSON.stringify(parts)).digest('hex').toUpperCase()}`;
  }

  /** `{ value, stale }`, or undefined. A Redis that is down is a miss. */
  async get(key) {
    try {
      const [value, saved] = await this.#redis.hmgetBuffer(key, 'd', 'm');
      if (!value) return undefined;
      return { value: JSON.parse(await unpack(value)), stale: Date.now() / 1000 - Number(saved) > this.#ttl };
    } catch (error) {
      this.#complain(error.message);
    }
  }

  /** A record Magento itself keeps, by its id without the prefix, as text. Undefined when it is not there or not readable. */
  async magentoRecord(id) {
    try {
      const value = await this.#redis.hget(`${KEY}${this.#prefix}${id}`, 'd');
      // Magento compresses long records (gz:, sn:, ...); those are left to Magento.
      return value && /^[[{]/.test(value) ? value : undefined;
    } catch (error) {
      this.#complain(error.message);
    }
  }

  /** Saves a value under Magento's cache tags. Without tags nothing would clear it: not saved. */
  async set(key, value, tags) {
    if (!tags.length) return false;
    try {
      if (!(await this.#isMagentos())) {
        this.#complain(`no cache of Magento with the prefix "${this.#prefix}" and the tag "${this.#scopeTag}" in this Redis database, nothing is saved`);
        return false;
      }
      const all = [...new Set([this.#scopeTag, TYPE, OWN, ...tags])].map((tag) => `${this.#prefix}${tag.toUpperCase()}`);
      const id = key.slice(KEY.length);
      const save = this.#redis.multi().hset(key, { d: await pack(JSON.stringify(value), this.#compression), t: all.join(','), m: Math.floor(Date.now() / 1000), i: 0 }).expire(key, this.#expire).sadd(TAGS, ...all);
      for (const tag of all) save.sadd(`${TAG}${tag}`, id);
      await save.exec();
      return true;
    } catch (error) {
      this.#complain(error.message);
      return false;
    }
  }

  /** Clears only these records, never Magento's own: those with one of the tags, or all. Returns how many. */
  async clean(tags = []) {
    const set = (tag) => `${TAG}${this.#prefix}${tag.toUpperCase()}`;
    const found = await Promise.all((tags.length ? tags : [OWN]).map((tag) => this.#redis.sinter(set(OWN), set(tag))));
    const ids = [...new Set(found.flat())];
    // The sets also list records that are gone already.
    let cleared = 0;
    for (let i = 0; i < ids.length; i += 500) cleared += await this.#redis.unlink(...ids.slice(i, i + 500).map((id) => `${KEY}${id}`));
    if (!tags.length) await this.#redis.unlink(set(OWN));
    return cleared;
  }

  close() {
    return this.#redis.quit();
  }

  // With a wrong database, prefix or scope tag Magento would never clear these records, so look for its
  // own first: the records of its configuration are always there and have the scope tag as well.
  async #isMagentos() {
    this.#known ||= (await this.#redis.sinter(`${TAG}${this.#prefix}CONFIG`, `${TAG}${this.#prefix}${this.#scopeTag.toUpperCase()}`)).length > 0;
    return this.#known;
  }

  #complain(message) {
    if (Date.now() - this.#complained < 60000) return;
    this.#complained = Date.now();
    console.warn(`[cache] ${message}`);
  }
}

/** The cache from the environment, or undefined when it is not switched on. */
function cacheFromEnv(env = process.env, options = {}) {
  if (env.CACHE_ENABLED !== '1') return undefined;
  if (!env.CACHE_REDIS_URL || env.CACHE_ID_PREFIX === undefined) throw new Error('CACHE_ENABLED=1 needs CACHE_REDIS_URL and CACHE_ID_PREFIX (id_prefix in app/etc/env.php)');
  const { Redis } = require('ioredis');
  const redis = new Redis(env.CACHE_REDIS_URL, { maxRetriesPerRequest: 1, enableOfflineQueue: false, commandTimeout: 500, ...options }).on('error', () => {});
  return new MagentoCache(redis, { prefix: env.CACHE_ID_PREFIX, ttl: Number(env.CACHE_TTL) || 3600, expire: Number(env.CACHE_EXPIRE) || 86400, compression: env.CACHE_COMPRESSION !== 'off', scopeTag: env.CACHE_SCOPE_TAG || 'MAGE' });
}

module.exports = { MagentoCache, cacheFromEnv };
