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
  const authz = req.authz;
  if (!authz) return { sql: '', params: [] };
  if (authz.isSuperAdmin || authz.dataScope === 'all') return { sql: '', params: [] };

  const deptIds = userDeptIds(req.user?.id);
  const childDeptIds = collectDeptTree(getDepartments(), deptIds).filter(id => !deptIds.includes(id));
  return buildScopeFilter(authz, {
    ownerColumns: options.ownerColumns || null,
    deptColumn: options.deptColumn || null,
    userId: req.user?.id,
    deptIds,
    childDeptIds,
  });
}

module.exports = { scopeFilter, userDeptIds, collectDeptTree: (rootIds) => collectDeptTree(getDepartments(), rootIds), invalidateDeptCache };
