// A cache in Magento's own Redis, in the format of Magento's cache (MagentoFormat.js: zend or symfony).
// An answer is a record of its own beside Magento's, and its id is in the same tag sets (MagentoTagIndex).
// So Magento itself deletes it when something is saved: this class never has to know of a change.
const crypto = require('node:crypto');
const { pack, unpack } = require('./compress');
const { MagentoTagIndex } = require('./MagentoTagIndex');
const { formatOf, detectFormat } = require('./MagentoFormat');
const { timed } = require('../utils/timing');

const REPORT_MS = 3600000;
const LOOK_MS = 60000;

class MagentoRedisCache {
  #redis;
  #prefix;
  #format;
  #ttl;
  #expire;
  #compression;
  #scopeTag;
  #tags;
  #reported = new Map();
  // format 'auto': Magento's format is looked for once a minute until its sets are found; zend until then.
  #auto;
  #lookedAt = -Infinity;
  #looking;

  /** `prefix` is `id_prefix` of the default cache in Magento's app/etc/env.php; `ttl`: seconds a record is fresh; `expire`: until it is deleted. */
  constructor(redis, { prefix, format = 'auto', ttl = 3600, expire = 86400, compression = true, scopeTag = 'MAGE' }) {
    this.#redis = redis;
    this.#prefix = prefix;
    this.#auto = format === 'auto';
    this.#format = formatOf(this.#auto ? 'zend' : format, prefix);
    this.#ttl = ttl;
    this.#expire = Math.max(expire, ttl);
    this.#compression = compression;
    this.#scopeTag = scopeTag;
    this.#tags = new MagentoTagIndex(redis, { format: this.#format, scopeTag });
  }

  key(...parts) {
    return this.#format.record(`NODEJENTO_${crypto.createHash('sha1').update(JSON.stringify(parts)).digest('hex').toUpperCase()}`);
  }

  /** `{ value, stale }`, or undefined. A Redis that is down is a miss. */
  async get(key) {
    return (await this.getMany([key]))[0];
  }

  /** The same for many keys at once, in their order. */
  async getMany(keys) {
    try {
      const format = await this.#current();
      // A key made before the format was found is a miss.
      const found = await timed('redis', () => Promise.all(keys.map((key) => (format.owns(key) ? format.read(this.#redis, key) : undefined))));
      return await Promise.all(found.map(async (record) => record && { value: JSON.parse(await unpack(record.data)), stale: Date.now() / 1000 - record.saved > this.#ttl }));
    } catch (error) {
      this.#report('redis', error.message);
      return keys.map(() => undefined);
    }
  }

  /** A record Magento itself keeps, by its id without the prefix, as text. Undefined when it is not there or not readable. */
  async magentoRecord(id) {
    try {
      const format = await this.#current();
      const value = await timed('redis', () => format.text(this.#redis, format.record(id)));
      // Magento compresses long records (gz:, sn:, ...); those are left to Magento.
      return value && /^[[{]/.test(value) ? value : undefined;
    } catch (error) {
      this.#report('redis', error.message);
    }
  }

  /** Saves a value under Magento's cache tags. Without tags nothing would clear it: not saved. */
  set(key, value, tags) {
    return this.setMany([{ key, value, tags }]);
  }

  /** The same for many `{ key, value, tags }` at once: all of them are saved, or none. */
  async setMany(entries) {
    try {
      const format = await this.#current();
      const tagged = entries.filter((entry) => entry.tags.length && format.owns(entry.key));
      if (!tagged.length) return false;
      const time = { expire: this.#expire, now: Math.floor(Date.now() / 1000) };
      const packed = await Promise.all(tagged.map((entry) => pack(JSON.stringify(entry.value), this.#compression)));
      // Records and tags in one transaction: a record without its tags would never be cleared.
      const save = this.#redis.multi();
      tagged.forEach((entry, index) => format.write(save, entry.key, packed[index], this.#tags.namesFor(entry.tags), time));
      // One command of a transaction can fail alone: a record without all of its tags must not stay.
      const failed = (await save.exec())?.find(([error]) => error);
      if (failed) {
        await this.#redis.unlink(...tagged.map((entry) => entry.key));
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
    await this.#current();
    const records = await this.#tags.ownRecords(tags);
    let cleared = 0;
    for (let i = 0; i < records.length; i += 500) cleared += await this.#redis.unlink(...records.slice(i, i + 500));
    if (!tags.length) await this.#tags.forgetOwn();
    return cleared;
  }

  close() {
    return this.#redis.quit();
  }

  // The format in use. With 'auto' it first looks which one Magento writes here.
  async #current() {
    if (this.#auto && Date.now() - this.#lookedAt >= LOOK_MS) {
      this.#lookedAt = Date.now();
      this.#looking = detectFormat(this.#redis, this.#prefix, this.#scopeTag).then(
        (name) => {
          if (!name) return;
          this.#auto = false;
          if (name === this.#format.name) return;
          this.#format = formatOf(name, this.#prefix);
          this.#tags.use(this.#format);
        },
        // Redis did not answer: look again next time.
        () => (this.#lookedAt = -Infinity),
      );
    }
    await this.#looking;
    return this.#format;
  }

  // Only a hint for who sets it up: the cache is used either way.
  async #lookForMagento() {
    if (await this.#tags.isMagentos()) return;
    this.#report('tags', `no records of Magento in this Redis (prefix "${this.#prefix}", scope tag "${this.#scopeTag}"). If that stays, check CACHE_REDIS_URL, CACHE_ID_PREFIX, CACHE_FORMAT and CACHE_SCOPE_TAG: Magento clears our answers only in its own Redis`);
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
  const redis = new Redis(env.CACHE_REDIS_URL, { maxRetriesPerRequest: 1, enableOfflineQueue: false, commandTimeout: 500, enableAutoPipelining: true, ...options }).on('error', () => {});
  return new MagentoRedisCache(redis, { prefix: env.CACHE_ID_PREFIX, format: env.CACHE_FORMAT || 'auto', ttl: Number(env.CACHE_TTL) || 3600, expire: Number(env.CACHE_EXPIRE) || 86400, compression: env.CACHE_COMPRESSION !== 'off', scopeTag: env.CACHE_SCOPE_TAG || 'MAGE' });
}

module.exports = { MagentoRedisCache, cacheFromEnv };
