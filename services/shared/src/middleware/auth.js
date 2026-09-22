/**
 * 认证中间件 — JWT 验证
 */
const jwt = require('jsonwebtoken')

const JWT_SECRET = process.env.JWT_SECRET
if (!JWT_SECRET) {
  console.error('FATAL: JWT_SECRET environment variable is not set!')
  process.exit(1)
}
if (JWT_SECRET.length < 32) {
  console.error('FATAL: JWT_SECRET must be at least 32 characters!')
  process.exit(1)
}

function authenticate(req, res, next) {
  let auth = req.headers.authorization
  let token
  if (auth && auth.startsWith('Bearer ')) {
    token = auth.slice(7)
  } else if (req.query.token) {
    token = req.query.token
  }
  if (!token) {
    return res.status(401).json({ error: '未提供认证令牌' })
  }
  try {
    req.user = jwt.verify(token, JWT_SECRET)
    next()
  } catch (e) {
    return res.status(401).json({ error: '令牌无效或已过期' })
  }
}

function optionalAuth(req, res, next) {
  const auth = req.headers.authorization
  if (auth && auth.startsWith('Bearer ')) {
    try {
      req.user = jwt.verify(auth.slice(7), JWT_SECRET)
    } catch (err) {
      // ignore
    }
  }
  next()
}

function parsePermissions(value) {
  try {
    const permissions = typeof value === 'string' ? JSON.parse(value) : value
    return Array.isArray(permissions) ? permissions.filter(item => typeof item === 'string') : []
  } catch {
    return []
  }
}

function requirePermission(permission) {
  return (req, res, next) => {
    const permissions = parsePermissions(req.user?.permissions)
    const allowed = permissions.some(item => item === '*' || item === permission || item === `${permission}.*`)
    if (!allowed) return res.status(403).json({ error: '无权访问此模块' })
    next()
  }
}

module.exports = { authenticate, optionalAuth, parsePermissions, requirePermission, JWT_SECRET }
