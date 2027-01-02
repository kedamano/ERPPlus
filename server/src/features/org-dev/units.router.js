const express = require('express');
const {
  getDb, currentOrgId, uuidv4, today, currentYear, parseJson, wrap, badRequest, canWrite, canWriteAny, canWriteAnyOf, canWriteModules, canRead, canReadAny,
  logChange, getUnit, buildUnitTree, headcountUsage,
} = require('./common');
const { auditLog } = require('../../middleware/audit');

const router = express.Router();

const UNIT_TYPES = ['group', 'company', 'branch', 'department', 'project', 'team'];
const ADMIN_TYPES = ['group', 'company', 'branch', 'department'];

function normalizeTypes(raw) {
  if (!raw) return null;
  const parts = String(raw).split(',').map(s => s.trim()).filter(Boolean);
  const out = new Set();
  for (const p of parts) {
    if (p === 'admin') ADMIN_TYPES.forEach(t => out.add(t));
    else if (UNIT_TYPES.includes(p)) out.add(p);
  }
  return out.size ? [...out] : null;
}

function unitModuleKey(unitType) {
  if (unitType === 'project') return 'project';
  if (unitType === 'team') return 'team';
  return 'admin';
}

function canWriteUnit(req, res, next) {
  const db = getDb();
  const orgId = currentOrgId(req);
  const keys = new Set();
  if (req.params.id) {
    const unit = db.prepare('SELECT unit_type FROM org_units WHERE id = ? AND org_id = ?').get(req.params.id, orgId);
    if (unit) keys.add(unitModuleKey(unit.unit_type));
  }
  if (req.body?.unit_type) keys.add(unitModuleKey(req.body.unit_type));
  if (keys.size === 0) {
    if (!req.params.id) keys.add('admin');
    else return canWriteAny(req, res, next);
  }
  return canWriteModules(...keys)(req, res, next);
}

function canWriteRestore(req, res, next) {
  const db = getDb();
  const orgId = currentOrgId(req);
  const log = db.prepare('SELECT * FROM org_change_logs WHERE id = ? AND org_id = ?').get(req.params.logId, orgId);
  if (!log) return canWriteAny(req, res, next);
  if (log.entity_type === 'position') return canWrite('positions')(req, res, next);
  if (log.entity_type === 'job_position') return canWrite('job_system')(req, res, next);
  if (log.entity_type === 'headcount_plan') return canWrite('headcount')(req, res, next);
  if (log.entity_type === 'org_unit') {
    const unit = db.prepare('SELECT unit_type FROM org_units WHERE id = ? AND org_id = ?').get(log.entity_id, orgId);
    const before = parseJson(log.before_json, null);
    const after = parseJson(log.after_json, null);
    const unitType = unit?.unit_type || before?.unit_type || after?.unit_type;
    return canWriteAnyOf('overview', unitModuleKey(unitType))(req, res, next);
  }
  return canWriteAny(req, res, next);
}

function refreshUnitPaths(db, id) {
  const unit = db.prepare('SELECT * FROM org_units WHERE id = ?').get(id);
  if (!unit) return;
  const parent = unit.parent_id ? db.prepare('SELECT level, path FROM org_units WHERE id = ?').get(unit.parent_id) : null;
  const level = parent ? (parent.level || 1) + 1 : 1;
  const path = parent ? `${parent.path || '/' + unit.parent_id}/${unit.code}` : `/${unit.code}`;
  db.prepare('UPDATE org_units SET level = ?, path = ? WHERE id = ?').run(level, path, id);
  const children = db.prepare('SELECT id FROM org_units WHERE parent_id = ?').all(id);
  for (const child of children) refreshUnitPaths(db, child.id);
}

function isDescendant(db, ancestorId, candidateId) {
  let current = candidateId;
  const seen = new Set();
  while (current && !seen.has(current)) {
    if (current === ancestorId) return true;
    seen.add(current);
    current = db.prepare('SELECT parent_id FROM org_units WHERE id = ?').get(current)?.parent_id || null;
  }
  return false;
}

