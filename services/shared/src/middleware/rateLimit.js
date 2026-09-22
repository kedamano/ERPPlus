/**
 * 简易内存限流 — 适合单实例微服务
 */
function createRateLimiter(options = {}) {
  const { windowMs = 60000, max = 120, message = '请求过于频繁，请稍后再试' } = options
  const hits = new Map()

  // 定时清理过期记录
  setInterval(() => {
    const now = Date.now()
    for (const [ip, record] of hits.entries()) {
      if (now - record.start > windowMs) hits.delete(ip)
    }
  }, windowMs).unref()

  return (req, res, next) => {
    const ip = req.ip || req.connection?.remoteAddress || 'unknown'
    const now = Date.now()
    let record = hits.get(ip)

    if (!record || now - record.start > windowMs) {
      record = { start: now, count: 0 }
      hits.set(ip, record)
    }

    record.count++

    if (record.count > max) {
      return res.status(429).json({ error: message })
    }
    next()
  }
}

module.exports = createRateLimiter
