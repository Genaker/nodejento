const test = require('node:test');
const assert = require('node:assert/strict');
const { differences } = require('../compare/values');

test('answers are compared by value, not as text', () => {
  const price = (value) => ({ data: { products: { items: [{ sku: 'A', price_range: { minimum_price: { final_price: { value, currency: 'USD' } } } }] } } });
  // The order of keys, and how a number is written.
  assert.deepEqual(differences(JSON.parse('{"a":34.0,"b":{"c":1,"d":null}}'), JSON.parse('{"b":{"d":null,"c":1.00},"a":34}')), []);
  assert.deepEqual(differences(price(28.9), price(28.900000001)), []);
  assert.deepEqual(differences(price(28.9), price(28.91)), [{ path: 'data.products.items[0].price_range.minimum_price.final_price.value', magento: 28.9, nodejento: 28.91 }]);
  assert.deepEqual(differences(price(28.9), price(28.91), { tolerance: 0.05 }), []);
  // A number is not a string, null is not 0, and a field that is not there is told.
  assert.equal(differences(price(34), price('34')).length, 1);
  assert.equal(differences({ a: null }, { a: 0 }).length, 1);
  assert.deepEqual(differences({ a: 1 }, { a: 1, b: 2 }), [{ path: '.b', magento: '(no field)', nodejento: 2 }]);
  assert.deepEqual(differences({ items: [1, 2] }, { items: [1] }), [{ path: 'items.length', magento: 2, nodejento: 1 }]);
});

test('the order counts in a list, but not where Magento has none', () => {
  const list = (name, ...skus) => ({ items: [{ [name]: skus.map((sku) => ({ sku })) }] });
  assert.equal(differences(list('variants', 'A', 'B'), list('variants', 'B', 'A')).length, 2);
  assert.deepEqual(differences(list('related_products', 'A', 'B'), list('related_products', 'B', 'A')), []);
  assert.ok(differences(list('related_products', 'A', 'B'), list('related_products', 'B', 'C')).length);
  assert.equal(differences(list('related_products', 'A', 'B'), list('related_products', 'B', 'A'), { strictOrder: true }).length, 2);
  const layer = (...values) => ({ aggregations: [{ attribute_code: 'color', options: values.map((value) => ({ value, count: 1 })) }] });
  assert.deepEqual(differences(layer('5', '7'), layer('7', '5')), []);
});

test('what differs between Magento versions with the same data is not a difference', () => {
  const magento = { name: 'Tee&trade;', aggregations: [{ attribute_code: 'price', position: null }, { attribute_code: 'size', position: 0 }, { attribute_code: 'color', position: 0 }, { attribute_code: 'brand', position: 2 }] };
  const nodejento = { name: 'Tee™', aggregations: [{ attribute_code: 'price', position: 0 }, { attribute_code: 'color', position: 0 }, { attribute_code: 'size', position: 0 }, { attribute_code: 'brand', position: 2 }] };
  assert.deepEqual(differences(magento, nodejento), []);
  assert.ok(differences(magento, nodejento, { strictOrder: true }).length > 0);
  // Another position is still a difference.
  nodejento.aggregations[3].position = 1;
  assert.equal(differences(magento, nodejento).length, 1);
});

test('an option of another attribute that Magento adds to a filter with 0 products is not a difference', () => {
  const filter = (...options) => ({ aggregations: [{ attribute_code: 'gender', count: options.length, options: options.map(([value, count]) => ({ value, count })) }] });
  assert.deepEqual(differences(filter(['1', 0], ['80', 15]), filter(['80', 15])), []);
  assert.equal(differences(filter(['1', 3], ['80', 15]), filter(['80', 15])).length > 0, true);
  assert.equal(differences(filter(['80', 15]), filter(['1', 0], ['80', 15])).length > 0, true);
});
