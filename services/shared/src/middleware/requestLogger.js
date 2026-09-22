/**
 * 请求日志中间件 — 轻量级实现
 */
function requestLogger(req, res, next) {
  const start = Date.now()
  const service = process.env.SERVICE_NAME || 'unknown'

  res.on('finish', () => {
    const duration = Date.now() - start
    const level = res.statusCode >= 400 ? 'warn' : 'info'
    console.log(JSON.stringify({
      timestamp: new Date().toISOString(),
      level,
      service,
      method: req.method,
      url: req.originalUrl,
      statusCode: res.statusCode,
      duration: `${duration}ms`,
    }))
  })

  next()
}

module.exports = requestLogger
