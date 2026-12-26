const express = require('express');
const {
  getDb, currentOrgId, uuidv4, today, parseJson, wrap, badRequest, modulePermission,
  getEmployee, logEmploymentChange, employeeSelect,
} = require('./common');
const { auditLog } = require('../../middleware/audit');
const { parsePagination, paginate } = require('../../middleware/pagination');

const router = express.Router();
router.use(modulePermission('people'));

const EDITABLE_FIELDS = [
  'full_name', 'gender', 'birth_date', 'id_card', 'phone', 'email', 'department_id', 'position',
  'hire_date', 'contract_type', 'contract_end', 'salary', 'status', 'address', 'emergency_contact',
  'emergency_contact_phone', 'notes', 'employment_type', 'employment_status', 'assignment_type',
  'assignment_status', 'legal_entity_id', 'employer_unit_id', 'employee_group', 'nationality',
  'work_location', 'probation_end_date', 'regularization_date', 'leave_date', 'leave_reason',
  'contract_start', 'contract_no', 'contract_status', 'education', 'marital_status', 'bank_account',
];

router.get('/people', wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const { page, limit, offset } = parsePagination(req.query);
  const { keyword = '', department_id = '', employment_type = '', employment_status = '', contract_status = '' } = req.query;
  const extra = [];
  const params = [orgId];
  if (keyword) { extra.push('(e.full_name LIKE ? OR e.employee_no LIKE ? OR e.phone LIKE ? OR e.position LIKE ?)'); params.push(`%${keyword}%`, `%${keyword}%`, `%${keyword}%`, `%${keyword}%`); }
  if (department_id) { extra.push('e.department_id = ?'); params.push(department_id); }
  if (employment_type) { extra.push('e.employment_type = ?'); params.push(employment_type); }
  if (employment_status) { extra.push('e.employment_status = ?'); params.push(employment_status); }
  if (contract_status) { extra.push('e.contract_status = ?'); params.push(contract_status); }
  const where = `WHERE (e.org_id = ? OR e.org_id IS NULL OR e.org_id = '')${extra.length ? ' AND ' + extra.join(' AND ') : ''}`;
  const total = db.prepare(`SELECT COUNT(*) as cnt FROM employees e ${where}`).get(...params).cnt;
  const rows = db.prepare(`${employeeSelect()} ${where} ORDER BY e.employee_no LIMIT ? OFFSET ?`).all(...params, limit, offset);
  return paginate(rows, total, page, limit);
}));

router.get('/people/roster', wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const rows = db.prepare(`${employeeSelect()} WHERE (e.org_id = ? OR e.org_id IS NULL OR e.org_id = '') ORDER BY e.employee_no`).all(orgId);
  const summary = {
    total: rows.length,
    by_type: rows.reduce((acc, r) => { const k = r.employment_type || 'employee'; acc[k] = (acc[k] || 0) + 1; return acc; }, {}),
    by_status: rows.reduce((acc, r) => { const k = r.employment_status || 'active'; acc[k] = (acc[k] || 0) + 1; return acc; }, {}),
    by_dept: rows.reduce((acc, r) => { const k = r.dept_name || '未分配'; acc[k] = (acc[k] || 0) + 1; return acc; }, {}),
  };
  const views = db.prepare("SELECT * FROM hr_basic_configs WHERE org_id = ? AND config_type = 'view_scheme' AND enabled = 1 ORDER BY sort_order").all(orgId)
    .map(v => ({ ...v, extra: parseJson(v.extra_json, {}) }));
  return { data: rows, total: rows.length, summary, views };
}));

router.get('/people/views', wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const rows = db.prepare("SELECT * FROM hr_basic_configs WHERE org_id = ? AND config_type IN ('view_scheme', 'collection_config') AND enabled = 1 ORDER BY config_type, sort_order").all(orgId)
    .map(r => ({ ...r, extra: parseJson(r.extra_json, {}) }));
  return { data: rows, total: rows.length };
}));

