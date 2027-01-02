const express = require('express');
const {
  getDb, currentOrgId, uuidv4, today, parseJson, wrap, badRequest, canWrite, canRead,
  logChange, getTemplate,
} = require('./common');
const { auditLog } = require('../../middleware/audit');

const router = express.Router();

function uniqueCode(db, table, orgId, base) {
  let code = String(base || '').trim().toUpperCase();
  if (!code) code = 'AUTO';
  let candidate = code;
  let i = 2;
  while (db.prepare(`SELECT 1 FROM ${table} WHERE org_id = ? AND code = ?`).get(orgId, candidate)) {
    candidate = `${code}-${i++}`;
  }
  return candidate;
}

router.get('/templates', canRead('templates'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const { type = '', status = '', keyword = '' } = req.query;
  const extra = [];
  const params = [orgId];
  if (type) { extra.push('type = ?'); params.push(type); }
  if (status) { extra.push('status = ?'); params.push(status); }
  if (keyword) { extra.push('(code LIKE ? OR name LIKE ?)'); params.push(`%${keyword}%`, `%${keyword}%`); }
  const rows = db.prepare(`SELECT * FROM org_templates WHERE org_id = ?${extra.length ? ' AND ' + extra.join(' AND ') : ''} ORDER BY type, code`).all(...params);
  return { data: rows.map(r => ({ ...r, payload: parseJson(r.payload_json, {}) })), total: rows.length };
}));

router.post('/templates', canWrite('templates'), auditLog('org_dev', 'create_org_template'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const d = req.body || {};
  const code = String(d.code || '').trim().toUpperCase();
  const name = String(d.name || '').trim();
  if (!code || !name) throw badRequest('模板编码与名称不能为空');
  if (!['org', 'position'].includes(d.type || 'org')) throw badRequest('模板类型只能是 org 或 position');
  if (db.prepare('SELECT 1 FROM org_templates WHERE org_id = ? AND code = ?').get(orgId, code)) throw badRequest('模板编码已存在');
  const id = uuidv4();
  db.prepare('INSERT INTO org_templates (id, org_id, code, name, type, description, payload_json, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(id, orgId, code, name, d.type || 'org', d.description || null, JSON.stringify(d.payload || {}), req.user.id);
  logChange(db, { orgId, entityType: 'org_template', entityId: id, entityName: name, action: 'create', after: { code, name, type: d.type || 'org' }, operatorId: req.user.id, comment: '新增样板间模板' });
  return { id, code, name, message: '样板间模板创建成功' };
}));

router.put('/templates/:id', canWrite('templates'), auditLog('org_dev', 'update_org_template', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = getTemplate(db, req.params.id, orgId);
  const d = req.body || {};
  const nextName = d.name !== undefined ? String(d.name).trim() : existing.name;
  if (!nextName) throw badRequest('模板名称不能为空');
  db.prepare("UPDATE org_templates SET name = ?, type = ?, description = ?, payload_json = ?, status = ?, updated_at = datetime('now') WHERE id = ?")
    .run(nextName, d.type ?? existing.type, d.description !== undefined ? d.description : existing.description, JSON.stringify(d.payload ?? existing.payload), d.status ?? existing.status, existing.id);
  logChange(db, { orgId, entityType: 'org_template', entityId: existing.id, entityName: nextName, action: 'update', before: { name: existing.name, type: existing.type, description: existing.description, status: existing.status }, after: { name: nextName, type: d.type ?? existing.type, description: d.description ?? existing.description, status: d.status ?? existing.status }, operatorId: req.user.id, comment: d.comment || '样板间模板变更' });
  return { message: '样板间模板更新成功' };
}));

router.delete('/templates/:id', canWrite('templates'), auditLog('org_dev', 'delete_org_template', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = getTemplate(db, req.params.id, orgId);
  db.prepare('DELETE FROM org_templates WHERE id = ?').run(existing.id);
  logChange(db, { orgId, entityType: 'org_template', entityId: existing.id, entityName: existing.name, action: 'delete', before: { code: existing.code, name: existing.name, type: existing.type }, operatorId: req.user.id, comment: '删除样板间模板' });
  return { message: '样板间模板已删除' };
}));

router.get('/templates/usage', canRead('templates'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const templates = db.prepare(`SELECT t.id, t.code, t.name, t.type, t.usage_count,
      (SELECT COUNT(*) FROM org_template_usages u WHERE u.template_id = t.id) as usage_records,
      (SELECT COALESCE(SUM(u.created_units), 0) FROM org_template_usages u WHERE u.template_id = t.id) as total_units_created,
      (SELECT COALESCE(SUM(u.created_positions), 0) FROM org_template_usages u WHERE u.template_id = t.id) as total_positions_created
    FROM org_templates t WHERE t.org_id = ? ORDER BY t.usage_count DESC, t.code`).all(orgId);
  const usages = db.prepare(`SELECT u.*, t.name as template_name, t.code as template_code, us.full_name as applied_by_name
    FROM org_template_usages u LEFT JOIN org_templates t ON t.id = u.template_id LEFT JOIN users us ON us.id = u.applied_by
    WHERE u.org_id = ? ORDER BY u.created_at DESC LIMIT 50`).all(orgId);
  return { templates, usages, total: templates.length };
}));

router.get('/templates/:id/history', canRead('templates'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = getTemplate(db, req.params.id, orgId);
  const rows = db.prepare(`SELECT h.*, u.full_name as operator_name FROM org_change_logs h LEFT JOIN users u ON u.id = h.operator_id
    WHERE h.org_id = ? AND h.entity_type = 'org_template' AND h.entity_id = ? ORDER BY h.created_at DESC`).all(orgId, existing.id);
  return { data: rows.map(r => ({ ...r, before: parseJson(r.before_json, null), after: parseJson(r.after_json, null) })), total: rows.length };
}));

