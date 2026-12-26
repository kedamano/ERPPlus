const express = require('express');
const {
  getDb, currentOrgId, uuidv4, today, daysLater, parseJson, wrap, badRequest, modulePermission,
  getOnboarding, logEmploymentChange,
} = require('./common');
const { auditLog } = require('../../middleware/audit');

const router = express.Router();
router.use(modulePermission('onboarding'));

router.get('/onboarding', wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const { status = '', info_status = '', keyword = '' } = req.query;
  const extra = [];
  const params = [orgId];
  if (status) { extra.push('o.status = ?'); params.push(status); }
  if (info_status) { extra.push('o.info_status = ?'); params.push(info_status); }
  if (keyword) { extra.push('(o.name LIKE ? OR o.phone LIKE ? OR o.email LIKE ? OR o.position LIKE ?)'); params.push(`%${keyword}%`, `%${keyword}%`, `%${keyword}%`, `%${keyword}%`); }
  const rows = db.prepare(`SELECT o.*, d.name as dept_name, c.name as candidate_name, b.full_name as buddy_name, m.full_name as mentor_name, e.full_name as employee_name
    FROM hr_onboarding o LEFT JOIN departments d ON d.id = o.department_id LEFT JOIN candidates c ON c.id = o.candidate_id
    LEFT JOIN users b ON b.id = o.buddy_id LEFT JOIN users m ON m.id = o.mentor_id LEFT JOIN employees e ON e.id = o.employee_id
    WHERE o.org_id = ?${extra.length ? ' AND ' + extra.join(' AND ') : ''} ORDER BY o.created_at DESC`).all(...params)
    .map(r => ({ ...r, info: parseJson(r.info_json, {}) }));
  const candidates = db.prepare(`SELECT c.*, j.title as job_title, j.department_id, d.name as dept_name
    FROM candidates c LEFT JOIN job_postings j ON j.id = c.job_id LEFT JOIN departments d ON d.id = j.department_id
    WHERE c.stage IN ('offer', 'hired') ORDER BY c.created_at DESC`).all();
  return { data: rows, total: rows.length, candidates };
}));

router.get('/onboarding/candidates', wrap(() => {
  const db = getDb();
  const rows = db.prepare(`SELECT c.*, j.title as job_title, j.department_id, d.name as dept_name
    FROM candidates c LEFT JOIN job_postings j ON j.id = c.job_id LEFT JOIN departments d ON d.id = j.department_id
    ORDER BY c.created_at DESC`).all();
  return { data: rows, total: rows.length };
}));

router.get('/onboarding/:id', wrap((req) => {
  const db = getDb();
  const row = getOnboarding(db, req.params.id, currentOrgId(req));
  return { ...row, info: parseJson(row.info_json, {}) };
}));

router.post('/onboarding', auditLog('core_hr', 'create_onboarding'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const d = req.body || {};
  let candidate = null;
  if (d.candidate_id) {
    candidate = db.prepare('SELECT * FROM candidates WHERE id = ?').get(d.candidate_id);
    if (!candidate) throw badRequest('候选人不存在', 404);
  }
  const name = String(d.name || candidate?.name || '').trim();
  if (!name) throw badRequest('请填写入职人员姓名');
  const id = uuidv4();
  db.prepare(`INSERT INTO hr_onboarding (id, org_id, candidate_id, name, phone, email, department_id, position, planned_hire_date,
      status, info_status, info_json, buddy_id, mentor_id, notes, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_appointment', 'pending', ?, ?, ?, ?, ?)`).run(
    id, orgId, d.candidate_id || null, name, d.phone || candidate?.phone || null, d.email || candidate?.email || null,
    d.department_id || null, d.position || null, d.planned_hire_date || today(),
    JSON.stringify(d.info || {}), d.buddy_id || null, d.mentor_id || null, d.notes || null, req.user.id
  );
  if (candidate && candidate.stage !== 'hired') db.prepare("UPDATE candidates SET stage = 'offer' WHERE id = ?").run(candidate.id);
  logEmploymentChange(db, { orgId, employeeId: null, changeType: 'onboarding', effectiveDate: d.planned_hire_date || today(), to: { name, status: 'pending_appointment' }, status: 'pending', sourceType: 'onboarding', sourceId: id, operatorId: req.user.id, notes: '创建入职记录' });
  return { id, name, message: '入职记录创建成功' };
}));

