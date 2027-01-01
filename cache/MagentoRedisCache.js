// A cache in Magento's own Redis, in the format of Magento's cache (Cm_Cache_Backend_Redis: 2.4.8 and earlier).
// An answer is a record of its own beside Magento's, and its id is in the same tag sets (MagentoTagIndex).
// So Magento itself deletes it when something is saved: this class never has to know of a change.
const crypto = require('node:crypto');
const { pack, unpack } = require('./compress');
const { MagentoTagIndex, RECORD: KEY } = require('./MagentoTagIndex');
const { timed } = require('../utils/timing');

const REPORT_MS = 3600000;

class MagentoRedisCache {
  #redis;
  #prefix;
  #ttl;
  #expire;
  #compression;
  #scopeTag;
  #tags;
  #reported = new Map();

  /** `prefix` is `id_prefix` of the default cache in Magento's app/etc/env.php; `ttl`: seconds a record is fresh; `expire`: until it is deleted. */
  constructor(redis, { prefix, ttl = 3600, expire = 86400, compression = true, scopeTag = 'MAGE' }) {
    this.#redis = redis;
    this.#prefix = prefix;
    this.#ttl = ttl;
    this.#expire = Math.max(expire, ttl);
    this.#compression = compression;
    this.#scopeTag = scopeTag;
    this.#tags = new MagentoTagIndex(redis, { prefix, scopeTag });
  }

  key(...parts) {
    return `${KEY}${this.#prefix}NODEJENTO_${crypto.createHash('sha1').update(JSON.stringify(parts)).digest('hex').toUpperCase()}`;
  }

  /** `{ value, stale }`, or undefined. A Redis that is down is a miss. */
  async get(key) {
    try {
      const [value, saved] = await timed('redis', () => this.#redis.hmgetBuffer(key, 'd', 'm'));
      if (!value) return undefined;
      return { value: JSON.parse(await unpack(value)), stale: Date.now() / 1000 - Number(saved) > this.#ttl };
    } catch (error) {
      this.#report('redis', error.message);
    }
  }

  /** A record Magento itself keeps, by its id without the prefix, as text. Undefined when it is not there or not readable. */
  async magentoRecord(id) {
    try {
      const value = await timed('redis', () => this.#redis.hget(`${KEY}${this.#prefix}${id}`, 'd'));
      // Magento compresses long records (gz:, sn:, ...); those are left to Magento.
      return value && /^[[{]/.test(value) ? value : undefined;
    } catch (error) {
      this.#report('redis', error.message);
    }
  }

  /** Saves a value under Magento's cache tags. Without tags nothing would clear it: not saved. */
  async set(key, value, tags) {
    if (!tags.length) return false;
    try {
      const names = this.#tags.namesFor(tags);
      const record = { d: await pack(JSON.stringify(value), this.#compression), t: names.join(','), m: Math.floor(Date.now() / 1000), i: 0 };
      // Record and tags in one transaction: a record without its tags would never be cleared.
      const save = this.#redis.multi().hset(key, record).expire(key, this.#expire);
      this.#tags.add(save, key.slice(KEY.length), names);
      // One command of a transaction can fail alone: a record without all of its tags must not stay.
      const failed = (await save.exec())?.find(([error]) => error);
      if (failed) {
        await this.#redis.unlink(key);
        throw failed[0];
      }
      this.#lookForMagento().catch(() => {});
      return true;
    } catch (error) {
      this.#report('redis', error.message);
      return false;
    }
  }

  /** Clears only these records, never Magento's own: those with one of the tags, or all. Returns how many. */
  async clean(tags = []) {
    const ids = await this.#tags.ownIds(tags);
    let cleared = 0;
    for (let i = 0; i < ids.length; i += 500) cleared += await this.#redis.unlink(...ids.slice(i, i + 500).map((id) => `${KEY}${id}`));
    if (!tags.length) await this.#tags.forgetOwn();
    return cleared;
  }

  close() {
    return this.#redis.quit();
  }

  // Only a hint for who sets it up: the cache is used either way.
  async #lookForMagento() {
    if (await this.#tags.isMagentos()) return;
    this.#report('tags', `no records of Magento in this Redis (prefix "${this.#prefix}", scope tag "${this.#scopeTag}"). If that stays, check CACHE_REDIS_URL, CACHE_ID_PREFIX and CACHE_SCOPE_TAG: Magento clears our answers only in its own Redis`);
  }

  // What stays is logged once an hour, each kind by itself.
  #report(kind, message) {
    if (Date.now() - (this.#reported.get(kind) ?? -Infinity) < REPORT_MS) return;
    this.#reported.set(kind, Date.now());
    console.warn(`[cache] Magento's Redis cache: ${message}`);
  }
}

/** The cache from the environment, or undefined when it is not switched on. */
function cacheFromEnv(env = process.env, options = {}) {
  if (env.CACHE_ENABLED !== '1') return undefined;
  if (!env.CACHE_REDIS_URL || env.CACHE_ID_PREFIX === undefined) throw new Error('CACHE_ENABLED=1 needs CACHE_REDIS_URL and CACHE_ID_PREFIX (id_prefix in app/etc/env.php)');
  const { Redis } = require('ioredis');
  const redis = new Redis(env.CACHE_REDIS_URL, { maxRetriesPerRequest: 1, enableOfflineQueue: false, commandTimeout: 500, ...options }).on('error', () => {});
  return new MagentoRedisCache(redis, { prefix: env.CACHE_ID_PREFIX, ttl: Number(env.CACHE_TTL) || 3600, expire: Number(env.CACHE_EXPIRE) || 86400, compression: env.CACHE_COMPRESSION !== 'off', scopeTag: env.CACHE_SCOPE_TAG || 'MAGE' });
}

module.exports = { MagentoRedisCache, cacheFromEnv };
