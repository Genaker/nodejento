// What a shop's own modules add to Magento's GraphQL is not part of this server: it is an extension, a
// folder or package named in EXTENSIONS (comma separated). Its main file exports a function:
//
//   module.exports = ({ Feature, NotAnswered, only, uid, empty }) => ({
//     name: 'my-shop',
//     schema: 'extend type CmsPage { content_json: String }',             // GraphQL SDL
//     features: { cms: (Cms) => class extends Cms { ... } },              // (Base) => class; Base is undefined for a new one
//     fields: (magento) => ({ myField: async (args, context) => ... }),   // top-level query fields
//   });
//
// A feature of Magento has small methods made to be replaced (Cms.pageFields, Products.extraFields, ...).
const path = require('node:path');
const { Feature, uid, empty } = require('./magento/Feature');
const { NotAnswered, only } = require('./magento/errors');

const api = { Feature, NotAnswered, only, uid, empty };

/** The extensions of `names`: a comma separated text (EXTENSIONS), or a list of paths, functions or loaded ones. */
function loadExtensions(names = process.env.EXTENSIONS) {
  const list = typeof names === 'string' ? names.split(',').map((name) => name.trim()).filter(Boolean) : names || [];
  return list.map((entry) => {
    const made = typeof entry === 'string' ? require(path.isAbsolute(entry) || !entry.startsWith('.') ? entry : path.resolve(entry)) : entry;
    return typeof made === 'function' ? made(api) : made;
  });
}

module.exports = { loadExtensions };
