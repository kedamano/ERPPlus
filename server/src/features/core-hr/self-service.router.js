const express = require('express');
const {
  getDb, currentOrgId, uuidv4, today, parseJson, wrap, badRequest, hasHrPermission,
  getEmployee, getRequest, logEmploymentChange,
} = require('./common');
const { requireAnyPermission } = require('../../middleware/auth');
const { auditLog } = require('../../middleware/audit');

const router = express.Router();

const REQUEST_TYPES = ['regularization', 'transfer', 'resignation', 'info_change'];
const TYPE_TITLES = {
  regularization: '转正申请',
  transfer: '调动申请',
  resignation: '离职申请',
  info_change: '信息变更申请',
};

function myEmployee(db, req, orgId) {
  return db.prepare(`SELECT e.*, d.name as dept_name FROM employees e LEFT JOIN departments d ON d.id = e.department_id
    WHERE e.user_id = ? AND (e.org_id = ? OR e.org_id IS NULL OR e.org_id = '') LIMIT 1`).get(req.user.id, orgId) || null;
}

router.get('/self-service/summary', wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const employee = myEmployee(db, req, orgId);
  const rows = db.prepare('SELECT status, COUNT(*) as cnt FROM hr_self_service_requests WHERE org_id = ? AND user_id = ? GROUP BY status').all(orgId, req.user.id);
  const counts = { pending: 0, approved: 0, rejected: 0, cancelled: 0 };
  for (const r of rows) counts[r.status] = r.cnt;
  return { employee, counts, request_types: REQUEST_TYPES.map(t => ({ type: t, label: TYPE_TITLES[t] })) };
}));

router.get('/self-service/requests', wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const { status = '', request_type = '', all = '' } = req.query;
  const extra = [];
  const params = [orgId];
  if (all === '1' && hasHrPermission(req)) {
    // HR 可查看全部申请
  } else {
    extra.push('r.user_id = ?');
    params.push(req.user.id);
  }
  if (status) { extra.push('r.status = ?'); params.push(status); }
  if (request_type) { extra.push('r.request_type = ?'); params.push(request_type); }
  const rows = db.prepare(`SELECT r.*, u.full_name as user_name, e.full_name as employee_name, a.full_name as approver_name
    FROM hr_self_service_requests r LEFT JOIN users u ON u.id = r.user_id LEFT JOIN employees e ON e.id = r.employee_id
    LEFT JOIN users a ON a.id = r.approver_id
    WHERE r.org_id = ?${extra.length ? ' AND ' + extra.join(' AND ') : ''} ORDER BY r.created_at DESC`).all(...params)
    .map(r => ({ ...r, payload: parseJson(r.payload_json, {}) }));
  return { data: rows, total: rows.length };
}));

router.post('/self-service/requests', auditLog('core_hr', 'create_self_service_request'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const d = req.body || {};
  const type = d.request_type;
  if (!REQUEST_TYPES.includes(type)) throw badRequest('不支持的申请类型');
  const employee = myEmployee(db, req, orgId);
  const payload = d.payload && typeof d.payload === 'object' ? d.payload : {};
  if (type === 'transfer' && !payload.to_department_id && !payload.to_position && !payload.to_legal_entity_id) throw badRequest('请填写调动后的部门、岗位或法人主体');
  if (type === 'resignation' && !payload.last_working_date) throw badRequest('请填写最后工作日');
  if (type === 'info_change' && Object.keys(payload).length === 0) throw badRequest('请填写变更内容');
  const id = uuidv4();
  db.prepare(`INSERT INTO hr_self_service_requests (id, org_id, user_id, employee_id, request_type, title, payload_json, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'pending')`).run(
    id, orgId, req.user.id, employee?.id || null, type, d.title || TYPE_TITLES[type], JSON.stringify(payload)
  );
  return { id, message: '申请已提交', status: 'pending' };
}));

router.post('/self-service/requests/:id/cancel', auditLog('core_hr', 'cancel_self_service_request', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = getRequest(db, req.params.id, orgId);
  if (existing.user_id !== req.user.id && !hasHrPermission(req)) throw badRequest('无权取消该申请', 403);
  if (existing.status !== 'pending') throw badRequest('仅待审批申请可撤回');
  db.prepare("UPDATE hr_self_service_requests SET status = 'cancelled', updated_at = datetime('now') WHERE id = ?").run(existing.id);
  return { message: '申请已撤回', status: 'cancelled' };
}));

