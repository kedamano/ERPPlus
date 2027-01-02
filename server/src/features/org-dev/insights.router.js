const express = require('express');
const {
  getDb, currentOrgId, currentYear, parseJson, wrap, headcountUsage, canRead, canReadAny,
} = require('./common');

const router = express.Router();

function computeMetrics(db, orgId, year = currentYear()) {
  const units = db.prepare(`SELECT u.*, l.full_name as leader_name FROM org_units u LEFT JOIN users l ON l.id = u.leader_id WHERE u.org_id = ?`).all(orgId);
  const activeUnits = units.filter(u => u.status === 'active');
  const byType = {};
  for (const u of units) byType[u.unit_type] = (byType[u.unit_type] || 0) + 1;
  const usage = headcountUsage(db, orgId, year);
  const positions = db.prepare(`SELECT p.*, (SELECT COUNT(*) FROM employee_org_assignments a WHERE a.position_id = p.id AND a.status = 'active') as used
    FROM positions p WHERE p.org_id = ?`).all(orgId);
  const activePositions = positions.filter(p => p.status === 'active');
  const vacantPositions = activePositions.filter(p => p.used === 0);
  const openPositions = activePositions.filter(p => p.headcount_limit > 0 && p.used < p.headcount_limit);
  const assignments = db.prepare(`SELECT a.*, us.full_name as user_name, u.name as org_unit_name FROM employee_org_assignments a
    LEFT JOIN users us ON us.id = a.user_id LEFT JOIN org_units u ON u.id = a.org_unit_id
    WHERE a.org_id = ? AND a.status = 'active'`).all(orgId);
  const relations = db.prepare(`SELECT r.*, us.full_name as user_name, m.full_name as manager_name FROM matrix_relations r
    LEFT JOIN users us ON us.id = r.user_id LEFT JOIN users m ON m.id = r.manager_user_id
    WHERE r.org_id = ? AND r.status = 'active'`).all(orgId);
  const jobSystems = db.prepare('SELECT COUNT(*) as cnt FROM job_systems WHERE org_id = ?').get(orgId).cnt;
  const jobPositions = db.prepare('SELECT COUNT(*) as cnt FROM job_positions WHERE org_id = ?').get(orgId).cnt;
  const standardPositions = db.prepare('SELECT COUNT(*) as cnt FROM standard_positions WHERE org_id = ?').get(orgId).cnt;
  const templates = db.prepare('SELECT COUNT(*) as cnt, COALESCE(SUM(usage_count), 0) as usages FROM org_templates WHERE org_id = ?').get(orgId);

  const activeUsers = new Set(assignments.map(a => a.user_id));
  const primaryAssignments = assignments.filter(a => a.is_primary);
  const matrixAssignments = assignments.filter(a => a.assignment_type !== 'admin');
  const managers = new Set();
  const reportCounts = {};
  for (const a of assignments) {
    if (a.reporting_to_user_id) {
      managers.add(a.reporting_to_user_id);
      reportCounts[a.reporting_to_user_id] = (reportCounts[a.reporting_to_user_id] || 0) + 1;
    }
  }
  for (const r of relations) {
    managers.add(r.manager_user_id);
    reportCounts[r.manager_user_id] = (reportCounts[r.manager_user_id] || 0) + 1;
  }
  const reportValues = Object.values(reportCounts);
  const avgSpan = reportValues.length ? Math.round((reportValues.reduce((s, v) => s + v, 0) / reportValues.length) * 100) / 100 : 0;
  const maxSpan = reportValues.length ? Math.max(...reportValues) : 0;
  const orgDepth = units.length ? Math.max(...units.map(u => u.level || 1)) : 0;
  const dualReportingUsers = new Set();
  const relationCountByUser = {};
  for (const r of relations) {
    relationCountByUser[r.user_id] = (relationCountByUser[r.user_id] || 0) + 1;
    if (relationCountByUser[r.user_id] > 1) dualReportingUsers.add(r.user_id);
  }
  const solidDotted = {};
  for (const r of relations) {
    if (!solidDotted[r.user_id]) solidDotted[r.user_id] = new Set();
    solidDotted[r.user_id].add(r.relation_type);
  }
  for (const [uid, types] of Object.entries(solidDotted)) {
    if (types.has('solid') && types.has('dotted')) dualReportingUsers.add(uid);
  }

  const overLimitUnits = usage.rows.filter(r => r.over_limit);
  const inactiveWithAssignments = activeUnits.length ? [] : [];
  const inactiveUnitIds = new Set(units.filter(u => u.status !== 'active').map(u => u.id));
  for (const a of assignments) {
    if (inactiveUnitIds.has(a.org_unit_id)) inactiveWithAssignments.push(a);
  }
  const multiplePrimary = Object.entries(assignments.reduce((acc, a) => {
    if (a.is_primary) {
      if (!acc[a.user_id]) acc[a.user_id] = [];
      acc[a.user_id].push(a);
    }
    return acc;
  }, {})).filter(([, list]) => list.length > 1);
  const overAllocation = Object.entries(assignments.reduce((acc, a) => {
    if (!acc[a.user_id]) acc[a.user_id] = { name: a.user_name, pct: 0 };
    acc[a.user_id].pct += a.allocation_pct || 0;
    return acc;
  }, {})).filter(([, v]) => v.pct > 100);
  const missingPrimary = Object.entries(assignments.reduce((acc, a) => {
    if (!acc[a.user_id]) acc[a.user_id] = { name: a.user_name, hasPrimary: false, hasAdmin: false };
    if (a.is_primary) acc[a.user_id].hasPrimary = true;
    if (a.assignment_type === 'admin') acc[a.user_id].hasAdmin = true;
    return acc;
  }, {})).filter(([, v]) => v.hasAdmin && !v.hasPrimary);

  const alerts = [];
  if (overLimitUnits.length) alerts.push({ type: 'headcount_over_limit', severity: 'high', title: `${overLimitUnits.length} 个组织编制超编`, detail: overLimitUnits.map(u => `${u.org_unit_name} ${u.used_headcount}/${u.approved_headcount}`).join('、') });
  if (multiplePrimary.length) alerts.push({ type: 'multiple_primary', severity: 'high', title: `${multiplePrimary.length} 人存在多个主岗`, detail: multiplePrimary.map(([, list]) => list[0].user_name).join('、') });
  if (overAllocation.length) alerts.push({ type: 'over_allocation', severity: 'high', title: `${overAllocation.length} 人任职分配超过 100%`, detail: overAllocation.map(([, v]) => `${v.name} ${v.pct}%`).join('、') });
  if (missingPrimary.length) alerts.push({ type: 'missing_primary', severity: 'medium', title: `${missingPrimary.length} 人缺少主岗`, detail: missingPrimary.map(([, v]) => v.name).join('、') });
  if (inactiveWithAssignments.length) alerts.push({ type: 'inactive_unit_assignment', severity: 'high', title: `${inactiveWithAssignments.length} 条任职挂在已停用组织`, detail: inactiveWithAssignments.map(a => `${a.user_name} · ${a.org_unit_name}`).join('、') });
  if (vacantPositions.length) alerts.push({ type: 'vacant_positions', severity: 'medium', title: `${vacantPositions.length} 个岗位空缺`, detail: vacantPositions.slice(0, 5).map(p => p.name).join('、') });

  const headcountByUnit = usage.rows.filter(r => r.approved_headcount > 0 || r.used_headcount > 0)
    .sort((a, b) => b.used_headcount - a.used_headcount).slice(0, 10)
    .map(r => ({ org_unit_id: r.org_unit_id, name: r.org_unit_name, unit_type: r.unit_type, approved: r.approved_headcount, used: r.used_headcount, usage_rate: r.usage_rate, over_limit: r.over_limit }));

  return {
    year,
    total_units: units.length,
    active_units: activeUnits.length,
    admin_units: units.filter(u => ['group', 'company', 'branch', 'department'].includes(u.unit_type)).length,
    project_teams: units.filter(u => u.unit_type === 'project').length,
    work_groups: units.filter(u => u.unit_type === 'team').length,
    unit_distribution: byType,
    org_depth: orgDepth,
    headcount: {
      planned: usage.totals.planned_headcount,
      approved: usage.totals.approved_headcount,
      used: usage.totals.used_headcount,
      available: usage.totals.available_headcount,
      utilization: usage.totals.usage_rate,
      over_limit_units: usage.totals.over_limit_units,
    },
    positions: {
      total: positions.length,
      active: activePositions.length,
      vacant: vacantPositions.length,
      open: openPositions.length,
      job_systems: jobSystems,
      job_positions: jobPositions,
      standard_positions: standardPositions,
    },
    matrix: {
      assignments: assignments.length,
      primary_assignments: primaryAssignments.length,
      matrix_assignments: matrixAssignments.length,
      matrix_ratio: assignments.length ? Math.round((matrixAssignments.length / assignments.length) * 10000) / 100 : 0,
      relations: relations.length,
      solid_relations: relations.filter(r => r.relation_type === 'solid').length,
      dotted_relations: relations.filter(r => r.relation_type === 'dotted').length,
      dual_reporting_users: dualReportingUsers.size,
      active_users: activeUsers.size,
      avg_span_of_control: avgSpan,
      max_span_of_control: maxSpan,
      manager_ratio: activeUsers.size ? Math.round((managers.size / activeUsers.size) * 10000) / 100 : 0,
      by_assignment_type: assignments.reduce((acc, a) => { acc[a.assignment_type] = (acc[a.assignment_type] || 0) + 1; return acc; }, {}),
    },
    templates: { count: templates.cnt, usages: templates.usages },
    alerts,
    headcount_by_unit: headcountByUnit,
  };
}