function enrichUnits(db, orgId, rows) {
  const year = currentYear();
  const plans = db.prepare('SELECT org_unit_id, approved_headcount, planned_headcount FROM headcount_plans WHERE org_id = ? AND year = ?').all(orgId, year);
  const planMap = Object.fromEntries(plans.map(p => [p.org_unit_id, p]));
  const usage = db.prepare(`SELECT org_unit_id, COUNT(*) as used FROM employee_org_assignments
    WHERE org_id = ? AND status = 'active' AND counts_headcount = 1 GROUP BY org_unit_id`).all(orgId);
  const usedMap = Object.fromEntries(usage.map(u => [u.org_unit_id, u.used]));
  const posCounts = db.prepare(`SELECT org_unit_id, COUNT(*) as cnt FROM positions WHERE org_id = ? AND status = 'active' GROUP BY org_unit_id`).all(orgId);
  const posMap = Object.fromEntries(posCounts.map(p => [p.org_unit_id, p.cnt]));
  const childCounts = db.prepare('SELECT parent_id, COUNT(*) as cnt FROM org_units WHERE org_id = ? GROUP BY parent_id').all(orgId);
  const childMap = Object.fromEntries(childCounts.map(c => [c.parent_id, c.cnt]));
  return rows.map(u => ({
    ...u,
    headcount_used: usedMap[u.id] || 0,
    headcount_approved: planMap[u.id]?.approved_headcount || 0,
    headcount_planned: planMap[u.id]?.planned_headcount || 0,
    positions_count: posMap[u.id] || 0,
    children_count: childMap[u.id] || 0,
  }));
}

function unitQuery(db, req) {
  const { unit_type = '', status = '', parent_id = '', keyword = '', legal_entity_id = '' } = req.query;
  const extra = [];
  const params = [];
  const types = normalizeTypes(unit_type);
  if (types) { extra.push(`u.unit_type IN (${types.map(() => '?').join(',')})`); params.push(...types); }
  if (status) { extra.push('u.status = ?'); params.push(status); }
  if (parent_id === 'root') extra.push('u.parent_id IS NULL');
  else if (parent_id) { extra.push('u.parent_id = ?'); params.push(parent_id); }
  if (legal_entity_id) { extra.push('u.legal_entity_id = ?'); params.push(legal_entity_id); }
  if (keyword) { extra.push('(u.code LIKE ? OR u.name LIKE ? OR u.cost_center LIKE ?)'); params.push(`%${keyword}%`, `%${keyword}%`, `%${keyword}%`); }
  const where = `WHERE u.org_id = ?${extra.length ? ' AND ' + extra.join(' AND ') : ''}`;
  const rows = db.prepare(`SELECT u.*, l.full_name as leader_name, p.name as parent_name, d.name as department_name, o.name as legal_entity_name
    FROM org_units u
    LEFT JOIN users l ON l.id = u.leader_id
    LEFT JOIN org_units p ON p.id = u.parent_id
    LEFT JOIN departments d ON d.id = u.department_id
    LEFT JOIN organizations o ON o.id = u.legal_entity_id
    ${where} ORDER BY u.level, COALESCE(u.sort_order, 0), u.code`).all(currentOrgId(req), ...params);
  return enrichUnits(db, currentOrgId(req), rows);
}

router.get('/units', canReadAny, wrap((req) => {
  const db = getDb();
  const rows = unitQuery(db, req);
  if (req.query.tree === '1' || req.query.tree === 'true') {
    return { data: buildUnitTree(rows), total: rows.length };
  }
  return { data: rows, total: rows.length };
}));

router.get('/units/tree', canReadAny, wrap((req) => {
  const db = getDb();
  const rows = unitQuery(db, req);
  return { data: buildUnitTree(rows), total: rows.length };
}));

