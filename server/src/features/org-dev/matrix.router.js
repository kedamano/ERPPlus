const express = require('express');
const {
  getDb, currentOrgId, uuidv4, today, currentYear, wrap, badRequest, canWrite, canRead,
  logChange, headcountUsage,
} = require('./common');
const { auditLog } = require('../../middleware/audit');

const router = express.Router();

const ASSIGNMENT_TYPES = ['admin', 'project', 'team', 'function'];
const RELATION_TYPES = ['solid', 'dotted', 'functional', 'project'];

function assignmentRow(db, id, orgId) {
  const row = db.prepare(`SELECT a.*, us.full_name as user_name, us.username, e.employee_no,
      u.name as org_unit_name, u.unit_type as org_unit_type, p.name as position_name, r.full_name as reporting_to_name
    FROM employee_org_assignments a
    LEFT JOIN users us ON us.id = a.user_id
    LEFT JOIN employees e ON e.id = a.employee_id
    LEFT JOIN org_units u ON u.id = a.org_unit_id
    LEFT JOIN positions p ON p.id = a.position_id
    LEFT JOIN users r ON r.id = a.reporting_to_user_id
    WHERE a.id = ? AND a.org_id = ?`).get(id, orgId);
  if (!row) throw badRequest('任职记录不存在', 404);
  return row;
}

function relationRow(db, id, orgId) {
  const row = db.prepare(`SELECT r.*, us.full_name as user_name, m.full_name as manager_name, u.name as org_unit_name
    FROM matrix_relations r
    LEFT JOIN users us ON us.id = r.user_id
    LEFT JOIN users m ON m.id = r.manager_user_id
    LEFT JOIN org_units u ON u.id = r.org_unit_id
    WHERE r.id = ? AND r.org_id = ?`).get(id, orgId);
  if (!row) throw badRequest('矩阵汇报关系不存在', 404);
  return row;
}

function clearOtherPrimary(db, orgId, userId, keepId) {
  db.prepare("UPDATE employee_org_assignments SET is_primary = 0, updated_at = datetime('now') WHERE org_id = ? AND user_id = ? AND is_primary = 1 AND id != ?").run(orgId, userId, keepId || '');
}

// ===================== 任职（多组织单元任职） =====================
router.get('/matrix/assignments', canRead('matrix'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const { user_id = '', org_unit_id = '', assignment_type = '', status = '', is_primary = '', keyword = '' } = req.query;
  const extra = [];
  const params = [orgId];
  if (user_id) { extra.push('a.user_id = ?'); params.push(user_id); }
  if (org_unit_id) { extra.push('a.org_unit_id = ?'); params.push(org_unit_id); }
  if (assignment_type) { extra.push('a.assignment_type = ?'); params.push(assignment_type); }
  if (status) { extra.push('a.status = ?'); params.push(status); }
  if (is_primary !== '') { extra.push('a.is_primary = ?'); params.push(is_primary === '1' || is_primary === 'true' ? 1 : 0); }
  if (keyword) { extra.push('(us.full_name LIKE ? OR us.username LIKE ? OR u.name LIKE ? OR p.name LIKE ?)'); params.push(`%${keyword}%`, `%${keyword}%`, `%${keyword}%`, `%${keyword}%`); }
  const rows = db.prepare(`SELECT a.*, us.full_name as user_name, us.username, e.employee_no,
      u.name as org_unit_name, u.unit_type as org_unit_type, p.name as position_name, r.full_name as reporting_to_name
    FROM employee_org_assignments a
    LEFT JOIN users us ON us.id = a.user_id
    LEFT JOIN employees e ON e.id = a.employee_id
    LEFT JOIN org_units u ON u.id = a.org_unit_id
    LEFT JOIN positions p ON p.id = a.position_id
    LEFT JOIN users r ON r.id = a.reporting_to_user_id
    WHERE a.org_id = ?${extra.length ? ' AND ' + extra.join(' AND ') : ''}
    ORDER BY a.is_primary DESC, a.assignment_type, us.full_name`).all(...params);
  return { data: rows, total: rows.length };
}));

