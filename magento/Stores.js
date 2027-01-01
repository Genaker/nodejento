const { Feature } = require('./Feature');

/** Store views, and the settings of the admin (core_config_data) by scope. */
class Stores extends Feature {
  /** The store of the `Store` header, or the default store view. Null when unknown or switched off. */
  get(code) {
    return this.db.cached(`store:${code || ''}`, () =>
      code
        ? this.db.one(`SELECT s.store_id, s.website_id, s.group_id, s.code, g.root_category_id FROM store s JOIN store_group g ON g.group_id = s.group_id
             WHERE s.code = :code AND s.is_active = 1 AND s.store_id > 0`, { code })
        : this.db.one(
            `SELECT s.store_id, s.website_id, s.group_id, s.code, g.root_category_id FROM store_website w
             JOIN store_group g ON g.group_id = w.default_group_id
             JOIN store s ON s.store_id = g.default_store_id
             WHERE w.is_default = 1 AND s.is_active = 1`
          )
    );
  }

  /**
   * A setting for the store: store, then website, then default scope, then `fallback`.
   * Read from core_config_data only: a value set in app/etc/env.php or config.php is not seen.
   */
  config(path, store, fallback = null) {
    return this.db.cached(`config:${path}:${store.store_id}`, async () => {
      const rows = await this.db.select(
        `SELECT scope, value FROM core_config_data WHERE path = :path
         AND ((scope = 'stores' AND scope_id = :store) OR (scope = 'websites' AND scope_id = :website) OR scope = 'default')`,
        { path, store: store.store_id, website: store.website_id }
      );
      const found = ['stores', 'websites', 'default'].map((scope) => rows.find((row) => row.scope === scope)).find(Boolean);
      return found ? found.value : fallback;
    });
  }

  /** The active store views of the store's website with their group and website, in Magento's order. */
  websiteStores(store, currentGroup) {
    return this.db.select(
      `SELECT s.store_id, s.website_id, s.group_id, s.code, s.name, s.sort_order, g.code AS group_code, g.name AS group_name, g.default_store_id,
              w.code AS website_code, w.name AS website_name, w.default_group_id,
              (SELECT COUNT(*) FROM store_group c WHERE c.website_id = s.website_id) AS website_groups
       FROM store s JOIN store_group g ON g.group_id = s.group_id JOIN store_website w ON w.website_id = s.website_id
       WHERE s.website_id = :website AND s.is_active = 1 AND s.store_id > 0${currentGroup ? ' AND s.group_id = :group' : ''}
       ORDER BY s.sort_order, s.name`,
      { website: store.website_id, group: store.group_id }
    );
  }

  /**
   * The store views of the visitor's website, as `availableStores` lists them; `currentGroup`: of the visitor's store only.
   * `welcome` is added by Magento's theme module.
   */
  async available(store, currentGroup = false) {
    const rows = await this.websiteStores(store, currentGroup);
    return Promise.all(rows.map(async (row) => ({
      ...(await this.extraFields(row)),
      id: row.store_id,
      code: row.code,
      store_code: row.code,
      store_name: row.name,
      store_sort_order: row.sort_order,
      is_default_store: row.default_store_id === row.store_id,
      store_group_code: row.group_code,
      store_group_name: row.group_name,
      is_default_store_group: row.default_group_id === row.group_id,
      website_id: row.website_id,
      website_code: row.website_code,
      website_name: row.website_name,
      locale: await this.config('general/locale/code', row, 'en_US'),
      base_currency_code: await this.config('currency/options/base', row, 'USD'),
      default_display_currency_code: await this.config('currency/options/default', row, 'USD'),
      welcome: await this.config('design/header/welcome', row, 'Default welcome msg!'),
      // for the cache tags
      group_id: row.group_id,
      website_groups: Number(row.website_groups),
    })));
  }

  /** More fields of a store view, from settings: none in Magento itself. `row` works as a store for config(). */
  async extraFields() {
    return {};
  }

  async homePageIdentifier(store) {
    return String((await this.config('web/default/cms_home_page', store)) || 'home').split('|')[0];
  }
}

module.exports = { Stores };
