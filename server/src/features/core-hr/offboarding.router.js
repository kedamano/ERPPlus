const express = require('express');
const {
  getDb, currentOrgId, uuidv4, today, wrap, badRequest, modulePermission,
  getEmployee, getOffboarding, logEmploymentChange,
} = require('./common');
const { auditLog } = require('../../middleware/audit');

const router = express.Router();
router.use(modulePermission('offboarding'));

router.get('/offboarding', wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const { status = '', leave_type = '', keyword = '' } = req.query;
  const extra = [];
  const params = [orgId];
  if (status) { extra.push('o.status = ?'); params.push(status); }
  if (leave_type) { extra.push('o.leave_type = ?'); params.push(leave_type); }
  if (keyword) { extra.push('(e.full_name LIKE ? OR e.employee_no LIKE ? OR o.reason LIKE ?)'); params.push(`%${keyword}%`, `%${keyword}%`, `%${keyword}%`); }
  const rows = db.prepare(`SELECT o.*, e.full_name as employee_name, e.employee_no, e.position, d.name as dept_name
    FROM hr_offboarding o LEFT JOIN employees e ON e.id = o.employee_id LEFT JOIN departments d ON d.id = e.department_id
    WHERE o.org_id = ?${extra.length ? ' AND ' + extra.join(' AND ') : ''} ORDER BY o.created_at DESC`).all(...params);
  return { data: rows, total: rows.length };
}));

router.get('/offboarding/:id', wrap((req) => {
  const db = getDb();
  return getOffboarding(db, req.params.id, currentOrgId(req));
}));

router.post('/offboarding', auditLog('core_hr', 'create_offboarding'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const d = req.body || {};
  if (!d.employee_id) throw badRequest('请选择离职员工');
  const emp = getEmployee(db, d.employee_id, orgId);
  if (emp.status === 'inactive') throw badRequest('该员工已离职');
  const id = uuidv4();
  db.prepare(`INSERT INTO hr_offboarding (id, org_id, employee_id, apply_date, last_working_date, leave_type, reason, status, handover_status, exit_interview_status, notes, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', 'pending', 'pending', ?, ?)`).run(
    id, orgId, emp.id, d.apply_date || today(), d.last_working_date || today(), d.leave_type || 'voluntary',
    d.reason || null, d.notes || null, req.user.id
  );
  logEmploymentChange(db, { orgId, employeeId: emp.id, changeType: 'offboarding', effectiveDate: d.last_working_date || today(), to: { status: 'pending', reason: d.reason }, status: 'pending', sourceType: 'offboarding', sourceId: id, operatorId: req.user.id, notes: d.reason || '发起离职申请' });
  return { id, message: '离职申请创建成功' };
}));

router.put('/offboarding/:id', auditLog('core_hr', 'update_offboarding', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = getOffboarding(db, req.params.id, orgId);
  if (existing.status === 'completed') throw badRequest('已完成的离职不可修改');
  const d = req.body || {};
  db.prepare(`UPDATE hr_offboarding SET apply_date = ?, last_working_date = ?, leave_type = ?, reason = ?, notes = ?, updated_at = datetime('now') WHERE id = ?`)
    .run(d.apply_date ?? existing.apply_date, d.last_working_date ?? existing.last_working_date,
      d.leave_type ?? existing.leave_type, d.reason !== undefined ? d.reason : existing.reason,
      d.notes !== undefined ? d.notes : existing.notes, existing.id);
  return { message: '离职信息已更新' };
}));

router.post('/offboarding/:id/approve', auditLog('core_hr', 'approve_offboarding', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = getOffboarding(db, req.params.id, orgId);
  if (existing.status !== 'pending') throw badRequest('当前离职状态不可审批');
  db.prepare("UPDATE hr_offboarding SET status = 'approved', notes = COALESCE(?, notes), updated_at = datetime('now') WHERE id = ?").run(req.body?.notes || null, existing.id);
  logEmploymentChange(db, { orgId, employeeId: existing.employee_id, changeType: 'offboarding', effectiveDate: existing.last_working_date, from: { status: existing.status }, to: { status: 'approved' }, status: 'pending', sourceType: 'offboarding', sourceId: existing.id, operatorId: req.user.id, notes: req.body?.notes || '离职审批通过' });
  return { message: '离职审批通过', status: 'approved' };
}));

router.post('/offboarding/:id/reject', auditLog('core_hr', 'reject_offboarding', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = getOffboarding(db, req.params.id, orgId);
  if (existing.status !== 'pending') throw badRequest('当前离职状态不可驳回');
  db.prepare("UPDATE hr_offboarding SET status = 'rejected', notes = COALESCE(?, notes), updated_at = datetime('now') WHERE id = ?").run(req.body?.notes || null, existing.id);
  logEmploymentChange(db, { orgId, employeeId: existing.employee_id, changeType: 'offboarding', effectiveDate: existing.last_working_date, from: { status: existing.status }, to: { status: 'rejected' }, status: 'rejected', sourceType: 'offboarding', sourceId: existing.id, operatorId: req.user.id, notes: req.body?.notes || '离职申请驳回' });
  return { message: '离职申请已驳回', status: 'rejected' };
}));