router.post('/templates/:id/apply', canWrite('templates'), auditLog('org_dev', 'apply_org_template'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const tpl = getTemplate(db, req.params.id, orgId);
  if (tpl.status !== 'active') throw badRequest('模板已停用，无法应用');
  const d = req.body || {};
  const parentId = d.parent_id || null;
  if (parentId && !db.prepare('SELECT 1 FROM org_units WHERE id = ? AND org_id = ?').get(parentId, orgId)) throw badRequest('上级组织不存在');
  const prefix = d.code_prefix ? String(d.code_prefix).trim().toUpperCase() + '-' : '';
  const namePrefix = d.name_prefix ? String(d.name_prefix).trim() : '';
  const createdUnits = [];
  const createdPositions = [];
  const unitByCode = {};
  const positionByCode = {};

  const createUnit = (spec, parent) => {
    const baseCode = `${prefix}${spec.code || spec.name}`;
    const code = uniqueCode(db, 'org_units', orgId, baseCode);
    const id = uuidv4();
    const level = parent ? (parent.level || 1) + 1 : 1;
    const path = parent ? `${parent.path || '/' + parent.id}/${code}` : `/${code}`;
    db.prepare(`INSERT INTO org_units (id, org_id, parent_id, code, name, unit_type, legal_entity_id, leader_id, cost_center, status, effective_from, sort_order, level, path, description, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?, ?)`).run(
      id, orgId, parent?.id || null, code, `${namePrefix}${spec.name || code}`, spec.unit_type || 'department',
      spec.legal_entity_id || parent?.legal_entity_id || orgId, spec.leader_id || null, spec.cost_center || null,
      today(), Number(spec.sort_order) || 0, level, path, spec.description || null, req.user.id
    );
    const unit = { id, code, name: `${namePrefix}${spec.name || code}`, level, path, parent_id: parent?.id || null };
    createdUnits.push(unit);
    unitByCode[spec.code] = unit;
    logChange(db, { orgId, entityType: 'org_unit', entityId: id, entityName: unit.name, action: 'create', after: { code, name: unit.name, unit_type: spec.unit_type || 'department', template_id: tpl.id }, operatorId: req.user.id, comment: `由样板间「${tpl.name}」创建` });
    for (const child of spec.children || []) createUnit(child, unit);
    return unit;
  };

  const createPosition = (spec) => {
    const baseCode = `${prefix}${spec.code || spec.name}`;
    const code = uniqueCode(db, 'positions', orgId, baseCode);
    const unit = spec.org_unit_code ? (unitByCode[spec.org_unit_code] || db.prepare('SELECT id, code, name FROM org_units WHERE org_id = ? AND code = ?').get(orgId, spec.org_unit_code)) : null;
    const targetUnitId = spec.org_unit_id || unit?.id || d.org_unit_id || null;
    const jobPosition = spec.job_position_code ? db.prepare('SELECT id FROM job_positions WHERE org_id = ? AND code = ?').get(orgId, spec.job_position_code) : null;
    const reportsTo = spec.reports_to_position_code ? (positionByCode[spec.reports_to_position_code] || db.prepare('SELECT id FROM positions WHERE org_id = ? AND code = ?').get(orgId, spec.reports_to_position_code)) : null;
    const id = uuidv4();
    db.prepare(`INSERT INTO positions (id, org_id, org_unit_id, job_position_id, code, name, reports_to_position_id, headcount_limit, status, effective_from, description)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`).run(
      id, orgId, targetUnitId, jobPosition?.id || null, code, `${namePrefix}${spec.name || code}`, reportsTo?.id || null,
      Number(spec.headcount_limit) || 0, today(), spec.description || null
    );
    const pos = { id, code, name: `${namePrefix}${spec.name || code}`, org_unit_id: targetUnitId, headcount_limit: Number(spec.headcount_limit) || 0 };
    createdPositions.push(pos);
    positionByCode[spec.code] = pos;
    logChange(db, { orgId, entityType: 'position', entityId: id, entityName: pos.name, action: 'create', after: { code, name: pos.name, org_unit_id: targetUnitId, template_id: tpl.id }, operatorId: req.user.id, comment: `由样板间「${tpl.name}」创建` });
    return pos;
  };

  const tx = db.transaction(() => {
    const payload = tpl.payload || {};
    const parent = parentId ? db.prepare('SELECT * FROM org_units WHERE id = ?').get(parentId) : null;
    if (tpl.type === 'org') {
      for (const spec of payload.units || []) createUnit(spec, parent);
    }
    for (const spec of payload.positions || []) createPosition(spec);
    db.prepare('UPDATE org_templates SET usage_count = usage_count + 1, updated_at = datetime(\'now\') WHERE id = ?').run(tpl.id);
    db.prepare('INSERT INTO org_template_usages (id, template_id, org_id, applied_by, created_units, created_positions, notes) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(uuidv4(), tpl.id, orgId, req.user.id, createdUnits.length, createdPositions.length, d.notes || null);
  });
  tx();
  return {
    template_id: tpl.id,
    template_name: tpl.name,
    created_units: createdUnits.length,
    created_positions: createdPositions.length,
    units: createdUnits,
    positions: createdPositions,
    message: `样板间应用成功：创建 ${createdUnits.length} 个组织、${createdPositions.length} 个岗位`,
  };
}));

module.exports = router;
