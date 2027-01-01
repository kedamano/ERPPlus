/**
 * 数据库连接 — 所有微服务与单体后端共享同一个 SQLite 数据库文件
 * 默认指向单体 server 的数据目录 (server/data/erp.db)，通过 WAL 模式保证多进程并发安全。
 * 可用环境变量 DB_PATH 覆盖（测试或自定义路径）。
 */
const path = require('path')
const fs = require('fs')
const { requireSharedDep } = require('../utils/deps')

// 单体后端已维护带慢查询埋点的连接，优先复用，避免同进程打开多个连接导致测试库无法清理
let serverDb = null
try {
  serverDb = require('../../../../server/src/database/db')
} catch {
  serverDb = null
}

const Database = serverDb ? null : requireSharedDep('better-sqlite3')

// 单体后端与微服务共享同一数据库文件，避免数据分裂。
// 默认指向单体 server 的数据目录；可通过 DB_PATH 环境变量覆盖。
const REPO_ROOT = path.resolve(__dirname, '../../../..')
const DEFAULT_DB_PATH = process.env.DB_PATH || path.join(REPO_ROOT, 'server/data/erp.db')
const DB_PATH = path.resolve(DEFAULT_DB_PATH)
const DATA_DIR = path.dirname(DB_PATH)

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true })
}

let db

function getDb() {
  if (serverDb) return serverDb.getDb()
  if (!db) {
    db = new Database(DB_PATH)
    db.pragma('journal_mode = WAL')
    db.pragma('foreign_keys = ON')
  }
  return db
}

function closeDb() {
  if (serverDb) return serverDb.closeDb()
  if (db) {
    db.close()
    db = undefined
  }
}

module.exports = { getDb, getDatabasePath: () => (serverDb ? serverDb.getDatabasePath() : DB_PATH), closeDb }