router.post('/offboarding/:id/handover', auditLog('core_hr', 'handover_offboarding', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = getOffboarding(db, req.params.id, orgId);
  const status = req.body?.handover_status || 'completed';
  if (!['pending', 'in_progress', 'completed'].includes(status)) throw badRequest('不支持的交接状态');
  db.prepare("UPDATE hr_offboarding SET handover_status = ?, notes = COALESCE(?, notes), updated_at = datetime('now') WHERE id = ?").run(status, req.body?.notes || null, existing.id);
  logEmploymentChange(db, { orgId, employeeId: existing.employee_id, changeType: 'offboarding_handover', effectiveDate: today(), from: { handover_status: existing.handover_status }, to: { handover_status: status }, status: 'pending', sourceType: 'offboarding', sourceId: existing.id, operatorId: req.user.id, notes: req.body?.notes || '工作交接' });
  return { message: '交接状态已更新', handover_status: status };
}));

router.post('/offboarding/:id/interview', auditLog('core_hr', 'interview_offboarding', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = getOffboarding(db, req.params.id, orgId);
  const notes = String(req.body?.notes || '').trim();
  if (!notes) throw badRequest('请填写离职访谈记录');
  db.prepare("UPDATE hr_offboarding SET exit_interview_status = 'completed', exit_interview_notes = ?, updated_at = datetime('now') WHERE id = ?").run(notes, existing.id);
  logEmploymentChange(db, { orgId, employeeId: existing.employee_id, changeType: 'offboarding_interview', effectiveDate: today(), to: { exit_interview_status: 'completed' }, status: 'completed', sourceType: 'offboarding', sourceId: existing.id, operatorId: req.user.id, notes: '离职访谈' });
  return { message: '离职访谈已记录', exit_interview_status: 'completed' };
}));

router.post('/offboarding/:id/certificate', auditLog('core_hr', 'issue_offboarding_certificate', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = getOffboarding(db, req.params.id, orgId);
  const certNo = req.body?.certificate_no || `LZ-${new Date().getFullYear()}-${String(Date.now()).slice(-4)}`;
  db.prepare("UPDATE hr_offboarding SET certificate_issued = 1, certificate_no = ?, updated_at = datetime('now') WHERE id = ?").run(certNo, existing.id);
  logEmploymentChange(db, { orgId, employeeId: existing.employee_id, changeType: 'offboarding_certificate', effectiveDate: today(), to: { certificate_no: certNo }, status: 'completed', sourceType: 'offboarding', sourceId: existing.id, operatorId: req.user.id, notes: '开具离职证明' });
  return { message: '离职证明已开具', certificate_no: certNo, certificate_issued: 1 };
}));

router.post('/offboarding/:id/guide', auditLog('core_hr', 'send_offboarding_guide', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = getOffboarding(db, req.params.id, orgId);
  db.prepare("UPDATE hr_offboarding SET guide_sent = 1, updated_at = datetime('now') WHERE id = ?").run(existing.id);
  logEmploymentChange(db, { orgId, employeeId: existing.employee_id, changeType: 'offboarding_guide', effectiveDate: today(), to: { guide_sent: 1 }, status: 'completed', sourceType: 'offboarding', sourceId: existing.id, operatorId: req.user.id, notes: '离职指引推送' });
  return { message: '离职指引已推送', guide_sent: 1 };
}));

router.post('/offboarding/:id/complete', auditLog('core_hr', 'complete_offboarding', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = getOffboarding(db, req.params.id, orgId);
  if (existing.status !== 'approved') throw badRequest('离职审批通过后才能完成');
  const leaveDate = req.body?.last_working_date || existing.last_working_date || today();
  db.prepare("UPDATE hr_offboarding SET status = 'completed', last_working_date = ?, handover_status = 'completed', updated_at = datetime('now') WHERE id = ?").run(leaveDate, existing.id);
  db.prepare("UPDATE employees SET status = 'inactive', employment_status = 'terminated', assignment_status = 'terminated', leave_date = ?, leave_reason = ?, updated_at = datetime('now') WHERE id = ?")
    .run(leaveDate, existing.reason || '离职', existing.employee_id);
  db.prepare("UPDATE hr_contracts SET status = 'terminated', end_date = ?, updated_at = datetime('now') WHERE employee_id = ? AND org_id = ? AND status IN ('active', 'expiring', 'pending_signing')")
    .run(leaveDate, existing.employee_id, orgId);
  logEmploymentChange(db, { orgId, employeeId: existing.employee_id, changeType: 'offboarding', effectiveDate: leaveDate, from: { status: existing.status }, to: { status: 'completed' }, status: 'completed', sourceType: 'offboarding', sourceId: existing.id, operatorId: req.user.id, notes: '离职手续完成' });
  return { message: '离职手续已完成', status: 'completed' };
}));

router.delete('/offboarding/:id', auditLog('core_hr', 'delete_offboarding', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = getOffboarding(db, req.params.id, orgId);
  if (existing.status === 'completed') throw badRequest('已完成的离职记录不可删除');
  db.prepare('DELETE FROM hr_offboarding WHERE id = ?').run(existing.id);
  return { message: '离职记录已删除' };
}));

module.exports = router;