router.get('/units/:id', canReadAny, wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const unit = getUnit(db, req.params.id, orgId);
  const children = db.prepare(`SELECT u.*, l.full_name as leader_name FROM org_units u LEFT JOIN users l ON l.id = u.leader_id WHERE u.parent_id = ? ORDER BY COALESCE(u.sort_order, 0), u.code`).all(unit.id);
  const positions = db.prepare(`SELECT p.*, j.name as job_position_name, j.level as job_level FROM positions p LEFT JOIN job_positions j ON j.id = p.job_position_id WHERE p.org_unit_id = ? AND p.org_id = ? ORDER BY p.code`).all(unit.id, orgId);
  const assignments = db.prepare(`SELECT a.*, us.full_name as user_name, us.username, p.name as position_name
    FROM employee_org_assignments a LEFT JOIN users us ON us.id = a.user_id LEFT JOIN positions p ON p.id = a.position_id
    WHERE a.org_unit_id = ? AND a.org_id = ? ORDER BY a.is_primary DESC, a.created_at`).all(unit.id, orgId);
  const usage = headcountUsage(db, orgId).rows.find(r => r.org_unit_id === unit.id) || null;
  const history = db.prepare(`SELECT h.*, us.full_name as operator_name FROM org_change_logs h LEFT JOIN users us ON us.id = h.operator_id
    WHERE h.org_id = ? AND h.entity_type = 'org_unit' AND h.entity_id = ? ORDER BY h.created_at DESC`).all(orgId, unit.id);
  return { ...unit, children, positions, assignments, headcount: usage, history };
}));

