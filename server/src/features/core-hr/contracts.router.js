const express = require('express');
const {
  getDb, currentOrgId, uuidv4, today, wrap, badRequest, modulePermission,
  getEmployee, getContract, logEmploymentChange,
} = require('./common');
const { auditLog } = require('../../middleware/audit');

const router = express.Router();
router.use(modulePermission('contracts'));

const TYPES = ['employee_labor', 'non_employee', 'ancillary'];

router.get('/contracts', wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const { status = '', contract_type = '', keyword = '' } = req.query;
  const extra = [];
  const params = [orgId];
  if (status) { extra.push('c.status = ?'); params.push(status); }
  if (contract_type) { extra.push('c.contract_type = ?'); params.push(contract_type); }
  if (keyword) { extra.push('(e.full_name LIKE ? OR e.employee_no LIKE ? OR c.contract_no LIKE ?)'); params.push(`%${keyword}%`, `%${keyword}%`, `%${keyword}%`); }
  const rows = db.prepare(`SELECT c.*, e.full_name as employee_name, e.employee_no, e.position, d.name as dept_name, t.name as template_name
    FROM hr_contracts c LEFT JOIN employees e ON e.id = c.employee_id LEFT JOIN departments d ON d.id = e.department_id
    LEFT JOIN hr_contract_templates t ON t.id = c.template_id
    WHERE c.org_id = ?${extra.length ? ' AND ' + extra.join(' AND ') : ''} ORDER BY c.end_date ASC`).all(...params);
  const now = Date.now();
  const data = rows.map(r => ({ ...r, days_to_end: r.end_date ? Math.ceil((new Date(r.end_date).getTime() - now) / 86400000) : null }));
  return { data, total: data.length };
}));

router.get('/contracts/:id', wrap((req) => {
  const db = getDb();
  return getContract(db, req.params.id, currentOrgId(req));
}));

router.post('/contracts', auditLog('core_hr', 'create_contract'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const d = req.body || {};
  if (!d.employee_id) throw badRequest('请选择员工');
  const emp = getEmployee(db, d.employee_id, orgId);
  const type = d.contract_type || 'employee_labor';
  if (!TYPES.includes(type)) throw badRequest('不支持的合同类型');
  if (d.template_id && !db.prepare('SELECT 1 FROM hr_contract_templates WHERE id = ? AND org_id = ?').get(d.template_id, orgId)) throw badRequest('合同模板不存在');
  const id = uuidv4();
  const contractNo = d.contract_no || `HT-${new Date().getFullYear()}-${String(Date.now()).slice(-5)}`;
  db.prepare(`INSERT INTO hr_contracts (id, org_id, employee_id, contract_type, contract_no, employer_unit_id, legal_entity_id, template_id,
      start_date, end_date, sign_date, status, notes, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?)`).run(
    id, orgId, emp.id, type, contractNo, d.employer_unit_id || 'EMP-HQ', d.legal_entity_id || orgId,
    d.template_id || null, d.start_date || today(), d.end_date || null, d.sign_date || null, d.notes || null, req.user.id
  );
  logEmploymentChange(db, { orgId, employeeId: emp.id, changeType: 'contract', effectiveDate: d.start_date || today(), to: { contract_no: contractNo, status: 'draft' }, status: 'pending', sourceType: 'contract', sourceId: id, operatorId: req.user.id, notes: '创建合同' });
  return { id, contract_no: contractNo, message: '合同创建成功' };
}));

router.put('/contracts/:id', auditLog('core_hr', 'update_contract', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = getContract(db, req.params.id, orgId);
  if (existing.status === 'terminated') throw badRequest('已终止的合同不可修改');
  const d = req.body || {};
  db.prepare(`UPDATE hr_contracts SET contract_type = ?, contract_no = ?, employer_unit_id = ?, legal_entity_id = ?, template_id = ?,
      start_date = ?, end_date = ?, sign_date = ?, notes = ?, updated_at = datetime('now') WHERE id = ?`)
    .run(d.contract_type ?? existing.contract_type, d.contract_no ?? existing.contract_no,
      d.employer_unit_id ?? existing.employer_unit_id, d.legal_entity_id ?? existing.legal_entity_id,
      d.template_id !== undefined ? (d.template_id || null) : existing.template_id,
      d.start_date ?? existing.start_date, d.end_date !== undefined ? d.end_date : existing.end_date,
      d.sign_date !== undefined ? d.sign_date : existing.sign_date, d.notes !== undefined ? d.notes : existing.notes, existing.id);
  return { message: '合同已更新' };
}));

