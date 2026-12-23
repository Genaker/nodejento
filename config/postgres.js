// Everything that makes Sequelize read and write a Magento database on
// Postgres (PostGento) the same way as on MySQL. The generated files in
// Models/ stay as they are.
const { DataTypes, literal } = require('sequelize');

const INT8 = 20;
const TIMESTAMP = 1114;

// mysql2 returns a bigint as a number, and as a string only when it is too
// big for a JavaScript number. pg always returns a string, and in PostGento
// every former `int unsigned` column (all entity ids) is a bigint.
function parseBigint(value) {
  const number = Number(value);
  return Number.isSafeInteger(number) ? number : value;
}

// Magento stores UTC in columns without a time zone. pg would read them in
// the time zone of this computer.
function parseTimestamp(value) {
  return new Date(`${value.replace(' ', 'T')}Z`);
}

// tinyint(1) of MySQL is smallint in Postgres: still true/false in a model,
// as on MySQL, but 1/0 in the SQL. The own key stops Sequelize from replacing
// the class with its Postgres BOOLEAN; DataTypes.BOOLEAN itself is a proxy that
// cannot be extended.
class SMALLINT_BOOLEAN extends DataTypes.BOOLEAN.prototype.constructor {
  toSql() {
    return 'SMALLINT';
  }

  _stringify(value) {
    return typeof value === 'boolean' ? Number(value) : value;
  }
}
SMALLINT_BOOLEAN.prototype.key = SMALLINT_BOOLEAN.key = 'SMALLINT_BOOLEAN';

// The default of the date columns in PostGento: Magento cannot read a date
// with a fraction of a second.
const NOW = literal("date_trunc('second', statement_timestamp()::timestamp)");

function isType(attribute, name) {
  return attribute.type && attribute.type.key === name;
}

function adjustAttributes(attributes) {
  Object.values(attributes).forEach((attribute) => {
    if (isType(attribute, 'BOOLEAN')) attribute.type = new SMALLINT_BOOLEAN();
    // UNSIGNED does not exist in Postgres; Sequelize would warn about it.
    if (attribute.type && attribute.type._unsigned) attribute.type = DataTypes[attribute.type.key];
    if (attribute.defaultValue && attribute.defaultValue.fn === 'current_timestamp') attribute.defaultValue = NOW;
  });
}

function preparePostgres(sequelize) {
  sequelize.addHook('beforeDefine', adjustAttributes);
  sequelize.addHook('afterConnect', (connection) => {
    connection.setTypeParser(INT8, parseBigint);
    connection.setTypeParser(TIMESTAMP, parseTimestamp);
  });
  return sequelize;
}

module.exports = { preparePostgres };
