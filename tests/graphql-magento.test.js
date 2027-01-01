const test = require('node:test');
const assert = require('node:assert/strict');
const { prepare, compareKind, report } = require('../compare/compare');

// NodeJento against a real Magento of the same shop: every product, category and URL is asked from both,
// and the answers must be the same by value (compare/values.js). It needs both servers running:
//
//   MAGENTO_GRAPHQL_URL=https://shop.example.com/graphql NODEJENTO_GRAPHQL_URL=http://127.0.0.1:4100/graphql npm test
//
// With CUSTOMER_EMAIL and CUSTOMER_PASSWORD the same is asked as that customer. Without the two addresses it is skipped.
const ready = process.env.MAGENTO_GRAPHQL_URL && process.env.NODEJENTO_GRAPHQL_URL;

test('NodeJento answers as Magento does', { skip: !ready && 'MAGENTO_GRAPHQL_URL and NODEJENTO_GRAPHQL_URL are not both set', timeout: 30 * 60000 }, async (t) => {
  for (const kind of await prepare(t.diagnostic.bind(t))) {
    await t.test(kind.name, async (t) => {
      const result = await compareKind(kind);
      t.diagnostic(report(kind.name, result));
      assert.equal(result.different, 0, report(kind.name, result));
      // Everything left to Magento would pass without a word.
      assert.ok(result.same > 0 || !result.requests, `nothing was compared: ${report(kind.name, result)}`);
    });
  }
});
