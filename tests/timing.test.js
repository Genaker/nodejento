const test = require('node:test');
const assert = require('node:assert/strict');
const { setTimeout: sleep } = require('node:timers/promises');
const { Timing, timed, timeQueries } = require('../utils/timing');
const { createApp } = require('../graphql/app');
const { fakeMagento } = require('./helpers');

const read = (header) => Object.fromEntries(header.split(', ').filter((part) => part.includes(';dur=')).map((part) => [part.split(';')[0], Number(part.match(/dur=([\d.]+)/)[1])]));
// Wide limits: a busy computer, such as a CI runner, is late with everything.
const near = (value, expected, what) => assert.ok(value >= expected * 0.6 && value < expected + 150, `${what}: ${value}, expected about ${expected}`);

const busy = (ms) => {
  const until = performance.now() + ms;
  while (performance.now() < until);
};
const adds = (parts) => {
  const sum = Object.entries(parts).filter(([name]) => /^(work|blocked|wait-)/.test(name)).reduce((all, [, ms]) => all + ms, 0);
  assert.ok(Math.abs(sum - parts.total) < 3 + parts.total * 0.1, `the parts are ${sum}, the total is ${parts.total}`);
};

test('work and waiting are told apart, and together they are the total', async (t) => {
  const timing = new Timing();
  t.after(() => timing.close());
  await timing.run(async () => {
    await Promise.all([timed('sql', () => sleep(200)), timed('sql', () => sleep(200))]);
    busy(120);
    await timed('search', () => sleep(160));
  });
  const header = timing.header();
  const parts = read(header);
  near(parts['wait-sql'], 200, 'wait-sql');
  near(parts['wait-search'], 160, 'wait-search');
  near(parts.work, 120, 'work');
  assert.ok(parts.blocked < 1, `blocked: ${parts.blocked}`);
  adds(parts);
  assert.match(header, /SQL: 2 queries from/);
  assert.match(header, /search engine: 1 request from/);
});

test('what Node.js does while a query is open is not waiting for the database', async (t) => {
  const timing = new Timing();
  t.after(() => timing.close());
  await timing.run(() => timed('sql', async () => {
    await sleep(50);
    busy(300);
  }));
  const parts = read(timing.header());
  near(parts.sql, 350, 'sql');
  assert.ok(parts['wait-sql'] < 200, `wait-sql: ${parts['wait-sql']}`);
  near(parts.work, 300, 'work');
  adds(parts);
});

test('the work for another request is blocked time', async (t) => {
  const [one, other] = [new Timing(), new Timing()];
  t.after(() => [one, other].forEach((timing) => timing.close()));
  await one.run(() => timed('sql', () => sleep(5)));
  busy(60);
  const parts = read(one.header());
  near(parts.blocked, 30, 'blocked');
  adds(parts);
});

test('a failed query is counted too, and outside of a request nothing is', async () => {
  const sequelize = timeQueries({ query: async () => { throw new Error('gone'); }, connectionManager: { getConnection: async () => 1 } });
  await assert.rejects(sequelize.query('SELECT 1'), /gone/);
  const timing = new Timing();
  await timing.run(() => assert.rejects(sequelize.query('SELECT 1'), /gone/));
  assert.match(timing.header(), /SQL: 1 query from/);
  timing.close();
});

test('each of two requests at the same time has its own times', async () => {
  const [slow, fast] = [new Timing(), new Timing()];
  await Promise.all([slow.run(() => timed('sql', () => sleep(60))), fast.run(() => timed('sql', () => sleep(10)))].map((work, i) => work.then(() => (i ? fast : slow).done = (i ? fast : slow).header())));
  assert.ok(read(fast.done).sql < read(slow.done).sql);
  slow.close();
  fast.close();
});

test('Server-Timing is in the answer, for GET and POST and for an error, only when it is on', async (t) => {
  const magento = fakeMagento({ 'stores.get': (code) => timed('sql', async () => (code === 'nope' ? null : { store_id: 1, code: 'default' })) });
  const apps = [createApp(magento, { timing: true }), createApp(magento)];
  t.after(() => Promise.all(apps.map((app) => app.close())));
  const query = '{ __typename }';
  for (const request of [{ method: 'GET', url: '/graphql', query: { query } }, { method: 'POST', url: '/graphql', payload: { query } }, { method: 'GET', url: '/graphql', query: { query }, headers: { store: 'nope' } }]) {
    assert.match((await apps[0].inject(request)).headers['server-timing'], /^total;dur=[\d.]+;desc="NodeJento total", work;dur=[\d.]+;.*, blocked;dur=.*, sql;dur=[\d.]+;desc="of which SQL: 1 query /);
    assert.equal((await apps[1].inject(request)).headers['server-timing'], undefined);
  }
});
