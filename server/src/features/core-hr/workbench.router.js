const express = require('express');
const {
  getDb, currentOrgId, uuidv4, today, daysAgo, daysLater, parseJson, wrap, badRequest, modulePermission,
  getOnboarding, logEmploymentChange,
} = require('./common');
const { auditLog } = require('../../middleware/audit');

const router = express.Router();
router.use(['/workbench', '/team-members', '/department-reports'], modulePermission('workbench'));
router.use('/analytics', modulePermission('analytics'));
router.use(['/risk', '/blacklist'], modulePermission('risk'));
router.use('/basic', modulePermission('basic'));

const CONFIG_TYPES = {
  hr_org: '人事管理组织',
  legal_entity: '法律实体',
  employer_unit: '用人单位',
  employment_type: '用工关系类型',
  employment_status: '用工关系状态',
  assignment_type: '任职类型',
  assignment_status: '任职状态',
  country_region: '国家地区',
  employee_group: '员工组',
  view_scheme: '多视图方案',
  collection_config: '人员信息采集配置',
  esign_service: '电子签署服务',
};

function employeeRows(db, orgId) {
  return db.prepare(`SELECT e.*, d.name as dept_name FROM employees e LEFT JOIN departments d ON d.id = e.department_id
    WHERE (e.org_id = ? OR e.org_id IS NULL OR e.org_id = '')`).all(orgId);
}

router.get('/workbench', wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const employees = employeeRows(db, orgId);
  const active = employees.filter(e => e.status === 'active');
  const hrDept = db.prepare("SELECT id FROM departments WHERE name = '人力资源部'").get();
  const teamMembers = hrDept ? employees.filter(e => e.department_id === hrDept.id) : employees.slice(0, 8);
  const reports = db.prepare(`SELECT o.*, d.name as dept_name FROM hr_onboarding o LEFT JOIN departments d ON d.id = o.department_id
    WHERE o.org_id = ? AND o.status IN ('approved', 'reported') ORDER BY o.planned_hire_date ASC`).all(orgId);
  const pendingOnboarding = db.prepare("SELECT COUNT(*) as cnt FROM hr_onboarding WHERE org_id = ? AND status NOT IN ('completed', 'rejected')").get(orgId).cnt;
  const pendingProbation = db.prepare("SELECT COUNT(*) as cnt FROM hr_probation WHERE org_id = ? AND status IN ('probation', 'extended')").get(orgId).cnt;
  const expiringContracts = db.prepare("SELECT COUNT(*) as cnt FROM hr_contracts WHERE org_id = ? AND status IN ('active', 'expiring') AND end_date IS NOT NULL AND end_date <= ?").get(orgId, daysLater(30)).cnt;
  const pendingRequests = db.prepare("SELECT COUNT(*) as cnt FROM hr_self_service_requests WHERE org_id = ? AND status = 'pending'").get(orgId).cnt;
  const openRisks = db.prepare("SELECT COUNT(*) as cnt FROM hr_risk_events WHERE org_id = ? AND status = 'open'").get(orgId).cnt;
  const pendingOffboarding = db.prepare("SELECT COUNT(*) as cnt FROM hr_offboarding WHERE org_id = ? AND status IN ('pending', 'approved')").get(orgId).cnt;
  const recentChanges = db.prepare(`SELECT c.*, e.full_name as employee_name FROM hr_employment_changes c LEFT JOIN employees e ON e.id = c.employee_id
    WHERE c.org_id = ? ORDER BY c.created_at DESC LIMIT 10`).all(orgId);
  const todos = [
    { key: 'onboarding', label: '待办理入职', count: pendingOnboarding, route: '/hr-suite?module=onboarding', icon: 'fa-solid fa-user-plus' },
    { key: 'probation', label: '试用期待转正', count: pendingProbation, route: '/hr-suite?module=probation', icon: 'fa-solid fa-hourglass-half' },
    { key: 'contract', label: '合同即将到期', count: expiringContracts, route: '/hr-suite?module=contracts', icon: 'fa-solid fa-file-signature' },
    { key: 'request', label: '自助申请待审批', count: pendingRequests, route: '/hr-suite?module=self-service', icon: 'fa-solid fa-inbox' },
    { key: 'offboarding', label: '离职待办理', count: pendingOffboarding, route: '/hr-suite?module=offboarding', icon: 'fa-solid fa-user-minus' },
    { key: 'risk', label: '用工风险待处理', count: openRisks, route: '/hr-suite?module=risk', icon: 'fa-solid fa-shield-halved' },
  ];
  return {
    stats: {
      total_employees: employees.length,
      active_employees: active.length,
      probation_employees: employees.filter(e => e.employment_status === 'probation').length,
      intern_employees: employees.filter(e => e.employment_type === 'intern').length,
      non_employees: employees.filter(e => e.employment_type === 'non_employee').length,
      new_hires_30d: employees.filter(e => e.hire_date && e.hire_date >= daysAgo(30)).length,
      pending_onboarding: pendingOnboarding,
      pending_probation: pendingProbation,
      expiring_contracts: expiringContracts,
      pending_requests: pendingRequests,
      open_risks: openRisks,
      pending_offboarding: pendingOffboarding,
    },
    team_members: teamMembers.map(e => ({ id: e.id, employee_no: e.employee_no, full_name: e.full_name, position: e.position, dept_name: e.dept_name, employment_status: e.employment_status, phone: e.phone })),
    department_reports: reports,
    todos,
    recent_changes: recentChanges,
  };
}));

