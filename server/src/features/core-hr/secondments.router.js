const express = require('express');
const {
  getDb, currentOrgId, uuidv4, today, wrap, badRequest, modulePermission,
  getEmployee, getSecondment, logEmploymentChange,
} = require('./common');
const { auditLog } = require('../../middleware/audit');

const router = express.Router();
router.use(modulePermission('secondments'));

function addLog(db, orgId, secondmentId, eventType, effectiveDate, detail, notes, operatorId) {
  db.prepare(`INSERT INTO hr_secondment_logs (id, org_id, secondment_id, event_type, effective_date, detail_json, notes, operator_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(uuidv4(), orgId, secondmentId, eventType, effectiveDate || today(), JSON.stringify(detail || {}), notes || null, operatorId || null);
}

router.get('/secondments', wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const { status = '', secondment_type = '', keyword = '' } = req.query;
  const extra = [];
  const params = [orgId];
  if (status) { extra.push('s.status = ?'); params.push(status); }
  if (secondment_type) { extra.push('s.secondment_type = ?'); params.push(secondment_type); }
  if (keyword) { extra.push('(e.full_name LIKE ? OR e.employee_no LIKE ? OR s.host_unit LIKE ?)'); params.push(`%${keyword}%`, `%${keyword}%`, `%${keyword}%`); }
  const rows = db.prepare(`SELECT s.*, e.full_name as employee_name, e.employee_no, e.position, d.name as dept_name
    FROM hr_secondments s LEFT JOIN employees e ON e.id = s.employee_id LEFT JOIN departments d ON d.id = e.department_id
    WHERE s.org_id = ?${extra.length ? ' AND ' + extra.join(' AND ') : ''} ORDER BY s.created_at DESC`).all(...params);
  return { data: rows, total: rows.length };
}));

router.get('/secondments/:id', wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const row = getSecondment(db, req.params.id, orgId);
  const logs = db.prepare(`SELECT l.*, u.full_name as operator_name FROM hr_secondment_logs l LEFT JOIN users u ON u.id = l.operator_id
    WHERE l.secondment_id = ? ORDER BY l.created_at DESC`).all(row.id);
  return { ...row, logs };
}));

router.post('/secondments', auditLog('core_hr', 'create_secondment'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const d = req.body || {};
  if (!d.employee_id) throw badRequest('请选择外派员工');
  const emp = getEmployee(db, d.employee_id, orgId);
  if (!d.host_unit) throw badRequest('请填写派驻单位');
  const id = uuidv4();
  db.prepare(`INSERT INTO hr_secondments (id, org_id, employee_id, secondment_type, host_unit, host_department, host_location, start_date, end_date, status, allowance, notes, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?, ?)`).run(
    id, orgId, emp.id, d.secondment_type || 'dispatch', d.host_unit, d.host_department || null, d.host_location || null,
    d.start_date || today(), d.end_date || null, Number(d.allowance) || 0, d.notes || null, req.user.id
  );
  addLog(db, orgId, id, 'create', d.start_date || today(), { host_unit: d.host_unit, host_department: d.host_department }, '创建外派计划', req.user.id);
  logEmploymentChange(db, { orgId, employeeId: emp.id, changeType: 'secondment', effectiveDate: d.start_date || today(), to: { host_unit: d.host_unit, status: 'draft' }, status: 'pending', sourceType: 'secondment', sourceId: id, operatorId: req.user.id, notes: d.notes || '创建外派计划' });
  return { id, message: '外派计划创建成功' };
}));

router.put('/secondments/:id', auditLog('core_hr', 'update_secondment', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = getSecondment(db, req.params.id, orgId);
  if (existing.status === 'returned') throw badRequest('已派返的外派记录不可修改');
  const d = req.body || {};
  db.prepare(`UPDATE hr_secondments SET secondment_type = ?, host_unit = ?, host_department = ?, host_location = ?, start_date = ?, end_date = ?, allowance = ?, notes = ?, updated_at = datetime('now') WHERE id = ?`)
    .run(d.secondment_type ?? existing.secondment_type, d.host_unit ?? existing.host_unit,
      d.host_department !== undefined ? d.host_department : existing.host_department,
      d.host_location !== undefined ? d.host_location : existing.host_location,
      d.start_date ?? existing.start_date, d.end_date !== undefined ? d.end_date : existing.end_date,
      d.allowance !== undefined ? Number(d.allowance) || 0 : existing.allowance,
      d.notes !== undefined ? d.notes : existing.notes, existing.id);
  return { message: '外派信息已更新' };
}));

router.post('/secondments/:id/dispatch', auditLog('core_hr', 'dispatch_secondment', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = getSecondment(db, req.params.id, orgId);
  if (!['draft', 'dispatched'].includes(existing.status)) throw badRequest('当前外派状态不可派出');
  db.prepare("UPDATE hr_secondments SET status = 'dispatched', updated_at = datetime('now') WHERE id = ?").run(existing.id);
  addLog(db, orgId, existing.id, 'dispatch', req.body?.effective_date || existing.start_date, { host_unit: existing.host_unit }, req.body?.notes || '派出管理', req.user.id);
  db.prepare("UPDATE employees SET assignment_type = 'secondment', assignment_status = 'seconded', updated_at = datetime('now') WHERE id = ?").run(existing.employee_id);
  logEmploymentChange(db, { orgId, employeeId: existing.employee_id, changeType: 'secondment', effectiveDate: req.body?.effective_date || existing.start_date, from: { status: existing.status }, to: { status: 'dispatched', host_unit: existing.host_unit }, status: 'pending', sourceType: 'secondment', sourceId: existing.id, operatorId: req.user.id, notes: req.body?.notes || '派出' });
  return { message: '已办理派出', status: 'dispatched' };
}));

router.post('/secondments/:id/station', auditLog('core_hr', 'station_secondment', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = getSecondment(db, req.params.id, orgId);
  if (!['dispatched', 'stationed'].includes(existing.status)) throw badRequest('请先办理派出');
  db.prepare("UPDATE hr_secondments SET status = 'stationed', updated_at = datetime('now') WHERE id = ?").run(existing.id);
  addLog(db, orgId, existing.id, 'station', req.body?.effective_date || today(), { host_unit: existing.host_unit, host_department: existing.host_department }, req.body?.notes || '派驻确认', req.user.id);
  logEmploymentChange(db, { orgId, employeeId: existing.employee_id, changeType: 'secondment', effectiveDate: req.body?.effective_date || today(), from: { status: existing.status }, to: { status: 'stationed' }, status: 'pending', sourceType: 'secondment', sourceId: existing.id, operatorId: req.user.id, notes: req.body?.notes || '派驻' });
  return { message: '已确认派驻', status: 'stationed' };
}));

router.post('/secondments/:id/return', auditLog('core_hr', 'return_secondment', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = getSecondment(db, req.params.id, orgId);
  if (existing.status === 'returned') throw badRequest('该外派已派返');
  const returnDate = req.body?.effective_date || today();
  db.prepare("UPDATE hr_secondments SET status = 'returned', end_date = ?, updated_at = datetime('now') WHERE id = ?").run(returnDate, existing.id);
  addLog(db, orgId, existing.id, 'return', returnDate, { host_unit: existing.host_unit }, req.body?.notes || '派返管理', req.user.id);
  db.prepare("UPDATE employees SET assignment_type = 'primary', assignment_status = 'active', updated_at = datetime('now') WHERE id = ?").run(existing.employee_id);
  logEmploymentChange(db, { orgId, employeeId: existing.employee_id, changeType: 'secondment_return', effectiveDate: returnDate, from: { status: existing.status }, to: { status: 'returned' }, status: 'completed', sourceType: 'secondment', sourceId: existing.id, operatorId: req.user.id, notes: req.body?.notes || '派返' });
  return { message: '已办理派返', status: 'returned' };
}));

router.post('/secondments/:id/change', auditLog('core_hr', 'change_secondment', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = getSecondment(db, req.params.id, orgId);
  if (existing.status === 'returned') throw badRequest('已派返的外派记录不可变更');
  const d = req.body || {};
  const next = {
    host_unit: d.host_unit ?? existing.host_unit,
    host_department: d.host_department !== undefined ? d.host_department : existing.host_department,
    host_location: d.host_location !== undefined ? d.host_location : existing.host_location,
    end_date: d.end_date !== undefined ? d.end_date : existing.end_date,
    allowance: d.allowance !== undefined ? Number(d.allowance) || 0 : existing.allowance,
  };
  db.prepare(`UPDATE hr_secondments SET host_unit = ?, host_department = ?, host_location = ?, end_date = ?, allowance = ?, updated_at = datetime('now') WHERE id = ?`)
    .run(next.host_unit, next.host_department, next.host_location, next.end_date, next.allowance, existing.id);
  addLog(db, orgId, existing.id, 'change', today(), { before: { host_unit: existing.host_unit, host_department: existing.host_department, end_date: existing.end_date, allowance: existing.allowance }, after: next }, d.notes || '外派信息变更', req.user.id);
  logEmploymentChange(db, { orgId, employeeId: existing.employee_id, changeType: 'secondment_change', effectiveDate: today(), from: { host_unit: existing.host_unit, end_date: existing.end_date }, to: next, status: 'completed', sourceType: 'secondment', sourceId: existing.id, operatorId: req.user.id, notes: d.notes || '外派信息变更' });
  return { message: '外派信息已变更', ...next };
}));

router.delete('/secondments/:id', auditLog('core_hr', 'delete_secondment', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = getSecondment(db, req.params.id, orgId);
  if (existing.status !== 'draft') throw badRequest('仅草稿状态的外派计划可删除');
  db.prepare('DELETE FROM hr_secondment_logs WHERE secondment_id = ?').run(existing.id);
  db.prepare('DELETE FROM hr_secondments WHERE id = ?').run(existing.id);
  return { message: '外派计划已删除' };
}));

module.exports = router;
