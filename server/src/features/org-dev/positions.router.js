const express = require('express');
const {
  getDb, currentOrgId, uuidv4, today, parseJson, wrap, badRequest, canWrite, canRead, canReadAny,
  logChange, getPosition, getJobPosition,
} = require('./common');
const { auditLog } = require('../../middleware/audit');

const router = express.Router();

// ===================== 职位体系 =====================
router.get('/job-systems', canRead('job_system'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const rows = db.prepare(`SELECT s.*, (SELECT COUNT(*) FROM job_positions j WHERE j.job_system_id = s.id) as positions_count
    FROM job_systems s WHERE s.org_id = ? ORDER BY s.is_default DESC, s.code`).all(orgId);
  return { data: rows, total: rows.length };
}));

router.post('/job-systems', canWrite('job_system'), auditLog('org_dev', 'create_job_system'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const d = req.body || {};
  const code = String(d.code || '').trim().toUpperCase();
  const name = String(d.name || '').trim();
  if (!code || !name) throw badRequest('职位体系编码与名称不能为空');
  if (db.prepare('SELECT 1 FROM job_systems WHERE org_id = ? AND code = ?').get(orgId, code)) throw badRequest('职位体系编码已存在');
  const id = uuidv4();
  if (d.is_default) db.prepare('UPDATE job_systems SET is_default = 0 WHERE org_id = ?').run(orgId);
  db.prepare('INSERT INTO job_systems (id, org_id, code, name, description, is_default) VALUES (?, ?, ?, ?, ?, ?)')
    .run(id, orgId, code, name, d.description || null, d.is_default ? 1 : 0);
  logChange(db, { orgId, entityType: 'job_system', entityId: id, entityName: name, action: 'create', after: { code, name }, operatorId: req.user.id, comment: '新增职位体系' });
  return { id, code, name, message: '职位体系创建成功' };
}));

router.put('/job-systems/:id', canWrite('job_system'), auditLog('org_dev', 'update_job_system', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = db.prepare('SELECT * FROM job_systems WHERE id = ? AND org_id = ?').get(req.params.id, orgId);
  if (!existing) throw badRequest('职位体系不存在', 404);
  const d = req.body || {};
  if (d.is_default) db.prepare('UPDATE job_systems SET is_default = 0 WHERE org_id = ?').run(orgId);
  db.prepare("UPDATE job_systems SET name = ?, description = ?, is_default = ?, status = ?, updated_at = datetime('now') WHERE id = ?")
    .run(d.name ?? existing.name, d.description ?? existing.description, d.is_default !== undefined ? (d.is_default ? 1 : 0) : existing.is_default, d.status ?? existing.status, existing.id);
  logChange(db, { orgId, entityType: 'job_system', entityId: existing.id, entityName: d.name ?? existing.name, action: 'update', before: { name: existing.name, description: existing.description, status: existing.status }, after: { name: d.name ?? existing.name, description: d.description ?? existing.description, status: d.status ?? existing.status }, operatorId: req.user.id, comment: d.comment || '职位体系变更' });
  return { message: '职位体系更新成功' };
}));

router.delete('/job-systems/:id', canWrite('job_system'), auditLog('org_dev', 'delete_job_system', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = db.prepare('SELECT * FROM job_systems WHERE id = ? AND org_id = ?').get(req.params.id, orgId);
  if (!existing) throw badRequest('职位体系不存在', 404);
  if (db.prepare('SELECT 1 FROM job_positions WHERE job_system_id = ?').get(existing.id)) throw badRequest('该体系下存在职位，无法删除');
  db.prepare('DELETE FROM job_systems WHERE id = ?').run(existing.id);
  logChange(db, { orgId, entityType: 'job_system', entityId: existing.id, entityName: existing.name, action: 'delete', before: { code: existing.code, name: existing.name }, operatorId: req.user.id, comment: '删除职位体系' });
  return { message: '职位体系已删除' };
}));

// ===================== 职位 =====================
router.get('/job-positions', canReadAny, wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const { job_system_id = '', status = '', keyword = '' } = req.query;
  const extra = [];
  const params = [orgId];
  if (job_system_id) { extra.push('j.job_system_id = ?'); params.push(job_system_id); }
  if (status) { extra.push('j.status = ?'); params.push(status); }
  if (keyword) { extra.push('(j.code LIKE ? OR j.name LIKE ? OR j.level LIKE ?)'); params.push(`%${keyword}%`, `%${keyword}%`, `%${keyword}%`); }
  const rows = db.prepare(`SELECT j.*, s.name as job_system_name,
      (SELECT COUNT(*) FROM positions p WHERE p.job_position_id = j.id) as positions_count
    FROM job_positions j LEFT JOIN job_systems s ON s.id = j.job_system_id
    WHERE j.org_id = ?${extra.length ? ' AND ' + extra.join(' AND ') : ''} ORDER BY j.code`).all(...params);
  return { data: rows, total: rows.length };
}));