router.put('/onboarding/:id', auditLog('core_hr', 'update_onboarding', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = getOnboarding(db, req.params.id, orgId);
  const d = req.body || {};
  const info = d.info !== undefined ? d.info : parseJson(existing.info_json, {});
  db.prepare(`UPDATE hr_onboarding SET name = ?, phone = ?, email = ?, department_id = ?, position = ?, planned_hire_date = ?,
      appointment_date = ?, appointment_time = ?, appointment_location = ?, info_json = ?, buddy_id = ?, mentor_id = ?, notes = ?, updated_at = datetime('now')
    WHERE id = ?`).run(
    d.name ?? existing.name, d.phone ?? existing.phone, d.email ?? existing.email,
    d.department_id !== undefined ? (d.department_id || null) : existing.department_id,
    d.position !== undefined ? d.position : existing.position,
    d.planned_hire_date ?? existing.planned_hire_date,
    d.appointment_date !== undefined ? (d.appointment_date || null) : existing.appointment_date,
    d.appointment_time !== undefined ? (d.appointment_time || null) : existing.appointment_time,
    d.appointment_location !== undefined ? (d.appointment_location || null) : existing.appointment_location,
    JSON.stringify(info), d.buddy_id !== undefined ? (d.buddy_id || null) : existing.buddy_id,
    d.mentor_id !== undefined ? (d.mentor_id || null) : existing.mentor_id, d.notes !== undefined ? d.notes : existing.notes, existing.id
  );
  return { message: '入职信息已更新' };
}));

router.post('/onboarding/:id/appointment', auditLog('core_hr', 'appointment_onboarding', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = getOnboarding(db, req.params.id, orgId);
  const d = req.body || {};
  const appointmentDate = d.appointment_date || existing.appointment_date || daysLater(3);
  db.prepare(`UPDATE hr_onboarding SET appointment_date = ?, appointment_time = ?, appointment_location = ?, status = 'appointed', updated_at = datetime('now') WHERE id = ?`)
    .run(appointmentDate, d.appointment_time || existing.appointment_time || '09:30', d.appointment_location || existing.appointment_location || '上海总部 3F 人力资源部', existing.id);
  logEmploymentChange(db, { orgId, employeeId: existing.employee_id, changeType: 'onboarding', effectiveDate: appointmentDate, from: { status: existing.status }, to: { status: 'appointed' }, status: 'pending', sourceType: 'onboarding', sourceId: existing.id, operatorId: req.user.id, notes: '入职预约' });
  return { message: '入职预约成功', appointment_date: appointmentDate, status: 'appointed' };
}));

router.post('/onboarding/:id/collect', auditLog('core_hr', 'collect_onboarding_info', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = getOnboarding(db, req.params.id, orgId);
  const info = { ...parseJson(existing.info_json, {}), ...(req.body?.info || {}) };
  db.prepare(`UPDATE hr_onboarding SET info_json = ?, info_status = 'submitted', status = 'checking', updated_at = datetime('now') WHERE id = ?`)
    .run(JSON.stringify(info), existing.id);
  logEmploymentChange(db, { orgId, employeeId: existing.employee_id, changeType: 'onboarding', effectiveDate: today(), from: { info_status: existing.info_status }, to: { info_status: 'submitted' }, status: 'pending', sourceType: 'onboarding', sourceId: existing.id, operatorId: req.user.id, notes: '信息采集提交' });
  return { message: '信息采集已提交', info_status: 'submitted', status: 'checking' };
}));

router.post('/onboarding/:id/review', auditLog('core_hr', 'review_onboarding_info', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = getOnboarding(db, req.params.id, orgId);
  const decision = req.body?.decision || 'approve';
  if (!['approve', 'reject'].includes(decision)) throw badRequest('审核结果只能是 approve 或 reject');
  const infoStatus = decision === 'approve' ? 'approved' : 'rejected';
  const status = decision === 'approve' ? 'approved' : 'rejected';
  db.prepare(`UPDATE hr_onboarding SET info_status = ?, status = ?, notes = COALESCE(?, notes), updated_at = datetime('now') WHERE id = ?`)
    .run(infoStatus, status, req.body?.notes || null, existing.id);
  logEmploymentChange(db, { orgId, employeeId: existing.employee_id, changeType: 'onboarding', effectiveDate: today(), from: { status: existing.status }, to: { status }, status: decision === 'approve' ? 'pending' : 'rejected', sourceType: 'onboarding', sourceId: existing.id, operatorId: req.user.id, notes: req.body?.notes || '信息审核' });
  return { message: decision === 'approve' ? '信息审核通过' : '信息审核已退回', info_status: infoStatus, status };
}));

