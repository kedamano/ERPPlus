/**
 * 组织过滤辅助：统一生成 org_id 条件，避免各路由手写遗漏。
 */
const { DEFAULT_ORG_ID } = require('../middleware/org');

function currentOrgId(req) {
  return req?.orgId || DEFAULT_ORG_ID;
}

/** 返回可直接拼进 WHERE 的 SQL 片段与参数 */
function orgFilter(req, alias = '') {
  const col = alias ? `${alias}.org_id` : 'org_id';
  return { sql: ` AND ${col} = ?`, params: [currentOrgId(req)] };
}

module.exports = { currentOrgId, orgFilter, DEFAULT_ORG_ID };
