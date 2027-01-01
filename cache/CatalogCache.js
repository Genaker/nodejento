// What was read of one product or one category, kept under the tag of Magento that clears it: cat_p_12 for
// product 12. Prices are never handed to it (utils/eav.js): they are read from the database every time.
//
// where: 'redis'    in Magento's Redis (MagentoRedisCache), shared by all processes, cleared by Magento;
//        'process'  in the memory of this Node.js process (lru-cache) for `memorySeconds`: every process
//                   has its own, and Magento cannot clear it, so it is short;
//        'none'     nowhere: every answer reads the database.
const { LRUCache } = require('lru-cache');

const WHERE = ['redis', 'process', 'none'];

class CatalogCache {
  #where;
  #cache;
  #memory;

  constructor({ where = 'none', cache, memorySeconds = 60 } = {}) {
    if (!WHERE.includes(where)) throw new Error(`CACHE_CATALOG is "${where}": it is redis, process or none`);
    if (where === 'redis' && !cache) throw new Error('CACHE_CATALOG=redis needs CACHE_ENABLED=1');
    this.#where = where;
    this.#cache = cache;
    this.#memory = new LRUCache({ max: 200000, ttl: Math.max(1, memorySeconds) * 1000 });
  }

  /**
   * `{ id: value }` for the ids. `kind`: cat_p or cat_c; `part`: what of the entity it is, a part of the key;
   * `load(ids)` reads those that are not kept, all at once, and gives `{ id: value }`.
   */
  async tagged(kind, part, ids, load) {
    if (this.#where === 'none' || !ids.length) return load(ids);
    const keys = ids.map((id) => (this.#cache ? this.#cache.key('catalog', kind, id, part) : `${kind}_${id}_${part}`));
    const kept = await this.#kept(keys);
    const result = {};
    const missing = ids.filter((id, index) => (kept[index] === undefined ? true : ((result[id] = kept[index]), false)));
    if (!missing.length) return result;
    const loaded = await load(missing);
    const entries = missing.map((id) => {
      // What comes back from the cache later has to look the same as now.
      result[id] = JSON.parse(JSON.stringify(loaded[id] ?? null));
      return { key: keys[ids.indexOf(id)], value: result[id], tags: [kind, `${kind}_${id}`] };
    });
    if (this.#where === 'redis') await this.#cache.setMany(entries);
    else for (const entry of entries) this.#memory.set(entry.key, entry.value);
    return result;
  }

  // For each key its value; undefined when it is not kept, or kept for longer than CACHE_TTL.
  async #kept(keys) {
    if (this.#where === 'process') return keys.map((key) => this.#memory.get(key));
    return (await this.#cache.getMany(keys)).map((record) => (record && !record.stale ? record.value : undefined));
  }
}

module.exports = { CatalogCache };