router.post('/job-positions', canWrite('job_system'), auditLog('org_dev', 'create_job_position'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const d = req.body || {};
  const code = String(d.code || '').trim().toUpperCase();
  const name = String(d.name || '').trim();
  if (!code || !name) throw badRequest('职位编码与名称不能为空');
  if (db.prepare('SELECT 1 FROM job_positions WHERE org_id = ? AND code = ?').get(orgId, code)) throw badRequest('职位编码已存在');
  if (d.job_system_id && !db.prepare('SELECT 1 FROM job_systems WHERE id = ? AND org_id = ?').get(d.job_system_id, orgId)) throw badRequest('职位体系不存在');
  const id = uuidv4();
  db.prepare('INSERT INTO job_positions (id, org_id, job_system_id, code, name, level, description, status, effective_from) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(id, orgId, d.job_system_id || null, code, name, d.level || null, d.description || null, d.status || 'active', d.effective_from || today());
  logChange(db, { orgId, entityType: 'job_position', entityId: id, entityName: name, action: 'create', after: { code, name, level: d.level || null, job_system_id: d.job_system_id || null }, operatorId: req.user.id, comment: '新增职位' });
  return { id, code, name, message: '职位创建成功' };
}));

router.put('/job-positions/:id', canWrite('job_system'), auditLog('org_dev', 'update_job_position', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = getJobPosition(db, req.params.id, orgId);
  const d = req.body || {};
  if (d.job_system_id && !db.prepare('SELECT 1 FROM job_systems WHERE id = ? AND org_id = ?').get(d.job_system_id, orgId)) throw badRequest('职位体系不存在');
  const nextName = d.name !== undefined ? String(d.name).trim() : existing.name;
  if (!nextName) throw badRequest('职位名称不能为空');
  db.prepare(`UPDATE job_positions SET job_system_id = ?, name = ?, level = ?, description = ?, status = ?, effective_from = ?, effective_to = ?, updated_at = datetime('now') WHERE id = ?`)
    .run(d.job_system_id !== undefined ? (d.job_system_id || null) : existing.job_system_id, nextName, d.level !== undefined ? d.level : existing.level, d.description !== undefined ? d.description : existing.description, d.status ?? existing.status, d.effective_from ?? existing.effective_from, d.effective_to !== undefined ? d.effective_to : existing.effective_to, existing.id);
  logChange(db, { orgId, entityType: 'job_position', entityId: existing.id, entityName: nextName, action: 'update', before: { name: existing.name, level: existing.level, status: existing.status, description: existing.description }, after: { name: nextName, level: d.level ?? existing.level, status: d.status ?? existing.status, description: d.description ?? existing.description }, operatorId: req.user.id, comment: d.comment || '职位变更' });
  return { message: '职位更新成功' };
}));

router.post('/job-positions/:id/disable', canWrite('job_system'), auditLog('org_dev', 'disable_job_position', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = getJobPosition(db, req.params.id, orgId);
  if (existing.status === 'inactive') throw badRequest('职位已禁用');
  db.prepare("UPDATE job_positions SET status = 'inactive', effective_to = ?, updated_at = datetime('now') WHERE id = ?").run(req.body?.effective_to || today(), existing.id);
  logChange(db, { orgId, entityType: 'job_position', entityId: existing.id, entityName: existing.name, action: 'deactivate', before: { status: existing.status }, after: { status: 'inactive' }, operatorId: req.user.id, comment: req.body?.comment || '职位禁用' });
  return { message: '职位已禁用', status: 'inactive' };
}));

router.post('/job-positions/:id/enable', canWrite('job_system'), auditLog('org_dev', 'enable_job_position', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = getJobPosition(db, req.params.id, orgId);
  if (existing.status === 'active') throw badRequest('职位已启用');
  db.prepare("UPDATE job_positions SET status = 'active', effective_to = NULL, updated_at = datetime('now') WHERE id = ?").run(existing.id);
  logChange(db, { orgId, entityType: 'job_position', entityId: existing.id, entityName: existing.name, action: 'activate', before: { status: existing.status }, after: { status: 'active' }, operatorId: req.user.id, comment: req.body?.comment || '职位启用' });
  return { message: '职位已启用', status: 'active' };
}));

