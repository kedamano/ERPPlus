const express = require('express');
const {
  getDb, currentOrgId, uuidv4, currentYear, parseJson, wrap, badRequest, canWrite, canRead,
  logChange, getPlan, headcountUsage,
} = require('./common');
const { auditLog } = require('../../middleware/audit');

const router = express.Router();

router.get('/headcount/plans', canRead('headcount'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const year = Number(req.query.year) || currentYear();
  const usage = headcountUsage(db, orgId, year);
  const usageMap = Object.fromEntries(usage.rows.map(r => [r.org_unit_id, r]));
  const plans = db.prepare(`SELECT p.*, u.name as org_unit_name, u.code as org_unit_code, u.unit_type, u.status as unit_status
    FROM headcount_plans p LEFT JOIN org_units u ON u.id = p.org_unit_id
    WHERE p.org_id = ? AND p.year = ? ORDER BY u.level, u.code`).all(orgId, year);
  const data = plans.map(p => {
    const u = usageMap[p.org_unit_id] || {};
    return {
      ...p,
      used_headcount: u.used_headcount || 0,
      available_headcount: (p.approved_headcount || 0) - (u.used_headcount || 0),
      usage_rate: u.usage_rate || 0,
      over_limit: !!u.over_limit,
    };
  });
  return { year, data, total: data.length, totals: usage.totals };
}));

router.post('/headcount/plans', canWrite('headcount'), auditLog('org_dev', 'save_headcount_plan'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const d = req.body || {};
  if (!d.org_unit_id) throw badRequest('请选择组织单元');
  const unit = db.prepare('SELECT * FROM org_units WHERE id = ? AND org_id = ?').get(d.org_unit_id, orgId);
  if (!unit) throw badRequest('组织单元不存在', 404);
  const year = Number(d.year) || currentYear();
  const planned = Number(d.planned_headcount);
  const approved = d.approved_headcount !== undefined ? Number(d.approved_headcount) : planned;
  if (!Number.isFinite(planned) || planned < 0) throw badRequest('计划编制人数无效');
  if (!Number.isFinite(approved) || approved < 0) throw badRequest('批准编制人数无效');
  const existing = db.prepare('SELECT * FROM headcount_plans WHERE org_id = ? AND org_unit_id = ? AND year = ?').get(orgId, unit.id, year);
  if (existing) {
    db.prepare("UPDATE headcount_plans SET planned_headcount = ?, approved_headcount = ?, status = ?, notes = ?, updated_at = datetime('now') WHERE id = ?")
      .run(planned, approved, d.status || existing.status, d.notes ?? existing.notes, existing.id);
    logChange(db, { orgId, entityType: 'headcount_plan', entityId: existing.id, entityName: `${year} 年度编制计划`, action: 'update', before: { planned_headcount: existing.planned_headcount, approved_headcount: existing.approved_headcount, status: existing.status, notes: existing.notes }, after: { planned_headcount: planned, approved_headcount: approved, status: d.status || existing.status, notes: d.notes ?? existing.notes }, operatorId: req.user.id, comment: d.comment || '编制变更' });
    return { id: existing.id, message: '编制计划已更新' };
  }
  const id = uuidv4();
  db.prepare('INSERT INTO headcount_plans (id, org_id, org_unit_id, year, planned_headcount, approved_headcount, status, notes, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(id, orgId, unit.id, year, planned, approved, d.status || 'draft', d.notes || null, req.user.id);
  logChange(db, { orgId, entityType: 'headcount_plan', entityId: id, entityName: `${year} 年度编制计划`, action: 'create', after: { org_unit_id: unit.id, planned_headcount: planned, approved_headcount: approved, status: d.status || 'draft' }, operatorId: req.user.id, comment: d.comment || '新增编制计划' });
  return { id, message: '编制计划创建成功' };
}));

