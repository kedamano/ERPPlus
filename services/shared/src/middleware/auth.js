/**
 * 认证中间件 — JWT 验证 + 授权聚合
 *
 * 登录态解析后挂载：
 *   req.user  —— JWT 载荷（id/username/role/permissions 兼容字段）
 *   req.authz —— 由数据库角色实时聚合的授权对象（见 ./authz.js）
 *                { permissions, menus, dataScope, fields, isSuperAdmin }
 *
 * 多角色模型：用户角色存于 user_roles 表，权限/菜单取并集，数据范围取最宽。
 * JWT 中的 permissions 仅作兼容兜底，真实授权以数据库聚合结果为准。
 */
const { requireSharedDep } = require('../utils/deps')
const jwt = requireSharedDep('jsonwebtoken')
const { buildAuthz, hasPermission, hasAnyPermission, hasMenu } = require('./authz')
const { COMMON, AUTH } = require('../errors')

const JWT_SECRET = process.env.JWT_SECRET
if (!JWT_SECRET) {
  console.error('FATAL: JWT_SECRET environment variable is not set!')
  process.exit(1)
}
if (JWT_SECRET.length < 32) {
  console.error('FATAL: JWT_SECRET must be at least 32 characters!')
  process.exit(1)
}

/**
 * 从数据库加载用户的全部角色授权配置。
 * 表结构缺失（旧库未迁移）时返回空数组，调用方回退到 JWT 载荷。
 */
function loadRolesForUser(userId) {
  try {
    const { getDb } = require('../db/db')
    const db = getDb()
    return db.prepare(`
      SELECT r.id, r.name, r.permissions, r.menus, r.data_scope, r.fields
      FROM roles r
      JOIN user_roles ur ON ur.role_id = r.id
      WHERE ur.user_id = ?
    `).all(userId)
  } catch (e) {
    return []
  }
}

function attachAuthz(req) {
  const roles = loadRolesForUser(req.user?.id)
  if (roles.length > 0) {
    req.authz = buildAuthz(roles)
  } else {
    // 兜底：旧令牌或角色表不可用时，用 JWT 内权限构造最小授权
    req.authz = buildAuthz([{
      permissions: req.user?.permissions,
      menus: req.user?.menus || ['*'],
      data_scope: req.user?.data_scope || 'self',
      fields: req.user?.fields || {},
    }])
  }
  // 兼容既有代码：req.user.permissions 保持为聚合后的 JSON 字符串
  req.user.permissions = JSON.stringify(req.authz.permissions)
  req.user.menus = JSON.stringify(req.authz.menus)
  req.user.data_scope = req.authz.dataScope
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
    return res.status(401).json({ error: COMMON.UNAUTHORIZED.message, code: COMMON.UNAUTHORIZED.code })
  }
  try {
    req.user = jwt.verify(token, JWT_SECRET)
    attachAuthz(req)
    next()
  } catch (e) {
    return res.status(401).json({ error: AUTH.TOKEN_EXPIRED.message, code: AUTH.TOKEN_EXPIRED.code })
  }
}

function optionalAuth(req, res, next) {
  const auth = req.headers.authorization
  if (auth && auth.startsWith('Bearer ')) {
    try {
      req.user = jwt.verify(auth.slice(7), JWT_SECRET)
      attachAuthz(req)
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

function fallbackAuthz(req) {
  return { permissions: parsePermissions(req.user?.permissions) }
}

function requirePermission(permission) {
  return (req, res, next) => {
    const authz = req.authz || fallbackAuthz(req)
    if (!hasPermission(authz, permission)) {
      return res.status(403).json({ error: AUTH.PERMISSION_DENIED.message, code: AUTH.PERMISSION_DENIED.code })
    }
    next()
  }
}

function requireAnyPermission(...permissions) {
  const list = permissions.flat().filter(Boolean)
  return (req, res, next) => {
    const authz = req.authz || fallbackAuthz(req)
    if (!hasAnyPermission(authz, list)) {
      return res.status(403).json({ error: AUTH.PERMISSION_DENIED.message, code: AUTH.PERMISSION_DENIED.code })
    }
    next()
  }
}

/** 菜单级守卫：用于仅按菜单开放的接口 */
function requireMenu(menu) {
  return (req, res, next) => {
    if (!req.authz || !hasMenu(req.authz, menu)) {
      return res.status(403).json({ error: AUTH.PERMISSION_DENIED.message, code: AUTH.PERMISSION_DENIED.code })
    }
    next()
  }
}

module.exports = {
  authenticate,
  optionalAuth,
  parsePermissions,
  requirePermission,
  requireAnyPermission,
  requireMenu,
  attachAuthz,
  loadRolesForUser,
  hasPermission,
  hasAnyPermission,
  JWT_SECRET,
}
