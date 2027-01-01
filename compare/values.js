// Two GraphQL answers by value, not as text: the order of keys does not count, 34 and 34.0 are one number,
// and numbers may differ by `tolerance`. A number is never the same as a string.
// What differs between Magento versions with the same data is not a difference: `&trade;` or `™` in a text,
// the order of filters of one position, and no position or 0 for a filter.
const { decodeHTML } = require('entities');

// Lists Magento gives in no order of its own: compared as sets.
const UNORDERED = /(^|\.)(related_products|upsell_products|crosssell_products|options)$/;
const FILTERS = /(^|\.)aggregations$/;
const FILTER_POSITION = /(^|\.)aggregations\[\d+\]\.position$/;
const nameOf = (item) => (item && typeof item === 'object' ? String(item.sku ?? item.uid ?? item.value ?? item.attribute_code ?? JSON.stringify(item)) : String(item));
const byName = (x, y) => nameOf(x).localeCompare(nameOf(y));
const byPosition = (x, y) => (x?.position ?? 0) - (y?.position ?? 0) || byName(x, y);
const kind = (value) => (value === null ? 'null' : Array.isArray(value) ? 'list' : typeof value);

// Magento adds options of another attribute with the same code to a filter ("Male" of the customers among the
// products' genders), always with 0 products. NodeJento does not, and that is not a difference.
function withoutForeign(filter, other) {
  if (!filter.attribute_code || !Array.isArray(filter.options) || !Array.isArray(other.options)) return filter;
  const options = filter.options.filter((option) => option.count !== 0 || other.options.some(({ value }) => value === option.value));
  return { ...filter, options, ...('count' in filter && { count: filter.count - (filter.options.length - options.length) }) };
}

/** Where `nodejento` is not what `magento` is: [{ path, magento, nodejento }]. Empty when they are the same. */
function differences(magento, nodejento, { tolerance = 0.0001, strictOrder = false } = {}) {
  const found = [];
  const walk = (a, b, path) => {
    if (!strictOrder && FILTER_POSITION.test(path) && (a ?? 0) === (b ?? 0)) return;
    if (kind(a) !== kind(b)) return found.push({ path, magento: a, nodejento: b });
    if (typeof a === 'number') {
      if (Math.abs(a - b) > tolerance) found.push({ path, magento: a, nodejento: b });
    } else if (Array.isArray(a)) {
      if (a.length !== b.length) return found.push({ path: `${path}.length`, magento: a.length, nodejento: b.length });
      const order = strictOrder ? null : FILTERS.test(path) ? byPosition : UNORDERED.test(path) ? byName : null;
      const sort = (list) => (order ? [...list].sort(order) : list);
      const [x, y] = [sort(a), sort(b)];
      x.forEach((item, index) => walk(item, y[index], `${path}[${index}]`));
    } else if (a && typeof a === 'object') {
      if (!strictOrder) a = withoutForeign(a, b);
      for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
        if (!(key in a) || !(key in b)) found.push({ path: `${path}.${key}`, magento: key in a ? a[key] : '(no field)', nodejento: key in b ? b[key] : '(no field)' });
        else walk(a[key], b[key], path ? `${path}.${key}` : key);
      }
    } else if (a !== b && !(typeof a === 'string' && !strictOrder && decodeHTML(a) === decodeHTML(b))) found.push({ path, magento: a, nodejento: b });
  };
  walk(magento, nodejento, '');
  return found;
}

module.exports = { differences };