router.delete('/job-positions/:id', canWrite('job_system'), auditLog('org_dev', 'delete_job_position', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = getJobPosition(db, req.params.id, orgId);
  if (db.prepare('SELECT 1 FROM positions WHERE job_position_id = ?').get(existing.id)) throw badRequest('该职位已被岗位引用，无法删除');
  db.prepare('DELETE FROM job_positions WHERE id = ?').run(existing.id);
  logChange(db, { orgId, entityType: 'job_position', entityId: existing.id, entityName: existing.name, action: 'delete', before: { code: existing.code, name: existing.name }, operatorId: req.user.id, comment: '删除职位' });
  return { message: '职位已删除' };
}));

router.get('/job-positions/:id/history', canRead('job_system'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = getJobPosition(db, req.params.id, orgId);
  const rows = db.prepare(`SELECT h.*, u.full_name as operator_name FROM org_change_logs h LEFT JOIN users u ON u.id = h.operator_id
    WHERE h.org_id = ? AND h.entity_type = 'job_position' AND h.entity_id = ? ORDER BY h.created_at DESC`).all(orgId, existing.id);
  return { data: rows.map(r => ({ ...r, before: parseJson(r.before_json, null), after: parseJson(r.after_json, null) })), total: rows.length };
}));

// ===================== 标准岗位 =====================
router.get('/standard-positions', canRead('job_system'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const { category = '', status = '', keyword = '' } = req.query;
  const extra = [];
  const params = [orgId];
  if (category) { extra.push('category = ?'); params.push(category); }
  if (status) { extra.push('status = ?'); params.push(status); }
  if (keyword) { extra.push('(code LIKE ? OR name LIKE ?)'); params.push(`%${keyword}%`, `%${keyword}%`); }
  const rows = db.prepare(`SELECT * FROM standard_positions WHERE org_id = ?${extra.length ? ' AND ' + extra.join(' AND ') : ''} ORDER BY category, code`).all(...params);
  return { data: rows, total: rows.length };
}));

router.post('/standard-positions', canWrite('positions'), auditLog('org_dev', 'create_standard_position'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const d = req.body || {};
  const code = String(d.code || '').trim().toUpperCase();
  const name = String(d.name || '').trim();
  if (!code || !name) throw badRequest('标准岗位编码与名称不能为空');
  if (db.prepare('SELECT 1 FROM standard_positions WHERE org_id = ? AND code = ?').get(orgId, code)) throw badRequest('标准岗位编码已存在');
  const id = uuidv4();
  db.prepare('INSERT INTO standard_positions (id, org_id, code, name, category, level, description) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(id, orgId, code, name, d.category || '通用', d.level || null, d.description || null);
  return { id, code, name, message: '标准岗位创建成功' };
}));

router.put('/standard-positions/:id', canWrite('positions'), auditLog('org_dev', 'update_standard_position', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = db.prepare('SELECT * FROM standard_positions WHERE id = ? AND org_id = ?').get(req.params.id, orgId);
  if (!existing) throw badRequest('标准岗位不存在', 404);
  const d = req.body || {};
  db.prepare("UPDATE standard_positions SET name = ?, category = ?, level = ?, description = ?, status = ?, updated_at = datetime('now') WHERE id = ?")
    .run(d.name ?? existing.name, d.category ?? existing.category, d.level ?? existing.level, d.description ?? existing.description, d.status ?? existing.status, existing.id);
  return { message: '标准岗位更新成功' };
}));

router.delete('/standard-positions/:id', canWrite('positions'), auditLog('org_dev', 'delete_standard_position', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = db.prepare('SELECT id FROM standard_positions WHERE id = ? AND org_id = ?').get(req.params.id, orgId);
  if (!existing) throw badRequest('标准岗位不存在', 404);
  db.prepare('DELETE FROM standard_positions WHERE id = ?').run(existing.id);
  return { message: '标准岗位已删除' };
}));

