import { AsyncLocalStorage } from 'async_hooks';
import { DatabaseSync } from 'node:sqlite';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.resolve(__dirname, '../../../data');

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

export const DB_PATH = path.join(DATA_DIR, 'anime_compass.sqlite');
export const DATABASE_URL = String(process.env.DATABASE_URL || '').trim();
export const DB_DIALECT =
  DATABASE_URL.startsWith('postgres://') || DATABASE_URL.startsWith('postgresql://')
    ? 'postgres'
    : 'sqlite';

const txStorage = new AsyncLocalStorage();

/**
 * Timestamps live in TEXT columns. This yields the same UTC `YYYY-MM-DD HH:MM:SS`
 * text on PostgreSQL that datetime('now') yields on SQLite; CURRENT_TIMESTAMP would
 * be a timestamptz, which cannot be mixed with or compared to those columns.
 */
export const PG_NOW_TEXT = `to_char(timezone('UTC', now()), 'YYYY-MM-DD HH24:MI:SS')`;

/**
 * Normalizes named (@param) or positional (?) SQL and parameter arrays
 * so queries run cleanly against both SQLite and PostgreSQL.
 */
function prepareParamsForSqlite(sql, args) {
  if (args.length === 1 && args[0] && typeof args[0] === 'object' && !Array.isArray(args[0])) {
    const obj = args[0];
    const allowed = new Set([...sql.matchAll(/@([a-zA-Z0-9_]+)/g)].map((m) => m[1]));
    const filtered = {};
    for (const key of allowed) {
      filtered[key] = obj[key] === undefined ? null : obj[key];
    }
    return { sql, params: [filtered] };
  }
  return {
    sql,
    params: args.map((v) => (v === undefined ? null : v)),
  };
}

/**
 * Translates SQLite-style SQL (`?`, `@name`, `datetime('now')`, `COLLATE NOCASE`,
 * `INSERT OR IGNORE`) into standard PostgreSQL parameterized SQL (`$1, $2, ...`).
 */
export function translateSqlForPg(rawSql, args) {
  let sql = rawSql
    .replace(/datetime\(\s*'now'\s*\)/gi, PG_NOW_TEXT)
    .replace(/\bCOLLATE\s+NOCASE\b/gi, '');

  // Handle simple INSERT OR IGNORE INTO -> INSERT INTO ... ON CONFLICT DO NOTHING
  if (/^\s*INSERT\s+OR\s+IGNORE\s+INTO\b/i.test(sql)) {
    sql = sql.replace(/^\s*INSERT\s+OR\s+IGNORE\s+INTO\b/i, 'INSERT INTO');
    if (!/\bON\s+CONFLICT\b/i.test(sql)) {
      sql = `${sql.trim().replace(/;$/, '')} ON CONFLICT DO NOTHING`;
    }
  }

  // Named parameters object
  if (args.length === 1 && args[0] && typeof args[0] === 'object' && !Array.isArray(args[0])) {
    const obj = args[0];
    const values = [];
    const nameToIndex = new Map();
    let out = '';
    let inSingle = false;
    let inDouble = false;

    for (let i = 0; i < sql.length; i += 1) {
      const ch = sql[i];
      if (ch === "'" && !inDouble) {
        if (inSingle && sql[i + 1] === "'") {
          out += "''";
          i += 1;
          continue;
        }
        inSingle = !inSingle;
        out += ch;
        continue;
      }
      if (ch === '"' && !inSingle) {
        inDouble = !inDouble;
        out += ch;
        continue;
      }
      if (!inSingle && !inDouble && ch === '@') {
        const match = sql.slice(i + 1).match(/^([a-zA-Z0-9_]+)/);
        if (match) {
          const name = match[1];
          if (!nameToIndex.has(name)) {
            values.push(obj[name] === undefined ? null : obj[name]);
            nameToIndex.set(name, values.length);
          }
          out += `$${nameToIndex.get(name)}`;
          i += name.length;
          continue;
        }
      }
      out += ch;
    }
    return { sql: out, params: values };
  }

  // Positional `?` parameters
  const values = args.map((v) => (v === undefined ? null : v));
  let idx = 0;
  let out = '';
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < sql.length; i += 1) {
    const ch = sql[i];
    if (ch === "'" && !inDouble) {
      if (inSingle && sql[i + 1] === "'") {
        out += "''";
        i += 1;
        continue;
      }
      inSingle = !inSingle;
      out += ch;
      continue;
    }
    if (ch === '"' && !inSingle) {
      inDouble = !inDouble;
      out += ch;
      continue;
    }
    if (!inSingle && !inDouble && ch === '?') {
      idx += 1;
      out += `$${idx}`;
      continue;
    }
    out += ch;
  }
  return { sql: out, params: values };
}

