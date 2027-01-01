// Where the time of a request goes, for the Server-Timing header (browsers show it in the Timing tab of a request).
// All of it is one of three: Node.js works on this request, Node.js works on others (blocked), or Node.js is
// idle because the request waits for something (wait-sql, wait-search, ...). Together they are the total.
const fs = require('node:fs');
const { AsyncLocalStorage } = require('node:async_hooks');
const { performance } = require('node:perf_hooks');

const current = new AsyncLocalStorage();

const LABELS = { sql: 'SQL', search: 'search engine', redis: 'Redis', magento: 'Magento', shared: 'data already being loaded', other: 'something else' };
const COUNTED = { sql: ['query', 'queries'], search: ['request', 'requests'] };

// The one thread is shared by all open requests. What each used is not known without slowing everything down, so
// its work is divided equally among them: exact for a request that is alone, an estimate otherwise.
const thread = { open: 0, busy: 0, share: 0 };
function threadNow() {
  const { active, idle } = performance.eventLoopUtilization();
  if (thread.open) thread.share += (active - thread.busy) / thread.open;
  thread.busy = active;
  return { active, idle, share: thread.share };
}

// How long the thread was ready to run while other programs had the CPU, as Linux counts it. Undefined elsewhere.
const cpuWait = (() => {
  try {
    const file = fs.openSync(`/proc/self/task/${process.pid}/schedstat`);
    const text = Buffer.alloc(64);
    const read = () => Number(text.toString('latin1', 0, fs.readSync(file, text, 0, 64, 0)).split(' ')[1]) / 1e6;
    return Number.isFinite(read()) ? read : () => undefined;
  } catch {
    return () => undefined;
  }
})();

/** Time with at least one of its waits open: queries at the same time count once. */
class Span {
  count = 0;
  open = 0;
  #since = 0;
  #sum = 0;

  start(now) {
    if (!this.open++) this.#since = now;
    this.count++;
  }

  end(now) {
    if (!--this.open) this.#sum += now - this.#since;
  }

  total(now) {
    return this.#sum + (this.open ? now - this.#since : 0);
  }
}

class Timing {
  #start = performance.now();
  #thread = threadNow();
  #cpuWait = cpuWait();
  #idle = this.#thread.idle;
  #spans = {};
  #waited = {};
  #closed = false;

  constructor() {
    thread.open++;
  }

  run(work) {
    return current.run(this, work);
  }

  start(kind) {
    this.#attribute();
    (this.#spans[kind] ||= new Span()).start(performance.now());
  }

  end(kind) {
    this.#attribute();
    this.#spans[kind].end(performance.now());
  }

  close() {
    if (this.#closed) return;
    this.#closed = true;
    threadNow();
    thread.open--;
  }

  // The time Node.js was idle since the last look belongs to what is waited for now, in equal parts.
  #attribute() {
    const { idle } = performance.eventLoopUtilization();
    const passed = idle - this.#idle;
    this.#idle = idle;
    if (passed <= 0) return;
    const open = ['sql', 'search', 'redis', 'magento'].filter((kind) => this.#spans[kind]?.open);
    const kinds = open.length ? open : [this.#spans.shared?.open ? 'shared' : 'other'];
    for (const kind of kinds) this.#waited[kind] = (this.#waited[kind] || 0) + passed / kinds.length;
  }

  /** The value of Server-Timing. No commas in the texts: simple readers split there. */
  header() {
    this.#attribute();
    const now = performance.now();
    const { active, share } = threadNow();
    const busy = active - this.#thread.active;
    const work = Math.min(busy, share - this.#thread.share);
    const total = now - this.#start;
    const part = (name, ms, label) => `${name};dur=${Math.max(0, ms).toFixed(1)};desc="${label}"`;
    const percent = (ms) => (total ? Math.min(100, Math.round((ms / total) * 100)) : 0);
    const { sql, search, pool } = this.#spans;
    const cpu = cpuWait() - this.#cpuWait;
    const counted = (kind, span) => part(kind, span.total(now), `of which ${LABELS[kind]}: ${span.count} ${COUNTED[kind][span.count === 1 ? 0 : 1]} from start to end`);
    return [
      part('total', total, 'NodeJento total'),
      part('work', work, `Node.js works on this request ${percent(work)}%`),
      part('blocked', busy - work, `Node.js busy with other requests ${percent(busy - work)}%`),
      ...Object.entries(LABELS).filter(([kind]) => this.#waited[kind] >= 0.05).map(([kind, label]) => part(`wait-${kind}`, this.#waited[kind], `Node.js idle: waits for ${label} ${percent(this.#waited[kind])}%`)),
      ...(sql ? [counted('sql', sql)] : []),
      ...(search ? [counted('search', search)] : []),
      ...(pool?.total(now) >= 0.5 ? [part('pool', pool.total(now), 'of which waiting for a free connection')] : []),
      ...(cpu >= 0.1 ? [part('cpu', cpu, 'of which waiting for a CPU core that other programs use')] : []),
    ].join(', ');
  }
}

/** `work()`, with its time counted as `kind` for the current request, if there is one. */
async function timed(kind, work) {
  const timing = current.getStore();
  if (!timing) return work();
  timing.start(kind);
  try {
    return await work();
  } finally {
    timing.end(kind);
  }
}

/** Counts every query of this Sequelize, and the wait for a free connection. */
function timeQueries(sequelize) {
  const query = sequelize.query.bind(sequelize);
  sequelize.query = (...args) => timed('sql', () => query(...args));
  const { connectionManager } = sequelize;
  const getConnection = connectionManager.getConnection.bind(connectionManager);
  connectionManager.getConnection = (...args) => timed('pool', () => getConnection(...args));
  return sequelize;
}

module.exports = { Timing, timed, timeQueries };