// ===================== 岗位 =====================
router.get('/positions', canReadAny, wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const { org_unit_id = '', job_position_id = '', status = '', keyword = '' } = req.query;
  const extra = [];
  const params = [orgId];
  if (org_unit_id) { extra.push('p.org_unit_id = ?'); params.push(org_unit_id); }
  if (job_position_id) { extra.push('p.job_position_id = ?'); params.push(job_position_id); }
  if (status) { extra.push('p.status = ?'); params.push(status); }
  if (keyword) { extra.push('(p.code LIKE ? OR p.name LIKE ?)'); params.push(`%${keyword}%`, `%${keyword}%`); }
  const rows = db.prepare(`SELECT p.*, u.name as org_unit_name, j.name as job_position_name, j.level as job_level, r.name as reports_to_name,
      (SELECT COUNT(*) FROM employee_org_assignments a WHERE a.position_id = p.id AND a.status = 'active') as headcount_used
    FROM positions p
    LEFT JOIN org_units u ON u.id = p.org_unit_id
    LEFT JOIN job_positions j ON j.id = p.job_position_id
    LEFT JOIN positions r ON r.id = p.reports_to_position_id
    WHERE p.org_id = ?${extra.length ? ' AND ' + extra.join(' AND ') : ''} ORDER BY p.code`).all(...params);
  return { data: rows, total: rows.length };
}));

router.get('/positions/reporting-tree', canRead('positions'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const rows = db.prepare(`SELECT p.*, u.name as org_unit_name, j.name as job_position_name, j.level as job_level,
      (SELECT COUNT(*) FROM employee_org_assignments a WHERE a.position_id = p.id AND a.status = 'active') as headcount_used
    FROM positions p LEFT JOIN org_units u ON u.id = p.org_unit_id LEFT JOIN job_positions j ON j.id = p.job_position_id
    WHERE p.org_id = ? ORDER BY p.code`).all(orgId);
  const map = new Map(rows.map(r => [r.id, { ...r, children: [] }]));
  const roots = [];
  for (const node of map.values()) {
    if (node.reports_to_position_id && map.has(node.reports_to_position_id)) map.get(node.reports_to_position_id).children.push(node);
    else roots.push(node);
  }
  return { data: roots, total: rows.length };
}));

