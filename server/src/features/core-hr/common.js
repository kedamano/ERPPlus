const { getDb } = require('../../database/db');
const { currentOrgId } = require('../../utils/org');
const { requirePermission, requireAnyPermission } = require('../../middleware/auth');
const { v4: uuidv4 } = require('uuid');
const { buildShardKey } = require('../../database/sharding');

const pad = (n) => String(n).padStart(2, '0');
const fmtDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => fmtDate(new Date());
const daysAgo = (n) => fmtDate(new Date(Date.now() - n * 86400000));
const daysLater = (n) => fmtDate(new Date(Date.now() + n * 86400000));

function parseJson(value, fallback) {
  if (value === null || value === undefined || value === '') return fallback;
  if (typeof value === 'object') return value;
  try { return JSON.parse(value); } catch { return fallback; }
}

function wrap(fn) {
  return (req, res) => {
    try {
      const db = getDb();
      const run = req.method === 'GET' ? () => fn(req, res) : db.transaction(() => fn(req, res));
      const result = run();
      if (result !== undefined && !res.headersSent) res.json(result);
    } catch (e) {
      if (!res.headersSent) res.status(e.status || 500).json({ error: e.message || '服务器内部错误' });
    }
  };
}

function badRequest(message, status = 400) {
  const err = new Error(message);
  err.status = status;
  return err;
}

const canWrite = requirePermission('hr');

function modulePermission(moduleKey) {
  return requireAnyPermission('hr', `hr.${moduleKey}`);
}

function hasHrPermission(req) {
  const perms = req.authz?.permissions || [];
  return perms.includes('*') || perms.includes('hr') || perms.includes('hr.*') || perms.includes('hr.self_service');
}

function getEmployee(db, id, orgId) {
  const row = db.prepare(`SELECT e.*, d.name as dept_name, u.full_name as user_name, u.username
    FROM employees e LEFT JOIN departments d ON d.id = e.department_id LEFT JOIN users u ON u.id = e.user_id
    WHERE e.id = ? AND (e.org_id = ? OR e.org_id IS NULL OR e.org_id = '')`).get(id, orgId);
  if (!row) throw badRequest('员工不存在', 404);
  return row;
}

function getOnboarding(db, id, orgId) {
  const row = db.prepare(`SELECT o.*, d.name as dept_name, c.name as candidate_name, b.full_name as buddy_name, m.full_name as mentor_name
    FROM hr_onboarding o LEFT JOIN departments d ON d.id = o.department_id
    LEFT JOIN candidates c ON c.id = o.candidate_id LEFT JOIN users b ON b.id = o.buddy_id LEFT JOIN users m ON m.id = o.mentor_id
    WHERE o.id = ? AND o.org_id = ?`).get(id, orgId);
  if (!row) throw badRequest('入职记录不存在', 404);
  return row;
}

function getProbation(db, id, orgId) {
  const row = db.prepare(`SELECT p.*, e.full_name as employee_name, e.employee_no, e.position, e.department_id, d.name as dept_name, m.full_name as manager_name
    FROM hr_probation p LEFT JOIN employees e ON e.id = p.employee_id LEFT JOIN departments d ON d.id = e.department_id
    LEFT JOIN users m ON m.id = p.manager_id WHERE p.id = ? AND p.org_id = ?`).get(id, orgId);
  if (!row) throw badRequest('试用期记录不存在', 404);
  return row;
}

function getTransfer(db, id, orgId) {
  const row = db.prepare(`SELECT t.*, e.full_name as employee_name, e.employee_no, fd.name as from_dept_name, td.name as to_dept_name
    FROM hr_transfers t LEFT JOIN employees e ON e.id = t.employee_id
    LEFT JOIN departments fd ON fd.id = t.from_department_id LEFT JOIN departments td ON td.id = t.to_department_id
    WHERE t.id = ? AND t.org_id = ?`).get(id, orgId);
  if (!row) throw badRequest('调配记录不存在', 404);
  return row;
}

function getSecondment(db, id, orgId) {
  const row = db.prepare(`SELECT s.*, e.full_name as employee_name, e.employee_no, e.position, d.name as dept_name
    FROM hr_secondments s LEFT JOIN employees e ON e.id = s.employee_id LEFT JOIN departments d ON d.id = e.department_id
    WHERE s.id = ? AND s.org_id = ?`).get(id, orgId);
  if (!row) throw badRequest('外派记录不存在', 404);
  return row;
}

function getContract(db, id, orgId) {
  const row = db.prepare(`SELECT c.*, e.full_name as employee_name, e.employee_no, e.position, d.name as dept_name, t.name as template_name
    FROM hr_contracts c LEFT JOIN employees e ON e.id = c.employee_id LEFT JOIN departments d ON d.id = e.department_id
    LEFT JOIN hr_contract_templates t ON t.id = c.template_id WHERE c.id = ? AND c.org_id = ?`).get(id, orgId);
  if (!row) throw badRequest('合同不存在', 404);
  return row;
}

function getOffboarding(db, id, orgId) {
  const row = db.prepare(`SELECT o.*, e.full_name as employee_name, e.employee_no, e.position, d.name as dept_name
    FROM hr_offboarding o LEFT JOIN employees e ON e.id = o.employee_id LEFT JOIN departments d ON d.id = e.department_id
    WHERE o.id = ? AND o.org_id = ?`).get(id, orgId);
  if (!row) throw badRequest('离职记录不存在', 404);
  return row;
}

function getRequest(db, id, orgId) {
  const row = db.prepare(`SELECT r.*, u.full_name as user_name, e.full_name as employee_name, a.full_name as approver_name
    FROM hr_self_service_requests r LEFT JOIN users u ON u.id = r.user_id LEFT JOIN employees e ON e.id = r.employee_id
    LEFT JOIN users a ON a.id = r.approver_id WHERE r.id = ? AND r.org_id = ?`).get(id, orgId);
  if (!row) throw badRequest('申请不存在', 404);
  return row;
}

function logEmploymentChange(db, { orgId, employeeId, changeType, effectiveDate, from, to, status = 'completed', sourceType, sourceId, operatorId, notes }) {
  const effective = effectiveDate || today();
  db.prepare(`INSERT INTO hr_employment_changes (id, org_id, employee_id, change_type, effective_date, from_json, to_json, status, source_type, source_id, operator_id, notes, shard_key)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
    uuidv4(), orgId, employeeId || null, changeType, effective,
    from ? JSON.stringify(from) : null, to ? JSON.stringify(to) : null,
    status, sourceType || null, sourceId || null, operatorId || null, notes || null, buildShardKey(orgId, effective)
  );
}

function employeeSelect() {
  return `SELECT e.*, d.name as dept_name, u.full_name as user_name, u.username
    FROM employees e LEFT JOIN departments d ON d.id = e.department_id LEFT JOIN users u ON u.id = e.user_id`;
}

module.exports = {
  getDb, currentOrgId, uuidv4, today, daysAgo, daysLater, fmtDate, parseJson, wrap, badRequest, canWrite, modulePermission, hasHrPermission,
  getEmployee, getOnboarding, getProbation, getTransfer, getSecondment, getContract, getOffboarding, getRequest,
  logEmploymentChange, employeeSelect,
};
