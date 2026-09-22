/**
 * 数据库连接 — 每个微服务共享同一个 SQLite 数据库
 * 所有微服务进程读写同一文件，通过 WAL 模式保证并发安全
 */
const Database = require('better-sqlite3')
const path = require('path')
const fs = require('fs')

const DEFAULT_DB_PATH = path.join(__dirname, '../../../data/erp.db')
const DB_PATH = path.resolve(process.env.DB_PATH || DEFAULT_DB_PATH)
const DATA_DIR = path.dirname(DB_PATH)

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true })
}

let db

function getDb() {
  if (!db) {
    db = new Database(DB_PATH)
    db.pragma('journal_mode = WAL')
    db.pragma('foreign_keys = ON')
  }
  return db
}

function closeDb() {
  if (db) {
    db.close()
    db = undefined
  }
}

module.exports = { getDb, getDatabasePath: () => DB_PATH, closeDb }
