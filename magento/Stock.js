const { Feature } = require('./Feature');

/** Stock from Magento's stock index (cataloginventory_stock_status). */
class Stock extends Feature {
  /** Map(id => 1 | 0). */
  async status(ids) {
    if (!ids.length) return new Map();
    const rows = await this.db.select('SELECT product_id, stock_status FROM cataloginventory_stock_status WHERE product_id IN (:ids)', { ids });
    return new Map(rows.map((row) => [row.product_id, row.stock_status]));
  }

  /** Is Multi Source Inventory installed? */
  isMultiSource() {
    return this.db.hasTable('inventory_stock');
  }

  /** How many stocks the shop has; 1 without Multi Source Inventory. */
  async count() {
    if (!(await this.isMultiSource())) return 1;
    return this.db.cached('stocks', async () => Number((await this.db.one('SELECT COUNT(*) AS total FROM inventory_stock')).total));
  }

  /** Does the shop show products that are sold out? */
  async showsSoldOut(store) {
    return String(await this.config('cataloginventory/options/show_out_of_stock', store, '0')) === '1';
  }
}

module.exports = { Stock };