router.post('/self-service/requests/:id/approve', requireAnyPermission('hr', 'hr.self_service'), auditLog('core_hr', 'approve_self_service_request', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = getRequest(db, req.params.id, orgId);
  if (existing.status !== 'pending') throw badRequest('该申请已处理');
  if (existing.user_id === req.user.id) throw badRequest('不能审批本人提交的申请', 403);
  const payload = parseJson(existing.payload_json, {});
  const employee = existing.employee_id ? getEmployee(db, existing.employee_id, orgId) : null;
  let result = {};
  if (existing.request_type === 'regularization') {
    const empId = payload.employee_id || existing.employee_id;
    if (!empId) throw badRequest('申请未关联员工');
    const emp = getEmployee(db, empId, orgId);
    const regDate = payload.regularization_date || today();
    db.prepare("UPDATE employees SET employment_status = 'active', regularization_date = ?, updated_at = datetime('now') WHERE id = ?").run(regDate, emp.id);
    db.prepare("UPDATE hr_probation SET status = 'regularized', regularization_date = ?, evaluation_notes = COALESCE(?, evaluation_notes), updated_at = datetime('now') WHERE employee_id = ? AND status IN ('probation', 'extended')")
      .run(regDate, payload.evaluation_notes || null, emp.id);
    logEmploymentChange(db, { orgId, employeeId: emp.id, changeType: 'regularization', effectiveDate: regDate, from: { employment_status: emp.employment_status }, to: { employment_status: 'active' }, status: 'completed', sourceType: 'self_service', sourceId: existing.id, operatorId: req.user.id, notes: payload.evaluation_notes || '自助转正申请通过' });
    result = { employee_id: emp.id, regularization_date: regDate };
  } else if (existing.request_type === 'transfer') {
    if (!employee) throw badRequest('申请未关联员工');
    const transferId = uuidv4();
    db.prepare(`INSERT INTO hr_transfers (id, org_id, employee_id, transfer_type, from_department_id, to_department_id,
        from_legal_entity_id, to_legal_entity_id, from_position, to_position, effective_date, status, reason, notes, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'approved', ?, ?, ?)`).run(
      transferId, orgId, employee.id, payload.transfer_type || 'internal', employee.department_id || null,
      payload.to_department_id || employee.department_id || null, employee.legal_entity_id || null,
      payload.to_legal_entity_id || employee.legal_entity_id || null, employee.position || null,
      payload.to_position || employee.position || null, payload.effective_date || today(),
      payload.reason || existing.title, '由自助申请审批通过生成', req.user.id
    );
    logEmploymentChange(db, { orgId, employeeId: employee.id, changeType: 'transfer', effectiveDate: payload.effective_date || today(), from: { department_id: employee.department_id, position: employee.position }, to: { department_id: payload.to_department_id || employee.department_id, position: payload.to_position || employee.position }, status: 'pending', sourceType: 'self_service', sourceId: existing.id, operatorId: req.user.id, notes: '自助调动申请通过' });
    result = { transfer_id: transferId };
  } else if (existing.request_type === 'resignation') {
    if (!employee) throw badRequest('申请未关联员工');
    const offId = uuidv4();
    db.prepare(`INSERT INTO hr_offboarding (id, org_id, employee_id, apply_date, last_working_date, leave_type, reason, status, handover_status, exit_interview_status, notes, created_by)
      VALUES (?, ?, ?, ?, ?, 'voluntary', ?, 'approved', 'pending', 'pending', ?, ?)`).run(
      offId, orgId, employee.id, today(), payload.last_working_date || today(), payload.reason || existing.title, '由自助离职申请审批通过生成', req.user.id
    );
    logEmploymentChange(db, { orgId, employeeId: employee.id, changeType: 'offboarding', effectiveDate: payload.last_working_date || today(), to: { status: 'approved' }, status: 'pending', sourceType: 'self_service', sourceId: existing.id, operatorId: req.user.id, notes: '自助离职申请通过' });
    result = { offboarding_id: offId };
  } else if (existing.request_type === 'info_change') {
    if (!employee) throw badRequest('申请未关联员工');
    const allowed = ['phone', 'email', 'address', 'emergency_contact', 'emergency_contact_phone', 'bank_account', 'marital_status'];
    const fields = Object.keys(payload).filter(k => allowed.includes(k));
    if (fields.length > 0) {
      db.prepare(`UPDATE employees SET ${fields.map(f => `${f} = ?`).join(', ')}, updated_at = datetime('now') WHERE id = ?`).run(...fields.map(f => payload[f]), employee.id);
    }
    logEmploymentChange(db, { orgId, employeeId: employee.id, changeType: 'info_change', effectiveDate: today(), from: Object.fromEntries(fields.map(f => [f, employee[f]])), to: Object.fromEntries(fields.map(f => [f, payload[f]])), status: 'completed', sourceType: 'self_service', sourceId: existing.id, operatorId: req.user.id, notes: '自助信息变更通过' });
    result = { employee_id: employee.id, fields };
  }
  db.prepare("UPDATE hr_self_service_requests SET status = 'approved', approver_id = ?, approved_at = datetime('now'), approval_notes = ?, updated_at = datetime('now') WHERE id = ?")
    .run(req.user.id, req.body?.notes || null, existing.id);
  return { message: '申请已通过', status: 'approved', ...result };
}));

router.post('/self-service/requests/:id/reject', requireAnyPermission('hr', 'hr.self_service'), auditLog('core_hr', 'reject_self_service_request', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = getRequest(db, req.params.id, orgId);
  if (existing.status !== 'pending') throw badRequest('该申请已处理');
  if (existing.user_id === req.user.id) throw badRequest('不能审批本人提交的申请', 403);
  db.prepare("UPDATE hr_self_service_requests SET status = 'rejected', approver_id = ?, approved_at = datetime('now'), approval_notes = ?, updated_at = datetime('now') WHERE id = ?")
    .run(req.user.id, req.body?.notes || null, existing.id);
  return { message: '申请已驳回', status: 'rejected' };
}));

module.exports = router;
