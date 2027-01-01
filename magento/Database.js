const { QueryTypes } = require('sequelize');
const { timed } = require('../utils/timing');

// Settings and attributes. Short: after a change in Magento the gateway asks again at once and keeps
// the answer for an hour, so an old setting must not get into it.
const CACHE_MS = 5000;

/** Magento's database: raw SQL, and a short memory for what is read all the time. */
class Database {
  #cache = new Map();

  constructor(sequelize, models) {
    this.sequelize = sequelize;
    this.models = models;
  }

  select(sql, replacements) {
    return this.sequelize.query(sql, { replacements, type: QueryTypes.SELECT });
  }

  async one(sql, replacements) {
    return (await this.select(sql, replacements))[0] || null;
  }

  /** `load()` once per `key` for a few seconds. A failed load is not kept. */
  cached(key, load) {
    const hit = this.#cache.get(key);
    if (hit && hit.until > Date.now()) return hit.loaded ? hit.value : timed('shared', () => hit.value);
    // Keys come from requests too (the store code): not without end.
    if (this.#cache.size >= 5000) this.#cache.clear();
    const value = load();
    const entry = { value, until: Date.now() + CACHE_MS, loaded: false };
    value.then(() => (entry.loaded = true), () => this.#cache.delete(key));
    this.#cache.set(key, entry);
    return value;
  }

  hasTable(name) {
    return this.cached(`table:${name}`, async () => (await this.sequelize.getQueryInterface().showAllTables()).some((table) => (table.tableName || table) === name));
  }

  hasColumn(table, column) {
    return this.cached(`column:${table}.${column}`, async () => column in (await this.sequelize.getQueryInterface().describeTable(table)));
  }
}

module.exports = { Database };