router.post('/matrix/assignments', canWrite('matrix'), auditLog('org_dev', 'create_matrix_assignment'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const d = req.body || {};
  if (!d.user_id) throw badRequest('请选择任职人员');
  const user = db.prepare('SELECT id, full_name FROM users WHERE id = ?').get(d.user_id);
  if (!user) throw badRequest('人员不存在', 404);
  if (!d.org_unit_id) throw badRequest('请选择任职组织');
  const unit = db.prepare('SELECT * FROM org_units WHERE id = ? AND org_id = ?').get(d.org_unit_id, orgId);
  if (!unit) throw badRequest('任职组织不存在', 404);
  if (unit.status !== 'active') throw badRequest('不能任职到已停用组织');
  if (d.position_id && !db.prepare('SELECT 1 FROM positions WHERE id = ? AND org_id = ?').get(d.position_id, orgId)) throw badRequest('岗位不存在');
  if (d.reporting_to_user_id && d.reporting_to_user_id === user.id) throw badRequest('汇报人不能是本人');
  if (d.reporting_to_user_id && !db.prepare('SELECT 1 FROM users WHERE id = ?').get(d.reporting_to_user_id)) throw badRequest('汇报人不存在');
  const type = d.assignment_type || 'admin';
  if (!ASSIGNMENT_TYPES.includes(type)) throw badRequest('不支持的任职类型');
  const pct = d.allocation_pct !== undefined ? Number(d.allocation_pct) : 100;
  if (!Number.isFinite(pct) || pct <= 0 || pct > 100) throw badRequest('分配比例应在 0-100 之间');
  const isPrimary = d.is_primary ? 1 : 0;
  const counts = d.counts_headcount !== undefined ? (d.counts_headcount ? 1 : 0) : (type === 'admin' ? 1 : 0);
  const id = uuidv4();
  const employeeId = d.employee_id || db.prepare('SELECT id FROM employees WHERE user_id = ?').get(user.id)?.id || null;
  const tx = db.transaction(() => {
    if (isPrimary) clearOtherPrimary(db, orgId, user.id, id);
    db.prepare(`INSERT INTO employee_org_assignments
      (id, org_id, user_id, employee_id, org_unit_id, position_id, assignment_type, role, reporting_to_user_id, is_primary, allocation_pct, counts_headcount, start_date, end_date, status, matrix_line, notes, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      id, orgId, user.id, employeeId, unit.id, d.position_id || null, type, d.role || 'member', d.reporting_to_user_id || null,
      isPrimary, pct, counts, d.start_date || today(), d.end_date || null, d.status || 'active', d.matrix_line || null, d.notes || null, req.user.id
    );
  });
  tx();
  logChange(db, { orgId, entityType: 'assignment', entityId: id, entityName: `${user.full_name} · ${unit.name}`, action: 'create', after: { user_id: user.id, org_unit_id: unit.id, assignment_type: type, is_primary: isPrimary, allocation_pct: pct, counts_headcount: counts }, operatorId: req.user.id, comment: d.comment || '新增矩阵任职' });
  return { id, message: '任职记录创建成功' };
}));

router.put('/matrix/assignments/:id', canWrite('matrix'), auditLog('org_dev', 'update_matrix_assignment', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = assignmentRow(db, req.params.id, orgId);
  const d = req.body || {};
  if (d.org_unit_id && !db.prepare('SELECT 1 FROM org_units WHERE id = ? AND org_id = ?').get(d.org_unit_id, orgId)) throw badRequest('任职组织不存在');
  if (d.position_id && !db.prepare('SELECT 1 FROM positions WHERE id = ? AND org_id = ?').get(d.position_id, orgId)) throw badRequest('岗位不存在');
  if (d.reporting_to_user_id && d.reporting_to_user_id === existing.user_id) throw badRequest('汇报人不能是本人');
  const type = d.assignment_type ?? existing.assignment_type;
  if (!ASSIGNMENT_TYPES.includes(type)) throw badRequest('不支持的任职类型');
  const pct = d.allocation_pct !== undefined ? Number(d.allocation_pct) : existing.allocation_pct;
  if (!Number.isFinite(pct) || pct <= 0 || pct > 100) throw badRequest('分配比例应在 0-100 之间');
  const isPrimary = d.is_primary !== undefined ? (d.is_primary ? 1 : 0) : existing.is_primary;
  const counts = d.counts_headcount !== undefined ? (d.counts_headcount ? 1 : 0) : existing.counts_headcount;
  const tx = db.transaction(() => {
    if (isPrimary) clearOtherPrimary(db, orgId, existing.user_id, existing.id);
    db.prepare(`UPDATE employee_org_assignments SET org_unit_id = ?, position_id = ?, assignment_type = ?, role = ?, reporting_to_user_id = ?, is_primary = ?, allocation_pct = ?, counts_headcount = ?, start_date = ?, end_date = ?, status = ?, matrix_line = ?, notes = ?, updated_at = datetime('now') WHERE id = ?`)
      .run(d.org_unit_id ?? existing.org_unit_id, d.position_id !== undefined ? (d.position_id || null) : existing.position_id, type, d.role ?? existing.role, d.reporting_to_user_id !== undefined ? (d.reporting_to_user_id || null) : existing.reporting_to_user_id, isPrimary, pct, counts, d.start_date ?? existing.start_date, d.end_date !== undefined ? d.end_date : existing.end_date, d.status ?? existing.status, d.matrix_line !== undefined ? d.matrix_line : existing.matrix_line, d.notes !== undefined ? d.notes : existing.notes, existing.id);
  });
  tx();
  logChange(db, { orgId, entityType: 'assignment', entityId: existing.id, entityName: `${existing.user_name} · ${existing.org_unit_name}`, action: 'update', before: { org_unit_id: existing.org_unit_id, assignment_type: existing.assignment_type, is_primary: existing.is_primary, allocation_pct: existing.allocation_pct, counts_headcount: existing.counts_headcount, status: existing.status }, after: { org_unit_id: d.org_unit_id ?? existing.org_unit_id, assignment_type: type, is_primary: isPrimary, allocation_pct: pct, counts_headcount: counts, status: d.status ?? existing.status }, operatorId: req.user.id, comment: d.comment || '任职变更' });
  return { message: '任职记录更新成功' };
}));

router.post('/matrix/assignments/:id/end', canWrite('matrix'), auditLog('org_dev', 'end_matrix_assignment', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = assignmentRow(db, req.params.id, orgId);
  if (existing.status === 'ended') throw badRequest('任职已结束');
  db.prepare("UPDATE employee_org_assignments SET status = 'ended', end_date = ?, updated_at = datetime('now') WHERE id = ?").run(req.body?.end_date || today(), existing.id);
  logChange(db, { orgId, entityType: 'assignment', entityId: existing.id, entityName: `${existing.user_name} · ${existing.org_unit_name}`, action: 'end', before: { status: existing.status }, after: { status: 'ended' }, operatorId: req.user.id, comment: req.body?.comment || '结束任职' });
  return { message: '任职已结束', status: 'ended' };
}));

router.delete('/matrix/assignments/:id', canWrite('matrix'), auditLog('org_dev', 'delete_matrix_assignment', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = assignmentRow(db, req.params.id, orgId);
  db.prepare('DELETE FROM employee_org_assignments WHERE id = ?').run(existing.id);
  logChange(db, { orgId, entityType: 'assignment', entityId: existing.id, entityName: `${existing.user_name} · ${existing.org_unit_name}`, action: 'delete', before: { user_id: existing.user_id, org_unit_id: existing.org_unit_id, assignment_type: existing.assignment_type }, operatorId: req.user.id, comment: req.body?.comment || '删除任职' });
  return { message: '任职记录已删除' };
}));

// ===================== 矩阵汇报关系 =====================
router.get('/matrix/relations', canRead('matrix'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const { user_id = '', manager_user_id = '', relation_type = '', status = '' } = req.query;
  const extra = [];
  const params = [orgId];
  if (user_id) { extra.push('r.user_id = ?'); params.push(user_id); }
  if (manager_user_id) { extra.push('r.manager_user_id = ?'); params.push(manager_user_id); }
  if (relation_type) { extra.push('r.relation_type = ?'); params.push(relation_type); }
  if (status) { extra.push('r.status = ?'); params.push(status); }
  const rows = db.prepare(`SELECT r.*, us.full_name as user_name, m.full_name as manager_name, u.name as org_unit_name
    FROM matrix_relations r
    LEFT JOIN users us ON us.id = r.user_id
    LEFT JOIN users m ON m.id = r.manager_user_id
    LEFT JOIN org_units u ON u.id = r.org_unit_id
    WHERE r.org_id = ?${extra.length ? ' AND ' + extra.join(' AND ') : ''} ORDER BY r.relation_type, us.full_name`).all(...params);
  return { data: rows, total: rows.length };
}));

router.post('/matrix/relations', canWrite('matrix'), auditLog('org_dev', 'create_matrix_relation'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const d = req.body || {};
  if (!d.user_id || !d.manager_user_id) throw badRequest('请选择员工与汇报对象');
  if (d.user_id === d.manager_user_id) throw badRequest('汇报对象不能是本人');
  if (!db.prepare('SELECT 1 FROM users WHERE id = ?').get(d.user_id)) throw badRequest('员工不存在', 404);
  if (!db.prepare('SELECT 1 FROM users WHERE id = ?').get(d.manager_user_id)) throw badRequest('汇报对象不存在', 404);
  if (d.org_unit_id && !db.prepare('SELECT 1 FROM org_units WHERE id = ? AND org_id = ?').get(d.org_unit_id, orgId)) throw badRequest('组织单元不存在');
  const type = d.relation_type || 'dotted';
  if (!RELATION_TYPES.includes(type)) throw badRequest('不支持的汇报关系类型');
  const id = uuidv4();
  db.prepare('INSERT INTO matrix_relations (id, org_id, user_id, manager_user_id, relation_type, org_unit_id, start_date, end_date, status, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(id, orgId, d.user_id, d.manager_user_id, type, d.org_unit_id || null, d.start_date || today(), d.end_date || null, d.status || 'active', d.notes || null);
  logChange(db, { orgId, entityType: 'matrix_relation', entityId: id, entityName: '矩阵汇报关系', action: 'create', after: { user_id: d.user_id, manager_user_id: d.manager_user_id, relation_type: type, org_unit_id: d.org_unit_id || null }, operatorId: req.user.id, comment: d.comment || '新增矩阵汇报关系' });
  return { id, message: '矩阵汇报关系创建成功' };
}));

router.put('/matrix/relations/:id', canWrite('matrix'), auditLog('org_dev', 'update_matrix_relation', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = relationRow(db, req.params.id, orgId);
  const d = req.body || {};
  if (d.user_id && d.manager_user_id && d.user_id === d.manager_user_id) throw badRequest('汇报对象不能是本人');
  const type = d.relation_type ?? existing.relation_type;
  if (!RELATION_TYPES.includes(type)) throw badRequest('不支持的汇报关系类型');
  db.prepare("UPDATE matrix_relations SET user_id = ?, manager_user_id = ?, relation_type = ?, org_unit_id = ?, start_date = ?, end_date = ?, status = ?, notes = ?, updated_at = datetime('now') WHERE id = ?")
    .run(d.user_id ?? existing.user_id, d.manager_user_id ?? existing.manager_user_id, type, d.org_unit_id !== undefined ? (d.org_unit_id || null) : existing.org_unit_id, d.start_date ?? existing.start_date, d.end_date !== undefined ? d.end_date : existing.end_date, d.status ?? existing.status, d.notes !== undefined ? d.notes : existing.notes, existing.id);
  logChange(db, { orgId, entityType: 'matrix_relation', entityId: existing.id, entityName: '矩阵汇报关系', action: 'update', before: { user_id: existing.user_id, manager_user_id: existing.manager_user_id, relation_type: existing.relation_type, status: existing.status }, after: { user_id: d.user_id ?? existing.user_id, manager_user_id: d.manager_user_id ?? existing.manager_user_id, relation_type: type, status: d.status ?? existing.status }, operatorId: req.user.id, comment: d.comment || '矩阵汇报关系变更' });
  return { message: '矩阵汇报关系更新成功' };
}));

router.post('/matrix/relations/:id/end', canWrite('matrix'), auditLog('org_dev', 'end_matrix_relation', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = relationRow(db, req.params.id, orgId);
  if (existing.status === 'ended') throw badRequest('汇报关系已结束');
  db.prepare("UPDATE matrix_relations SET status = 'ended', end_date = ?, updated_at = datetime('now') WHERE id = ?").run(req.body?.end_date || today(), existing.id);
  logChange(db, { orgId, entityType: 'matrix_relation', entityId: existing.id, entityName: '矩阵汇报关系', action: 'end', before: { status: existing.status }, after: { status: 'ended' }, operatorId: req.user.id, comment: req.body?.comment || '结束矩阵汇报关系' });
  return { message: '矩阵汇报关系已结束', status: 'ended' };
}));

router.delete('/matrix/relations/:id', canWrite('matrix'), auditLog('org_dev', 'delete_matrix_relation', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = relationRow(db, req.params.id, orgId);
  db.prepare('DELETE FROM matrix_relations WHERE id = ?').run(existing.id);
  logChange(db, { orgId, entityType: 'matrix_relation', entityId: existing.id, entityName: '矩阵汇报关系', action: 'delete', before: { user_id: existing.user_id, manager_user_id: existing.manager_user_id, relation_type: existing.relation_type }, operatorId: req.user.id, comment: req.body?.comment || '删除矩阵汇报关系' });
  return { message: '矩阵汇报关系已删除' };
}));

// ===================== 矩阵总览 / 冲突 / 图谱 =====================
router.get('/matrix/overview', canRead('matrix'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const userId = req.query.user_id || '';
  const users = db.prepare(`SELECT DISTINCT us.id, us.full_name, us.username, us.email, us.department_id, d.name as department_name
    FROM users us LEFT JOIN departments d ON d.id = us.department_id
    LEFT JOIN employee_org_assignments a ON a.user_id = us.id AND a.org_id = ? AND a.status = 'active'
    LEFT JOIN matrix_relations r ON r.user_id = us.id AND r.org_id = ? AND r.status = 'active'
    WHERE (? = '' OR us.id = ?) AND (a.id IS NOT NULL OR r.id IS NOT NULL)
    ORDER BY us.full_name`).all(orgId, orgId, userId, userId);
  const assignments = db.prepare(`SELECT a.*, u.name as org_unit_name, u.unit_type as org_unit_type, p.name as position_name, r.full_name as reporting_to_name
    FROM employee_org_assignments a LEFT JOIN org_units u ON u.id = a.org_unit_id LEFT JOIN positions p ON p.id = a.position_id LEFT JOIN users r ON r.id = a.reporting_to_user_id
    WHERE a.org_id = ? AND a.status = 'active' ORDER BY a.is_primary DESC`).all(orgId);
  const relations = db.prepare(`SELECT r.*, m.full_name as manager_name, u.name as org_unit_name
    FROM matrix_relations r LEFT JOIN users m ON m.id = r.manager_user_id LEFT JOIN org_units u ON u.id = r.org_unit_id
    WHERE r.org_id = ? AND r.status = 'active'`).all(orgId);
  const data = users.map(u => {
    const ua = assignments.filter(a => a.user_id === u.id);
    const ur = relations.filter(r => r.user_id === u.id);
    const primary = ua.find(a => a.is_primary) || null;
    return {
      ...u,
      assignments: ua,
      relations: ur,
      primary_assignment: primary,
      primary_unit_name: primary?.org_unit_name || null,
      total_allocation_pct: Math.round(ua.reduce((s, a) => s + (a.allocation_pct || 0), 0) * 100) / 100,
      assignment_count: ua.length,
      dotted_managers: ur.filter(r => r.relation_type === 'dotted').map(r => r.manager_name),
      solid_managers: ur.filter(r => r.relation_type === 'solid').map(r => r.manager_name),
      matrix_lines: [...new Set(ua.map(a => a.matrix_line).filter(Boolean))],
    };
  });
  return { data, total: data.length };
}));

router.get('/matrix/conflicts', canRead('matrix'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const assignments = db.prepare(`SELECT a.*, us.full_name as user_name, u.name as org_unit_name
    FROM employee_org_assignments a LEFT JOIN users us ON us.id = a.user_id LEFT JOIN org_units u ON u.id = a.org_unit_id
    WHERE a.org_id = ? AND a.status = 'active'`).all(orgId);
  const relations = db.prepare(`SELECT r.*, us.full_name as user_name, m.full_name as manager_name
    FROM matrix_relations r LEFT JOIN users us ON us.id = r.user_id LEFT JOIN users m ON m.id = r.manager_user_id
    WHERE r.org_id = ? AND r.status = 'active'`).all(orgId);
  const conflicts = [];
  const byUser = {};
  for (const a of assignments) {
    if (!byUser[a.user_id]) byUser[a.user_id] = { name: a.user_name, list: [] };
    byUser[a.user_id].list.push(a);
  }
  for (const [userId, info] of Object.entries(byUser)) {
    const primaries = info.list.filter(a => a.is_primary);
    if (primaries.length > 1) {
      conflicts.push({ type: 'multiple_primary', severity: 'high', user_id: userId, user_name: info.name, message: `${info.name} 存在 ${primaries.length} 个主岗任职`, detail: primaries.map(a => a.org_unit_name) });
    }
    const totalPct = info.list.reduce((s, a) => s + (a.allocation_pct || 0), 0);
    if (totalPct > 100) {
      conflicts.push({ type: 'over_allocation', severity: 'high', user_id: userId, user_name: info.name, message: `${info.name} 任职分配比例合计 ${totalPct}%，超过 100%`, detail: info.list.map(a => `${a.org_unit_name} ${a.allocation_pct}%`) });
    }
    const hasAdminAssignment = info.list.some(a => a.assignment_type === 'admin');
    if (hasAdminAssignment && primaries.length === 0) {
      conflicts.push({ type: 'missing_primary', severity: 'medium', user_id: userId, user_name: info.name, message: `${info.name} 有行政任职但缺少主岗`, detail: info.list.map(a => a.org_unit_name) });
    }
    for (const a of info.list) {
      if (a.reporting_to_user_id && a.reporting_to_user_id === userId) {
        conflicts.push({ type: 'self_reporting', severity: 'high', user_id: userId, user_name: info.name, message: `${info.name} 的任职汇报人是本人`, detail: a.org_unit_name });
      }
    }
  }
  for (const r of relations) {
    if (r.user_id === r.manager_user_id) {
      conflicts.push({ type: 'self_reporting', severity: 'high', user_id: r.user_id, user_name: r.user_name, message: `${r.user_name} 的矩阵汇报对象是本人`, detail: r.relation_type });
    }
  }
  const graph = {};
  for (const r of relations) {
    if (!graph[r.user_id]) graph[r.user_id] = [];
    graph[r.user_id].push({ manager: r.manager_user_id, name: r.manager_name, type: r.relation_type });
  }
  const visited = new Set();
  const stack = new Set();
  const dfs = (node, path) => {
    if (stack.has(node)) {
      const idx = path.indexOf(node);
      const cycle = path.slice(idx);
      conflicts.push({ type: 'circular_reporting', severity: 'high', user_id: node, user_name: cycle.map(id => relations.find(r => r.user_id === id)?.user_name || id).join(' → '), message: `矩阵汇报关系存在循环：${cycle.map(id => relations.find(r => r.user_id === id)?.user_name || id).join(' → ')}`, detail: cycle });
      return;
    }
    if (visited.has(node)) return;
    visited.add(node);
    stack.add(node);
    for (const edge of graph[node] || []) dfs(edge.manager, [...path, node]);
    stack.delete(node);
  };
  for (const node of Object.keys(graph)) dfs(node, []);
  const usage = headcountUsage(db, orgId, currentYear());
  for (const u of usage.rows.filter(r => r.over_limit)) {
    conflicts.push({ type: 'headcount_over_limit', severity: 'high', org_unit_id: u.org_unit_id, user_name: u.org_unit_name, message: `${u.org_unit_name} 编制超编：已用 ${u.used_headcount} / 批准 ${u.approved_headcount}`, detail: u });
  }
  const summary = conflicts.reduce((acc, c) => {
    acc[c.type] = (acc[c.type] || 0) + 1;
    return acc;
  }, {});
  return { data: conflicts, total: conflicts.length, summary, by_severity: { high: conflicts.filter(c => c.severity === 'high').length, medium: conflicts.filter(c => c.severity === 'medium').length } };
}));

router.get('/matrix/graph', canRead('matrix'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const users = db.prepare('SELECT id, full_name, username FROM users').all();
  const units = db.prepare('SELECT id, name, unit_type, parent_id FROM org_units WHERE org_id = ?').all(orgId);
  const assignments = db.prepare(`SELECT a.*, us.full_name as user_name, u.name as org_unit_name FROM employee_org_assignments a
    LEFT JOIN users us ON us.id = a.user_id LEFT JOIN org_units u ON u.id = a.org_unit_id
    WHERE a.org_id = ? AND a.status = 'active'`).all(orgId);
  const relations = db.prepare(`SELECT r.*, us.full_name as user_name, m.full_name as manager_name FROM matrix_relations r
    LEFT JOIN users us ON us.id = r.user_id LEFT JOIN users m ON m.id = r.manager_user_id
    WHERE r.org_id = ? AND r.status = 'active'`).all(orgId);
  const nodes = [
    ...units.map(u => ({ id: 'unit:' + u.id, type: 'unit', label: u.name, unit_type: u.unit_type, parent_id: u.parent_id ? 'unit:' + u.parent_id : null })),
    ...users.map(u => ({ id: 'user:' + u.id, type: 'user', label: u.full_name, username: u.username })),
  ];
  const edges = [
    ...assignments.map(a => ({ source: 'user:' + a.user_id, target: 'unit:' + a.org_unit_id, type: a.assignment_type, label: `${a.role} · ${a.allocation_pct}%`, is_primary: !!a.is_primary })),
    ...relations.map(r => ({ source: 'user:' + r.user_id, target: 'user:' + r.manager_user_id, type: r.relation_type, label: r.relation_type })),
  ];
  return { nodes, edges };
}));

module.exports = router;
