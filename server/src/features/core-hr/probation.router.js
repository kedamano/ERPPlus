const express = require('express');
const {
  getDb, currentOrgId, uuidv4, today, daysLater, wrap, badRequest, modulePermission,
  getEmployee, getProbation, logEmploymentChange,
} = require('./common');
const { auditLog } = require('../../middleware/audit');

const router = express.Router();
router.use(modulePermission('probation'));

router.get('/probation', wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const { status = '', keyword = '' } = req.query;
  const extra = [];
  const params = [orgId];
  if (status) { extra.push('p.status = ?'); params.push(status); }
  if (keyword) { extra.push('(e.full_name LIKE ? OR e.employee_no LIKE ? OR e.position LIKE ?)'); params.push(`%${keyword}%`, `%${keyword}%`, `%${keyword}%`); }
  const rows = db.prepare(`SELECT p.*, e.full_name as employee_name, e.employee_no, e.position, e.department_id, d.name as dept_name, m.full_name as manager_name
    FROM hr_probation p LEFT JOIN employees e ON e.id = p.employee_id LEFT JOIN departments d ON d.id = e.department_id
    LEFT JOIN users m ON m.id = p.manager_id WHERE p.org_id = ?${extra.length ? ' AND ' + extra.join(' AND ') : ''}
    ORDER BY p.probation_end ASC`).all(...params);
  const now = Date.now();
  const data = rows.map(r => ({ ...r, days_to_end: r.probation_end ? Math.ceil((new Date(r.probation_end).getTime() - now) / 86400000) : null }));
  return { data, total: data.length };
}));

router.get('/probation/:id', wrap((req) => {
  const db = getDb();
  return getProbation(db, req.params.id, currentOrgId(req));
}));

router.post('/probation', auditLog('core_hr', 'create_probation'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const d = req.body || {};
  if (!d.employee_id) throw badRequest('请选择员工');
  const emp = getEmployee(db, d.employee_id, orgId);
  const start = d.probation_start || emp.hire_date || today();
  const months = Number(d.probation_months) || 3;
  const end = d.probation_end || daysLater(months * 30);
  const id = uuidv4();
  db.prepare(`INSERT INTO hr_probation (id, org_id, employee_id, probation_start, probation_end, probation_months, status, inquiry_status, manager_id)
    VALUES (?, ?, ?, ?, ?, ?, 'probation', 'pending', ?)`).run(id, orgId, emp.id, start, end, months, d.manager_id || null);
  db.prepare("UPDATE employees SET employment_status = 'probation', probation_end_date = ?, updated_at = datetime('now') WHERE id = ?").run(end, emp.id);
  logEmploymentChange(db, { orgId, employeeId: emp.id, changeType: 'probation', effectiveDate: start, to: { probation_end: end, status: 'probation' }, status: 'pending', sourceType: 'probation', sourceId: id, operatorId: req.user.id, notes: '创建试用期' });
  return { id, message: '试用期记录创建成功' };
}));

router.put('/probation/:id', auditLog('core_hr', 'update_probation', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = getProbation(db, req.params.id, orgId);
  const d = req.body || {};
  db.prepare(`UPDATE hr_probation SET probation_start = ?, probation_end = ?, probation_months = ?, manager_id = ?, evaluation_score = ?, evaluation_notes = ?, updated_at = datetime('now') WHERE id = ?`)
    .run(d.probation_start ?? existing.probation_start, d.probation_end ?? existing.probation_end, d.probation_months ?? existing.probation_months,
      d.manager_id !== undefined ? (d.manager_id || null) : existing.manager_id,
      d.evaluation_score !== undefined ? d.evaluation_score : existing.evaluation_score,
      d.evaluation_notes !== undefined ? d.evaluation_notes : existing.evaluation_notes, existing.id);
  return { message: '试用期记录已更新' };
}));

