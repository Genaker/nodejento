/** Thrown for anything this server does not answer itself; Magento then gives its own answer. */
class NotAnswered extends Error {}

/**
 * `value` for a GraphQL type that has more fields than `value` carries: reading any other field is
 * not answered, where it would otherwise come out as null and look like a real answer.
 */
function only(value) {
  return new Proxy(value, {
    get(target, field) {
      if (typeof field !== 'string' || field in target || field === 'then') return target[field];
      return () => {
        throw new NotAnswered(`field ${field}`);
      };
    },
  });
}

/**
 * The values of a filter's `eq` and `in`, as text. The product filter is a scalar in the schema, so anything
 * can be in it: the number 0 as an SKU would match nearly every product (MySQL compares text with it as 0).
 */
function filterValues(condition, what) {
  const values = [condition.eq, ...[].concat(condition.in ?? [])].filter((value) => value !== undefined);
  if (!values.length || values.some((value) => !['string', 'number'].includes(typeof value))) throw new NotAnswered(what);
  return values.map(String);
}

module.exports = { filterValues, NotAnswered, only };
