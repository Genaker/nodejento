const { Feature } = require('./Feature');
const { NotAnswered, only } = require('./errors');

/** CMS pages and blocks. Their content is HTML with Magento's directives, which is not rendered here: an extension adds its own field for it. */
class Cms extends Feature {
  pageById(id) {
    return this.magento.staging.activeRow('cms_page', 'page_id', id, 'identifier, page_layout, is_active');
  }

  /** The active page of the store with this identifier; a page of the store itself before one for all. */
  async pageByIdentifier(identifier, storeId) {
    const { staging } = this.magento;
    const link = await staging.linkField('cms_page', 'page_id');
    return this.db.one(
      `SELECT p.* FROM cms_page p JOIN cms_page_store s ON s.${link} = p.${link}
       WHERE p.identifier = :identifier AND p.is_active = 1 AND s.store_id IN (0, :storeId)${await staging.now('cms_page', 'p')} ORDER BY s.store_id DESC LIMIT 1`,
      { identifier, storeId, version: await staging.version() }
    );
  }

  /** Active blocks for the store or for all stores, one row per block. */
  async blocksByIdentifier(identifiers, storeId) {
    const { staging } = this.magento;
    const link = await staging.linkField('cms_block', 'block_id');
    return this.db.select(
      `SELECT b.block_id, b.identifier, b.title, b.content FROM cms_block b
       WHERE b.identifier IN (:identifiers) AND b.is_active = 1${await staging.now('cms_block', 'b')}
         AND EXISTS (SELECT 1 FROM cms_block_store s WHERE s.${link} = b.${link} AND s.store_id IN (0, :storeId))`,
      { identifiers, storeId, version: await staging.version() }
    );
  }

  /** Stores of CMS blocks: Map(block id => [store id]). */
  async blockStores(ids) {
    const result = new Map();
    if (!ids.length) return result;
    const { staging } = this.magento;
    const link = await staging.linkField('cms_block', 'block_id');
    const rows = await this.db.select(
      `SELECT b.block_id, s.store_id FROM cms_block b JOIN cms_block_store s ON s.${link} = b.${link} WHERE b.block_id IN (:ids)${await staging.now('cms_block', 'b')}`,
      { ids, version: await staging.version() }
    );
    for (const row of rows) result.set(row.block_id, [...(result.get(row.block_id) || []), row.store_id]);
    return result;
  }

  /** The fields of a page (a row of cms_page) as GraphQL's CmsPage. */
  pageFields(page) {
    return {
      __typename: 'CmsPage',
      page_id: page.page_id,
      identifier: page.identifier,
      url_key: page.identifier,
      title: page.title,
      content_heading: page.content_heading,
      page_layout: page.page_layout,
      meta_title: page.meta_title,
      meta_description: page.meta_description,
      meta_keywords: page.meta_keywords,
    };
  }

  /** The fields of a block (a row of cms_block) as GraphQL's CmsBlock. */
  blockFields(block) {
    return { __typename: 'CmsBlock', block_id: block.block_id, identifier: block.identifier, title: block.title };
  }

  /** The value of GraphQL's `cmsPage(identifier)`. Magento answers an unknown page with an error, so it is asked. */
  async page({ identifier, id }, store) {
    if (id !== undefined || !identifier) throw new NotAnswered('CMS page by id');
    const page = await this.pageByIdentifier(identifier, store.store_id);
    if (!page) throw new NotAnswered(`CMS page ${identifier}`);
    return only(this.pageFields(page, store));
  }

  /** The value of GraphQL's `cmsBlocks(identifiers)`: in the order asked. */
  async blocks({ identifiers }, store) {
    if (!identifiers?.length || identifiers.some((identifier) => typeof identifier !== 'string' || !identifier || !Number.isNaN(Number(identifier)))) throw new NotAnswered('CMS block identifiers');
    const rows = await this.blocksByIdentifier([...new Set(identifiers)], store.store_id);
    return {
      items: [...new Set(identifiers)].map((identifier) => {
        const found = rows.filter((row) => row.identifier === identifier);
        // None: an error in Magento. Several, one per store view: which one it takes is not defined.
        if (found.length !== 1) throw new NotAnswered(`CMS block ${identifier}`);
        const [block] = found;
        return only(this.blockFields(block, store));
      }),
    };
  }
}

module.exports = { Cms };
