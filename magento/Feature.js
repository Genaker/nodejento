/** One feature of Magento: its tables and its rules. Other features are reached through `this.magento`. */
class Feature {
  constructor(magento) {
    this.magento = magento;
  }

  get db() {
    return this.magento.db;
  }

  /** A setting of the store, see Stores.config(). */
  config(path, store, fallback) {
    return this.magento.stores.config(path, store, fallback);
  }
}

const uid = (value) => Buffer.from(String(value)).toString('base64');
const empty = (value) => value === null || value === undefined || value === '';

module.exports = { Feature, uid, empty };
