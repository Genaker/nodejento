const { Feature, uid, empty } = require('./Feature');
const { only } = require('./errors');

const TYPES = ['VIRTUAL', 'PHYSICAL', 'COMBINED'];
const PHYSICAL = 1;
const ATTRIBUTES = ['giftcard_type', 'allow_open_amount', 'open_amount_min', 'open_amount_max', 'allow_message', 'is_redeemable', 'is_returnable'];

const number = (value) => (empty(value) ? null : Number(value));
const flag = (value) => (empty(value) ? null : Boolean(Number(value)));

/** Gift cards of Adobe Commerce (Magento_GiftCard). */
class GiftCards extends Feature {
  /** The amounts to choose from, for this website or all of them, the smallest first: Map(id => [amount]). */
  async amounts(cards, websiteId) {
    const result = new Map(cards.map((row) => [row.entity_id, []]));
    if (!cards.length) return result;
    const link = await this.magento.staging.linkField('catalog_product_entity');
    const byLink = new Map(cards.map((row) => [row.link_id, row.entity_id]));
    const rows = await this.db.select(
      `SELECT value_id, website_id, value, attribute_id, ${link} AS link_id FROM magento_giftcard_amount
       WHERE ${link} IN (:links) AND website_id IN (0, :websiteId) ORDER BY value, value_id`,
      { links: [...byLink.keys()], websiteId }
    );
    for (const row of rows) result.get(byLink.get(row.link_id)).push({ value_id: row.value_id, website_id: row.website_id, value: Number(row.value), attribute_id: row.attribute_id, website_value: Number(row.value) });
    return result;
  }

  /** Everything about these cards, for view(): Map(id => card). */
  async load(cards, store) {
    if (!cards.length) return new Map();
    const [attributes, amounts, message, length] = await Promise.all([
      this.magento.products.attributes(cards.map((row) => row.entity_id), ATTRIBUTES, store.store_id),
      this.amounts(cards, store.website_id),
      this.config('giftcard/general/allow_message', store, '1'),
      this.config('giftcard/general/message_max_length', store, '255'),
    ]);
    return new Map(cards.map((row) => [row.entity_id, { attributes: attributes[row.entity_id] || {}, amounts: amounts.get(row.entity_id), message: String(message) === '1', length: number(length) }]));
  }

  // What a shopper fills in. Not options of the product: Magento makes these fields itself.
  #fields({ attributes: a, amounts, message }) {
    const fields = [['Sender Name', 'giftcard_sender_name', true], ['Sender Email', 'giftcard_sender_email', true]];
    if (Number(a.giftcard_type) !== PHYSICAL) fields.push(['Recipient Name', 'giftcard_recipient_name', true], ['Recipient Email', 'giftcard_recipient_email', true]);
    if (message) fields.push(['Message', 'giftcard_message', false]);
    if (Number(a.allow_open_amount)) fields.push(['Custom Giftcard Amount', 'custom_giftcard_amount', !amounts.length]);
    return fields.map(([title, id, required], index) => only({ __typename: 'CustomizableFieldOption', uid: uid(`giftcard/${id}`), title, sort_order: index, required }));
  }

  /** The fields of a GiftCardProduct, on top of `base`, the fields every product has. `card` is from load(). */
  view(base, card, settings) {
    const { attributes: a, amounts } = card;
    // Only a card with one amount and nothing to type in has a price of its own; it is sold from the smallest amount.
    const price = { regular: amounts.length === 1 && !Number(a.allow_open_amount) ? amounts[0].value : 0, final: amounts.length ? amounts[0].value : 0 };
    return {
      ...base,
      price_range: this.magento.prices.range(price, price, settings.currency),
      // The value of the product as it is stored, also when it says "use the setting of the shop".
      allow_message: flag(a.allow_message),
      is_redeemable: flag(a.is_redeemable),
      message_max_length: card.length,
      allow_open_amount: flag(a.allow_open_amount),
      open_amount_min: number(a.open_amount_min),
      open_amount_max: number(a.open_amount_max),
      is_returnable: empty(a.is_returnable) ? null : String(a.is_returnable),
      giftcard_type: TYPES[Number(a.giftcard_type ?? 0)] ?? null,
      giftcard_amounts: amounts.map((amount) => only({ ...amount })),
      gift_card_options: this.#fields(card),
    };
  }
}

module.exports = { GiftCards };
