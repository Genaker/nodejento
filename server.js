require('dotenv').config();
const path = require('node:path');
const ejs = require('ejs');
const fastify = require('fastify');
const { Op } = require('sequelize');
const { getSequelize, getModels } = require('./config/db');
const { flattenProducts, flattenProduct, flattenCategories } = require('./utils/eav');
const { caches, withCache } = require('./cache');

const app = fastify();

// EJS pages from views/.
async function render(view, data) {
  return { status: 200, html: await ejs.renderFile(path.join(__dirname, 'views', `${view}.ejs`), data) };
}

const notFound = (text) => ({ status: 404, html: text });

// A whole page is kept in Magento's Redis under the tags of what it shows, and Magento clears it when one of
// those is saved (CACHE_ENABLED=1; CACHE_PAGES=0 keeps no pages). `make(cacheTags)` gives { status, html }.
async function page(req, reply, make) {
  // A page made for somebody is for nobody else.
  const cache = req.headers.authorization ? undefined : caches().pages;
  // A piece of a page for HTMX has the address of the page: it gets a key of its own.
  const kind = req.headers['hx-request'] ? 'piece' : 'page';
  const { value, tags, state } = await withCache(cache, {
    key: ['storefront', kind, req.headers.host || '', req.url],
    fresh: /no-cache/.test(req.headers['cache-control']),
    keep: (made) => made.status === 200,
  }, make);
  if (tags.length) reply.header('X-Magento-Tags', tags.join(','));
  if (state) reply.header('X-NodeJento-Cache', state);
  return reply.code(value.status).type('text/html; charset=utf-8').send(value.html);
}

const PAGE_SIZE = 12;
const PRODUCT_CODES = ['name', 'price'];
const CATEGORY_ROOT_IDS = new Set([1, 2]);

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

app.get('/', (req, reply) => page(req, reply, async (cacheTags) => {
  const models = getModels();
  const categories = await models.CatalogCategoryEntity.findAll({
    where: { level: 2 },
    attributes: ['entity_id'],
    order: [['entity_id', 'ASC']],
    raw: true,
  });
  const categoryIds = categories.map((c) => c.entity_id);
  const names = await flattenCategories(models, categoryIds, ['name']);
  const catRows = categoryIds.map((id) => ({ entity_id: id, name: names[id] && names[id].name }));

  const productCount = await models.CatalogProductEntity.count();
  cacheTags.add('cat_c', categoryIds);
  return render('home', { categories: catRows, productCount });
}));

app.get('/category/:id', (req, reply) => page(req, reply, async (cacheTags) => {
  const models = getModels();
  const categoryId = Number(req.params.id);
  const page = Math.max(1, Number(req.query.page) || 1);

  const category = await models.CatalogCategoryEntity.findByPk(categoryId, { raw: true });
  if (!category) return notFound('Category not found');
  // cat_c_p: Magento clears it when a product joins or leaves the category.
  cacheTags.add('cat_c', [categoryId]);
  cacheTags.add('cat_c_p', [categoryId]);

  // Real DB-level LIMIT/OFFSET, not fetch-all-then-slice-in-memory -- the
  // in-memory-pagination antipattern found (and fixed) in laragento's
  // original CategoryController is exactly what this avoids.
  const totalLinks = await models.CatalogCategoryProduct.count({ where: { category_id: categoryId } });
  const totalPages = Math.max(1, Math.ceil(totalLinks / PAGE_SIZE));
  const links = await models.CatalogCategoryProduct.findAll({
    where: { category_id: categoryId },
    attributes: ['product_id'],
    // Most products share a position: without the second column the pages
    // could overlap, and Postgres would show another order than MySQL.
    order: [['position', 'ASC'], ['product_id', 'ASC']],
    limit: PAGE_SIZE,
    offset: (page - 1) * PAGE_SIZE,
    raw: true,
  });
  const pageIds = links.map((l) => l.product_id);
  cacheTags.add('cat_p', pageIds);

  const products = await models.CatalogProductEntity.findAll({
    where: { entity_id: { [Op.in]: pageIds } },
    attributes: ['entity_id', 'sku'],
    raw: true,
  });
  const attrs = await flattenProducts(models, pageIds, PRODUCT_CODES);
  const byId = {};
  products.forEach((p) => {
    byId[p.entity_id] = p;
  });
  const ordered = pageIds
    .filter((id) => byId[id])
    .map((id) => ({ ...byId[id], attrs: attrs[id] || {} }));

  const catNames = await flattenCategories(models, [categoryId], ['name']);
  return render('category', {
    category: { entity_id: categoryId, name: catNames[categoryId] && catNames[categoryId].name },
    products: ordered,
    page,
    totalPages,
  });
}));

app.get('/product/:id', (req, reply) => page(req, reply, async (cacheTags) => {
  const models = getModels();
  const entityId = Number(req.params.id);
  const product = await models.CatalogProductEntity.findByPk(entityId, { raw: true });
  if (!product) return notFound('Product not found');
  cacheTags.add('cat_p', [entityId]);

  const attrs = await flattenProduct(models, entityId, [...PRODUCT_CODES, 'description']);
  const descriptionHtml = escapeHtml(attrs.description || '').replace(/\n/g, '<br>\n');

  const breadcrumbs = [];
  const links = await models.CatalogCategoryProduct.findAll({
    where: { product_id: entityId },
    attributes: ['category_id'],
    order: [['entity_id', 'ASC']],
    raw: true,
  });
  if (links.length) {
    const catId = links[0].category_id;
    if (!CATEGORY_ROOT_IDS.has(catId)) {
      const names = await flattenCategories(models, [catId], ['name']);
      breadcrumbs.push({ entity_id: catId, name: (names[catId] && names[catId].name) || `Category #${catId}` });
    }
  }

  return render('product', {
    product: { entity_id: entityId, sku: product.sku, attrs },
    descriptionHtml,
    breadcrumbs,
  });
}));

if (require.main === module) {
  const port = Number(process.env.PORT) || 3000;
  const sequelize = getSequelize();
  sequelize
    .authenticate()
    .then(() => app.listen({ port, host: process.env.HOST || '0.0.0.0' }))
    .then(() => console.log(`NodeJento storefront listening at http://localhost:${port}`))
    .catch((err) => {
      console.error('Unable to connect to the database:', err.message);
      process.exit(1);
    });
}

module.exports = app;
