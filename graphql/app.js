const fs = require('node:fs');
const path = require('node:path');
const fastify = require('fastify');
const { buildSchema, extendSchema, execute, parse, validate, GraphQLError } = require('graphql');
const { NotAnswered } = require('../magento/errors');
const { CacheTags, withCache } = require('../cache');
const { Timing } = require('../utils/timing');

const schema = buildSchema(fs.readFileSync(path.join(__dirname, 'schema.graphql'), 'utf8'));

/** Magento's schema with what the extensions add to it. */
function schemaWith(extensions = []) {
  return extensions.filter((extension) => extension.schema).reduce((all, extension) => extendSchema(all, parse(extension.schema)), schema);
}

/**
 * A Fastify app: a GraphQL endpoint (/graphql, GET and POST) in Magento's shape for the fields in
 * schema.graphql, and /health. An answer with errors carries no data, so the gateway asks Magento
 * for that request. `magento` is magento/index.js: the fields are answered by its features.
 * With `cache` (cache/MagentoRedisCache.js) good answers are kept in Magento's Redis.
 * With `timing` every answer says in Server-Timing where its time went (utils/timing.js).
 */
function createApp(magento, { cache, timing = false } = {}) {
  const graphql = createGraphql(magento);
  // The store as this visitor sees it (Customers.storeFor), or a NotAnswered.
  const visit = async (code, authorization) => {
    const store = await magento.stores.get(code);
    if (!store) throw new NotAnswered('unknown store');
    return magento.customers.storeFor(store, authorization);
  };
  const app = fastify();
  if (timing) {
    app.decorateRequest('timing', null);
    app.addHook('onRequest', async (req) => {
      req.timing = new Timing();
    });
    // After the body is read: its events would lose the request.
    app.addHook('preHandler', (req, reply, done) => req.timing.run(done));
    // The last step before sending: the answer is already text.
    app.addHook('onSend', async (req, reply) => {
      reply.header('Server-Timing', req.timing.header());
    });
    app.addHook('onResponse', async (req) => req.timing.close());
    app.addHook('onRequestAbort', async (req) => req.timing.close());
  }
  const failed = (message) => ({ errors: [{ message }] });

  app.route({
    method: ['GET', 'POST'],
    url: '/graphql',
    handler: async (req, reply) => {
      let params = req.body;
      if (req.method === 'GET') {
        const { query, operationName, variables } = req.query;
        try {
          params = { query, operationName, variables: variables ? JSON.parse(variables) : undefined };
        } catch (error) {
          return failed(error.message);
        }
      }
      const { store: code, 'content-currency': currency, authorization } = req.headers;
      // Who asks is settled before the cache is read, for every request: a group must not see the prices of another.
      let store;
      try {
        store = await visit(code, authorization);
      } catch (error) {
        if (error instanceof NotAnswered) return failed(error.message);
        // What went wrong inside stays in the log.
        console.error('[graphql]', error);
        return failed('Internal server error');
      }
      const { value, tags, state } = await withCache(cache, {
        // An extension changes what an answer holds.
        key: [(magento.extensions || []).map((extension) => extension.name).join(), code || '', currency || '', params?.query, params?.operationName || '', params?.variables || {}, ...(authorization ? [`group ${store.customer_group_id}`] : [])],
        // A cache in front that fills itself must get a new answer: it may be cleared a moment before this one.
        fresh: /no-cache/.test(req.headers['cache-control']),
        keep: (result) => Boolean(result.data),
      }, (cacheTags) => graphql(params, store, currency, cacheTags));
      // A cache in front does not know the group: it must not keep the answer to a customer.
      if (authorization) reply.header('Cache-Control', 'private, no-store');
      else if (tags.length) reply.header('X-Magento-Tags', tags.join(','));
      if (state) reply.header('X-NodeJento-Cache', state);
      return value;
    },
  });
  app.get('/health', async () => ({ ok: true }));
  // A broken body and an unknown path answer in GraphQL's shape too.
  app.setErrorHandler((error, req, reply) => (error.statusCode < 500 ? reply.code(200).send(failed(error.message)) : (console.error('[graphql]', error), reply.code(500).send(failed('Internal server error')))));
  app.setNotFoundHandler((req, reply) => reply.code(404).send(failed('Not found')));
  return app;
}