router.get('/team-members', wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const employees = employeeRows(db, orgId);
  const hrDept = db.prepare("SELECT id FROM departments WHERE name = '人力资源部'").get();
  const rows = hrDept ? employees.filter(e => e.department_id === hrDept.id) : employees;
  return { data: rows, total: rows.length };
}));

router.get('/department-reports', wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const rows = db.prepare(`SELECT o.*, d.name as dept_name, b.full_name as buddy_name, m.full_name as mentor_name
    FROM hr_onboarding o LEFT JOIN departments d ON d.id = o.department_id
    LEFT JOIN users b ON b.id = o.buddy_id LEFT JOIN users m ON m.id = o.mentor_id
    WHERE o.org_id = ? AND o.status IN ('approved', 'reported') ORDER BY o.planned_hire_date ASC`).all(orgId);
  return { data: rows, total: rows.length };
}));

router.post('/department-reports/:id/receive', auditLog('core_hr', 'receive_department_report', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = getOnboarding(db, req.params.id, orgId);
  if (existing.status === 'completed') throw badRequest('该入职已完成');
  if (existing.info_status !== 'approved') throw badRequest('信息审核通过后才能接收报到');
  db.prepare("UPDATE hr_onboarding SET status = 'reported', updated_at = datetime('now') WHERE id = ?").run(existing.id);
  logEmploymentChange(db, { orgId, employeeId: existing.employee_id, changeType: 'onboarding', effectiveDate: today(), from: { status: existing.status }, to: { status: 'reported' }, status: 'pending', sourceType: 'onboarding', sourceId: existing.id, operatorId: req.user.id, notes: '部门报到接收' });
  return { message: '部门报到已接收', status: 'reported' };
}));