function createSqliteAdapter() {
  const rawDb = new DatabaseSync(DB_PATH);
  rawDb.exec('PRAGMA journal_mode = WAL');
  rawDb.exec('PRAGMA foreign_keys = ON');
  rawDb.exec('PRAGMA busy_timeout = 8000');
  rawDb.exec('PRAGMA synchronous = NORMAL');

  // Serializes top-level async transactions so concurrent requests never interleave BEGIN/COMMIT
  let mutexTail = Promise.resolve();
  let savepointCounter = 0;

  function acquireMutex() {
    let release;
    const next = new Promise((resolve) => {
      release = resolve;
    });
    const wait = mutexTail.then(() => release);
    mutexTail = mutexTail.then(() => next);
    return wait;
  }

  function execSync(sql) {
    rawDb.exec(sql);
  }

  function runSync(sql, ...args) {
    const { sql: preparedSql, params } = prepareParamsForSqlite(sql, args);
    const stmt = rawDb.prepare(preparedSql);
    const info = stmt.run(...params);
    return {
      changes: Number(info?.changes ?? 0),
      lastInsertRowid: info?.lastInsertRowid !== undefined ? Number(info.lastInsertRowid) : null,
    };
  }

  function getSync(sql, ...args) {
    const { sql: preparedSql, params } = prepareParamsForSqlite(sql, args);
    const stmt = rawDb.prepare(preparedSql);
    const row = stmt.get(...params);
    return row ? { ...row } : undefined;
  }

  function allSync(sql, ...args) {
    const { sql: preparedSql, params } = prepareParamsForSqlite(sql, args);
    const stmt = rawDb.prepare(preparedSql);
    return stmt.all(...params).map((r) => ({ ...r }));
  }

  async function transaction(fn) {
    const ctx = txStorage.getStore();
    if (ctx && ctx.inTx) {
      savepointCounter += 1;
      const sp = `sp_${savepointCounter}`;
      rawDb.exec(`SAVEPOINT ${sp}`);
      try {
        const result = await fn(adapter);
        rawDb.exec(`RELEASE SAVEPOINT ${sp}`);
        return result;
      } catch (err) {
        rawDb.exec(`ROLLBACK TO SAVEPOINT ${sp}`);
        rawDb.exec(`RELEASE SAVEPOINT ${sp}`);
        throw err;
      }
    }

    const release = await acquireMutex();
    try {
      rawDb.exec('BEGIN IMMEDIATE');
      try {
        const result = await txStorage.run({ inTx: true }, () => fn(adapter));
        rawDb.exec('COMMIT');
        return result;
      } catch (err) {
        try {
          rawDb.exec('ROLLBACK');
        } catch {
          // ignore secondary rollback failure
        }
        throw err;
      }
    } finally {
      release();
    }
  }

  const adapter = {
    dialect: 'sqlite',
    rawDb,
    async exec(sql) {
      execSync(sql);
    },
    async run(sql, ...args) {
      return runSync(sql, ...args);
    },
    async get(sql, ...args) {
      return getSync(sql, ...args);
    },
    async all(sql, ...args) {
      return allSync(sql, ...args);
    },
    async insertReturningId(sql, ...args) {
      const cleaned = sql.trim().replace(/;$/, '');
      if (/\bRETURNING\b/i.test(cleaned)) {
        const row = getSync(cleaned, ...args);
        return row?.id !== undefined ? Number(row.id) : null;
      }
      const res = runSync(cleaned, ...args);
      return res.lastInsertRowid;
    },
    transaction,
    async tableExists(tableName) {
      const row = getSync(
        `SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?`,
        tableName
      );
      return Boolean(row);
    },
    async getTableColumns(tableName) {
      const rows = allSync(`PRAGMA table_info(${tableName})`);
      return rows.map((r) => r.name);
    },
    async healthCheck() {
      const row = getSync('SELECT 1 AS ok');
      return row?.ok === 1;
    },
    async close() {
      try {
        rawDb.close();
      } catch {
        // already closed
      }
    },
  };

  return adapter;
}