router.post('/contracts/:id/sign', auditLog('core_hr', 'sign_contract', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = getContract(db, req.params.id, orgId);
  if (existing.status === 'terminated') throw badRequest('已终止的合同不可签署');
  const signDate = req.body?.sign_date || today();
  db.prepare("UPDATE hr_contracts SET status = 'active', sign_date = ?, signed_at = datetime('now'), updated_at = datetime('now') WHERE id = ?").run(signDate, existing.id);
  logEmploymentChange(db, { orgId, employeeId: existing.employee_id, changeType: 'contract_sign', effectiveDate: signDate, from: { status: existing.status }, to: { status: 'active' }, status: 'completed', sourceType: 'contract', sourceId: existing.id, operatorId: req.user.id, notes: '合同签署' });
  return { message: '合同签署成功', status: 'active' };
}));

router.post('/contracts/:id/change', auditLog('core_hr', 'change_contract', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = getContract(db, req.params.id, orgId);
  if (existing.status === 'terminated') throw badRequest('已终止的合同不可变更');
  const d = req.body || {};
  const next = {
    employer_unit_id: d.employer_unit_id ?? existing.employer_unit_id,
    legal_entity_id: d.legal_entity_id ?? existing.legal_entity_id,
    end_date: d.end_date !== undefined ? d.end_date : existing.end_date,
    notes: d.notes !== undefined ? d.notes : existing.notes,
  };
  db.prepare(`UPDATE hr_contracts SET employer_unit_id = ?, legal_entity_id = ?, end_date = ?, notes = ?, updated_at = datetime('now') WHERE id = ?`)
    .run(next.employer_unit_id, next.legal_entity_id, next.end_date, next.notes, existing.id);
  logEmploymentChange(db, { orgId, employeeId: existing.employee_id, changeType: 'contract_change', effectiveDate: today(), from: { employer_unit_id: existing.employer_unit_id, end_date: existing.end_date }, to: next, status: 'completed', sourceType: 'contract', sourceId: existing.id, operatorId: req.user.id, notes: d.notes || '合同变更' });
  return { message: '合同变更成功', ...next };
}));

router.post('/contracts/:id/renew', auditLog('core_hr', 'renew_contract', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = getContract(db, req.params.id, orgId);
  if (existing.status === 'terminated') throw badRequest('已终止的合同不可续签');
  const d = req.body || {};
  if (!d.end_date) throw badRequest('请填写续签后的合同结束日期');
  const startDate = d.start_date || today();
  db.prepare("UPDATE hr_contracts SET start_date = ?, end_date = ?, sign_date = ?, status = 'active', updated_at = datetime('now') WHERE id = ?")
    .run(startDate, d.end_date, d.sign_date || today(), existing.id);
  logEmploymentChange(db, { orgId, employeeId: existing.employee_id, changeType: 'contract_renew', effectiveDate: startDate, from: { end_date: existing.end_date, status: existing.status }, to: { end_date: d.end_date, status: 'active' }, status: 'completed', sourceType: 'contract', sourceId: existing.id, operatorId: req.user.id, notes: d.notes || '合同续签' });
  return { message: '合同续签成功', status: 'active', end_date: d.end_date };
}));