router.get('/people/:id', wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const emp = getEmployee(db, req.params.id, orgId);
  const changes = db.prepare(`SELECT c.*, u.full_name as applicant_name, a.full_name as approver_name
    FROM hr_employee_info_changes c LEFT JOIN users u ON u.id = c.applicant_id LEFT JOIN users a ON a.id = c.approver_id
    WHERE c.employee_id = ? ORDER BY c.created_at DESC`).all(emp.id).map(c => ({ ...c, change_fields: parseJson(c.change_fields_json, {}) }));
  const contracts = db.prepare('SELECT * FROM hr_contracts WHERE employee_id = ? ORDER BY start_date DESC').all(emp.id);
  const changesLog = db.prepare('SELECT * FROM hr_employment_changes WHERE employee_id = ? ORDER BY created_at DESC LIMIT 20').all(emp.id);
  return { ...emp, info_changes: changes, contracts, employment_changes: changesLog };
}));

router.post('/people', auditLog('core_hr', 'create_person'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const d = req.body || {};
  const name = String(d.full_name || '').trim();
  if (!name) throw badRequest('请填写姓名');
  const empNo = d.employee_no || ('EMP' + String(Date.now()).slice(-6));
  if (db.prepare('SELECT 1 FROM employees WHERE employee_no = ?').get(empNo)) throw badRequest('工号已存在');
  const id = uuidv4();
  const fields = EDITABLE_FIELDS.filter(f => d[f] !== undefined);
  const cols = ['id', 'org_id', 'employee_no', 'full_name', ...fields.filter(f => f !== 'full_name')];
  const vals = [id, orgId, empNo, name, ...fields.filter(f => f !== 'full_name').map(f => d[f])];
  if (!cols.includes('status')) { cols.push('status'); vals.push(d.status || 'active'); }
  if (!cols.includes('employment_type')) { cols.push('employment_type'); vals.push(d.employment_type || 'employee'); }
  if (!cols.includes('employment_status')) { cols.push('employment_status'); vals.push(d.employment_status || 'active'); }
  if (!cols.includes('assignment_type')) { cols.push('assignment_type'); vals.push(d.assignment_type || 'primary'); }
  if (!cols.includes('assignment_status')) { cols.push('assignment_status'); vals.push(d.assignment_status || 'active'); }
  if (!cols.includes('legal_entity_id')) { cols.push('legal_entity_id'); vals.push(d.legal_entity_id || orgId); }
  if (!cols.includes('employer_unit_id')) { cols.push('employer_unit_id'); vals.push(d.employer_unit_id || 'EMP-HQ'); }
  db.prepare(`INSERT INTO employees (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`).run(...vals);
  logEmploymentChange(db, { orgId, employeeId: id, changeType: 'hire', effectiveDate: d.hire_date || today(), to: { employee_no: empNo, name, department_id: d.department_id || null, position: d.position || null }, status: 'completed', sourceType: 'people', sourceId: id, operatorId: req.user.id, notes: '新增人员档案' });
  return { id, employee_no: empNo, message: '人员档案创建成功' };
}));

router.put('/people/:id', auditLog('core_hr', 'update_person', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = getEmployee(db, req.params.id, orgId);
  const d = req.body || {};
  const fields = EDITABLE_FIELDS.filter(f => d[f] !== undefined);
  if (fields.length === 0) return { message: '没有需要更新的字段' };
  const sets = fields.map(f => `${f} = ?`);
  const vals = fields.map(f => d[f]);
  db.prepare(`UPDATE employees SET ${sets.join(', ')}, updated_at = datetime('now') WHERE id = ?`).run(...vals, existing.id);
  logEmploymentChange(db, { orgId, employeeId: existing.id, changeType: 'info_change', effectiveDate: today(), from: Object.fromEntries(fields.map(f => [f, existing[f]])), to: Object.fromEntries(fields.map(f => [f, d[f]])), status: 'completed', sourceType: 'people', sourceId: existing.id, operatorId: req.user.id, notes: '人员信息修改' });
  return { message: '人员档案已更新' };
}));

router.post('/people/:id/collect', auditLog('core_hr', 'collect_person_info', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = getEmployee(db, req.params.id, orgId);
  const d = req.body || {};
  const fields = EDITABLE_FIELDS.filter(f => d[f] !== undefined);
  if (fields.length === 0) throw badRequest('请填写需要采集的信息');
  db.prepare(`UPDATE employees SET ${fields.map(f => `${f} = ?`).join(', ')}, updated_at = datetime('now') WHERE id = ?`).run(...fields.map(f => d[f]), existing.id);
  logEmploymentChange(db, { orgId, employeeId: existing.id, changeType: 'info_collect', effectiveDate: today(), from: Object.fromEntries(fields.map(f => [f, existing[f]])), to: Object.fromEntries(fields.map(f => [f, d[f]])), status: 'completed', sourceType: 'people', sourceId: existing.id, operatorId: req.user.id, notes: '在职人员信息采集' });
  return { message: '人员信息采集已保存' };
}));

