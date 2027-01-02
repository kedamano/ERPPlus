const { getDb } = require('../../database/db');
const { currentOrgId } = require('../../utils/org');
const { requireAnyPermission, hasAnyPermission } = require('../../middleware/auth');
const { v4: uuidv4 } = require('uuid');
const { buildShardKey } = require('../../database/sharding');

const pad = (n) => String(n).padStart(2, '0');
const fmtDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => fmtDate(new Date());
const currentYear = () => new Date().getFullYear();

function parseJson(value, fallback) {
  if (value === null || value === undefined || value === '') return fallback;
  if (typeof value === 'object') return value;
  try { return JSON.parse(value); } catch { return fallback; }
}

function wrap(fn) {
  return (req, res) => {
    try {
      const db = getDb();
      const run = req.method === 'GET' ? () => fn(req, res) : db.transaction(() => fn(req, res));
      const result = run();
      if (result !== undefined && !res.headersSent) res.json(result);
    } catch (e) {
      if (!res.headersSent) res.status(e.status || 500).json({ error: e.message || '服务器内部错误' });
    }
  };
}

function badRequest(message, status = 400) {
  const err = new Error(message);
  err.status = status;
  return err;
}

const ORG_DEV_MODULE_KEYS = [
  'overview', 'admin', 'project', 'team', 'headcount', 'positions',
  'job_system', 'templates', 'matrix', 'insights', 'collaboration', 'workspace',
];

const modulePermissions = ORG_DEV_MODULE_KEYS.map(key => `org_dev.${key}`);
const canWriteAny = requireAnyPermission('system', 'org_dev', ...modulePermissions);
const canReadAny = requireAnyPermission('system', 'org_dev', ...modulePermissions);

function canWrite(moduleKey) {
  return requireAnyPermission('system', 'org_dev', `org_dev.${moduleKey}`);
}

function canWriteAnyOf(...moduleKeys) {
  const keys = moduleKeys.flat().filter(Boolean);
  return requireAnyPermission('system', 'org_dev', ...keys.map(key => `org_dev.${key}`));
}

function canWriteModules(...moduleKeys) {
  const keys = moduleKeys.flat().filter(Boolean);
  return (req, res, next) => {
    const allowed = keys.every(key => hasAnyPermission(req.authz, ['system', 'org_dev', `org_dev.${key}`]));
    if (!allowed) return res.status(403).json({ error: '无权访问此模块', code: 10020000004 });
    next();
  };
}

function canRead(moduleKey) {
  return requireAnyPermission('system', 'org_dev', `org_dev.${moduleKey}`);
}