router.put('/headcount/plans/:id', canWrite('headcount'), auditLog('org_dev', 'update_headcount_plan', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = getPlan(db, req.params.id, orgId);
  const d = req.body || {};
  const planned = d.planned_headcount !== undefined ? Number(d.planned_headcount) : existing.planned_headcount;
  const approved = d.approved_headcount !== undefined ? Number(d.approved_headcount) : existing.approved_headcount;
  if (!Number.isFinite(planned) || planned < 0) throw badRequest('计划编制人数无效');
  if (!Number.isFinite(approved) || approved < 0) throw badRequest('批准编制人数无效');
  db.prepare("UPDATE headcount_plans SET planned_headcount = ?, approved_headcount = ?, status = ?, notes = ?, updated_at = datetime('now') WHERE id = ?")
    .run(planned, approved, d.status ?? existing.status, d.notes !== undefined ? d.notes : existing.notes, existing.id);
  logChange(db, { orgId, entityType: 'headcount_plan', entityId: existing.id, entityName: `${existing.year} 年度编制计划`, action: 'update', before: { planned_headcount: existing.planned_headcount, approved_headcount: existing.approved_headcount, status: existing.status, notes: existing.notes }, after: { planned_headcount: planned, approved_headcount: approved, status: d.status ?? existing.status, notes: d.notes ?? existing.notes }, operatorId: req.user.id, comment: d.comment || '编制变更' });
  return { message: '编制计划更新成功' };
}));

router.post('/headcount/plans/:id/approve', canWrite('headcount'), auditLog('org_dev', 'approve_headcount_plan', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = getPlan(db, req.params.id, orgId);
  if (existing.status === 'approved') throw badRequest('编制计划已审批');
  db.prepare("UPDATE headcount_plans SET status = 'approved', updated_at = datetime('now') WHERE id = ?").run(existing.id);
  logChange(db, { orgId, entityType: 'headcount_plan', entityId: existing.id, entityName: `${existing.year} 年度编制计划`, action: 'approve', before: { status: existing.status }, after: { status: 'approved' }, operatorId: req.user.id, comment: req.body?.comment || '编制计划审批通过' });
  return { message: '编制计划已审批', status: 'approved' };
}));

router.get('/headcount/plans/:id/history', canRead('headcount'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = getPlan(db, req.params.id, orgId);
  const rows = db.prepare(`SELECT h.*, u.full_name as operator_name FROM org_change_logs h LEFT JOIN users u ON u.id = h.operator_id
    WHERE h.org_id = ? AND h.entity_type = 'headcount_plan' AND h.entity_id = ? ORDER BY h.created_at DESC`).all(orgId, existing.id);
  return { data: rows.map(r => ({ ...r, before: parseJson(r.before_json, null), after: parseJson(r.after_json, null) })), total: rows.length };
}));

router.get('/headcount/usage', canRead('headcount'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const year = Number(req.query.year) || currentYear();
  return headcountUsage(db, orgId, year);
}));

router.get('/headcount/rules', canRead('headcount'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const { rule_type = '', enabled = '' } = req.query;
  const extra = [];
  const params = [orgId];
  if (rule_type) { extra.push('r.rule_type = ?'); params.push(rule_type); }
  if (enabled !== '') { extra.push('r.enabled = ?'); params.push(enabled === '1' || enabled === 'true' ? 1 : 0); }
  const rows = db.prepare(`SELECT r.*, u.name as org_unit_name, p.name as position_name
    FROM headcount_rules r LEFT JOIN org_units u ON u.id = r.org_unit_id LEFT JOIN positions p ON p.id = r.position_id
    WHERE r.org_id = ?${extra.length ? ' AND ' + extra.join(' AND ') : ''} ORDER BY r.rule_type, r.created_at`).all(...params);
  return { data: rows.map(r => ({ ...r, condition: parseJson(r.condition_json, {}) })), total: rows.length };
}));

