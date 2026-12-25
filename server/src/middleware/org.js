/**
 * 组织上下文中间件
 *
 * 解析顺序：X-Org-Id 请求头 > ?org_id= 查询参数 > 用户默认组织（users.org_id）
 * 权限：超级管理员可切换任意启用组织；其他用户仅可访问 user_organizations 中授权的组织。
 * 解析结果挂载到 req.orgId / req.org，供业务路由做 org_id 过滤与写入。
 */
const { getDb } = require('../database/db');

const DEFAULT_ORG_ID = 'org-hq';

function orgContext(req, res, next) {
  try {
    if (!req.user) return next();
    const db = getDb();
    const requested = String(req.headers['x-org-id'] || req.query.org_id || '').trim();
    const userRow = db.prepare('SELECT org_id FROM users WHERE id = ?').get(req.user.id);
    const defaultOrg = userRow?.org_id || DEFAULT_ORG_ID;

    const resolveOrg = (id) => db.prepare("SELECT * FROM organizations WHERE id = ? AND status = 'active'").get(id);

    let orgId = requested || defaultOrg;
    let org = resolveOrg(orgId);

    if (!org) {
      if (requested) {
        return res.status(400).json({ error: '组织不存在或已停用', code: 10010000001 });
      }
      orgId = DEFAULT_ORG_ID;
      org = resolveOrg(orgId) || db.prepare('SELECT * FROM organizations WHERE id = ?').get(orgId) || null;
    }

    if (requested && requested !== defaultOrg && !req.authz?.isSuperAdmin) {
      const member = db.prepare('SELECT 1 FROM user_organizations WHERE user_id = ? AND org_id = ?').get(req.user.id, requested);
      if (!member) {
        return res.status(403).json({ error: '无权访问该组织', code: 10010000003 });
      }
    }

    req.orgId = org?.id || orgId;
    req.org = org;
    next();
  } catch (e) {
    next(e);
  }
}

module.exports = { orgContext, DEFAULT_ORG_ID };
