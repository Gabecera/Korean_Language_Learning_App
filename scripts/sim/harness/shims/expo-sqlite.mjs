// expo-sqlite's sync API (the part src/lib uses) on better-sqlite3. One database file per bot per run:
// SIM_DB_DIR is set by the harness (scripts/sim/runs/<run>/<bot>/).
import Database from 'better-sqlite3';
import { join } from 'node:path';

// Expo accepts (sql, [a, b]), (sql, a, b) or (sql, { $name: v }); true/false are stored as 1/0
function params(args) {
  let p = args.length === 1 && (Array.isArray(args[0]) || (args[0] && typeof args[0] === 'object')) ? args[0] : args;
  const fix = (v) => (v === true ? 1 : v === false ? 0 : v === undefined ? null : v);
  if (Array.isArray(p)) return [p.map(fix)];
  // Named: better-sqlite3 wants the names without the $ / : / @ prefix
  return [Object.fromEntries(Object.entries(p).map(([k, v]) => [k.replace(/^[$:@]/, ''), fix(v)]))];
}

class Statement {
  constructor(stmt) {
    this.stmt = stmt;
  }
  executeSync(...args) {
    const p = params(args);
    if (this.stmt.reader) {
      const rows = this.stmt.all(...p);
      return { lastInsertRowId: 0, changes: 0, getAllSync: () => rows, getFirstSync: () => rows[0] ?? null };
    }
    const r = this.stmt.run(...p);
    return { lastInsertRowId: Number(r.lastInsertRowid), changes: r.changes, getAllSync: () => [], getFirstSync: () => null };
  }
  finalizeSync() {}
}

class SQLiteDatabase {
  constructor(file) {
    this.raw = new Database(file);
  }
  execSync(sql) {
    this.raw.exec(sql);
  }
  runSync(sql, ...args) {
    const r = this.raw.prepare(sql).run(...params(args));
    return { lastInsertRowId: Number(r.lastInsertRowid), changes: r.changes };
  }
  getAllSync(sql, ...args) {
    const s = this.raw.prepare(sql);
    if (!s.reader) {
      s.run(...params(args));
      return [];
    }
    return s.all(...params(args));
  }
  getFirstSync(sql, ...args) {
    const s = this.raw.prepare(sql);
    if (!s.reader) {
      s.run(...params(args));
      return null;
    }
    return s.get(...params(args)) ?? null;
  }
  prepareSync(sql) {
    return new Statement(this.raw.prepare(sql));
  }
  withTransactionSync(fn) {
    this.raw.transaction(fn)();
  }
  closeSync() {
    this.raw.close();
  }
}

export function openDatabaseSync(name) {
  const dir = process.env.SIM_DB_DIR;
  if (!dir) throw new Error('SIM_DB_DIR is not set (the harness sets it)');
  return new SQLiteDatabase(join(dir, name));
}
