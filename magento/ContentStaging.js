const { currentVersion } = require('../utils/eav');
const { Feature } = require('./Feature');

/**
 * Content Staging of Adobe Commerce: products, categories, CMS pages and blocks have versions of a row
 * (created_in, updated_in), and other tables point at row_id. Open Source has neither.
 */
class ContentStaging extends Feature {
  isStaged(table) {
    return this.db.hasColumn(table, 'created_in');
  }

  /** The column other tables point at: row_id on Adobe Commerce, `plain` on Open Source. */
  async linkField(table, plain = 'entity_id') {
    return (await this.isStaged(table)) ? 'row_id' : plain;
  }

  /** SQL for a WHERE that keeps the version Magento shows now; it needs `version`. Empty on Open Source. */
  async now(table, alias = '') {
    const column = alias ? `${alias}.` : '';
    return (await this.isStaged(table)) ? ` AND ${column}created_in <= :version AND ${column}updated_in > :version` : '';
  }

  version() {
    return currentVersion(this.db.sequelize);
  }

  /** The row with this id in the version active now. */
  async activeRow(table, idColumn, id, columns) {
    return this.db.one(`SELECT ${columns} FROM ${table} WHERE ${idColumn} = :id${await this.now(table)}`, { id, version: await this.version() });
  }
}

module.exports = { ContentStaging };