// ===================== 分析洞察 =====================
router.get('/analytics/structure', wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const employees = employeeRows(db, orgId);
  const active = employees.filter(e => e.status === 'active');
  const groupBy = (list, keyFn) => list.reduce((acc, item) => {
    const key = keyFn(item) || '未设置';
    acc[key] = (acc[key] || 0) + 1;
    return acc;
  }, {});
  const tenureBands = { '1年以内': 0, '1-3年': 0, '3-5年': 0, '5年以上': 0 };
  const now = new Date();
  for (const e of active) {
    if (!e.hire_date) continue;
    const years = (now.getTime() - new Date(e.hire_date).getTime()) / (365.25 * 86400000);
    if (years < 1) tenureBands['1年以内'] += 1;
    else if (years < 3) tenureBands['1-3年'] += 1;
    else if (years < 5) tenureBands['3-5年'] += 1;
    else tenureBands['5年以上'] += 1;
  }
  const ageBands = { '25岁以下': 0, '25-30岁': 0, '31-40岁': 0, '40岁以上': 0, '未知': 0 };
  for (const e of active) {
    if (!e.birth_date) { ageBands['未知'] += 1; continue; }
    const age = (now.getTime() - new Date(e.birth_date).getTime()) / (365.25 * 86400000);
    if (age < 25) ageBands['25岁以下'] += 1;
    else if (age <= 30) ageBands['25-30岁'] += 1;
    else if (age <= 40) ageBands['31-40岁'] += 1;
    else ageBands['40岁以上'] += 1;
  }
  return {
    total: employees.length,
    active: active.length,
    by_dept: groupBy(active, e => e.dept_name),
    by_employment_type: groupBy(employees, e => e.employment_type),
    by_employment_status: groupBy(employees, e => e.employment_status),
    by_gender: groupBy(active, e => e.gender),
    by_employee_group: groupBy(active, e => e.employee_group),
    by_tenure: tenureBands,
    by_age: ageBands,
  };
}));

router.get('/analytics/flow', wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const months = [];
  const now = new Date();
  for (let i = 5; i >= 0; i -= 1) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    months.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  }
  const changes = db.prepare('SELECT * FROM hr_employment_changes WHERE org_id = ?').all(orgId);
  const types = ['hire', 'onboarding', 'regularization', 'transfer', 'secondment', 'offboarding', 'info_change', 'contract_sign'];
  const series = months.map(month => {
    const row = { month };
    for (const t of types) row[t] = changes.filter(c => c.change_type === t && String(c.effective_date || c.created_at || '').startsWith(month)).length;
    return row;
  });
  const totals = {};
  for (const t of types) totals[t] = changes.filter(c => c.change_type === t).length;
  return { months, series, totals, total_changes: changes.length };
}));

router.get('/analytics/attrition', wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const employees = employeeRows(db, orgId);
  const active = employees.filter(e => e.status === 'active');
  const terminated = employees.filter(e => e.employment_status === 'terminated' || e.status === 'inactive');
  const offboardings = db.prepare(`SELECT o.*, e.full_name as employee_name, d.name as dept_name FROM hr_offboarding o
    LEFT JOIN employees e ON e.id = o.employee_id LEFT JOIN departments d ON d.id = e.department_id WHERE o.org_id = ?`).all(orgId);
  const lastYear = daysAgo(365);
  const recentTerminated = terminated.filter(e => !e.leave_date || e.leave_date >= lastYear);
  const turnoverRate = employees.length ? Math.round((recentTerminated.length / employees.length) * 10000) / 100 : 0;
  const byDept = {};
  for (const e of recentTerminated) {
    const key = e.dept_name || '未分配';
    if (!byDept[key]) byDept[key] = { dept: key, terminated: 0, total: 0, rate: 0 };
    byDept[key].terminated += 1;
  }
  for (const e of employees) {
    const key = e.dept_name || '未分配';
    if (!byDept[key]) byDept[key] = { dept: key, terminated: 0, total: 0, rate: 0 };
    byDept[key].total += 1;
  }
  const byDeptRows = Object.values(byDept).map(d => ({ ...d, rate: d.total ? Math.round((d.terminated / d.total) * 10000) / 100 : 0 })).sort((a, b) => b.rate - a.rate);
  const byReason = {};
  for (const o of offboardings) {
    const key = o.reason || '未填写';
    byReason[key] = (byReason[key] || 0) + 1;
  }
  const riskList = [];
  for (const p of db.prepare(`SELECT p.*, e.full_name as employee_name, e.employee_no FROM hr_probation p LEFT JOIN employees e ON e.id = p.employee_id
    WHERE p.org_id = ? AND p.status IN ('probation', 'extended') AND p.probation_end IS NOT NULL AND p.probation_end <= ?`).all(orgId, daysLater(30))) {
    riskList.push({ type: 'probation_due', employee_name: p.employee_name, employee_no: p.employee_no, date: p.probation_end, detail: '试用期即将到期，请安排转正评估' });
  }
  for (const c of db.prepare(`SELECT c.*, e.full_name as employee_name, e.employee_no FROM hr_contracts c LEFT JOIN employees e ON e.id = c.employee_id
    WHERE c.org_id = ? AND c.status IN ('active', 'expiring') AND c.end_date IS NOT NULL AND c.end_date <= ?`).all(orgId, daysLater(30))) {
    riskList.push({ type: 'contract_due', employee_name: c.employee_name, employee_no: c.employee_no, date: c.end_date, detail: '劳动合同即将到期，请及时续签或终止' });
  }
  for (const o of offboardings.filter(x => x.status === 'pending')) {
    riskList.push({ type: 'resignation_pending', employee_name: o.employee_name, employee_no: o.employee_no, date: o.last_working_date, detail: '离职申请待审批' });
  }
  return {
    total_employees: employees.length,
    active_employees: active.length,
    terminated_employees: terminated.length,
    recent_terminated: recentTerminated.length,
    turnover_rate: turnoverRate,
    by_dept: byDeptRows,
    by_reason: Object.entries(byReason).map(([reason, count]) => ({ reason, count })),
    risk_list: riskList,
  };
}));

