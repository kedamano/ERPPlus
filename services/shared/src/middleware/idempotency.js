/**
 * 幂等键中间件 —— 防止写操作在网络重试/用户连点下重复生效
 *
 * 协议（对齐 Stripe 风格）：
 *   客户端在写请求上携带 `Idempotency-Key: <uuid>` 头。
 *   - 首次请求：正常执行，成功后把状态码与响应体存入 idempotency_keys 表。
 *   - 重放请求（同 key 同请求体）：直接返回首次的响应，不重复执行业务。
 *   - 同 key 不同请求体：409 IDEMPOTENCY_CONFLICT（key 被滥用）。
 *   - 并发重放（首次仍在处理中）：409 IDEMPOTENCY_REPLAY。
 *   未携带 key 的请求不做幂等保护（向后兼容），由调用方决定是否强制。
 *
 * 存储：SQLite 表 idempotency_keys（user_id + key 唯一），带过期时间，
 *       启动时惰性清理过期行。
 */
const crypto = require('crypto')
const { COMMON } = require('../errors')

const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000 // 24 小时

function hashBody(body) {
  return crypto.createHash('sha256').update(JSON.stringify(body ?? {})).digest('hex')
}

function ensureTable(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS idempotency_keys (
      user_id TEXT NOT NULL,
      idem_key TEXT NOT NULL,
      body_hash TEXT NOT NULL,
      status_code INTEGER,
      response TEXT,
      in_flight INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now')),
      expires_at TEXT NOT NULL,
      PRIMARY KEY (user_id, idem_key)
    );
    CREATE INDEX IF NOT EXISTS idx_idem_expires ON idempotency_keys(expires_at);
  `)
}

/**
 * 幂等中间件工厂。
 * @param {object} options
 * @param {() => object} options.getDb 数据库连接获取器（单体/微服务注入各自实现）
 * @param {number} [options.ttlMs] 键保留时长
 * @param {boolean} [options.required] 缺失 Idempotency-Key 时是否直接 400
 */
function idempotency({ getDb, ttlMs = DEFAULT_TTL_MS, required = false } = {}) {
  return (req, res, next) => {
    const key = req.headers['idempotency-key']
    if (!key) {
      if (required) return res.status(400).json({ error: '缺少 Idempotency-Key 请求头', code: COMMON.INVALID_PARAM.code })
      return next()
    }
    if (typeof key !== 'string' || key.length < 8 || key.length > 128) {
      return res.status(400).json({ error: 'Idempotency-Key 长度需在 8-128 字符之间', code: COMMON.INVALID_PARAM.code })
    }

    let db
    try {
      db = getDb()
      ensureTable(db)
    } catch (e) {
      // 数据库不可用时降级为不保护，不阻断业务
      return next()
    }

    const userId = req.user?.id || 'anonymous'
    const bodyHash = hashBody(req.body)
    const nowIso = new Date().toISOString()

    // 惰性清理过期键
    db.prepare('DELETE FROM idempotency_keys WHERE expires_at < ?').run(nowIso)

    const existing = db.prepare('SELECT * FROM idempotency_keys WHERE user_id = ? AND idem_key = ?').get(userId, key)

    if (existing) {
      if (existing.body_hash !== bodyHash) {
        return res.status(409).json({ error: COMMON.IDEMPOTENCY_CONFLICT.message, code: COMMON.IDEMPOTENCY_CONFLICT.code })
      }
      if (existing.in_flight === 1) {
        return res.status(409).json({ error: COMMON.IDEMPOTENCY_REPLAY.message, code: COMMON.IDEMPOTENCY_REPLAY.code })
      }
      if (existing.response != null) {
        // 重放：返回首次响应
        let payload
        try { payload = JSON.parse(existing.response) } catch { payload = existing.response }
        return res.status(existing.status_code || 200).json(payload)
      }
    }

    const expiresAt = new Date(Date.now() + ttlMs).toISOString()
    db.prepare(`
      INSERT INTO idempotency_keys (user_id, idem_key, body_hash, in_flight, expires_at)
      VALUES (?, ?, ?, 1, ?)
      ON CONFLICT(user_id, idem_key) DO UPDATE SET in_flight = 1, body_hash = excluded.body_hash, expires_at = excluded.expires_at
    `).run(userId, key, bodyHash, expiresAt)

    // 拦截 res.json：成功后落盘响应，失败（5xx）释放键以便重试
    const originalJson = res.json.bind(res)
    res.json = function (data) {
      try {
        if (res.statusCode >= 500) {
          db.prepare('DELETE FROM idempotency_keys WHERE user_id = ? AND idem_key = ?').run(userId, key)
        } else {
          db.prepare(`
            UPDATE idempotency_keys SET in_flight = 0, status_code = ?, response = ? WHERE user_id = ? AND idem_key = ?
          `).run(res.statusCode, JSON.stringify(data), userId, key)
        }
      } catch (e) {
        // 幂等记录失败不影响主业务
      }
      return originalJson(data)
    }

    next()
  }
}

module.exports = { idempotency, ensureTable, hashBody, DEFAULT_TTL_MS }