router.get('/insights', canReadAny, wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const year = Number(req.query.year) || currentYear();
  return computeMetrics(db, orgId, year);
}));

router.get('/overview', canReadAny, wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const year = Number(req.query.year) || currentYear();
  return computeMetrics(db, orgId, year);
}));

router.get('/search', canRead('workspace'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const q = String(req.query.q || '').trim();
  if (!q) return { query: '', groups: { units: [], positions: [], job_positions: [], standard_positions: [], users: [], templates: [] }, total: 0 };
  const like = `%${q}%`;
  const units = db.prepare(`SELECT u.id, u.code, u.name, u.unit_type, u.status, l.full_name as leader_name FROM org_units u LEFT JOIN users l ON l.id = u.leader_id
    WHERE u.org_id = ? AND (u.code LIKE ? OR u.name LIKE ? OR u.cost_center LIKE ?) ORDER BY u.level, u.code LIMIT 10`).all(orgId, like, like, like);
  const positions = db.prepare(`SELECT p.id, p.code, p.name, p.status, u.name as org_unit_name FROM positions p LEFT JOIN org_units u ON u.id = p.org_unit_id
    WHERE p.org_id = ? AND (p.code LIKE ? OR p.name LIKE ?) ORDER BY p.code LIMIT 10`).all(orgId, like, like);
  const jobPositions = db.prepare(`SELECT j.id, j.code, j.name, j.level, j.status, s.name as job_system_name FROM job_positions j LEFT JOIN job_systems s ON s.id = j.job_system_id
    WHERE j.org_id = ? AND (j.code LIKE ? OR j.name LIKE ? OR j.level LIKE ?) ORDER BY j.code LIMIT 10`).all(orgId, like, like, like);
  const standardPositions = db.prepare(`SELECT id, code, name, category, level, status FROM standard_positions WHERE org_id = ? AND (code LIKE ? OR name LIKE ? OR category LIKE ?) ORDER BY code LIMIT 10`).all(orgId, like, like, like);
  const users = db.prepare(`SELECT id, username, full_name, email, phone FROM users WHERE full_name LIKE ? OR username LIKE ? OR email LIKE ? ORDER BY full_name LIMIT 10`).all(like, like, like);
  const templates = db.prepare(`SELECT id, code, name, type, status, usage_count FROM org_templates WHERE org_id = ? AND (code LIKE ? OR name LIKE ?) ORDER BY code LIMIT 10`).all(orgId, like, like);
  const groups = { units, positions, job_positions: jobPositions, standard_positions: standardPositions, users, templates };
  const total = Object.values(groups).reduce((s, list) => s + list.length, 0);
  return { query: q, groups, total };
}));