// Is this field asked for right under the resolved one? Fragments are looked into as well.
function asked(info) {
  const found = new Set();
  const walk = (selections) => {
    for (const selection of selections) {
      if (selection.kind === 'Field') found.add(selection.name.value);
      else walk((selection.selectionSet || info.fragments[selection.name.value].selectionSet).selections);
    }
  };
  for (const node of info.fieldNodes) walk(node.selectionSet.selections);
  return (field) => found.has(field);
}

/** Answers one GraphQL request: `({ query, variables, operationName }, store, currency, cacheTags) => { data } | { errors }`. `store`: a code (for a guest), or what Customers.storeFor() gives. The answer's tags are in `cacheTags` afterwards. */
function createGraphql(magento) {
  // A field: the feature of Magento that answers it, and what its answer adds to the cache tags.
  const rootValue = {
    route: async ({ url }, context) => {
      const route = await magento.urlRewrites.route(url, await context.store());
      context.cacheTags.route(route);
      return route;
    },
    categoryList: async ({ filters }, context) => {
      const categories = await magento.categories.list(filters, await context.store());
      context.cacheTags.categories(categories);
      return categories;
    },
    cmsPage: async (args, context) => {
      const page = await magento.cms.page(args, await context.store());
      context.cacheTags.cmsPage(page);
      return page;
    },
    cmsBlocks: async (args, context) => {
      const blocks = await magento.cms.blocks(args, await context.store());
      context.cacheTags.cmsBlocks(blocks);
      return blocks;
    },
    availableStores: async ({ useCurrentGroup }, context) => {
      const stores = await magento.stores.available(await context.store(), useCurrentGroup);
      context.cacheTags.stores(stores);
      return stores;
    },
    currency: async (args, context) => {
      const store = await context.store();
      context.cacheTags.currency(store);
      return magento.currencies.info(store);
    },
    products: async (args, context, info) => {
      const products = await magento.products.list(args, await context.store(), context.currency, asked(info));
      context.cacheTags.products(products, args.filter);
      return products;
    },
  };
  for (const extension of magento.extensions || []) Object.assign(rootValue, extension.fields?.(magento));

  const schema = schemaWith(magento.extensions);
  // A storefront sends the same few queries all the time: parse and validate each text once.
  const documents = new Map();
  const readDocument = (query) => {
    let known = documents.get(query);
    if (!known) {
      const document = parse(query);
      known = { document, invalid: validate(schema, document) };
      if (documents.size >= 500) documents.clear();
      documents.set(query, known);
    }
    return known;
  };

  return async function graphql(params, visited, currency, cacheTags = new CacheTags()) {
    let result;
    try {
      if (!params || typeof params.query !== 'string' || !params.query) throw new GraphQLError('Query is missing');
      const { document, invalid } = readDocument(params.query);
      if (invalid.length) {
        result = { errors: invalid };
      } else {
        let store;
        const contextValue = {
          currency,
          cacheTags,
          store: () =>
            (store ||= typeof visited === 'object' && visited ? Promise.resolve(visited) : magento.stores.get(visited).then((found) => {
              if (!found) throw new NotAnswered('unknown store');
              return found;
            })),
        };
        result = await execute({ schema, document, rootValue, contextValue, variableValues: params.variables, operationName: params.operationName });
      }
    } catch (error) {
      result = { errors: [error instanceof GraphQLError ? error : new GraphQLError(error.message)] };
    }
    if (result.errors) {
      const unexpected = result.errors.filter((error) => error.originalError && !(error.originalError instanceof NotAnswered));
      unexpected.forEach((error) => console.error('[graphql]', error.originalError));
      // What went wrong inside (an SQL error, for example) stays in the log.
      result = { errors: result.errors.map((error) => ({ message: unexpected.includes(error) ? 'Internal server error' : error.message, path: error.path })) };
    }
    return result;
  };
}

module.exports = { createApp, createGraphql, schema, schemaWith };