async function createPostgresAdapter() {
  const pgMod = await import('pg');
  const Pool = pgMod.default?.Pool || pgMod.Pool;
  // node-postgres returns int8 (ids, COUNT) and numeric (SUM) as strings; SQLite returns numbers.
  const types = pgMod.default?.types || pgMod.types;
  types.setTypeParser(20, Number);
  types.setTypeParser(1700, Number);
  const pool = new Pool({
    connectionString: DATABASE_URL,
    max: Number(process.env.PG_POOL_MAX || 15),
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000,
  });

  let savepointCounter = 0;

  function activeClient() {
    const ctx = txStorage.getStore();
    return ctx?.client || pool;
  }

  async function exec(sql) {
    const translated = sql
      .replace(/datetime\(\s*'now'\s*\)/gi, PG_NOW_TEXT)
      .replace(/\bCOLLATE\s+NOCASE\b/gi, '');
    await activeClient().query(translated);
  }

  async function run(sql, ...args) {
    const { sql: pgSql, params } = translateSqlForPg(sql, args);
    const res = await activeClient().query(pgSql, params);
    const firstId = res.rows?.[0]?.id;
    return {
      changes: Number(res.rowCount ?? 0),
      lastInsertRowid: firstId !== undefined && firstId !== null ? Number(firstId) : null,
    };
  }

  async function get(sql, ...args) {
    const { sql: pgSql, params } = translateSqlForPg(sql, args);
    const res = await activeClient().query(pgSql, params);
    return res.rows[0] ? { ...res.rows[0] } : undefined;
  }

  async function all(sql, ...args) {
    const { sql: pgSql, params } = translateSqlForPg(sql, args);
    const res = await activeClient().query(pgSql, params);
    return res.rows.map((r) => ({ ...r }));
  }

  async function insertReturningId(sql, ...args) {
    const cleaned = sql.trim().replace(/;$/, '');
    const finalSql = /\bRETURNING\b/i.test(cleaned) ? cleaned : `${cleaned} RETURNING id`;
    const row = await get(finalSql, ...args);
    return row?.id !== undefined ? Number(row.id) : null;
  }

  async function transaction(fn) {
    const ctx = txStorage.getStore();
    if (ctx?.client) {
      savepointCounter += 1;
      const sp = `sp_${savepointCounter}`;
      await ctx.client.query(`SAVEPOINT ${sp}`);
      try {
        const result = await fn(adapter);
        await ctx.client.query(`RELEASE SAVEPOINT ${sp}`);
        return result;
      } catch (err) {
        await ctx.client.query(`ROLLBACK TO SAVEPOINT ${sp}`);
        await ctx.client.query(`RELEASE SAVEPOINT ${sp}`);
        throw err;
      }
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      try {
        const result = await txStorage.run({ client, inTx: true }, () => fn(adapter));
        await client.query('COMMIT');
        return result;
      } catch (err) {
        try {
          await client.query('ROLLBACK');
        } catch {
          // ignore secondary rollback failure
        }
        throw err;
      }
    } finally {
      client.release();
    }
  }

  const adapter = {
    dialect: 'postgres',
    pool,
    exec,
    run,
    get,
    all,
    insertReturningId,
    transaction,
    async tableExists(tableName) {
      const row = await get(
        `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name = ?`,
        tableName
      );
      return Boolean(row);
    },
    async getTableColumns(tableName) {
      const rows = await all(
        `SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = ?`,
        tableName
      );
      return rows.map((r) => r.column_name);
    },
    async healthCheck() {
      const row = await get('SELECT 1 AS ok');
      return Number(row?.ok) === 1;
    },
    async close() {
      await pool.end();
    },
  };

  return adapter;
}

const dbAdapter =
  DB_DIALECT === 'postgres' ? await createPostgresAdapter() : createSqliteAdapter();

export default dbAdapter;
