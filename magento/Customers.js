const crypto = require('node:crypto');
const { Feature } = require('./Feature');
const { NotAnswered } = require('./errors');
const { timed } = require('../utils/timing');

const CUSTOMER = 3;
const REMEMBERED = 10000;
const REFUSED_MS = 60000;
// Tokens Magento is asked about at one time; more than that are not answered.
const ASKED_AT_ONCE = 20;

function decode(part) {
  try {
    const value = JSON.parse(Buffer.from(part, 'base64url').toString());
    return value && typeof value === 'object' ? value : undefined;
  } catch {
    // Not JSON.
  }
}

/**
 * Customers who are signed in. Of a customer the catalog needs one thing, the customer group: prices and
 * rules are by group. Whatever is not certain about a token is not answered, and Magento decides.
 *
 * Magento signs its tokens with its encryption key, and that key stays in Magento. A token seen for the first
 * time is shown to Magento once; when Magento takes it, the token is known here until it expires. Whether it
 * was revoked, and the group, are read from the database for every request.
 */
class Customers extends Feature {
  // sha256 of a token => { valid: promise, until }. Never the token itself.
  #known = new Map();
  #asking = 0;

  // Does Magento take this token? `customer` is answered only for a valid one.
  async #askMagento(token, store) {
    const response = await fetch(this.magento.url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', store: store.code, authorization: `Bearer ${token}` },
      body: JSON.stringify({ query: '{ customer { email } }' }),
      signal: AbortSignal.timeout(5000),
    });
    const body = await response.json();
    return response.status === 200 && Boolean(body?.data?.customer?.email) && !body.errors;
  }

  #isValid(token, store, expires) {
    // By store: with accounts per website a token is good in one website only.
    const id = crypto.createHash('sha256').update(`${store.code}\n${token}`).digest('hex');
    const known = this.#known.get(id);
    if (known && known.until > Date.now()) return known.valid;
    // Many made-up tokens at once must not become as many requests to Magento.
    if (this.#asking >= ASKED_AT_ONCE) return false;
    if (this.#known.size >= REMEMBERED) this.#known.clear();
    const entry = { until: expires, valid: undefined };
    this.#asking++;
    entry.valid = timed('magento', () => this.#askMagento(token, store)).then((valid) => {
      if (!valid) entry.until = Math.min(expires, Date.now() + REFUSED_MS);
      return valid;
    }, () => {
      // Magento did not answer: ask again next time.
      if (this.#known.get(id) === entry) this.#known.delete(id);
      return false;
    }).finally(() => this.#asking--);
    this.#known.set(id, entry);
    return entry.valid;
  }

  /** The claims of a customer's token that Magento takes, { uid, iat, exp }, or undefined. */
  async #read(token, store) {
    const claims = this.magento.url && token.split('.').length === 3 && decode(token.split('.')[1]);
    if (!claims) return;
    const [uid, type, iat, exp] = [claims.uid, claims.utypid, claims.iat, claims.exp].map(Number);
    if (![uid, type, iat, exp].every((value) => Number.isInteger(value) && value > 0) || type !== CUSTOMER || exp * 1000 <= Date.now()) return;
    return (await this.#isValid(token, store, exp * 1000)) ? { uid, iat, exp } : undefined;
  }

  /** What Magento has of a customer now: read for every request, never kept. `excluded`: the group is shut out of the website. */
  async row(id, websiteId) {
    const excluded = (await this.db.hasTable('customer_group_excluded_website'))
      ? '(SELECT 1 FROM customer_group_excluded_website x WHERE x.customer_group_id = c.group_id AND x.website_id = :websiteId LIMIT 1)'
      : 'NULL';
    return this.db.one(
      `SELECT c.group_id, c.website_id, c.is_active, r.revoke_before, ${excluded} AS excluded FROM customer_entity c
       LEFT JOIN jwt_auth_revoked r ON r.user_id = c.entity_id AND r.user_type_id = ${CUSTOMER} WHERE c.entity_id = :id`,
      { id, websiteId }
    );
  }

  /**
   * The store as this visitor sees it: `customer_group_id` is 0 for a guest, and the group of the customer
   * for a valid `Authorization: Bearer ...`. A token that is wrong, expired or revoked is not answered.
   */
  async storeFor(store, authorization) {
    if (!authorization) return { ...store, customer_group_id: 0 };
    const [, token] = authorization.match(/^bearer ([\w.-]+)$/i) || [];
    const claims = token && (await this.#read(token, store));
    if (!claims) throw new NotAnswered('customer token');
    const customer = await this.row(claims.uid, store.website_id);
    if (!customer || !Number(customer.is_active)) throw new NotAnswered('customer');
    // Signed out, or a new password: every token issued until then.
    if (customer.revoke_before !== null && claims.iat <= Number(customer.revoke_before)) throw new NotAnswered('revoked customer token');
    // Accounts per website: in another website this is not a customer.
    if (String(await this.config('customer/account_share/scope', store, '1')) === '1' && Number(customer.website_id) !== Number(store.website_id)) throw new NotAnswered('customer of another website');
    if (customer.excluded) throw new NotAnswered('customer group excluded from the website');
    return { ...store, customer_group_id: Number(customer.group_id) };
  }
}

module.exports = { Customers };