router.get('/workspace/hrbp', canRead('workspace'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const year = Number(req.query.year) || currentYear();
  const metrics = computeMetrics(db, orgId, year);
  const usage = headcountUsage(db, orgId, year);
  const recentChanges = db.prepare(`SELECT h.*, u.full_name as operator_name FROM org_change_logs h LEFT JOIN users u ON u.id = h.operator_id
    WHERE h.org_id = ? ORDER BY h.created_at DESC LIMIT 12`).all(orgId).map(r => ({ ...r, before: parseJson(r.before_json, null), after: parseJson(r.after_json, null) }));
  const openPositions = db.prepare(`SELECT p.id, p.code, p.name, p.headcount_limit, u.name as org_unit_name,
      (SELECT COUNT(*) FROM employee_org_assignments a WHERE a.position_id = p.id AND a.status = 'active') as used
    FROM positions p LEFT JOIN org_units u ON u.id = p.org_unit_id
    WHERE p.org_id = ? AND p.status = 'active' ORDER BY p.code`).all(orgId).filter(p => p.headcount_limit > 0 && p.used < p.headcount_limit);
  const teamUnits = usage.rows.filter(r => r.approved_headcount > 0).sort((a, b) => b.used_headcount - a.used_headcount).slice(0, 8);
  return {
    role: 'hrbp',
    year,
    metrics,
    team_operations: {
      units: metrics.active_units,
      headcount_used: metrics.headcount.used,
      headcount_approved: metrics.headcount.approved,
      open_positions: openPositions.length,
      alerts: metrics.alerts.length,
    },
    team_units: teamUnits,
    open_positions: openPositions,
    recent_changes: recentChanges,
    matrix_assignments: db.prepare(`SELECT a.*, us.full_name as user_name, u.name as org_unit_name FROM employee_org_assignments a
      LEFT JOIN users us ON us.id = a.user_id LEFT JOIN org_units u ON u.id = a.org_unit_id
      WHERE a.org_id = ? AND a.status = 'active' AND a.assignment_type != 'admin' ORDER BY a.created_at DESC LIMIT 10`).all(orgId),
  };
}));

