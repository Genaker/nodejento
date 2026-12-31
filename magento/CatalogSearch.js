// Magento's product index in OpenSearch / Elasticsearch: which products are in a category, in which
// order, and the layered navigation. The queries are the ones Magento sends
// (graphql_product_search_with_aggregation); the layers are built as CatalogGraphQl builds them.
const { Feature, uid } = require('./Feature');
const { categoryId } = require('./Categories');
const { NotAnswered } = require('./errors');

const VISIBLE_IN_CATALOG = [2, 4];
const VISIBLE_IN_SEARCH = [3, 4];
// Words Magento takes out of a search in English (stopwords_en_US.csv), as they are written: lower case.
const STOP_WORDS = new Set('a an and are as at be but by for if in into is it no not of on or s such t that the their then there these they this to was will with'.split(' '));
const PRICE_RANGES = [1, 10, 100, 1000, 10000, 100000];
const ID_SORT = (order) => ({ _script: { type: 'number', script: { source: "Long.parseLong(doc['_id'].value)", lang: 'painless' }, order } });

/** Sends searches. The address is OPENSEARCH_URL, or else what the Magento admin has set. */
function createClient(config, address = process.env.OPENSEARCH_URL) {
  async function settings(store) {
    const get = (path, fallback) => config(`catalog/search/${path}`, store, fallback);
    const engine = await get('engine', null);
    if (!engine) throw new NotAnswered('search engine setting');
    const [host, port, prefix, auth] = await Promise.all([
      get(`${engine}_server_hostname`, 'localhost'), get(`${engine}_server_port`, '9200'), get(`${engine}_index_prefix`, 'magento2'), get(`${engine}_enable_auth`, '0'),
    ]);
    // The password is encrypted in the database.
    if (!address && String(auth) === '1') throw new NotAnswered('search engine password, set OPENSEARCH_URL');
    const base = address || (host.includes('://') ? `${host}:${port}` : `http://${host}:${port}`);
    return { base, index: `${prefix}_product_${store.store_id}` };
  }
  return async function search(store, body) {
    const { base, index } = await settings(store);
    const url = new URL(`${base.replace(/\/$/, '')}/${index}/_search`);
    const headers = { 'content-type': 'application/json' };
    if (url.username) {
      headers.authorization = `Basic ${Buffer.from(`${decodeURIComponent(url.username)}:${decodeURIComponent(url.password)}`).toString('base64')}`;
      url.username = url.password = '';
    }
    let response;
    try {
      response = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(3000) });
    } catch (error) {
      throw new NotAnswered(`search engine: ${error.message}`);
    }
    if (!response.ok) throw new NotAnswered(`search engine answered ${response.status}`);
    return response.json();
  };
}

// The price fields of the index are by customer group and website: price_0_1 is for a guest.
const priceField = (store) => `${Number(store.customer_group_id || 0)}_${store.website_id}`;

function onlyKeys(object, allowed, what) {
  if (!object || typeof object !== 'object' || !Object.keys(object).length || Object.keys(object).some((key) => !allowed.includes(key))) throw new NotAnswered(what);
}

function listOf(condition, what) {
  onlyKeys(condition, ['eq', 'in'], what);
  const values = [...(condition.eq === undefined ? [] : [condition.eq]), ...(condition.in || [])];
  if (!values.length) throw new NotAnswered(what);
  return values;
}

/** The `filter` argument as a search query: { query, categories }. */
function buildQuery(filter, layers, priceOf, visibilities) {
  const must = [{ terms: { visibility: visibilities } }];
  let categories = [];
  for (const [name, condition] of Object.entries(filter)) {
    if (name === 'category_uid') {
      categories = listOf(condition, 'category filter').map(categoryId);
      must.push({ terms: { category_ids: categories } });
    } else if (name === 'sku') {
      must.push({ terms: { 'sku.keyword': listOf(condition, 'sku filter') } });
    } else if (name === 'price') {
      onlyKeys(condition, ['from', 'to'], 'price filter');
      const range = {};
      for (const [key, operator] of [['from', 'gte'], ['to', 'lte']]) {
        if (condition[key] === undefined) continue;
        range[operator] = Number(condition[key]);
        if (condition[key] === '' || !Number.isFinite(range[operator])) throw new NotAnswered('price filter');
      }
      must.push({ range: { [`price_${priceOf}`]: range } });
    } else {
      const layer = layers.find((candidate) => candidate.code === name && candidate.input !== 'price');
      if (!layer) throw new NotAnswered(`filter ${name}`);
      must.push({ terms: { [name]: listOf(condition, `filter ${name}`) } });
    }
  }
  return { query: { bool: { must } }, categories };
}

