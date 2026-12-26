/**
 * 授权内核 —— 单体 server 与微服务共享的单一来源
 *
 * 权限体系三层：
 *   1. 功能权限（permissions）：模块级，如 finance / crm.* / *，多角色取并集
 *   2. 菜单权限（menus）：前端导航与路由，多角色取并集；'*' 代表全部
 *   3. 数据权限（data_scope）：行级可见范围，多角色取最宽
 *        all            全部数据
 *        dept_and_child 本部门及下级部门
 *        dept           仅本部门
 *        self           仅本人创建/负责的数据
 *   4. 字段权限（fields）：敏感字段默认保护，角色显式授权后才可见明文
 *
 * 用户可拥有多个角色（user_roles 表），登录时聚合为 req.authz。
 */

const DATA_SCOPES = ['all', 'dept_and_child', 'dept', 'self']

// 数据范围由宽到窄排序，用于多角色取最宽
const SCOPE_RANK = { all: 0, dept_and_child: 1, dept: 2, self: 3 }

/**
 * 系统敏感字段注册表。
 * 默认保护：未在任何角色中显式授权的字段，对接口调用者隐藏（脱敏或移除）。
 * 新增敏感字段时在此登记即可全局生效。
 */
const SENSITIVE_FIELDS = {
  employees: ['salary', 'id_card', 'birth_date'],
  users: ['password_hash'],
}

function parseJsonArray(value) {
  try {
    const parsed = typeof value === 'string' ? JSON.parse(value) : value
    return Array.isArray(parsed) ? parsed.filter(item => typeof item === 'string') : []
  } catch {
    return []
  }
}

/**
 * 聚合多个角色的授权信息。
 * @param {Array<object>} roles 角色行数组，元素含 permissions/menus/data_scope/fields
 * @returns {object} authz 聚合结果
 */
function buildAuthz(roles = []) {
  const permissions = new Set()
  const menus = new Set()
  const fields = {}
  let dataScope = null

  for (const role of roles) {
    if (!role) continue
    for (const p of parseJsonArray(role.permissions)) permissions.add(p)
    for (const m of parseJsonArray(role.menus)) menus.add(m)
    const scope = DATA_SCOPES.includes(role.data_scope) ? role.data_scope : 'self'
    if (dataScope === null || SCOPE_RANK[scope] < SCOPE_RANK[dataScope]) dataScope = scope
    // fields 在库中为 JSON 字符串（对象或数组两种形态都接受）
    let rawFields = role.fields
    if (typeof rawFields === 'string') {
      try { rawFields = JSON.parse(rawFields) } catch { rawFields = {} }
    }
    const roleFields = rawFields && typeof rawFields === 'object' && !Array.isArray(rawFields)
      ? rawFields
      : (Array.isArray(rawFields) ? rawFields.reduce((acc, key) => { acc[key] = true; return acc }, {}) : {})
    for (const [entity, granted] of Object.entries(roleFields)) {
      const list = Array.isArray(granted) ? granted : (granted ? SENSITIVE_FIELDS[entity] || [] : [])
      fields[entity] = new Set([...(fields[entity] ? [...fields[entity]] : []), ...list])
    }
  }

  return {
    permissions: [...permissions],
    menus: [...menus],
    dataScope: dataScope || 'self',
    fields,
    isSuperAdmin: permissions.has('*'),
  }
}

function permissionMatches(item, permission) {
  if (item === '*' || item === permission || item === `${permission}.*`) return true
  return permission.startsWith(`${item}.`)
}

function hasPermission(authz, permission) {
  if (!authz) return false
  const perms = authz.permissions || []
  return perms.some(item => permissionMatches(item, permission))
}

function hasAnyPermission(authz, permissions = []) {
  return permissions.some(permission => hasPermission(authz, permission))
}

function menuMatches(item, menu) {
  if (item === '*' || item === menu || item === `${menu}.*`) return true
  return menu.startsWith(`${item}.`)
}

function hasMenu(authz, menu) {
  if (!authz) return false
  const menus = authz.menus || []
  return menus.some(item => menuMatches(item, menu))
}

/**
 * 字段是否可见。默认保护：敏感字段未显式授权即不可见；非敏感字段默认可见。
 */
function canViewField(authz, entity, field) {
  const sensitive = SENSITIVE_FIELDS[entity] || []
  if (!sensitive.includes(field)) return true
  if (!authz) return false
  if (authz.isSuperAdmin) return true
  const granted = authz.fields?.[entity]
  return !!(granted && granted.has && granted.has(field))
}

/**
 * 对单行数据应用字段权限。
 * @param {object} authz
 * @param {string} entity 实体名（employees / users）
 * @param {object} row 数据行
 * @param {object} [options]
 * @param {boolean} [options.remove] true=直接删除字段；默认脱敏为 '***'
 * @returns {object} 处理后的新行（不修改入参）
 */
function applyFieldMask(authz, entity, row, options = {}) {
  if (!row || typeof row !== 'object') return row
  const sensitive = SENSITIVE_FIELDS[entity] || []
  if (sensitive.length === 0) return row
  const out = { ...row }
  for (const field of sensitive) {
    if (!(field in out)) continue
    if (canViewField(authz, entity, field)) continue
    if (options.remove) delete out[field]
    else out[field] = out[field] === null || out[field] === undefined || out[field] === '' ? out[field] : '***'
  }
  return out
}