router.post('/probation/:id/regularize', auditLog('core_hr', 'regularize_probation', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = getProbation(db, req.params.id, orgId);
  if (existing.status === 'regularized') throw badRequest('该员工已转正');
  const d = req.body || {};
  const regDate = d.regularization_date || today();
  db.prepare(`UPDATE hr_probation SET status = 'regularized', regularization_date = ?, evaluation_score = ?, evaluation_notes = ?, updated_at = datetime('now') WHERE id = ?`)
    .run(regDate, d.evaluation_score ?? existing.evaluation_score, d.evaluation_notes ?? existing.evaluation_notes, existing.id);
  db.prepare("UPDATE employees SET employment_status = 'active', regularization_date = ?, updated_at = datetime('now') WHERE id = ?").run(regDate, existing.employee_id);
  logEmploymentChange(db, { orgId, employeeId: existing.employee_id, changeType: 'regularization', effectiveDate: regDate, from: { status: existing.status }, to: { status: 'regularized' }, status: 'completed', sourceType: 'probation', sourceId: existing.id, operatorId: req.user.id, notes: d.evaluation_notes || '转正办理' });
  return { message: '转正办理成功', status: 'regularized', regularization_date: regDate };
}));

router.post('/probation/:id/extend', auditLog('core_hr', 'extend_probation', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = getProbation(db, req.params.id, orgId);
  const newEnd = req.body?.probation_end;
  if (!newEnd) throw badRequest('请填写延长后的试用期结束日期');
  db.prepare("UPDATE hr_probation SET status = 'extended', probation_end = ?, evaluation_notes = COALESCE(?, evaluation_notes), updated_at = datetime('now') WHERE id = ?")
    .run(newEnd, req.body?.evaluation_notes || null, existing.id);
  db.prepare("UPDATE employees SET probation_end_date = ?, updated_at = datetime('now') WHERE id = ?").run(newEnd, existing.employee_id);
  logEmploymentChange(db, { orgId, employeeId: existing.employee_id, changeType: 'probation_extend', effectiveDate: today(), from: { probation_end: existing.probation_end }, to: { probation_end: newEnd, status: 'extended' }, status: 'completed', sourceType: 'probation', sourceId: existing.id, operatorId: req.user.id, notes: req.body?.evaluation_notes || '延长试用期' });
  return { message: '试用期已延长', status: 'extended', probation_end: newEnd };
}));

router.post('/probation/:id/inquiry', auditLog('core_hr', 'send_probation_inquiry', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = getProbation(db, req.params.id, orgId);
  db.prepare("UPDATE hr_probation SET inquiry_status = 'sent', updated_at = datetime('now') WHERE id = ?").run(existing.id);
  logEmploymentChange(db, { orgId, employeeId: existing.employee_id, changeType: 'probation_inquiry', effectiveDate: today(), to: { inquiry_status: 'sent' }, status: 'pending', sourceType: 'probation', sourceId: existing.id, operatorId: req.user.id, notes: '转正问询已发送' });
  return { message: '转正问询已发送', inquiry_status: 'sent' };
}));

router.post('/probation/:id/inquiry-response', auditLog('core_hr', 'respond_probation_inquiry', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = getProbation(db, req.params.id, orgId);
  const response = String(req.body?.response || '').trim();
  if (!response) throw badRequest('请填写问询回复');
  db.prepare("UPDATE hr_probation SET inquiry_status = 'responded', inquiry_response = ?, updated_at = datetime('now') WHERE id = ?").run(response, existing.id);
  logEmploymentChange(db, { orgId, employeeId: existing.employee_id, changeType: 'probation_inquiry', effectiveDate: today(), to: { inquiry_status: 'responded', response }, status: 'completed', sourceType: 'probation', sourceId: existing.id, operatorId: req.user.id, notes: '转正问询回复' });
  return { message: '问询回复已记录', inquiry_status: 'responded' };
}));

router.post('/probation/:id/terminate', auditLog('core_hr', 'terminate_probation', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = getProbation(db, req.params.id, orgId);
  const leaveDate = req.body?.leave_date || today();
  db.prepare("UPDATE hr_probation SET status = 'terminated', evaluation_notes = COALESCE(?, evaluation_notes), updated_at = datetime('now') WHERE id = ?")
    .run(req.body?.reason || null, existing.id);
  db.prepare("UPDATE employees SET status = 'inactive', employment_status = 'terminated', assignment_status = 'terminated', leave_date = ?, leave_reason = ?, updated_at = datetime('now') WHERE id = ?")
    .run(leaveDate, req.body?.reason || '试用期未通过', existing.employee_id);
  logEmploymentChange(db, { orgId, employeeId: existing.employee_id, changeType: 'probation_terminate', effectiveDate: leaveDate, from: { status: existing.status }, to: { status: 'terminated' }, status: 'completed', sourceType: 'probation', sourceId: existing.id, operatorId: req.user.id, notes: req.body?.reason || '试用期未通过' });
  return { message: '试用期已终止', status: 'terminated' };
}));

module.exports = router;