// ===================== 用工风控 =====================
router.get('/risk', wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const events = db.prepare(`SELECT r.*, e.full_name as employee_name FROM hr_risk_events r LEFT JOIN employees e ON e.id = r.related_employee_id
    WHERE r.org_id = ? ORDER BY CASE r.severity WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END, r.created_at DESC`).all(orgId);
  const computed = [];
  for (const c of db.prepare(`SELECT c.*, e.full_name as employee_name FROM hr_contracts c LEFT JOIN employees e ON e.id = c.employee_id
    WHERE c.org_id = ? AND c.status IN ('active', 'expiring') AND c.end_date IS NOT NULL AND c.end_date <= ?`).all(orgId, daysLater(30))) {
    computed.push({ id: `computed-contract-${c.id}`, risk_type: 'compliance', severity: 'high', title: `劳动合同即将到期：${c.employee_name || c.contract_no}`, detail: `合同 ${c.contract_no} 将于 ${c.end_date} 到期，请及时续签或终止。`, related_employee_id: c.employee_id, employee_name: c.employee_name, status: 'open', computed: true });
  }
  for (const p of db.prepare(`SELECT p.*, e.full_name as employee_name FROM hr_probation p LEFT JOIN employees e ON e.id = p.employee_id
    WHERE p.org_id = ? AND p.status IN ('probation', 'extended') AND p.probation_end IS NOT NULL AND p.probation_end <= ?`).all(orgId, daysLater(30))) {
    computed.push({ id: `computed-probation-${p.id}`, risk_type: 'transaction', severity: 'medium', title: `试用期即将到期：${p.employee_name || ''}`, detail: `试用期将于 ${p.probation_end} 到期，请安排转正评估。`, related_employee_id: p.employee_id, employee_name: p.employee_name, status: 'open', computed: true });
  }
  const pendingRequests = db.prepare("SELECT COUNT(*) as cnt FROM hr_self_service_requests WHERE org_id = ? AND status = 'pending'").get(orgId).cnt;
  if (pendingRequests > 0) {
    computed.push({ id: 'computed-pending-requests', risk_type: 'transaction', severity: 'medium', title: `${pendingRequests} 笔自助申请待审批`, detail: '请及时处理员工转正、调动、离职与信息变更申请。', status: 'open', computed: true });
  }
  const blacklist = db.prepare("SELECT * FROM hr_blacklist WHERE org_id = ? AND status = 'active' ORDER BY created_at DESC").all(orgId);
  const employees = employeeRows(db, orgId);
  for (const b of blacklist) {
    const hit = employees.find(e => (b.id_card && e.id_card === b.id_card) || (b.phone && e.phone === b.phone));
    if (hit) computed.push({ id: `computed-blacklist-${b.id}`, risk_type: 'blacklist', severity: 'high', title: `黑名单命中：${hit.full_name}`, detail: `员工 ${hit.full_name}（${hit.employee_no}）命中黑名单：${b.reason || '无原因'}`, related_employee_id: hit.id, employee_name: hit.full_name, status: 'open', computed: true });
  }
  const data = [...events, ...computed];
  const summary = {
    total: data.length,
    open: data.filter(x => x.status === 'open').length,
    high: data.filter(x => x.severity === 'high').length,
    medium: data.filter(x => x.severity === 'medium').length,
    low: data.filter(x => x.severity === 'low').length,
    by_type: data.reduce((acc, x) => { acc[x.risk_type] = (acc[x.risk_type] || 0) + 1; return acc; }, {}),
    blacklist_count: blacklist.length,
  };
  return { data, total: data.length, summary, blacklist };
}));