router.get('/workspace/manager', canRead('workspace'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const userId = req.user.id;
  const user = db.prepare('SELECT id, username, full_name, email FROM users WHERE id = ?').get(userId);
  const myAssignments = db.prepare(`SELECT a.*, u.name as org_unit_name, u.unit_type as org_unit_type, p.name as position_name
    FROM employee_org_assignments a LEFT JOIN org_units u ON u.id = a.org_unit_id LEFT JOIN positions p ON p.id = a.position_id
    WHERE a.org_id = ? AND a.user_id = ? AND a.status = 'active' ORDER BY a.is_primary DESC`).all(orgId, userId);
  const myRelations = db.prepare(`SELECT r.*, m.full_name as manager_name, u.name as org_unit_name FROM matrix_relations r
    LEFT JOIN users m ON m.id = r.manager_user_id LEFT JOIN org_units u ON u.id = r.org_unit_id
    WHERE r.org_id = ? AND r.user_id = ? AND r.status = 'active'`).all(orgId, userId);
  const ledUnits = db.prepare(`SELECT u.*, l.full_name as leader_name FROM org_units u LEFT JOIN users l ON l.id = u.leader_id
    WHERE u.org_id = ? AND u.leader_id = ? AND u.status = 'active'`).all(orgId, userId);
  const ledUnitIds = ledUnits.map(u => u.id);
  const teamAssignments = db.prepare(`SELECT a.*, us.full_name as user_name, us.username, u.name as org_unit_name, p.name as position_name
    FROM employee_org_assignments a LEFT JOIN users us ON us.id = a.user_id LEFT JOIN org_units u ON u.id = a.org_unit_id LEFT JOIN positions p ON p.id = a.position_id
    WHERE a.org_id = ? AND a.status = 'active' AND (a.reporting_to_user_id = ? OR a.org_unit_id IN (SELECT id FROM org_units WHERE org_id = ? AND leader_id = ?))
    ORDER BY a.is_primary DESC, us.full_name`).all(orgId, userId, orgId, userId);
  const teamRelations = db.prepare(`SELECT r.*, us.full_name as user_name, u.name as org_unit_name FROM matrix_relations r
    LEFT JOIN users us ON us.id = r.user_id LEFT JOIN org_units u ON u.id = r.org_unit_id
    WHERE r.org_id = ? AND r.manager_user_id = ? AND r.status = 'active'`).all(orgId, userId);
  const usage = headcountUsage(db, orgId, currentYear());
  const ledUsage = usage.rows.filter(r => ledUnitIds.includes(r.org_unit_id));
  const openPositions = db.prepare(`SELECT p.id, p.code, p.name, p.headcount_limit, u.name as org_unit_name,
      (SELECT COUNT(*) FROM employee_org_assignments a WHERE a.position_id = p.id AND a.status = 'active') as used
    FROM positions p LEFT JOIN org_units u ON u.id = p.org_unit_id
    WHERE p.org_id = ? AND p.status = 'active' AND p.org_unit_id IN (SELECT id FROM org_units WHERE org_id = ? AND leader_id = ?)`).all(orgId, orgId, userId)
    .filter(p => p.headcount_limit > 0 && p.used < p.headcount_limit);
  const trainings = db.prepare('SELECT COUNT(*) as cnt FROM trainings').get().cnt;
  const performance = db.prepare('SELECT COUNT(*) as cnt FROM performance_reviews').get().cnt;
  return {
    role: 'manager',
    user,
    my_assignments: myAssignments,
    my_relations: myRelations,
    led_units: ledUnits,
    team_operations: {
      team_members: new Set(teamAssignments.map(a => a.user_id)).size,
      team_assignments: teamAssignments.length,
      led_units: ledUnits.length,
      open_positions: openPositions.length,
      headcount_used: ledUsage.reduce((s, r) => s + r.used_headcount, 0),
      headcount_approved: ledUsage.reduce((s, r) => s + r.approved_headcount, 0),
    },
    team_members: teamAssignments,
    team_relations: teamRelations,
    led_headcount: ledUsage,
    open_positions: openPositions,
    team_enablement: { trainings, performance_reviews: performance },
  };
}));