router.post('/units', canWriteUnit, auditLog('org_dev', 'create_org_unit'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const d = req.body || {};
  const code = String(d.code || '').trim().toUpperCase();
  const name = String(d.name || '').trim();
  if (!code || !name) throw badRequest('组织编码与名称不能为空');
  const unitType = d.unit_type === 'admin' ? 'department' : (d.unit_type || 'department');
  if (!UNIT_TYPES.includes(unitType)) throw badRequest('不支持的组织类型');
  if (db.prepare('SELECT 1 FROM org_units WHERE org_id = ? AND code = ?').get(orgId, code)) throw badRequest('组织编码已存在');
  let parent = null;
  if (d.parent_id) {
    parent = db.prepare('SELECT * FROM org_units WHERE id = ? AND org_id = ?').get(d.parent_id, orgId);
    if (!parent) throw badRequest('上级组织不存在');
  }
  if (d.legal_entity_id && !db.prepare('SELECT 1 FROM organizations WHERE id = ?').get(d.legal_entity_id)) throw badRequest('法人主体不存在');
  if (d.department_id && !db.prepare('SELECT 1 FROM departments WHERE id = ?').get(d.department_id)) throw badRequest('关联部门不存在');
  const id = uuidv4();
  const level = parent ? (parent.level || 1) + 1 : 1;
  const path = parent ? `${parent.path || '/' + parent.id}/${code}` : `/${code}`;
  db.prepare(`INSERT INTO org_units (id, org_id, parent_id, code, name, unit_type, legal_entity_id, department_id, leader_id, cost_center, status, effective_from, effective_to, sort_order, level, path, description, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
    id, orgId, parent?.id || null, code, name, unitType, d.legal_entity_id || orgId, d.department_id || null,
    d.leader_id || null, d.cost_center || null, d.status || 'active', d.effective_from || today(), d.effective_to || null,
    Number(d.sort_order) || 0, level, path, d.description || null, req.user.id
  );
  logChange(db, { orgId, entityType: 'org_unit', entityId: id, entityName: name, action: 'create', after: { code, name, unit_type: unitType, parent_id: parent?.id || null, status: d.status || 'active' }, operatorId: req.user.id, comment: d.comment || '新增组织' });
  return { id, code, name, level, path, message: '组织创建成功' };
}));

router.put('/units/:id', canWriteUnit, auditLog('org_dev', 'update_org_unit', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = getUnit(db, req.params.id, orgId);
  const d = req.body || {};
  const nextParentId = d.parent_id !== undefined ? (d.parent_id || null) : existing.parent_id;
  if (nextParentId) {
    if (nextParentId === existing.id) throw badRequest('上级组织不能是自身');
    const parent = db.prepare('SELECT * FROM org_units WHERE id = ? AND org_id = ?').get(nextParentId, orgId);
    if (!parent) throw badRequest('上级组织不存在');
    if (isDescendant(db, existing.id, nextParentId)) throw badRequest('不能将组织移动到其下级组织下');
  }
  const nextName = d.name !== undefined ? String(d.name).trim() : existing.name;
  if (!nextName) throw badRequest('组织名称不能为空');
  const nextType = d.unit_type !== undefined ? (d.unit_type === 'admin' ? 'department' : d.unit_type) : existing.unit_type;
  if (!UNIT_TYPES.includes(nextType)) throw badRequest('不支持的组织类型');
  const before = { code: existing.code, name: existing.name, unit_type: existing.unit_type, parent_id: existing.parent_id, leader_id: existing.leader_id, cost_center: existing.cost_center, status: existing.status, description: existing.description };
  db.prepare(`UPDATE org_units SET parent_id = ?, name = ?, unit_type = ?, legal_entity_id = ?, department_id = ?, leader_id = ?, cost_center = ?, status = ?, effective_from = ?, effective_to = ?, sort_order = ?, description = ?, updated_at = datetime('now')
    WHERE id = ?`).run(
    nextParentId, nextName, nextType,
    d.legal_entity_id !== undefined ? (d.legal_entity_id || null) : existing.legal_entity_id,
    d.department_id !== undefined ? (d.department_id || null) : existing.department_id,
    d.leader_id !== undefined ? (d.leader_id || null) : existing.leader_id,
    d.cost_center !== undefined ? d.cost_center : existing.cost_center,
    d.status !== undefined ? d.status : existing.status,
    d.effective_from !== undefined ? d.effective_from : existing.effective_from,
    d.effective_to !== undefined ? d.effective_to : existing.effective_to,
    d.sort_order !== undefined ? Number(d.sort_order) || 0 : existing.sort_order,
    d.description !== undefined ? d.description : existing.description,
    existing.id
  );
  refreshUnitPaths(db, existing.id);
  const updated = getUnit(db, existing.id, orgId);
  logChange(db, { orgId, entityType: 'org_unit', entityId: existing.id, entityName: updated.name, action: 'update', before, after: { code: updated.code, name: updated.name, unit_type: updated.unit_type, parent_id: updated.parent_id, leader_id: updated.leader_id, cost_center: updated.cost_center, status: updated.status, description: updated.description }, operatorId: req.user.id, comment: d.comment || '组织信息变更' });
  return { message: '组织更新成功', unit: updated };
}));

router.post('/units/:id/deactivate', canWriteUnit, auditLog('org_dev', 'deactivate_org_unit', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const unit = getUnit(db, req.params.id, orgId);
  if (unit.status === 'inactive') throw badRequest('组织已停用');
  const activeChildren = db.prepare("SELECT COUNT(*) as cnt FROM org_units WHERE parent_id = ? AND status = 'active'").get(unit.id).cnt;
  if (activeChildren > 0) throw badRequest('存在启用中的下级组织，请先停用下级组织');
  db.prepare("UPDATE org_units SET status = 'inactive', effective_to = ?, updated_at = datetime('now') WHERE id = ?").run(req.body?.effective_to || today(), unit.id);
  logChange(db, { orgId, entityType: 'org_unit', entityId: unit.id, entityName: unit.name, action: 'deactivate', before: { status: unit.status }, after: { status: 'inactive' }, operatorId: req.user.id, comment: req.body?.comment || '组织停用' });
  return { message: '组织已停用', status: 'inactive' };
}));

router.post('/units/:id/activate', canWriteUnit, auditLog('org_dev', 'activate_org_unit', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const unit = getUnit(db, req.params.id, orgId);
  if (unit.status === 'active') throw badRequest('组织已启用');
  if (unit.parent_id) {
    const parent = db.prepare('SELECT status FROM org_units WHERE id = ?').get(unit.parent_id);
    if (parent && parent.status !== 'active') throw badRequest('上级组织已停用，请先启用上级组织');
  }
  db.prepare("UPDATE org_units SET status = 'active', effective_to = NULL, updated_at = datetime('now') WHERE id = ?").run(unit.id);
  logChange(db, { orgId, entityType: 'org_unit', entityId: unit.id, entityName: unit.name, action: 'activate', before: { status: unit.status }, after: { status: 'active' }, operatorId: req.user.id, comment: req.body?.comment || '组织启用' });
  return { message: '组织已启用', status: 'active' };
}));

router.delete('/units/:id', canWriteUnit, auditLog('org_dev', 'delete_org_unit', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const unit = getUnit(db, req.params.id, orgId);
  if (db.prepare('SELECT 1 FROM org_units WHERE parent_id = ?').get(unit.id)) throw badRequest('存在下级组织，无法删除');
  if (db.prepare('SELECT 1 FROM positions WHERE org_unit_id = ?').get(unit.id)) throw badRequest('存在关联岗位，无法删除');
  if (db.prepare('SELECT 1 FROM employee_org_assignments WHERE org_unit_id = ?').get(unit.id)) throw badRequest('存在人员任职记录，无法删除');
  if (db.prepare('SELECT 1 FROM headcount_plans WHERE org_unit_id = ?').get(unit.id)) throw badRequest('存在编制计划，无法删除');
  db.prepare('DELETE FROM org_units WHERE id = ?').run(unit.id);
  logChange(db, { orgId, entityType: 'org_unit', entityId: unit.id, entityName: unit.name, action: 'delete', before: { code: unit.code, name: unit.name, unit_type: unit.unit_type }, operatorId: req.user.id, comment: req.body?.comment || '删除组织' });
  return { message: '组织已删除' };
}));

router.get('/units/:id/history', canReadAny, wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const unit = getUnit(db, req.params.id, orgId);
  const rows = db.prepare(`SELECT h.*, u.full_name as operator_name FROM org_change_logs h LEFT JOIN users u ON u.id = h.operator_id
    WHERE h.org_id = ? AND h.entity_type = 'org_unit' AND h.entity_id = ? ORDER BY h.created_at DESC`).all(orgId, unit.id);
  return { data: rows.map(r => ({ ...r, before: parseJson(r.before_json, null), after: parseJson(r.after_json, null) })), total: rows.length };
}));

router.get('/units/:id/org-chart', canRead('overview'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const root = getUnit(db, req.params.id, orgId);
  const all = enrichUnits(db, orgId, db.prepare(`SELECT u.*, l.full_name as leader_name, p.name as parent_name FROM org_units u LEFT JOIN users l ON l.id = u.leader_id LEFT JOIN org_units p ON p.id = u.parent_id WHERE u.org_id = ? ORDER BY u.level, COALESCE(u.sort_order, 0), u.code`).all(orgId));
  const byId = new Map(all.map(u => [u.id, { ...u, children: [] }]));
  for (const node of byId.values()) {
    if (node.parent_id && byId.has(node.parent_id)) byId.get(node.parent_id).children.push(node);
  }
  const rootNode = byId.get(root.id);
  const positions = db.prepare(`SELECT p.*, j.name as job_position_name FROM positions p LEFT JOIN job_positions j ON j.id = p.job_position_id WHERE p.org_id = ? AND p.org_unit_id = ?`).all(orgId, root.id);
  return { ...rootNode, positions };
}));

router.get('/org-chart', canRead('overview'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const rows = unitQuery(db, req);
  const tree = buildUnitTree(rows);
  const positions = db.prepare(`SELECT p.*, j.name as job_position_name FROM positions p LEFT JOIN job_positions j ON j.id = p.job_position_id WHERE p.org_id = ? AND p.status = 'active'`).all(orgId);
  const posByUnit = {};
  for (const p of positions) {
    if (!posByUnit[p.org_unit_id]) posByUnit[p.org_unit_id] = [];
    posByUnit[p.org_unit_id].push(p);
  }
  const attach = (nodes) => nodes.map(n => ({ ...n, positions: posByUnit[n.id] || [], children: attach(n.children || []) }));
  return { data: attach(tree), total: rows.length };
}));

router.get('/history', canRead('overview'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const { entity_type = '', entity_id = '', action = '', limit = '100' } = req.query;
  const extra = [];
  const params = [orgId];
  if (entity_type) { extra.push('h.entity_type = ?'); params.push(entity_type); }
  if (entity_id) { extra.push('h.entity_id = ?'); params.push(entity_id); }
  if (action) { extra.push('h.action = ?'); params.push(action); }
  const lim = Math.min(500, Math.max(1, Number(limit) || 100));
  const rows = db.prepare(`SELECT h.*, u.full_name as operator_name FROM org_change_logs h LEFT JOIN users u ON u.id = h.operator_id
    WHERE h.org_id = ?${extra.length ? ' AND ' + extra.join(' AND ') : ''} ORDER BY h.created_at DESC LIMIT ?`).all(...params, lim);
  return { data: rows.map(r => ({ ...r, before: parseJson(r.before_json, null), after: parseJson(r.after_json, null) })), total: rows.length };
}));

router.post('/history/:logId/restore', canWriteRestore, auditLog('org_dev', 'restore_org_history'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const log = db.prepare('SELECT * FROM org_change_logs WHERE id = ? AND org_id = ?').get(req.params.logId, orgId);
  if (!log) throw badRequest('历史记录不存在', 404);
  const before = parseJson(log.before_json, null);
  if (!before) throw badRequest('该历史记录没有可回溯的快照');
  const entityType = log.entity_type;
  if (entityType === 'org_unit') {
    const unit = db.prepare('SELECT * FROM org_units WHERE id = ? AND org_id = ?').get(log.entity_id, orgId);
    if (!unit) throw badRequest('组织单元不存在', 404);
    db.prepare(`UPDATE org_units SET name = ?, unit_type = ?, parent_id = ?, leader_id = ?, cost_center = ?, status = ?, description = ?, updated_at = datetime('now') WHERE id = ?`)
      .run(before.name ?? unit.name, before.unit_type ?? unit.unit_type, before.parent_id ?? unit.parent_id, before.leader_id ?? unit.leader_id, before.cost_center ?? unit.cost_center, before.status ?? unit.status, before.description ?? unit.description, unit.id);
    refreshUnitPaths(db, unit.id);
  } else if (entityType === 'position') {
    const pos = db.prepare('SELECT * FROM positions WHERE id = ? AND org_id = ?').get(log.entity_id, orgId);
    if (!pos) throw badRequest('岗位不存在', 404);
    db.prepare(`UPDATE positions SET name = ?, org_unit_id = ?, job_position_id = ?, headcount_limit = ?, status = ?, description = ?, updated_at = datetime('now') WHERE id = ?`)
      .run(before.name ?? pos.name, before.org_unit_id ?? pos.org_unit_id, before.job_position_id ?? pos.job_position_id, before.headcount_limit ?? pos.headcount_limit, before.status ?? pos.status, before.description ?? pos.description, pos.id);
  } else if (entityType === 'job_position') {
    const jp = db.prepare('SELECT * FROM job_positions WHERE id = ? AND org_id = ?').get(log.entity_id, orgId);
    if (!jp) throw badRequest('职位不存在', 404);
    db.prepare(`UPDATE job_positions SET name = ?, level = ?, status = ?, description = ?, updated_at = datetime('now') WHERE id = ?`)
      .run(before.name ?? jp.name, before.level ?? jp.level, before.status ?? jp.status, before.description ?? jp.description, jp.id);
  } else if (entityType === 'headcount_plan') {
    const plan = db.prepare('SELECT * FROM headcount_plans WHERE id = ? AND org_id = ?').get(log.entity_id, orgId);
    if (!plan) throw badRequest('编制计划不存在', 404);
    db.prepare(`UPDATE headcount_plans SET planned_headcount = ?, approved_headcount = ?, status = ?, notes = ?, updated_at = datetime('now') WHERE id = ?`)
      .run(before.planned_headcount ?? plan.planned_headcount, before.approved_headcount ?? plan.approved_headcount, before.status ?? plan.status, before.notes ?? plan.notes, plan.id);
  } else {
    throw badRequest('该类型历史记录暂不支持回溯');
  }
  logChange(db, { orgId, entityType, entityId: log.entity_id, entityName: log.entity_name, action: 'restore', before: parseJson(log.after_json, null), after: before, operatorId: req.user.id, comment: req.body?.comment || `回溯到 ${log.created_at} 的历史版本` });
  return { message: '已回溯到历史版本', entity_type: entityType, entity_id: log.entity_id };
}));

module.exports = router;
