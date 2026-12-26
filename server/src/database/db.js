const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

const DEFAULT_DB_PATH = path.join(__dirname, '../../data/erp.db');
const DB_PATH = path.resolve(process.env.DB_PATH || DEFAULT_DB_PATH);
const DATA_DIR = path.dirname(DB_PATH);

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

// 慢查询阈值（毫秒），可用 SLOW_QUERY_MS 覆盖
const SLOW_QUERY_MS = Number(process.env.SLOW_QUERY_MS || 200);

/**
 * 包装 statement 的同步执行方法做计时。
 * 超过阈值记 warn 日志并递增指标计数；不影响执行语义。
 */
function instrumentStatement(stmt, sql) {
  const wrapped = {};
  for (const method of ['get', 'all', 'run', 'iterate']) {
    const original = stmt[method];
    if (typeof original !== 'function') continue;
    wrapped[method] = function (...args) {
      const start = process.hrtime.bigint();
      try {
        // 原生方法必须以真实 statement 为 receiver 调用
        return original.apply(stmt, args);
      } finally {
        const ms = Number(process.hrtime.bigint() - start) / 1e6;
        if (ms >= SLOW_QUERY_MS) {
          try {
            const { logger } = require('../utils/logger');
            logger.warn('slow query', { ms: Math.round(ms), sql: sql.slice(0, 200) });
            const { incCounter } = require('../middleware/metrics');
            incCounter('erp_slow_queries_total', { kind: method });
          } catch {
            // 日志/指标不可用时静默
          }
        }
      }
    };
  }
  // 代理：未包装的方法透传（如 pluck、expand 等链式配置）
  return new Proxy(stmt, {
    get(target, prop) {
      if (wrapped[prop]) return wrapped[prop];
      const value = target[prop];
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}

let db;

function getDb() {
  if (!db) {
    db = new Database(DB_PATH);
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');
    // 生产基线：写锁等待 5s，避免并发写入直接 SQLITE_BUSY；WAL 下 NORMAL 足够安全且更快
    db.pragma(`busy_timeout = ${Number(process.env.SQLITE_BUSY_TIMEOUT_MS) || 5000}`);
    db.pragma('synchronous = NORMAL');
    const originalPrepare = db.prepare.bind(db);
    db.prepare = function (sql, ...rest) {
      return instrumentStatement(originalPrepare(sql, ...rest), sql);
    };
  }
  return db;
}

function checkDbHealth() {
  try {
    const db = getDb();
    const row = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='users'").get();
    if (!row) return false;
    return db.prepare('SELECT 1 AS ok').get()?.ok === 1;
  } catch {
    return false;
  }
}

function getDatabasePath() {
  return DB_PATH;
}

function closeDb() {
  if (db) {
    db.close();
    db = undefined;
  }
}

module.exports = { getDb, getDatabasePath, closeDb, checkDbHealth };