router.get('/collaboration', canRead('collaboration'), wrap((req) => {
  const db = getDb();
  const count = (sql) => db.prepare(sql).get()?.cnt || 0;
  const modules = [
    { key: 'employee_relations', name: '员工关系', count: count("SELECT COUNT(*) as cnt FROM employees WHERE status = 'active'"), route: '/hr', description: '员工档案、入转调离与员工关系管理' },
    { key: 'payroll', name: '薪酬管理', count: count('SELECT COUNT(*) as cnt FROM employees WHERE salary > 0'), route: '/hr', description: '薪资档案与薪酬核算协同' },
    { key: 'performance', name: '绩效管理', count: count('SELECT COUNT(*) as cnt FROM performance_reviews'), route: '/hr', description: '绩效考核与目标达成' },
    { key: 'training', name: '培训学习', count: count('SELECT COUNT(*) as cnt FROM trainings'), route: '/hr', description: '培训计划与学习发展' },
    { key: 'recruitment', name: '招聘管理', count: count('SELECT COUNT(*) as cnt FROM job_postings') + count('SELECT COUNT(*) as cnt FROM candidates'), route: '/hr', description: '招聘职位与候选人管理' },
    { key: 'talent', name: '人才发展', count: count("SELECT COUNT(*) as cnt FROM employees WHERE status = 'active'"), route: '/hr', description: '人才盘点与继任计划' },
    { key: 'labor_contract', name: '劳动合同', count: count('SELECT COUNT(*) as cnt FROM employees WHERE contract_end IS NOT NULL'), route: '/hr', description: '劳动合同签订与到期提醒' },
    { key: 'attendance', name: '考勤管理', count: 0, route: '/hr', description: '考勤排班与假勤管理（对接 HR 模块）' },
  ];
  return { modules, total: modules.length, linked_modules: ['hr', 'projects', 'finance'] };
}));