router.post('/contracts/:id/terminate', auditLog('core_hr', 'terminate_contract', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = getContract(db, req.params.id, orgId);
  if (existing.status === 'terminated') throw badRequest('合同已终止');
  const endDate = req.body?.end_date || today();
  db.prepare("UPDATE hr_contracts SET status = 'terminated', end_date = ?, notes = COALESCE(?, notes), updated_at = datetime('now') WHERE id = ?")
    .run(endDate, req.body?.notes || null, existing.id);
  logEmploymentChange(db, { orgId, employeeId: existing.employee_id, changeType: 'contract_terminate', effectiveDate: endDate, from: { status: existing.status }, to: { status: 'terminated' }, status: 'completed', sourceType: 'contract', sourceId: existing.id, operatorId: req.user.id, notes: req.body?.notes || '合同终止' });
  return { message: '合同已终止', status: 'terminated' };
}));

router.post('/contracts/:id/esign', auditLog('core_hr', 'esign_contract', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = getContract(db, req.params.id, orgId);
  if (existing.status === 'terminated') throw badRequest('已终止的合同不可电子签署');
  db.prepare("UPDATE hr_contracts SET electronic_signed = 1, signed_at = datetime('now'), sign_date = COALESCE(sign_date, ?), status = CASE WHEN status IN ('draft', 'pending_signing') THEN 'active' ELSE status END, updated_at = datetime('now') WHERE id = ?")
    .run(today(), existing.id);
  logEmploymentChange(db, { orgId, employeeId: existing.employee_id, changeType: 'contract_esign', effectiveDate: today(), to: { electronic_signed: 1, status: 'active' }, status: 'completed', sourceType: 'contract', sourceId: existing.id, operatorId: req.user.id, notes: '电子劳动合同签署' });
  return { message: '电子签署完成', electronic_signed: 1, status: 'active' };
}));

router.delete('/contracts/:id', auditLog('core_hr', 'delete_contract', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = getContract(db, req.params.id, orgId);
  if (existing.status !== 'draft') throw badRequest('仅草稿状态的合同可删除');
  db.prepare('DELETE FROM hr_contracts WHERE id = ?').run(existing.id);
  return { message: '合同已删除' };
}));

// ===================== 劳动合同模板 =====================
router.get('/contract-templates', wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const rows = db.prepare('SELECT * FROM hr_contract_templates WHERE org_id = ? ORDER BY code').all(orgId);
  return { data: rows, total: rows.length };
}));

router.post('/contract-templates', auditLog('core_hr', 'create_contract_template'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const d = req.body || {};
  const code = String(d.code || '').trim().toUpperCase();
  const name = String(d.name || '').trim();
  if (!code || !name) throw badRequest('模板编码与名称不能为空');
  if (db.prepare('SELECT 1 FROM hr_contract_templates WHERE org_id = ? AND code = ?').get(orgId, code)) throw badRequest('模板编码已存在');
  const id = uuidv4();
  db.prepare('INSERT INTO hr_contract_templates (id, org_id, code, name, contract_type, content, status) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(id, orgId, code, name, d.contract_type || 'employee_labor', d.content || null, d.status || 'active');
  return { id, code, name, message: '合同模板创建成功' };
}));

router.put('/contract-templates/:id', auditLog('core_hr', 'update_contract_template', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = db.prepare('SELECT * FROM hr_contract_templates WHERE id = ? AND org_id = ?').get(req.params.id, orgId);
  if (!existing) throw badRequest('合同模板不存在', 404);
  const d = req.body || {};
  db.prepare("UPDATE hr_contract_templates SET name = ?, contract_type = ?, content = ?, status = ?, updated_at = datetime('now') WHERE id = ?")
    .run(d.name ?? existing.name, d.contract_type ?? existing.contract_type, d.content !== undefined ? d.content : existing.content, d.status ?? existing.status, existing.id);
  return { message: '合同模板已更新' };
}));

router.delete('/contract-templates/:id', auditLog('core_hr', 'delete_contract_template', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = db.prepare('SELECT * FROM hr_contract_templates WHERE id = ? AND org_id = ?').get(req.params.id, orgId);
  if (!existing) throw badRequest('合同模板不存在', 404);
  if (db.prepare('SELECT 1 FROM hr_contracts WHERE template_id = ?').get(existing.id)) throw badRequest('模板已被合同引用，无法删除');
  db.prepare('DELETE FROM hr_contract_templates WHERE id = ?').run(existing.id);
  return { message: '合同模板已删除' };
}));

module.exports = router;