router.post('/positions', canWrite('positions'), auditLog('org_dev', 'create_position'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const d = req.body || {};
  const code = String(d.code || '').trim().toUpperCase();
  const name = String(d.name || '').trim();
  if (!code || !name) throw badRequest('岗位编码与名称不能为空');
  if (db.prepare('SELECT 1 FROM positions WHERE org_id = ? AND code = ?').get(orgId, code)) throw badRequest('岗位编码已存在');
  if (d.org_unit_id && !db.prepare('SELECT 1 FROM org_units WHERE id = ? AND org_id = ?').get(d.org_unit_id, orgId)) throw badRequest('所属组织不存在');
  if (d.job_position_id && !db.prepare('SELECT 1 FROM job_positions WHERE id = ? AND org_id = ?').get(d.job_position_id, orgId)) throw badRequest('职位不存在');
  if (d.reports_to_position_id && !db.prepare('SELECT 1 FROM positions WHERE id = ? AND org_id = ?').get(d.reports_to_position_id, orgId)) throw badRequest('汇报岗位不存在');
  const id = uuidv4();
  db.prepare(`INSERT INTO positions (id, org_id, org_unit_id, job_position_id, code, name, reports_to_position_id, headcount_limit, status, effective_from, description)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
    id, orgId, d.org_unit_id || null, d.job_position_id || null, code, name, d.reports_to_position_id || null,
    Number(d.headcount_limit) || 0, d.status || 'active', d.effective_from || today(), d.description || null
  );
  logChange(db, { orgId, entityType: 'position', entityId: id, entityName: name, action: 'create', after: { code, name, org_unit_id: d.org_unit_id || null, job_position_id: d.job_position_id || null, headcount_limit: Number(d.headcount_limit) || 0 }, operatorId: req.user.id, comment: '新增岗位' });
  return { id, code, name, message: '岗位创建成功' };
}));

router.put('/positions/:id', canWrite('positions'), auditLog('org_dev', 'update_position', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = getPosition(db, req.params.id, orgId);
  const d = req.body || {};
  if (d.org_unit_id && !db.prepare('SELECT 1 FROM org_units WHERE id = ? AND org_id = ?').get(d.org_unit_id, orgId)) throw badRequest('所属组织不存在');
  if (d.job_position_id && !db.prepare('SELECT 1 FROM job_positions WHERE id = ? AND org_id = ?').get(d.job_position_id, orgId)) throw badRequest('职位不存在');
  if (d.reports_to_position_id) {
    if (d.reports_to_position_id === existing.id) throw badRequest('汇报岗位不能是自身');
    if (!db.prepare('SELECT 1 FROM positions WHERE id = ? AND org_id = ?').get(d.reports_to_position_id, orgId)) throw badRequest('汇报岗位不存在');
  }
  const nextName = d.name !== undefined ? String(d.name).trim() : existing.name;
  if (!nextName) throw badRequest('岗位名称不能为空');
  db.prepare(`UPDATE positions SET org_unit_id = ?, job_position_id = ?, name = ?, reports_to_position_id = ?, headcount_limit = ?, status = ?, effective_from = ?, effective_to = ?, description = ?, updated_at = datetime('now') WHERE id = ?`)
    .run(d.org_unit_id !== undefined ? (d.org_unit_id || null) : existing.org_unit_id, d.job_position_id !== undefined ? (d.job_position_id || null) : existing.job_position_id, nextName, d.reports_to_position_id !== undefined ? (d.reports_to_position_id || null) : existing.reports_to_position_id, d.headcount_limit !== undefined ? Number(d.headcount_limit) || 0 : existing.headcount_limit, d.status ?? existing.status, d.effective_from ?? existing.effective_from, d.effective_to !== undefined ? d.effective_to : existing.effective_to, d.description !== undefined ? d.description : existing.description, existing.id);
  logChange(db, { orgId, entityType: 'position', entityId: existing.id, entityName: nextName, action: 'update', before: { name: existing.name, org_unit_id: existing.org_unit_id, job_position_id: existing.job_position_id, headcount_limit: existing.headcount_limit, status: existing.status, description: existing.description }, after: { name: nextName, org_unit_id: d.org_unit_id ?? existing.org_unit_id, job_position_id: d.job_position_id ?? existing.job_position_id, headcount_limit: d.headcount_limit ?? existing.headcount_limit, status: d.status ?? existing.status, description: d.description ?? existing.description }, operatorId: req.user.id, comment: d.comment || '岗位变更' });
  return { message: '岗位更新成功' };
}));

router.post('/positions/:id/disable', canWrite('positions'), auditLog('org_dev', 'disable_position', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = getPosition(db, req.params.id, orgId);
  if (existing.status === 'inactive') throw badRequest('岗位已停用');
  db.prepare("UPDATE positions SET status = 'inactive', effective_to = ?, updated_at = datetime('now') WHERE id = ?").run(req.body?.effective_to || today(), existing.id);
  logChange(db, { orgId, entityType: 'position', entityId: existing.id, entityName: existing.name, action: 'deactivate', before: { status: existing.status }, after: { status: 'inactive' }, operatorId: req.user.id, comment: req.body?.comment || '岗位停用' });
  return { message: '岗位已停用', status: 'inactive' };
}));

router.post('/positions/:id/enable', canWrite('positions'), auditLog('org_dev', 'enable_position', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = getPosition(db, req.params.id, orgId);
  if (existing.status === 'active') throw badRequest('岗位已启用');
  db.prepare("UPDATE positions SET status = 'active', effective_to = NULL, updated_at = datetime('now') WHERE id = ?").run(existing.id);
  logChange(db, { orgId, entityType: 'position', entityId: existing.id, entityName: existing.name, action: 'activate', before: { status: existing.status }, after: { status: 'active' }, operatorId: req.user.id, comment: req.body?.comment || '岗位启用' });
  return { message: '岗位已启用', status: 'active' };
}));

router.delete('/positions/:id', canWrite('positions'), auditLog('org_dev', 'delete_position', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = getPosition(db, req.params.id, orgId);
  if (db.prepare('SELECT 1 FROM employee_org_assignments WHERE position_id = ?').get(existing.id)) throw badRequest('该岗位存在任职记录，无法删除');
  if (db.prepare('SELECT 1 FROM positions WHERE reports_to_position_id = ?').get(existing.id)) throw badRequest('存在汇报到该岗位的下级岗位，无法删除');
  db.prepare('DELETE FROM positions WHERE id = ?').run(existing.id);
  logChange(db, { orgId, entityType: 'position', entityId: existing.id, entityName: existing.name, action: 'delete', before: { code: existing.code, name: existing.name }, operatorId: req.user.id, comment: '删除岗位' });
  return { message: '岗位已删除' };
}));

router.get('/positions/:id/history', canRead('positions'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = getPosition(db, req.params.id, orgId);
  const rows = db.prepare(`SELECT h.*, u.full_name as operator_name FROM org_change_logs h LEFT JOIN users u ON u.id = h.operator_id
    WHERE h.org_id = ? AND h.entity_type = 'position' AND h.entity_id = ? ORDER BY h.created_at DESC`).all(orgId, existing.id);
  return { data: rows.map(r => ({ ...r, before: parseJson(r.before_json, null), after: parseJson(r.after_json, null) })), total: rows.length };
}));

module.exports = router;