// ===================== 信息变更 =====================
router.get('/info-changes', wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const { status = '', employee_id = '' } = req.query;
  const extra = [];
  const params = [orgId];
  if (status) { extra.push('c.status = ?'); params.push(status); }
  if (employee_id) { extra.push('c.employee_id = ?'); params.push(employee_id); }
  const rows = db.prepare(`SELECT c.*, e.full_name as employee_name, e.employee_no, u.full_name as applicant_name, a.full_name as approver_name
    FROM hr_employee_info_changes c LEFT JOIN employees e ON e.id = c.employee_id
    LEFT JOIN users u ON u.id = c.applicant_id LEFT JOIN users a ON a.id = c.approver_id
    WHERE c.org_id = ?${extra.length ? ' AND ' + extra.join(' AND ') : ''} ORDER BY c.created_at DESC`).all(...params)
    .map(r => ({ ...r, change_fields: parseJson(r.change_fields_json, {}) }));
  return { data: rows, total: rows.length };
}));

router.post('/info-changes', auditLog('core_hr', 'create_info_change'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const d = req.body || {};
  if (!d.employee_id) throw badRequest('请选择员工');
  const emp = getEmployee(db, d.employee_id, orgId);
  const fields = d.change_fields && typeof d.change_fields === 'object' ? d.change_fields : {};
  if (Object.keys(fields).length === 0) throw badRequest('请填写变更内容');
  const id = uuidv4();
  db.prepare(`INSERT INTO hr_employee_info_changes (id, org_id, employee_id, change_fields_json, reason, status, applicant_id)
    VALUES (?, ?, ?, ?, ?, 'pending', ?)`).run(id, orgId, emp.id, JSON.stringify(fields), d.reason || null, req.user.id);
  return { id, message: '信息变更申请已提交' };
}));

router.post('/info-changes/:id/approve', auditLog('core_hr', 'approve_info_change', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = db.prepare('SELECT * FROM hr_employee_info_changes WHERE id = ? AND org_id = ?').get(req.params.id, orgId);
  if (!existing) throw badRequest('信息变更记录不存在', 404);
  if (existing.status !== 'pending') throw badRequest('该信息变更已处理');
  const emp = getEmployee(db, existing.employee_id, orgId);
  const fields = parseJson(existing.change_fields_json, {});
  const allowed = Object.keys(fields).filter(f => EDITABLE_FIELDS.includes(f));
  if (allowed.length > 0) {
    db.prepare(`UPDATE employees SET ${allowed.map(f => `${f} = ?`).join(', ')}, updated_at = datetime('now') WHERE id = ?`).run(...allowed.map(f => fields[f]), emp.id);
  }
  db.prepare("UPDATE hr_employee_info_changes SET status = 'approved', approver_id = ?, updated_at = datetime('now') WHERE id = ?").run(req.user.id, existing.id);
  logEmploymentChange(db, { orgId, employeeId: emp.id, changeType: 'info_change', effectiveDate: today(), from: Object.fromEntries(allowed.map(f => [f, emp[f]])), to: Object.fromEntries(allowed.map(f => [f, fields[f]])), status: 'completed', sourceType: 'info_change', sourceId: existing.id, operatorId: req.user.id, notes: existing.reason || '信息变更审批通过' });
  return { message: '信息变更已通过并生效', status: 'approved' };
}));

router.post('/info-changes/:id/reject', auditLog('core_hr', 'reject_info_change', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = db.prepare('SELECT * FROM hr_employee_info_changes WHERE id = ? AND org_id = ?').get(req.params.id, orgId);
  if (!existing) throw badRequest('信息变更记录不存在', 404);
  if (existing.status !== 'pending') throw badRequest('该信息变更已处理');
  db.prepare("UPDATE hr_employee_info_changes SET status = 'rejected', approver_id = ?, updated_at = datetime('now') WHERE id = ?").run(req.user.id, existing.id);
  return { message: '信息变更已驳回', status: 'rejected' };
}));

module.exports = router;