router.post('/risk', auditLog('core_hr', 'create_risk_event'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const d = req.body || {};
  if (!d.title) throw badRequest('请填写风险标题');
  const id = uuidv4();
  db.prepare(`INSERT INTO hr_risk_events (id, org_id, risk_type, severity, title, detail, related_employee_id, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'open')`).run(id, orgId, d.risk_type || 'compliance', d.severity || 'medium', d.title, d.detail || null, d.related_employee_id || null);
  return { id, message: '风险事件已创建' };
}));

router.post('/risk/:id/resolve', auditLog('core_hr', 'resolve_risk_event', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = db.prepare('SELECT * FROM hr_risk_events WHERE id = ? AND org_id = ?').get(req.params.id, orgId);
  if (!existing) throw badRequest('风险事件不存在', 404);
  db.prepare("UPDATE hr_risk_events SET status = 'resolved', resolved_at = datetime('now') WHERE id = ?").run(existing.id);
  return { message: '风险事件已处理', status: 'resolved' };
}));

router.get('/blacklist', wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const rows = db.prepare('SELECT * FROM hr_blacklist WHERE org_id = ? ORDER BY created_at DESC').all(orgId);
  return { data: rows, total: rows.length };
}));

router.post('/blacklist', auditLog('core_hr', 'create_blacklist'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const d = req.body || {};
  if (!d.name) throw badRequest('请填写黑名单姓名');
  const id = uuidv4();
  db.prepare(`INSERT INTO hr_blacklist (id, org_id, name, id_card, phone, reason, source, status, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?)`).run(id, orgId, d.name, d.id_card || null, d.phone || null, d.reason || null, d.source || '手工录入', req.user.id);
  return { id, message: '黑名单已添加' };
}));

router.delete('/blacklist/:id', auditLog('core_hr', 'delete_blacklist', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = db.prepare('SELECT * FROM hr_blacklist WHERE id = ? AND org_id = ?').get(req.params.id, orgId);
  if (!existing) throw badRequest('黑名单记录不存在', 404);
  db.prepare('DELETE FROM hr_blacklist WHERE id = ?').run(existing.id);
  return { message: '黑名单已移除' };
}));

// ===================== 人事业务基础服务 =====================
router.get('/basic/configs', wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const { config_type = '', enabled = '' } = req.query;
  const extra = [];
  const params = [orgId];
  if (config_type) { extra.push('config_type = ?'); params.push(config_type); }
  if (enabled !== '') { extra.push('enabled = ?'); params.push(enabled === '1' || enabled === 'true' ? 1 : 0); }
  const rows = db.prepare(`SELECT * FROM hr_basic_configs WHERE org_id = ?${extra.length ? ' AND ' + extra.join(' AND ') : ''} ORDER BY config_type, sort_order, code`).all(...params)
    .map(r => ({ ...r, extra: parseJson(r.extra_json, {}) }));
  const summary = rows.reduce((acc, r) => { acc[r.config_type] = (acc[r.config_type] || 0) + 1; return acc; }, {});
  return { data: rows, total: rows.length, summary, types: CONFIG_TYPES };
}));

