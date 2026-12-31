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

module.exports = { NotAnswered, only };