function logChange(db, { orgId, entityType, entityId, entityName, action, before, after, operatorId, comment, effectiveDate }) {
  const effective = effectiveDate || today();
  db.prepare(`INSERT INTO org_change_logs (id, org_id, entity_type, entity_id, entity_name, action, before_json, after_json, effective_date, operator_id, comment, shard_key)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
    uuidv4(), orgId, entityType, entityId, entityName || null, action,
    before ? JSON.stringify(before) : null, after ? JSON.stringify(after) : null,
    effective, operatorId || null, comment || null, buildShardKey(orgId, effective)
  );
}

function getUnit(db, id, orgId) {
  const unit = db.prepare(`SELECT u.*, l.full_name as leader_name, p.name as parent_name, d.name as department_name, o.name as legal_entity_name
    FROM org_units u
    LEFT JOIN users l ON l.id = u.leader_id
    LEFT JOIN org_units p ON p.id = u.parent_id
    LEFT JOIN departments d ON d.id = u.department_id
    LEFT JOIN organizations o ON o.id = u.legal_entity_id
    WHERE u.id = ? AND u.org_id = ?`).get(id, orgId);
  if (!unit) throw badRequest('组织单元不存在', 404);
  return unit;
}

function getPosition(db, id, orgId) {
  const pos = db.prepare(`SELECT p.*, u.name as org_unit_name, j.name as job_position_name, j.level as job_level,
      r.name as reports_to_name
    FROM positions p
    LEFT JOIN org_units u ON u.id = p.org_unit_id
    LEFT JOIN job_positions j ON j.id = p.job_position_id
    LEFT JOIN positions r ON r.id = p.reports_to_position_id
    WHERE p.id = ? AND p.org_id = ?`).get(id, orgId);
  if (!pos) throw badRequest('岗位不存在', 404);
  return pos;
}

function getJobPosition(db, id, orgId) {
  const jp = db.prepare(`SELECT j.*, s.name as job_system_name FROM job_positions j LEFT JOIN job_systems s ON s.id = j.job_system_id WHERE j.id = ? AND j.org_id = ?`).get(id, orgId);
  if (!jp) throw badRequest('职位不存在', 404);
  return jp;
}

function getPlan(db, id, orgId) {
  const plan = db.prepare(`SELECT p.*, u.name as org_unit_name FROM headcount_plans p LEFT JOIN org_units u ON u.id = p.org_unit_id WHERE p.id = ? AND p.org_id = ?`).get(id, orgId);
  if (!plan) throw badRequest('编制计划不存在', 404);
  return plan;
}

function getTemplate(db, id, orgId) {
  const tpl = db.prepare('SELECT * FROM org_templates WHERE id = ? AND org_id = ?').get(id, orgId);
  if (!tpl) throw badRequest('样板间模板不存在', 404);
  return { ...tpl, payload: parseJson(tpl.payload_json, {}) };
}

function buildUnitTree(rows) {
  const map = new Map(rows.map(r => [r.id, { ...r, children: [] }]));
  const roots = [];
  for (const node of map.values()) {
    if (node.parent_id && map.has(node.parent_id)) map.get(node.parent_id).children.push(node);
    else roots.push(node);
  }
  const sortRec = (list) => {
    list.sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0) || String(a.code).localeCompare(String(b.code)));
    for (const item of list) sortRec(item.children);
  };
  sortRec(roots);
  return roots;
}

function headcountUsage(db, orgId, year = currentYear()) {
  const units = db.prepare(`SELECT u.*, l.full_name as leader_name, p.name as parent_name
    FROM org_units u LEFT JOIN users l ON l.id = u.leader_id LEFT JOIN org_units p ON p.id = u.parent_id
    WHERE u.org_id = ? ORDER BY u.level, COALESCE(u.sort_order, 0), u.code`).all(orgId);
  const plans = db.prepare('SELECT * FROM headcount_plans WHERE org_id = ? AND year = ?').all(orgId, year);
  const planByUnit = Object.fromEntries(plans.map(p => [p.org_unit_id, p]));
  const usageRows = db.prepare(`SELECT org_unit_id, COUNT(*) as used
    FROM employee_org_assignments
    WHERE org_id = ? AND status = 'active' AND counts_headcount = 1
    GROUP BY org_unit_id`).all(orgId);
  const usedByUnit = Object.fromEntries(usageRows.map(r => [r.org_unit_id, r.used]));
  const rules = db.prepare('SELECT * FROM headcount_rules WHERE org_id = ? AND enabled = 1').all(orgId);
  const rows = units.map(u => {
    const plan = planByUnit[u.id];
    const approved = plan?.approved_headcount || 0;
    const planned = plan?.planned_headcount || 0;
    const used = usedByUnit[u.id] || 0;
    const available = approved - used;
    const usageRate = approved > 0 ? Math.round((used / approved) * 10000) / 100 : 0;
    const unitRules = rules.filter(r => r.org_unit_id === u.id).map(r => ({ id: r.id, name: r.name, rule_type: r.rule_type, max_occupancy: r.max_occupancy, condition: parseJson(r.condition_json, {}) }));
    return {
      org_unit_id: u.id,
      org_unit_name: u.name,
      code: u.code,
      unit_type: u.unit_type,
      parent_id: u.parent_id,
      status: u.status,
      planned_headcount: planned,
      approved_headcount: approved,
      used_headcount: used,
      available_headcount: available,
      usage_rate: usageRate,
      over_limit: approved > 0 && used > approved,
      plan_status: plan?.status || 'none',
      plan_id: plan?.id || null,
      rules: unitRules,
    };
  });
  const totalPlanned = rows.reduce((s, r) => s + r.planned_headcount, 0);
  const totalApproved = rows.reduce((s, r) => s + r.approved_headcount, 0);
  const totalUsed = rows.reduce((s, r) => s + r.used_headcount, 0);
  return {
    year,
    rows,
    totals: {
      planned_headcount: totalPlanned,
      approved_headcount: totalApproved,
      used_headcount: totalUsed,
      available_headcount: totalApproved - totalUsed,
      usage_rate: totalApproved > 0 ? Math.round((totalUsed / totalApproved) * 10000) / 100 : 0,
      over_limit_units: rows.filter(r => r.over_limit).length,
    },
  };
}

module.exports = {
  getDb, currentOrgId, uuidv4, today, currentYear, fmtDate, parseJson, wrap, badRequest, canWrite, canWriteAny, canWriteAnyOf, canWriteModules, canRead, canReadAny,
  logChange, getUnit, getPosition, getJobPosition, getPlan, getTemplate, buildUnitTree, headcountUsage,
};
