// How Magento's cache looks in Redis. It has two formats, and this file is the only place that knows them:
//
//   zend     Cm_Cache_Backend_Redis, Magento 2.4.8 and earlier:
//            record  zc:k:69d_ID  (a hash: d data, t tags, m saved at, i lifetime)
//            tag     zc:ti:69d_CAT_P_8 = { 69d_ID, ... }, and zc:tags = all tags
//   symfony  Magento 2.4.9 and later:
//            record  69d_:ID  (a string)
//            tag     cache:tags:69d_CAT_P_8 = { ID, ... }, and cache:id_tags:69d_ID = the tags of the record
//
// In both Magento clears a tag the same way: it reads the set of the tag and deletes the records in it.

// The list of the tags of a record lives longer than the record, as in Magento.
const LONGER = 3600;
// Seconds since 1970 in front of the data of a symfony record: a string has no field for it.
const STAMP = 12;

class ZendFormat {
  name = 'zend';
  #prefix;

  constructor(prefix) {
    this.#prefix = prefix;
  }

  record(id) {
    return `zc:k:${this.#prefix}${id}`;
  }

  /** Is it a record name of this format? */
  owns(record) {
    return record.startsWith('zc:k:');
  }

  /** The record as the tag sets name it. */
  member(record) {
    return record.slice('zc:k:'.length);
  }

  recordOf(member) {
    return `zc:k:${member}`;
  }

  tagSet(tag) {
    return `zc:ti:${this.#prefix}${tag}`;
  }

  /** `{ data, saved }` of a record, or undefined. */
  async read(redis, record) {
    const [data, saved] = await redis.hmgetBuffer(record, 'd', 'm');
    return data ? { data, saved: Number(saved) } : undefined;
  }

  /** A record of Magento's own as text. */
  text(redis, record) {
    return redis.hget(record, 'd');
  }

  /** Adds the record and its place in the sets of `tags` to a transaction. */
  write(transaction, record, data, tags, { expire, now }) {
    const names = tags.map((tag) => `${this.#prefix}${tag}`);
    transaction.hset(record, { d: data, t: names.join(','), m: now, i: 0 }).expire(record, expire);
    transaction.sadd('zc:tags', ...names);
    for (const tag of tags) transaction.sadd(this.tagSet(tag), this.member(record));
  }
}

class SymfonyFormat {
  name = 'symfony';
  #prefix;

  constructor(prefix) {
    this.#prefix = prefix;
  }

  record(id) {
    return `${this.#prefix}:${id}`;
  }

  owns(record) {
    return record.startsWith(`${this.#prefix}:`);
  }

  member(record) {
    return record.slice(this.#prefix.length + 1);
  }

  recordOf(member) {
    return `${this.#prefix}:${member}`;
  }

  tagSet(tag) {
    return `cache:tags:${this.#prefix}${tag}`;
  }

  async read(redis, record) {
    const stored = await redis.getBuffer(record);
    return stored ? { data: stored.subarray(STAMP), saved: Number(stored.subarray(0, STAMP)) } : undefined;
  }

  text(redis, record) {
    return redis.get(record);
  }

  write(transaction, record, data, tags, { expire, now }) {
    transaction.setex(record, expire, Buffer.concat([Buffer.from(String(now).padStart(STAMP, '0')), data]));
    for (const tag of tags) transaction.sadd(this.tagSet(tag), this.member(record));
    // With this Magento takes a deleted record out of the sets of its other tags.
    const own = `cache:id_tags:${this.#prefix}${this.member(record)}`;
    transaction.sadd(own, ...tags).expire(own, expire + LONGER);
  }
}

const FORMATS = { zend: ZendFormat, symfony: SymfonyFormat };

/** The format by its name: `zend` or `symfony`. */
function formatOf(name, prefix) {
  if (!FORMATS[name]) throw new Error(`CACHE_FORMAT is "${name}": it is auto, zend (Magento 2.4.8 and earlier) or symfony (2.4.9 and later)`);
  return new FORMATS[name](prefix);
}

/** The format Magento writes in this Redis, by the set of its scope tag. Undefined when neither set is there. */
async function detectFormat(redis, prefix, scopeTag) {
  const [zend, symfony] = await Promise.all(['zend', 'symfony'].map((name) => redis.exists(formatOf(name, prefix).tagSet(scopeTag.toUpperCase()))));
  // The sets of the old format stay after an upgrade of Magento: the new one wins.
  return symfony ? 'symfony' : zend ? 'zend' : undefined;
}

module.exports = { formatOf, detectFormat };