router.post('/basic/configs', auditLog('core_hr', 'create_basic_config'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const d = req.body || {};
  const configType = String(d.config_type || '').trim();
  const code = String(d.code || '').trim().toUpperCase();
  const name = String(d.name || '').trim();
  if (!configType || !code || !name) throw badRequest('配置类型、编码与名称不能为空');
  if (db.prepare('SELECT 1 FROM hr_basic_configs WHERE org_id = ? AND config_type = ? AND code = ?').get(orgId, configType, code)) throw badRequest('配置编码已存在');
  const id = uuidv4();
  db.prepare(`INSERT INTO hr_basic_configs (id, org_id, config_type, code, name, description, extra_json, enabled, sort_order)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(id, orgId, configType, code, name, d.description || null, JSON.stringify(d.extra || {}), d.enabled === false ? 0 : 1, Number(d.sort_order) || 0);
  return { id, message: '基础配置创建成功' };
}));

router.put('/basic/configs/:id', auditLog('core_hr', 'update_basic_config', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = db.prepare('SELECT * FROM hr_basic_configs WHERE id = ? AND org_id = ?').get(req.params.id, orgId);
  if (!existing) throw badRequest('基础配置不存在', 404);
  const d = req.body || {};
  db.prepare(`UPDATE hr_basic_configs SET name = ?, description = ?, extra_json = ?, enabled = ?, sort_order = ?, updated_at = datetime('now') WHERE id = ?`)
    .run(d.name ?? existing.name, d.description !== undefined ? d.description : existing.description,
      JSON.stringify(d.extra !== undefined ? d.extra : parseJson(existing.extra_json, {})),
      d.enabled === undefined ? existing.enabled : (d.enabled ? 1 : 0), d.sort_order !== undefined ? Number(d.sort_order) || 0 : existing.sort_order, existing.id);
  return { message: '基础配置已更新' };
}));

router.delete('/basic/configs/:id', auditLog('core_hr', 'delete_basic_config', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = db.prepare('SELECT * FROM hr_basic_configs WHERE id = ? AND org_id = ?').get(req.params.id, orgId);
  if (!existing) throw badRequest('基础配置不存在', 404);
  db.prepare('DELETE FROM hr_basic_configs WHERE id = ?').run(existing.id);
  return { message: '基础配置已删除' };
}));

router.get('/basic/outputs', wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const count = (sql, ...params) => db.prepare(sql).get(...params)?.cnt || 0;
  const activeEmployees = count("SELECT COUNT(*) as cnt FROM employees WHERE status = 'active' AND (org_id = ? OR org_id IS NULL OR org_id = '')", orgId);
  const salaryEmployees = count("SELECT COUNT(*) as cnt FROM employees WHERE salary > 0 AND (org_id = ? OR org_id IS NULL OR org_id = '')", orgId);
  const modules = [
    { key: 'attendance', name: '工时假勤', count: activeEmployees, description: '在职员工考勤、排班与假勤管理', route: '/hr' },
    { key: 'payroll', name: '薪资发放', count: salaryEmployees, description: '薪资档案与薪酬发放协同', route: '/hr' },
    { key: 'talent', name: '人才发展', count: activeEmployees, description: '人才盘点、继任与职业发展', route: '/hr' },
    { key: 'performance', name: '绩效管理', count: count('SELECT COUNT(*) as cnt FROM performance_reviews'), description: '绩效考核与目标达成', route: '/hr' },
    { key: 'training', name: '培训学习', count: count('SELECT COUNT(*) as cnt FROM trainings'), description: '培训计划与学习发展', route: '/hr' },
    { key: 'internal_recruitment', name: '内部应聘', count: count("SELECT COUNT(*) as cnt FROM candidates WHERE stage IN ('applied', 'screening', 'interview', 'offer')"), description: '内部岗位机会与应聘流程', route: '/hr' },
  ];
  const templates = count('SELECT COUNT(*) as cnt FROM hr_contract_templates WHERE org_id = ?', orgId);
  const configs = count('SELECT COUNT(*) as cnt FROM hr_basic_configs WHERE org_id = ?', orgId);
  return { modules, total: modules.length, templates_count: templates, configs_count: configs };
}));

module.exports = router;
