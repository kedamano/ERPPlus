const express = require('express');
const {
  getDb, currentOrgId, uuidv4, today, wrap, badRequest, modulePermission,
  getEmployee, getTransfer, logEmploymentChange,
} = require('./common');
const { auditLog } = require('../../middleware/audit');

const router = express.Router();
router.use(modulePermission('transfers'));

const TYPES = ['internal', 'cross_company', 'part_time'];

router.get('/transfers', wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const { status = '', transfer_type = '', keyword = '' } = req.query;
  const extra = [];
  const params = [orgId];
  if (status) { extra.push('t.status = ?'); params.push(status); }
  if (transfer_type) { extra.push('t.transfer_type = ?'); params.push(transfer_type); }
  if (keyword) { extra.push('(e.full_name LIKE ? OR e.employee_no LIKE ? OR t.to_position LIKE ?)'); params.push(`%${keyword}%`, `%${keyword}%`, `%${keyword}%`); }
  const rows = db.prepare(`SELECT t.*, e.full_name as employee_name, e.employee_no, fd.name as from_dept_name, td.name as to_dept_name
    FROM hr_transfers t LEFT JOIN employees e ON e.id = t.employee_id
    LEFT JOIN departments fd ON fd.id = t.from_department_id LEFT JOIN departments td ON td.id = t.to_department_id
    WHERE t.org_id = ?${extra.length ? ' AND ' + extra.join(' AND ') : ''} ORDER BY t.created_at DESC`).all(...params);
  return { data: rows, total: rows.length };
}));

router.get('/transfers/:id', wrap((req) => {
  const db = getDb();
  return getTransfer(db, req.params.id, currentOrgId(req));
}));

router.post('/transfers', auditLog('core_hr', 'create_transfer'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const d = req.body || {};
  if (!d.employee_id) throw badRequest('请选择员工');
  const emp = getEmployee(db, d.employee_id, orgId);
  const type = d.transfer_type || 'internal';
  if (!TYPES.includes(type)) throw badRequest('不支持的调配类型');
  if (!d.to_department_id && !d.to_position && !d.to_legal_entity_id) throw badRequest('请填写调配后的部门、岗位或法人主体');
  const id = uuidv4();
  db.prepare(`INSERT INTO hr_transfers (id, org_id, employee_id, transfer_type, from_department_id, to_department_id,
      from_legal_entity_id, to_legal_entity_id, from_position, to_position, effective_date, status, reason, notes, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)`).run(
    id, orgId, emp.id, type, emp.department_id || null, d.to_department_id || emp.department_id || null,
    emp.legal_entity_id || null, d.to_legal_entity_id || emp.legal_entity_id || null,
    emp.position || null, d.to_position || emp.position || null, d.effective_date || today(), d.reason || null, d.notes || null, req.user.id
  );
  logEmploymentChange(db, { orgId, employeeId: emp.id, changeType: 'transfer', effectiveDate: d.effective_date || today(), from: { department_id: emp.department_id, position: emp.position }, to: { department_id: d.to_department_id || emp.department_id, position: d.to_position || emp.position, transfer_type: type }, status: 'pending', sourceType: 'transfer', sourceId: id, operatorId: req.user.id, notes: d.reason || '发起调配' });
  return { id, message: '调配申请创建成功' };
}));

router.put('/transfers/:id', auditLog('core_hr', 'update_transfer', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = getTransfer(db, req.params.id, orgId);
  if (existing.status === 'completed') throw badRequest('已完成的调配不可修改');
  const d = req.body || {};
  db.prepare(`UPDATE hr_transfers SET transfer_type = ?, to_department_id = ?, to_legal_entity_id = ?, to_position = ?, effective_date = ?, reason = ?, notes = ?, updated_at = datetime('now') WHERE id = ?`)
    .run(d.transfer_type ?? existing.transfer_type, d.to_department_id !== undefined ? (d.to_department_id || null) : existing.to_department_id,
      d.to_legal_entity_id !== undefined ? (d.to_legal_entity_id || null) : existing.to_legal_entity_id,
      d.to_position !== undefined ? d.to_position : existing.to_position, d.effective_date ?? existing.effective_date,
      d.reason !== undefined ? d.reason : existing.reason, d.notes !== undefined ? d.notes : existing.notes, existing.id);
  return { message: '调配申请已更新' };
}));