/**
 * 构造数据范围 SQL 片段（better-sqlite3 参数化）。
 *
 * 规则说明（与 README 一致）：
 *   - all：不过滤。
 *   - self：严格仅本人（owner 列等于当前用户）。
 *   - dept / dept_and_child：本部门（含下级）成员负责或归属的数据；
 *     未归属（owner/dept 为 NULL）的历史数据视为公共池，部门级范围可见，
 *     避免旧数据在启用数据权限后整体消失。
 *   - 既无 owner 也无 dept 列的共享目录表（产品、供应商、科目、培训等）
 *     由调用方不传列，返回空片段，即公司级可见。
 *
 * @param {object} authz 聚合授权
 * @param {object} ctx
 * @param {string|string[]} [ctx.ownerColumns] 负责人列，如 'c.owner_id'，多列取 OR
 * @param {string} [ctx.deptColumn] 部门列，如 'e.department_id'
 * @param {string} ctx.userId 当前用户 ID
 * @param {Array<string>} ctx.deptIds 用户所在部门 ID 列表
 * @param {Array<string>} ctx.childDeptIds 下级部门 ID 列表
 * @returns {{ sql: string, params: Array }} 以 ' AND ' 开头的片段
 */
function buildScopeFilter(authz, ctx) {
  const { ownerColumns = null, deptColumn = null, userId = null, deptIds = [], childDeptIds = [] } = ctx || {}
  const owners = ownerColumns ? (Array.isArray(ownerColumns) ? ownerColumns : [ownerColumns]) : []
  if (!authz || authz.isSuperAdmin || authz.dataScope === 'all') return { sql: '', params: [] }
  if (owners.length === 0 && !deptColumn) return { sql: '', params: [] } // 共享目录表：公司级

  const conditions = []
  const params = []
  const ownerOr = owners.map(c => `${c} = ?`).join(' OR ')
  const ownerInDepts = (ids) => owners.map(c =>
    `${c} IN (SELECT id FROM users WHERE department_id IN (${ids.map(() => '?').join(',')}))`).join(' OR ')

  if (authz.dataScope === 'self') {
    if (owners.length === 0 && deptColumn) {
      if (deptIds.length === 0) return { sql: ' AND 1=0', params: [] }
      conditions.push(`${deptColumn} IN (${deptIds.map(() => '?').join(',')})`)
      params.push(...deptIds)
    } else if (owners.length === 0) {
      return { sql: ' AND 1=0', params: [] }
    } else {
      conditions.push(`(${ownerOr})`)
      params.push(...owners.map(() => userId))
    }
    return { sql: ` AND (${conditions.join(' OR ')})`, params }
  }

  const scopeDeptIds = authz.dataScope === 'dept'
    ? deptIds
    : [...new Set([...deptIds, ...childDeptIds])]
  if (scopeDeptIds.length === 0 && owners.length === 0) return { sql: ' AND 1=0', params: [] }

  if (deptColumn) {
    if (scopeDeptIds.length > 0) {
      conditions.push(`${deptColumn} IN (${scopeDeptIds.map(() => '?').join(',')})`)
      params.push(...scopeDeptIds)
    }
  }
  if (owners.length > 0 && scopeDeptIds.length > 0) {
    conditions.push(`(${ownerInDepts(scopeDeptIds)})`)
    params.push(...scopeDeptIds)
  }
  // 未归属数据在部门级范围视为公共池
  const nullChecks = [
    ...(deptColumn ? [`${deptColumn} IS NULL`] : []),
    ...(owners.length ? owners.map(c => `${c} IS NULL`) : []),
  ]
  if (nullChecks.length) conditions.push(`(${nullChecks.join(' AND ')})`)

  if (conditions.length === 0) return { sql: ' AND 1=0', params: [] }
  return { sql: ` AND (${conditions.join(' OR ')})`, params }
}

/**
 * 递归收集部门及其所有下级部门 ID。
 * @param {Array<object>} departments 部门行数组，含 id/parent_id
 * @param {Array<string>} rootIds 起始部门 ID
 */
function collectDeptTree(departments = [], rootIds = []) {
  const childrenByParent = new Map()
  for (const d of departments) {
    const key = d.parent_id || ''
    if (!childrenByParent.has(key)) childrenByParent.set(key, [])
    childrenByParent.get(key).push(d.id)
  }
  const result = new Set()
  const stack = [...rootIds]
  while (stack.length) {
    const id = stack.pop()
    if (result.has(id)) continue
    result.add(id)
    for (const child of childrenByParent.get(id) || []) stack.push(child)
  }
  return [...result]
}

module.exports = {
  DATA_SCOPES,
  SENSITIVE_FIELDS,
  buildAuthz,
  hasPermission,
  hasAnyPermission,
  hasMenu,
  canViewField,
  applyFieldMask,
  buildScopeFilter,
  collectDeptTree,
  parseJsonArray,
}