router.get('/services', canRead('collaboration'), wrap(() => {
  const dataServices = [
    { key: 'admin_org', name: '行政组织服务', method: 'GET', endpoint: '/api/org-dev/units?unit_type=admin', description: '查询行政组织树、层级与负责人' },
    { key: 'position', name: '岗位服务', method: 'GET', endpoint: '/api/org-dev/positions', description: '查询岗位、汇报关系与在岗人数' },
    { key: 'job_position', name: '职位服务', method: 'GET', endpoint: '/api/org-dev/job-positions', description: '查询多套职位体系下的职位与职级' },
    { key: 'standard_position', name: '标准岗位服务', method: 'GET', endpoint: '/api/org-dev/standard-positions', description: '查询集团标准岗位画像' },
    { key: 'org_team', name: '组织团队服务', method: 'GET', endpoint: '/api/org-dev/units?unit_type=project,team', description: '查询项目团队与工作组' },
    { key: 'headcount', name: '编制服务', method: 'GET', endpoint: '/api/org-dev/headcount/usage', description: '查询编制计划、使用情况与超编预警' },
  ];
  const externalServices = [
    { key: 'industry_benchmark', name: '行业对标接入', method: 'GET', endpoint: '/api/org-dev/external/benchmarks', description: '管理幅度、层级、编制利用率与矩阵化程度行业对标', status: 'connected' },
    { key: 'diagnostics', name: '诊断服务接入', method: 'GET', endpoint: '/api/org-dev/external/diagnostics', description: '组织健康度诊断与改进建议', status: 'connected' },
  ];
  return { data_services: dataServices, external_services: externalServices, total: dataServices.length + externalServices.length };
}));

router.get('/external/benchmarks', canRead('insights'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const metrics = computeMetrics(db, orgId, Number(req.query.year) || currentYear());
  const industry = req.query.industry || 'manufacturing';
  const benchmarks = {
    span_of_control: { label: '平均管理幅度', value: metrics.matrix.avg_span_of_control, benchmark: 6.5, unit: '人', direction: 'higher_better', suggestion: '管理幅度低于 5 时考虑合并团队，高于 9 时增加中间层' },
    org_depth: { label: '组织层级深度', value: metrics.org_depth, benchmark: 4, unit: '层', direction: 'lower_better', suggestion: '层级超过 5 层时建议压缩管理层级' },
    headcount_utilization: { label: '编制利用率', value: metrics.headcount.utilization, benchmark: 85, unit: '%', direction: 'higher_better', suggestion: '编制利用率低于 70% 时关注空编与招聘节奏' },
    matrix_ratio: { label: '矩阵任职占比', value: metrics.matrix.matrix_ratio, benchmark: 30, unit: '%', direction: 'higher_better', suggestion: '矩阵任职占比低于 20% 时推进跨部门项目团队与工作组' },
    manager_ratio: { label: '管理者占比', value: metrics.matrix.manager_ratio, benchmark: 15, unit: '%', direction: 'lower_better', suggestion: '管理者占比高于 20% 时优化管理岗位设置' },
    open_position_rate: { label: '岗位空缺率', value: metrics.positions.active ? Math.round((metrics.positions.vacant / metrics.positions.active) * 10000) / 100 : 0, benchmark: 8, unit: '%', direction: 'lower_better', suggestion: '岗位空缺率高于 15% 时启动招聘与内部调配' },
  };
  const rows = Object.entries(benchmarks).map(([key, b]) => {
    const gap = Math.round((b.value - b.benchmark) * 100) / 100;
    let rating = 'within';
    if (b.direction === 'higher_better') rating = b.value >= b.benchmark ? 'above' : 'below';
    else rating = b.value <= b.benchmark ? 'above' : 'below';
    return { key, ...b, gap, rating };
  });
  const above = rows.filter(r => r.rating === 'above').length;
  return { industry, metrics: { span_of_control: metrics.matrix.avg_span_of_control, org_depth: metrics.org_depth, headcount_utilization: metrics.headcount.utilization, matrix_ratio: metrics.matrix.matrix_ratio, manager_ratio: metrics.matrix.manager_ratio }, rows, summary: { above, within: rows.length - above, total: rows.length, score: Math.round((above / rows.length) * 100) } };
}));

