// D1-compatible adapter over a private SQLite file, used only by the rehearsal environment.
// It applies the same drizzle/ migrations as production and measures the time spent inside
// the database, so a load test can tell how busy a single-writer D1 database would be.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync, existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';

export const stats = { queries: 0, dbMs: 0, batches: 0, errors: 0, slow: new Map(), byStatement: new Map() };
export function resetStats() { stats.queries = 0; stats.dbMs = 0; stats.batches = 0; stats.errors = 0; stats.slow.clear(); stats.byStatement.clear(); }
function note(sql, ms) {
  stats.queries++; stats.dbMs += ms;
  const key = sql.replace(/\s+/g, ' ').trim().slice(0, 120);
  const entry = stats.byStatement.get(key) || { count: 0, ms: 0, max: 0 };
  entry.count++; entry.ms += ms; entry.max = Math.max(entry.max, ms); stats.byStatement.set(key, entry);
}
export function topStatements(limit = 12) {
  return [...stats.byStatement.entries()].sort((a, b) => b[1].ms - a[1].ms).slice(0, limit).map(([sql, e]) => ({ sql, count: e.count, totalMs: Math.round(e.ms), avgMs: +(e.ms / e.count).toFixed(3), maxMs: +e.max.toFixed(2) }));
}

export function migrationsDir(root) { return path.join(root, 'drizzle'); }
export function applyMigrations(sqlite, dir) {
  sqlite.exec('CREATE TABLE IF NOT EXISTS __rehearsal_migrations (name TEXT PRIMARY KEY, applied_at INTEGER NOT NULL)');
  const done = new Set(sqlite.prepare('SELECT name FROM __rehearsal_migrations').all().map(r => r.name));
  const applied = [];
  for (const name of readdirSync(dir).filter(n => n.endsWith('.sql')).sort()) {
    if (done.has(name)) continue;
    sqlite.exec('BEGIN');
    try { sqlite.exec(readFileSync(path.join(dir, name), 'utf8')); sqlite.prepare('INSERT INTO __rehearsal_migrations VALUES(?,?)').run(name, Date.now()); sqlite.exec('COMMIT'); applied.push(name); }
    catch (error) { sqlite.exec('ROLLBACK'); throw new Error(`Migration ${name} failed: ${error.message}`); }
  }
  return applied;
}

export function openD1(file) {
  if (file !== ':memory:') mkdirSync(path.dirname(file), { recursive: true });
  const fresh = file === ':memory:' || !existsSync(file);
  const sqlite = new DatabaseSync(file);
  sqlite.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000');
  const cache = new Map();
  const statementFor = sql => { let s = cache.get(sql); if (!s) { s = sqlite.prepare(sql); cache.set(sql, s); } return s; };
  const timed = (sql, fn) => { const t = performance.now(); try { return fn(); } catch (e) { stats.errors++; throw e; } finally { note(sql, performance.now() - t); } };
  const prepare = sql => {
    let values = [];
    const statement = () => statementFor(sql);
    const isRead = /^\s*(SELECT|WITH)/i.test(sql) || /\bRETURNING\b/i.test(sql);
    const prepared = {
      bind(...args) { values = args.map(v => v === undefined ? null : typeof v === 'boolean' ? Number(v) : v); return prepared; },
      async first(column) { const row = timed(sql, () => statement().get(...values)) || null; return column && row ? row[column] : row; },
      async all() { return { success: true, results: timed(sql, () => statement().all(...values)), meta: {} }; },
      async raw() { return timed(sql, () => statement().all(...values)).map(r => Object.values(r)); },
      async run() { const r = timed(sql, () => isRead ? { changes: statement().all(...values).length } : statement().run(...values)); return { success: true, results: [], meta: { changes: Number(r.changes) } }; },
      execute() { return isRead ? { success: true, results: timed(sql, () => statement().all(...values)), meta: {} } : (r => ({ success: true, results: [], meta: { changes: Number(r.changes) } }))(timed(sql, () => statement().run(...values))); },
    };
    return prepared;
  };
  return {
    sqlite, fresh, prepare,
    async batch(statements) { stats.batches++; sqlite.exec('BEGIN IMMEDIATE'); try { const r = statements.map(s => s.execute()); sqlite.exec('COMMIT'); return r; } catch (e) { sqlite.exec('ROLLBACK'); throw e; } },
    async exec(sql) { timed(sql, () => sqlite.exec(sql)); return { count: 1 }; },
  };
}