router.post('/headcount/rules', canWrite('headcount'), auditLog('org_dev', 'create_headcount_rule'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const d = req.body || {};
  if (!d.name) throw badRequest('规则名称不能为空');
  if (d.org_unit_id && !db.prepare('SELECT 1 FROM org_units WHERE id = ? AND org_id = ?').get(d.org_unit_id, orgId)) throw badRequest('组织单元不存在');
  if (d.position_id && !db.prepare('SELECT 1 FROM positions WHERE id = ? AND org_id = ?').get(d.position_id, orgId)) throw badRequest('岗位不存在');
  const id = uuidv4();
  db.prepare('INSERT INTO headcount_rules (id, org_id, name, rule_type, org_unit_id, position_id, condition_json, max_occupancy, enabled, description) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(id, orgId, d.name, d.rule_type || 'control_strategy', d.org_unit_id || null, d.position_id || null, JSON.stringify(d.condition || {}), Number(d.max_occupancy) || 0, d.enabled === 0 ? 0 : 1, d.description || null);
  return { id, message: '编制规则创建成功' };
}));

router.put('/headcount/rules/:id', canWrite('headcount'), auditLog('org_dev', 'update_headcount_rule', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = db.prepare('SELECT * FROM headcount_rules WHERE id = ? AND org_id = ?').get(req.params.id, orgId);
  if (!existing) throw badRequest('编制规则不存在', 404);
  const d = req.body || {};
  db.prepare("UPDATE headcount_rules SET name = ?, rule_type = ?, org_unit_id = ?, position_id = ?, condition_json = ?, max_occupancy = ?, enabled = ?, description = ?, updated_at = datetime('now') WHERE id = ?")
    .run(d.name ?? existing.name, d.rule_type ?? existing.rule_type, d.org_unit_id !== undefined ? (d.org_unit_id || null) : existing.org_unit_id, d.position_id !== undefined ? (d.position_id || null) : existing.position_id, JSON.stringify(d.condition ?? parseJson(existing.condition_json, {})), d.max_occupancy !== undefined ? Number(d.max_occupancy) || 0 : existing.max_occupancy, d.enabled === undefined ? existing.enabled : (d.enabled ? 1 : 0), d.description !== undefined ? d.description : existing.description, existing.id);
  return { message: '编制规则更新成功' };
}));

router.delete('/headcount/rules/:id', canWrite('headcount'), auditLog('org_dev', 'delete_headcount_rule', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = db.prepare('SELECT id FROM headcount_rules WHERE id = ? AND org_id = ?').get(req.params.id, orgId);
  if (!existing) throw badRequest('编制规则不存在', 404);
  db.prepare('DELETE FROM headcount_rules WHERE id = ?').run(existing.id);
  return { message: '编制规则已删除' };
}));

router.get('/headcount/overview', canRead('headcount'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const year = Number(req.query.year) || currentYear();
  const usage = headcountUsage(db, orgId, year);
  const rules = db.prepare(`SELECT r.*, u.name as org_unit_name FROM headcount_rules r LEFT JOIN org_units u ON u.id = r.org_unit_id WHERE r.org_id = ? ORDER BY r.rule_type`).all(orgId)
    .map(r => ({ ...r, condition: parseJson(r.condition_json, {}) }));
  const plans = db.prepare('SELECT COUNT(*) as cnt, COALESCE(SUM(planned_headcount), 0) as planned, COALESCE(SUM(approved_headcount), 0) as approved FROM headcount_plans WHERE org_id = ? AND year = ?').get(orgId, year);
  return {
    year,
    totals: usage.totals,
    plans_count: plans.cnt,
    rules,
    rules_count: rules.length,
    over_limit_units: usage.rows.filter(r => r.over_limit),
    top_usage: [...usage.rows].filter(r => r.approved_headcount > 0).sort((a, b) => b.usage_rate - a.usage_rate).slice(0, 8),
    rows: usage.rows,
  };
}));

module.exports = router;
