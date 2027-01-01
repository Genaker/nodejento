const crypto = require('node:crypto');
const { Feature, empty } = require('./Feature');
const { NotAnswered } = require('./errors');

const IMAGE_ROLES = ['image', 'small_image', 'thumbnail'];

// The http and the https URL, when only one is set or both are the same. With two different ones
// the answer depends on how Magento itself was called; {{base_url}} is worked out by Magento.
function oneUrl(secure, unsecure) {
  const urls = [...new Set([secure, unsecure].filter((url) => !empty(url)))];
  if (urls.length > 1 || urls.some((url) => url.includes('{{'))) throw new NotAnswered('base URL setting');
  return urls[0] || null;
}

/** Product images: the gallery, and the URLs of Magento's image cache. */
class MediaGallery extends Feature {
  /** Gallery of products, with the store's label, position and state before the default ones: Map(id => [entry]). */
  async ofProducts(products, storeId) {
    const result = new Map(products.map((row) => [row.entity_id, []]));
    if (!products.length) return result;
    const link = await this.magento.staging.linkField('catalog_product_entity');
    const byLink = new Map(products.map((row) => [row.link_id, row.entity_id]));
    const rows = await this.db.select(
      `SELECT l.${link} AS link_id, g.value_id, g.value, g.media_type, COALESCE(s.label, d.label) AS label,
              COALESCE(s.position, d.position) AS position, COALESCE(s.disabled, d.disabled) AS disabled
       FROM catalog_product_entity_media_gallery_value_to_entity l
       JOIN catalog_product_entity_media_gallery g ON g.value_id = l.value_id
       LEFT JOIN catalog_product_entity_media_gallery_value s ON s.value_id = g.value_id AND s.${link} = l.${link} AND s.store_id = :storeId
       LEFT JOIN catalog_product_entity_media_gallery_value d ON d.value_id = g.value_id AND d.${link} = l.${link} AND d.store_id = 0
       WHERE l.${link} IN (:links) AND g.disabled = 0 ORDER BY position, g.value_id`,
      { links: [...byLink.keys()], storeId }
    );
    for (const row of rows) result.get(byLink.get(row.link_id)).push(row);
    return result;
  }

  /** The address of the folder Magento's image cache has for an image without a size. */
  async cacheUrl(store) {
    const get = (path, fallback) => this.config(path, store, fallback);
    const [quality, watermark, secureUrl, unsecureUrl, secureMedia, unsecureMedia] = await Promise.all([
      get('system/upload_configuration/jpeg_quality', '80'),
      get('design/watermark/small_image_image', null),
      get('web/secure/base_url', null),
      get('web/unsecure/base_url', null),
      get('web/secure/base_media_url', null),
      get('web/unsecure/base_media_url', null),
    ]);
    if (watermark) throw new NotAnswered('image watermark');
    const baseUrl = oneUrl(secureUrl, unsecureUrl);
    const mediaUrl = oneUrl(secureMedia, unsecureMedia);
    if (!baseUrl) throw new NotAnswered('base URL setting');
    // The folder is the md5 of the image's parameters (Catalog\Model\View\Asset\Image).
    const params = `h:empty_w:empty_rgb255,255,255_r:empty_q:${Number(quality)}_proportional_frame_transparency_doconstrainonly`;
    return `${mediaUrl || `${baseUrl}media/`}catalog/product/cache/${crypto.createHash('md5').update(params).digest('hex')}`;
  }

  /** GraphQL's `small_image` of a product. */
  smallImage(attributes, cacheUrl, sku) {
    const file = attributes.small_image;
    if (empty(file) || file === 'no_selection') throw new NotAnswered(`placeholder image of ${sku}`);
    // Without a label Magento uses the name as it is stored, entities not decoded.
    const label = empty(attributes.small_image_label) ? attributes.name ?? null : attributes.small_image_label;
    return { url: `${cacheUrl}${file}`, label };
  }

  /** GraphQL's `media_gallery` from the entries of a product. */
  images(entries, attributes, cacheUrl) {
    return entries.map((entry) => {
      if (entry.media_type !== 'image') throw new NotAnswered('product video');
      return {
        __typename: 'ProductImage',
        url: `${cacheUrl}${entry.value}`,
        // Only a label that was never set becomes the product name; an emptied one stays empty.
        label: entry.label ?? attributes.name ?? null,
        position: entry.position,
        disabled: Number(entry.disabled) === 1,
        types: IMAGE_ROLES.filter((role) => attributes[role] === entry.value),
      };
    });
  }
}

module.exports = { MediaGallery };
