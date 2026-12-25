/**
 * 数据范围辅助 —— 把 req.authz 转换为可直接拼进 WHERE 的 SQL 片段
 *
 * 用法：
 *   const { sql, params } = scopeFilter(req, { ownerColumns: 'c.owner_id' })
 *   db.prepare(`SELECT ... FROM customers c WHERE 1=1 ${sql}`).all(...params, ...)
 */
const { getDb } = require('../database/db');
const { buildScopeFilter, collectDeptTree } = require('../../../services/shared/src/middleware/authz');

let deptCache = null;

/** 部门树缓存（部门变更频率极低；写操作后可调用 invalidateDeptCache） */
function getDepartments() {
  if (!deptCache) {
    try {
      deptCache = getDb().prepare('SELECT id, parent_id FROM departments').all();
    } catch {
      deptCache = [];
    }
  }
  return deptCache;
}

function invalidateDeptCache() {
  deptCache = null;
}

/** 当前用户所在部门 ID 列表（users.department_id，通常一个） */
function userDeptIds(userId) {
  try {
    const rows = getDb().prepare('SELECT department_id FROM users WHERE id = ?').all(userId);
    return rows.map(r => r.department_id).filter(Boolean);
  } catch {
    return [];
  }
}

/**
 * 构造当前请求的数据范围过滤。
 * @param {object} req Express 请求（需已经过 authenticate）
 * @param {object} [options]
 * @param {string|string[]} [options.ownerColumns] 负责人/创建人列
 * @param {string} [options.deptColumn] 部门列
 * @returns {{ sql: string, params: Array }}
 */
function scopeFilter(req, options = {}) {
  // 组织隔离：即使超级管理员 / 全部数据范围，也只能看到当前组织的数据
  const org = options.orgColumn
    ? { sql: ` AND ${options.orgColumn} = ?`, params: [req.orgId || 'org-hq'] }
    : { sql: '', params: [] };

  const authz = req.authz;
  if (!authz) return org;
  if (authz.isSuperAdmin || authz.dataScope === 'all') return org;

  const deptIds = userDeptIds(req.user?.id);
  const childDeptIds = collectDeptTree(getDepartments(), deptIds).filter(id => !deptIds.includes(id));
  const built = buildScopeFilter(authz, {
    ownerColumns: options.ownerColumns || null,
    deptColumn: options.deptColumn || null,
    userId: req.user?.id,
    deptIds,
    childDeptIds,
  });
  return { sql: org.sql + built.sql, params: [...org.params, ...built.params] };
}

/**
 * 按数据范围读取单条记录，用于写操作前的归属校验（防 IDOR）。
 *
 * 列表接口用 scopeFilter 过滤，但按 ID 直接修改的接口如果不做同样的过滤，
 * self / dept 范围的用户就能改到别人部门甚至别人的记录。这里复用同一套
 * 范围条件查一次，查不到即视为无权操作。
 *
 * 返回 403 而非 404：这是内部系统，明确告知"无权操作该记录"比伪装成不存在
 * 更利于使用者与管理员排查；如需防枚举可改为 404。
 *
 * @param {object} req 已完成 authenticate 的请求
 * @param {object} options
 * @param {string} options.table 表名
 * @param {string} options.id 记录 ID
 * @param {string} [options.alias] 表别名，默认取表名首字母
 * @param {string} [options.columns] 需要读取的列，默认 '*'
 * @param {string|string[]} [options.ownerColumns] 负责人/创建人列
 * @param {string} [options.deptColumn] 部门列
 * @returns {{ row: object|null, exists: boolean }}
 *   exists=false 表示记录根本不存在；row=null 且 exists=true 表示越权。
 */
function scopedRow(req, options) {
  const { table, id, columns = '*', ownerColumns = null, deptColumn = null, orgColumn = null } = options;
  const alias = options.alias || table.charAt(0);
  const db = getDb();

  const base = db.prepare(`SELECT ${columns} FROM ${table} ${alias} WHERE ${alias}.id = ?`).get(id);
  if (!base) return { row: null, exists: false };

  const scope = scopeFilter(req, { ownerColumns, deptColumn, orgColumn });
  if (!scope.sql) return { row: base, exists: true };

  const scoped = db.prepare(
    `SELECT ${columns} FROM ${table} ${alias} WHERE ${alias}.id = ?${scope.sql}`
  ).get(id, ...scope.params);
  return { row: scoped || null, exists: true };
}

/** 写操作归属校验：不存在返回 404 响应，越权返回 403 响应，通过则返回 null */
const SCOPE_DENIED = { status: 403, body: { error: '无权操作该记录', code: 10010000203 } };
const SCOPE_NOT_FOUND = { status: 404, body: { error: '记录不存在', code: 10010000204 } };

function guardRow(req, res, options) {
  const { row, exists } = scopedRow(req, options);
  if (!exists) { res.status(SCOPE_NOT_FOUND.status).json(SCOPE_NOT_FOUND.body); return null; }
  if (!row) { res.status(SCOPE_DENIED.status).json(SCOPE_DENIED.body); return null; }
  return row;
}

module.exports = {
  scopeFilter,
  scopedRow,
  guardRow,
  userDeptIds,
  collectDeptTree: (rootIds) => collectDeptTree(getDepartments(), rootIds),
  invalidateDeptCache,
};
