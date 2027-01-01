#!/usr/bin/env node
// The comparison with Magento from the command line, with times:
//
//   MAGENTO_GRAPHQL_URL=https://shop.example.com/graphql npm run compare
//
// Ends with code 1 when an answer is different. The settings are in compare.js.
const { prepare, compareKind, report } = require('./compare');

async function main() {
  let failed = 0;
  for (const kind of await prepare(console.log)) {
    const result = await compareKind(kind);
    console.log(report(kind.name, result));
    failed += result.different;
  }
  console.log(failed ? `${failed} answers are different` : 'No answer is different');
  process.exitCode = failed ? 1 : 0;
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 2;
});
