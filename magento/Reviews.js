const { Feature } = require('./Feature');
const { NotAnswered } = require('./errors');

/** Product reviews and their ratings. */
class Reviews extends Feature {
  /** Map(id => { rating_summary, reviews_count }). */
  async summary(ids, storeId) {
    if (!ids.length) return new Map();
    const rows = await this.db.select(
      'SELECT entity_pk_value, rating_summary, reviews_count FROM review_entity_summary WHERE entity_type = 1 AND store_id = :storeId AND entity_pk_value IN (:ids)',
      { ids, storeId }
    );
    return new Map(rows.map((row) => [Number(row.entity_pk_value), row]));
  }

  /** Approved reviews of a product, newest first, with the average of their ratings in percent. */
  async ofProduct(id, storeId, limit) {
    const rows = await this.db.select(
      `SELECT r.review_id, d.title, d.detail, d.nickname, CAST(r.created_at AS CHAR(19)) AS created_at
       FROM review r JOIN review_detail d ON d.review_id = r.review_id JOIN review_store s ON s.review_id = r.review_id AND s.store_id = :storeId
       WHERE r.entity_id = 1 AND r.entity_pk_value = :id AND r.status_id = 1 ORDER BY r.created_at DESC, r.review_id LIMIT ${Number(limit)}`,
      { id, storeId }
    );
    if (!rows.length) return [];
    const votes = await this.db.select(
      `SELECT v.review_id, SUM(v.percent) AS total, COUNT(*) AS votes FROM rating_option_vote v
       JOIN rating_store s ON s.rating_id = v.rating_id AND s.store_id = :storeId WHERE v.review_id IN (:ids) GROUP BY v.review_id`,
      { ids: rows.map((row) => row.review_id), storeId }
    );
    const averages = new Map(votes.map((row) => [row.review_id, Number(row.total) / Number(row.votes)]));
    return rows.map((row) => ({ ...row, average: averages.get(row.review_id) || 0 }));
  }

  async isActive(store) {
    return String(await this.config('catalog/review/active', store, '1')) !== '0';
  }

  /** The value of a product's `reviews(pageSize, currentPage)`: the first page only. */
  async page(id, store, { pageSize = 20, currentPage = 1 }) {
    if (currentPage !== 1 || pageSize < 1) throw new NotAnswered('page of reviews');
    const found = (await this.isActive(store)) ? await this.ofProduct(id, store.store_id, pageSize) : [];
    return { items: found.map((entry) => ({ nickname: entry.nickname, summary: entry.title, text: entry.detail, created_at: entry.created_at, average_rating: Math.round(entry.average * 100) / 100 })) };
  }
}

module.exports = { Reviews };