router.post('/onboarding/:id/report', auditLog('core_hr', 'report_onboarding', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = getOnboarding(db, req.params.id, orgId);
  if (existing.info_status !== 'approved') throw badRequest('信息审核通过后才能部门报到');
  db.prepare("UPDATE hr_onboarding SET status = 'reported', updated_at = datetime('now') WHERE id = ?").run(existing.id);
  logEmploymentChange(db, { orgId, employeeId: existing.employee_id, changeType: 'onboarding', effectiveDate: today(), from: { status: existing.status }, to: { status: 'reported' }, status: 'pending', sourceType: 'onboarding', sourceId: existing.id, operatorId: req.user.id, notes: '部门报到' });
  return { message: '部门报到已接收', status: 'reported' };
}));

router.post('/onboarding/:id/guide', auditLog('core_hr', 'send_onboarding_guide', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = getOnboarding(db, req.params.id, orgId);
  db.prepare("UPDATE hr_onboarding SET guide_sent = 1, guide_sent_at = datetime('now'), updated_at = datetime('now') WHERE id = ?").run(existing.id);
  logEmploymentChange(db, { orgId, employeeId: existing.employee_id, changeType: 'onboarding', effectiveDate: today(), to: { guide_sent: 1 }, status: 'pending', sourceType: 'onboarding', sourceId: existing.id, operatorId: req.user.id, notes: '入职指引推送' });
  return { message: '入职指引已推送', guide_sent: 1 };
}));

router.post('/onboarding/:id/complete', auditLog('core_hr', 'complete_onboarding', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = getOnboarding(db, req.params.id, orgId);
  if (existing.employee_id) {
    db.prepare("UPDATE hr_onboarding SET status = 'completed', updated_at = datetime('now') WHERE id = ?").run(existing.id);
    return { message: '入职办理已完成', employee_id: existing.employee_id, status: 'completed' };
  }
  if (existing.info_status !== 'approved') throw badRequest('信息审核通过后才能完成入职办理');
  const info = parseJson(existing.info_json, {});
  const empId = uuidv4();
  const empNo = req.body?.employee_no || ('EMP' + String(Date.now()).slice(-6));
  const hireDate = req.body?.hire_date || existing.planned_hire_date || today();
  const probationEnd = req.body?.probation_end_date || daysLater(90);
  db.prepare(`INSERT INTO employees (id, employee_no, full_name, gender, birth_date, id_card, phone, email, department_id, position, hire_date,
      contract_type, contract_end, salary, status, address, emergency_contact, notes, org_id, employment_type, employment_status,
      assignment_type, assignment_status, legal_entity_id, employer_unit_id, employee_group, nationality, work_location,
      probation_end_date, contract_start, contract_status, education, marital_status, bank_account, emergency_contact_phone)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, 'employee', 'probation', 'primary', 'active', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
    empId, empNo, existing.name, info.gender || null, info.birth_date || null, info.id_card || null,
    existing.phone, existing.email, existing.department_id, existing.position, hireDate,
    req.body?.contract_type || 'fulltime', req.body?.contract_end || probationEnd, Number(info.salary) || 0,
    info.address || null, info.emergency_contact || null, existing.notes || null, orgId,
    req.body?.legal_entity_id || orgId, req.body?.employer_unit_id || 'EMP-HQ', info.employee_group || 'PROF',
    info.nationality || '中国', info.work_location || '上海', probationEnd, hireDate, 'active',
    info.education || null, info.marital_status || null, info.bank_account || null, info.emergency_contact_phone || null
  );
  db.prepare("UPDATE hr_onboarding SET employee_id = ?, status = 'completed', updated_at = datetime('now') WHERE id = ?").run(empId, existing.id);
  const probationId = uuidv4();
  db.prepare(`INSERT INTO hr_probation (id, org_id, employee_id, probation_start, probation_end, probation_months, status, inquiry_status, manager_id)
    VALUES (?, ?, ?, ?, ?, 3, 'probation', 'pending', ?)`).run(probationId, orgId, empId, hireDate, probationEnd, existing.mentor_id || null);
  logEmploymentChange(db, { orgId, employeeId: empId, changeType: 'onboarding', effectiveDate: hireDate, to: { employee_no: empNo, name: existing.name, status: 'completed' }, status: 'completed', sourceType: 'onboarding', sourceId: existing.id, operatorId: req.user.id, notes: '入职办理完成' });
  return { message: '入职办理完成，已创建员工档案', employee_id: empId, employee_no: empNo, probation_id: probationId, status: 'completed' };
}));

router.delete('/onboarding/:id', auditLog('core_hr', 'delete_onboarding', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = getOnboarding(db, req.params.id, orgId);
  if (existing.employee_id) throw badRequest('已关联员工档案的入职记录不可删除');
  db.prepare('DELETE FROM hr_onboarding WHERE id = ?').run(existing.id);
  return { message: '入职记录已删除' };
}));

module.exports = router;
