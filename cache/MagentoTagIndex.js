// The cache tags of Magento in Redis (the format of Cm_Cache_Backend_Redis). Redis knows no tags: Magento keeps
// a set for each tag with the ids of the records that have it:
//
//   zc:ti:69d_CAT_P_8  =>  { Magento's record, Magento's record, our record }
//
// add() writes our record into these sets. That is all it takes: when product 8 is saved, Magento reads the set
// and deletes every record in it, ours too. Nobody tells us, and Magento needs no module for it.
const TAG = 'zc:ti:';
const TAGS = 'zc:tags';
const RECORD = 'zc:k:';
const CHECK_MS = 60000;
// Magento clears what has the tag and its scope tag (MAGE), or these and BLOCK_HTML; `cache:clean block_html`
// what has the last two. The scope tag is set in Magento's app/etc/di.xml, `scopeTag` here.
const TYPE = 'BLOCK_HTML';
// On every record of this server, to find them among Magento's.
const OWN = 'NODEJENTO';

class MagentoTagIndex {
  #redis;
  #prefix;
  #scopeTag;
  #found = false;
  #checkedAt = -Infinity;
  #checked;

  constructor(redis, { prefix, scopeTag }) {
    this.#redis = redis;
    this.#prefix = prefix;
    this.#scopeTag = scopeTag;
  }

  /** The tags a record with `tags` gets, as Magento writes them. Without the first two Magento would not clear it. */
  namesFor(tags) {
    return [...new Set([this.#scopeTag, TYPE, OWN, ...tags])].map((tag) => `${this.#prefix}${tag.toUpperCase()}`);
  }

  /** Writes the record `id` into the sets of `names`, as a part of the transaction that saves the record. */
  add(transaction, id, names) {
    transaction.sadd(TAGS, ...names);
    for (const name of names) transaction.sadd(`${TAG}${name}`, id);
    return transaction;
  }

  /** The ids of this server's own records with one of the tags, or of all. Some may be gone already. */
  async ownIds(tags = []) {
    const found = await Promise.all((tags.length ? tags : [OWN]).map((tag) => this.#redis.sinter(this.#set(OWN), this.#set(tag))));
    return [...new Set(found.flat())];
  }

  forgetOwn() {
    return this.#redis.unlink(this.#set(OWN));
  }

  /** Are there records of Magento here, with this prefix and scope tag? Looked for once a minute until found, then settled. */
  isMagentos() {
    if (!this.#found && Date.now() - this.#checkedAt >= CHECK_MS) {
      this.#checkedAt = Date.now();
      this.#checked = this.#look().then((found) => (this.#found = found));
      // Redis did not answer: that says nothing about the tags, ask again next time.
      this.#checked.catch(() => (this.#checkedAt = -Infinity));
    }
    return this.#checked;
  }

  async #look() {
    const ids = await this.#redis.sinter(this.#set('CONFIG'), this.#set(this.#scopeTag));
    // The sets can be left over from before a change: a record must be there too.
    return ids.length > 0 && (await this.#redis.exists(...ids.slice(0, 200).map((id) => `${RECORD}${id}`))) > 0;
  }

  #set(tag) {
    return `${TAG}${this.#prefix}${tag.toUpperCase()}`;
  }
}

module.exports = { MagentoTagIndex, RECORD };