router.post('/transfers/:id/approve', auditLog('core_hr', 'approve_transfer', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = getTransfer(db, req.params.id, orgId);
  if (existing.status !== 'pending') throw badRequest('当前调配状态不可审批');
  db.prepare("UPDATE hr_transfers SET status = 'approved', notes = COALESCE(?, notes), updated_at = datetime('now') WHERE id = ?").run(req.body?.notes || null, existing.id);
  logEmploymentChange(db, { orgId, employeeId: existing.employee_id, changeType: 'transfer', effectiveDate: existing.effective_date, from: { status: existing.status }, to: { status: 'approved' }, status: 'pending', sourceType: 'transfer', sourceId: existing.id, operatorId: req.user.id, notes: req.body?.notes || '调配审批通过' });
  return { message: '调配审批通过', status: 'approved' };
}));

router.post('/transfers/:id/reject', auditLog('core_hr', 'reject_transfer', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = getTransfer(db, req.params.id, orgId);
  if (existing.status !== 'pending') throw badRequest('当前调配状态不可驳回');
  db.prepare("UPDATE hr_transfers SET status = 'rejected', notes = COALESCE(?, notes), updated_at = datetime('now') WHERE id = ?").run(req.body?.notes || null, existing.id);
  logEmploymentChange(db, { orgId, employeeId: existing.employee_id, changeType: 'transfer', effectiveDate: existing.effective_date, from: { status: existing.status }, to: { status: 'rejected' }, status: 'rejected', sourceType: 'transfer', sourceId: existing.id, operatorId: req.user.id, notes: req.body?.notes || '调配驳回' });
  return { message: '调配已驳回', status: 'rejected' };
}));

router.post('/transfers/:id/complete', auditLog('core_hr', 'complete_transfer', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = getTransfer(db, req.params.id, orgId);
  if (existing.status !== 'approved') throw badRequest('调配审批通过后才能完成');
  const emp = getEmployee(db, existing.employee_id, orgId);
  const assignmentType = existing.transfer_type === 'part_time' ? 'part_time' : 'primary';
  db.prepare(`UPDATE employees SET department_id = ?, position = ?, legal_entity_id = ?, assignment_type = ?, updated_at = datetime('now') WHERE id = ?`)
    .run(existing.to_department_id || emp.department_id, existing.to_position || emp.position,
      existing.to_legal_entity_id || emp.legal_entity_id, assignmentType, emp.id);
  db.prepare("UPDATE hr_transfers SET status = 'completed', updated_at = datetime('now') WHERE id = ?").run(existing.id);
  logEmploymentChange(db, { orgId, employeeId: emp.id, changeType: 'transfer', effectiveDate: existing.effective_date, from: { department_id: emp.department_id, position: emp.position }, to: { department_id: existing.to_department_id, position: existing.to_position, transfer_type: existing.transfer_type }, status: 'completed', sourceType: 'transfer', sourceId: existing.id, operatorId: req.user.id, notes: '调配完成' });
  return { message: '调配已完成', status: 'completed' };
}));

router.delete('/transfers/:id', auditLog('core_hr', 'delete_transfer', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = getTransfer(db, req.params.id, orgId);
  if (existing.status === 'completed') throw badRequest('已完成的调配不可删除');
  db.prepare('DELETE FROM hr_transfers WHERE id = ?').run(existing.id);
  return { message: '调配记录已删除' };
}));

module.exports = router;