// The relevance of Magento's search (request "graphql_product_search", MatchQuery): the weight of
// each attribute plus one, over all attributes that can be searched.
function buildSearch(term, attributes) {
  if (/["\\]/.test(term) || term.length > 128) throw new NotAnswered('search phrase');
  const text = term.split(' ').filter((word) => !STOP_WORDS.has(word)).join(' ').trim();
  if (!text) throw new NotAnswered('search phrase');
  const number = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(text);
  // Numbers are looked up in prices and whole-number fields as well.
  if (number) throw new NotAnswered('search for a number');
  const should = [{ match: { sku: { query: text, boost: 2 } } }, { match: { _search: { query: text, boost: 2 } } }];
  for (const { code, input, backend, weight } of attributes) {
    if (['price', 'date', 'datetime', 'weight'].includes(input) || ['decimal', 'datetime'].includes(backend)) continue;
    const field = ['select', 'multiselect', 'boolean'].includes(input) ? `${code}_value` : code;
    should.push({ match: { [field]: { query: text, boost: Number(weight) + 1 } } });
  }
  const weightOf = (code) => Number(attributes.find((attribute) => attribute.code === code)?.weight ?? 1) + 1;
  should.push(
    { match: { _search: { query: text, boost: 2 } } },
    { match_phrase_prefix: { name: { query: text, boost: weightOf('name'), analyzer: 'prefix_search' } } },
    { match_phrase_prefix: { sku: { query: text, boost: weightOf('sku'), analyzer: 'sku_prefix_search' } } }
  );
  return { should, minimum_should_match: 1 };
}

function buildSort(sort, categories, priceOf, term) {
  if (term && (!sort || (Object.keys(sort).length === 1 && sort.relevance === 'DESC'))) return [{ _score: { order: 'desc' } }, ID_SORT('desc')];
  const entries = Object.entries(sort || (categories.length === 1 ? { position: 'ASC' } : {}));
  if (entries.length > 1) throw new NotAnswered('sort by several fields');
  if (!entries.length) return [ID_SORT('desc')];
  const [[name, direction]] = entries;
  if (!['ASC', 'DESC'].includes(direction)) throw new NotAnswered('sort direction');
  const order = direction.toLowerCase();
  if (name === 'position') {
    if (categories.length !== 1) throw new NotAnswered('position in several categories');
    // A category without products has no such field in the index.
    return [{ [`position_category_${categories[0]}`]: { order, unmapped_type: 'integer' } }, ID_SORT('desc')];
  }
  if (name === 'name') return [{ 'name.sort_name': { order } }, ID_SORT(order)];
  if (name === 'price') return [{ [`price_${priceOf}`]: { order } }, ID_SORT(order)];
  throw new NotAnswered(`sort by ${name}`);
}

function aggregationQueries(layers, priceOf) {
  const price = `price_${priceOf}`;
  const queries = { categories: { terms: { field: 'category_ids', size: 500 } } };
  for (const layer of layers) {
    if (layer.input === 'price') {
      queries.price_max = { max: { field: price } };
      for (const range of PRICE_RANGES) queries[`price_${range}`] = { histogram: { field: price, interval: range, min_doc_count: 1 } };
    } else queries[`layer_${layer.code}`] = { terms: { field: layer.code, size: 500 } };
  }
  return queries;
}

// Search\Dynamic\Algorithm\Auto: the largest power of ten that gives two ranges, not below 10.
function priceLayer(layer, aggregations) {
  const max = Math.floor(aggregations.price_max?.value ?? 0);
  let range;
  let buckets = [];
  let index = 1;
  do {
    range = 10 ** (String(max).length - index);
    if (!PRICE_RANGES.includes(range)) throw new NotAnswered('price range');
    buckets = aggregations[`price_${range}`].buckets;
    index++;
  } while (range > 10 && buckets.length < 2);
  if (!buckets.length) return null;
  const options = buckets.map((bucket) => {
    const step = Math.trunc(bucket.key / range + 1);
    const [from, to] = [step === 1 ? 0 : (step - 1) * range, step * range];
    return { label: `${from}-${to}`, value: `${from}_${to}`, count: bucket.doc_count };
  });
  return { attribute_code: 'price', label: layer.label, position: layer.position, count: options.length, options };
}

function attributeLayer(layer, buckets, labels) {
  const counts = new Map((buckets || []).map((bucket) => [String(bucket.key), bucket.doc_count]));
  if (!counts.size) return null;
  let known = [['0', 'No'], ['1', 'Yes']];
  if (layer.input !== 'boolean') {
    const own = labels.filter((option) => option.attribute_code === layer.code && option.option_id !== null);
    // Magento joins the options of every attribute with this code, a customer attribute included
    // (gender: "Male", 0 products). What comes out of that is not reproduced.
    if (own.some((option) => option.attribute_id !== layer.attribute_id)) throw new NotAnswered(`filter ${layer.code} of two attributes`);
    // By sort_order, as Magento. Of two options with the same one Magento's database decides which is
    // first, and that changes with the query and the connection; here it is always the older option.
    known = own.map((option) => [String(option.option_id), option.label]);
  }
  const options = known.map(([value, label]) => ({ label, value, count: counts.get(value) || 0 }));
  for (const [value, count] of counts) if (!known.some(([id]) => id === value)) options.push({ label: value, value, count });
  const shown = layer.filterable === 1 ? options.filter((option) => option.count) : options;
  return { attribute_code: layer.code, label: layer.label, position: layer.position, count: shown.length, options: shown };
}

/** Magento's catalog search: one page of a category or of a search, and its layered navigation. */
class CatalogSearch extends Feature {
  /** `client(store, body)` sends a search; without it the search engine of the shop is asked. */
  constructor(magento, client) {
    super(magento);
    this.client = client || createClient((path, store, fallback) => this.config(path, store, fallback));
  }

  async #prepare(store) {
    const [layers, algorithm] = await Promise.all([this.magento.layeredNavigation.filterable(store.store_id), this.config('catalog/layered_navigation/price_range_calculation', store, 'auto')]);
    if (algorithm !== 'auto') throw new NotAnswered('price range algorithm');
    for (const layer of layers) if (!['select', 'multiselect', 'boolean', 'price'].includes(layer.input) || (layer.input === 'price' && layer.code !== 'price')) throw new NotAnswered(`filterable attribute ${layer.code}`);
    return layers;
  }

  async #layers(store, layers, aggregations, categories, directChildrenOnly) {
    const { layeredNavigation, categories: tree } = this.magento;
    const buildCategories = async () => {
      let buckets = aggregations.categories.buckets;
      if (String(await this.config('catalog/layered_navigation/display_category', store, '1')) !== '1') return null;
      if (directChildrenOnly && categories.length) {
        const children = (await tree.children(categories)).map((row) => row.entity_id);
        const active = await tree.attributes(children, ['is_active'], store.store_id);
        buckets = buckets.filter((bucket) => children.includes(bucket.key) && Number(active[bucket.key]?.is_active) === 1);
      }
      const ids = buckets.map((bucket) => bucket.key);
      const [rows, names] = await Promise.all([tree.rows(ids), tree.attributes(ids, ['name'], store.store_id)]);
      const inStore = new Set(rows.filter((row) => String(row.path).startsWith(`1/${store.root_category_id}/`)).map((row) => row.entity_id));
      const options = buckets.filter((bucket) => inStore.has(bucket.key)).map((bucket) => ({ label: names[bucket.key]?.name ?? String(bucket.key), value: uid(bucket.key), count: bucket.doc_count }));
      return options.length ? { attribute_code: 'category_uid', label: 'Category', position: null, count: options.length, options } : null;
    };
    const price = layers.find((layer) => layer.input === 'price');
    // As Magento asks: the values of every layer that found something, and the codes of those layers.
    const filled = layers.filter((layer) => layer !== price && aggregations[`layer_${layer.code}`].buckets.length);
    const found = filled.flatMap((layer) => aggregations[`layer_${layer.code}`].buckets.map((bucket) => bucket.key));
    const [labels, categoryLayer] = await Promise.all([layeredNavigation.options(found, store.store_id, filled.map((layer) => layer.code)), buildCategories()]);
    return [
      price && priceLayer(price, aggregations),
      categoryLayer,
      ...layers.filter((layer) => layer !== price).map((layer) => attributeLayer(layer, aggregations[`layer_${layer.code}`].buckets, labels)),
    ].filter(Boolean);
  }

  /**
   * One page of products: { ids, total, categories, visibilities, aggregations(directChildrenOnly) }.
   * Both come from one request; the layers are built only when they are asked for.
   */
  async products({ term, filter, sort, pageSize, currentPage, withLayers }, store) {
    const layers = await this.#prepare(store);
    const visibilities = term ? VISIBLE_IN_SEARCH : VISIBLE_IN_CATALOG;
    const { query, categories } = buildQuery(filter, layers, priceField(store), visibilities);
    if (term) {
      const [attributes, locale, minimum] = await Promise.all([
        this.magento.layeredNavigation.searchable(), this.config('general/locale/code', store, 'en_US'), this.config(`catalog/search/${await this.config('catalog/search/engine', store, '')}_minimum_should_match`, store, ''),
      ]);
      if (locale !== 'en_US' || minimum) throw new NotAnswered('search settings');
      Object.assign(query.bool, buildSearch(term, attributes));
    }
    const answer = await this.client(store, {
      query,
      from: (currentPage - 1) * pageSize,
      size: pageSize,
      _source: false,
      track_total_hits: true,
      sort: buildSort(sort, categories, priceField(store), term),
      ...(withLayers && { aggs: aggregationQueries(layers, priceField(store)) }),
    });
    const total = answer.hits.total.value ?? answer.hits.total;
    return {
      ids: answer.hits.hits.map((hit) => Number(hit._id)),
      total,
      categories,
      visibilities,
      aggregations: (directChildrenOnly) => (total ? this.#layers(store, layers, answer.aggregations, categories, directChildrenOnly) : []),
    };
  }
}

module.exports = { CatalogSearch, createClient };