router.get('/external/diagnostics', canRead('insights'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const metrics = computeMetrics(db, orgId, Number(req.query.year) || currentYear());
  const findings = [];
  let score = 100;
  const add = (severity, code, title, detail, suggestion, penalty) => {
    findings.push({ severity, code, title, detail, suggestion });
    score -= penalty;
  };
  if (metrics.org_depth > 4) add('medium', 'org_depth', '管理层级偏深', `当前组织层级 ${metrics.org_depth} 层，高于行业基准 4 层`, '压缩中间管理层，明确各级授权与决策边界', 8);
  if (metrics.headcount.over_limit_units > 0) add('high', 'headcount_over_limit', '存在编制超编', `${metrics.headcount.over_limit_units} 个组织已用人数超过批准编制`, '冻结超编组织新增招聘，启动内部调配或调整编制计划', 15);
  if (metrics.matrix.dual_reporting_users > 0) add('low', 'dual_reporting', '存在矩阵双线汇报', `${metrics.matrix.dual_reporting_users} 人同时存在实线与虚线汇报关系`, '明确实线/虚线汇报的决策权与考核归属，避免多头指挥', 3);
  if (metrics.positions.vacant > 0) add('medium', 'vacant_positions', '存在空缺岗位', `${metrics.positions.vacant} 个岗位尚无在岗人员`, '优先通过内部调配或样板间岗位模板补齐关键岗位', 6);
  if (metrics.matrix.matrix_ratio < 20) add('low', 'low_matrix', '矩阵化程度偏低', `矩阵任职占比 ${metrics.matrix.matrix_ratio}%，低于行业基准 30%`, '围绕重点项目与专项工作设立项目团队/工作组，提升跨部门协同', 5);
  if (metrics.matrix.avg_span_of_control > 8) add('medium', 'wide_span', '管理幅度偏大', `平均管理幅度 ${metrics.matrix.avg_span_of_control} 人，超过 8 人`, '增设小组长或拆分团队，降低管理者负荷', 6);
  if (metrics.headcount.utilization > 95) add('medium', 'headcount_tight', '编制接近满编', `编制利用率 ${metrics.headcount.utilization}%`, '提前启动下一年度编制规划，识别关键岗位继任者', 5);
  if (metrics.alerts.some(a => a.type === 'inactive_unit_assignment')) add('high', 'inactive_unit_assignment', '停用组织仍存在任职', '已停用组织下仍有有效任职记录', '结束停用组织任职或恢复组织启用', 12);
  if (findings.length === 0) add('low', 'healthy', '组织健康度良好', '当前未发现明显组织风险', '保持现有组织与编制节奏，定期复盘', 0);
  return { score: Math.max(0, score), grade: score >= 90 ? 'A' : score >= 75 ? 'B' : score >= 60 ? 'C' : 'D', findings, total: findings.length, metrics: { org_depth: metrics.org_depth, headcount_utilization: metrics.headcount.utilization, matrix_ratio: metrics.matrix.matrix_ratio, avg_span_of_control: metrics.matrix.avg_span_of_control } };
}));

module.exports = router;
