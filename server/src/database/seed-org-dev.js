/**
 * 组织发展云演示数据：集团组织层级、行政组织/项目团队/工作组、
 * 职位体系、岗位、标准岗位、编制计划与规则、矩阵任职与汇报关系、样板间与历史轨迹。
 */
const { v4: uuidv4 } = require('uuid');
const { buildShardKey } = require('./sharding');

function seedOrgDev(db) {
  const pad = (n) => String(n).padStart(2, '0');
  const fmtDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const daysAgo = (n) => fmtDate(new Date(Date.now() - n * 86400000));
  const year = new Date().getFullYear();

  const user = (name) => db.prepare('SELECT id FROM users WHERE username = ?').get(name)?.id || null;
  const admin = user('admin');
  const zhangwei = user('zhangwei');
  const wangfang = user('wangfang');
  const chenjun = user('chenjun');
  const lihua = user('lihua');
  const zhaoming = user('zhaoming');

  const deptRows = db.prepare('SELECT id, name FROM departments').all();
  const dept = (name) => deptRows.find(d => d.name === name)?.id || null;
  const employeeOf = (userId) => db.prepare('SELECT id FROM employees WHERE user_id = ?').get(userId)?.id || null;

  // 集团组织层级：总部为集团根，华东分公司挂靠总部
  db.prepare(`UPDATE organizations SET org_type = 'group', level = 1, path = '/org-hq', leader_id = ?, effective_from = ?, sort_order = 0,
    description = COALESCE(description, 'ERPPlus 集团总部，统筹集团组织发展与矩阵管理') WHERE id = 'org-hq'`).run(admin, daysAgo(3650));
  db.prepare(`UPDATE organizations SET parent_id = 'org-hq', org_type = 'branch', level = 2, path = '/org-hq/org-east', leader_id = ?, effective_from = ?, sort_order = 1,
    description = COALESCE(description, '华东区域分公司，负责华东区域销售与交付') WHERE id = 'org-east'`).run(zhangwei, daysAgo(1200));

  const logChange = (orgId, entityType, entityId, entityName, action, before, after, operatorId, comment) => {
    const effective = fmtDate(new Date());
    db.prepare(`INSERT INTO org_change_logs (id, org_id, entity_type, entity_id, entity_name, action, before_json, after_json, effective_date, operator_id, comment, shard_key)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(uuidv4(), orgId, entityType, entityId, entityName, action, before ? JSON.stringify(before) : null, after ? JSON.stringify(after) : null, effective, operatorId, comment || null, buildShardKey(orgId, effective));
  };

  // ===================== 行政组织 / 项目团队 / 工作组 =====================
  const unitIds = {};
  const insertUnit = db.prepare(`INSERT INTO org_units
    (id, org_id, parent_id, code, name, unit_type, legal_entity_id, department_id, leader_id, cost_center, status, effective_from, effective_to, sort_order, level, path, description, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);

  const addUnit = (key, orgId, parentKey, code, name, unitType, opts = {}) => {
    const id = uuidv4();
    unitIds[key] = id;
    const parentId = parentKey ? unitIds[parentKey] : null;
    const parent = parentId ? db.prepare('SELECT level, path FROM org_units WHERE id = ?').get(parentId) : null;
    const level = parent ? parent.level + 1 : 1;
    const path = parent ? `${parent.path}/${code}` : `/${code}`;
    insertUnit.run(
      id, orgId, parentId, code, name, unitType,
      opts.legalEntityId || orgId, opts.departmentId || null, opts.leaderId || null, opts.costCenter || null,
      opts.status || 'active', opts.effectiveFrom || daysAgo(365), opts.effectiveTo || null,
      opts.sortOrder ?? 0, level, path, opts.description || null, admin
    );
    logChange(orgId, 'org_unit', id, name, 'create', null, { code, name, unit_type: unitType, parent_id: parentId, status: opts.status || 'active' }, admin, '初始化组织架构');
    return id;
  };

  // 总部组织树
  addUnit('group', 'org-hq', null, 'HQ-GROUP', 'ERPPlus 集团总部', 'group', { legalEntityId: 'org-hq', leaderId: admin, costCenter: 'CC-HQ', description: '集团战略与共享职能中心' });
  addUnit('eastRegion', 'org-hq', 'group', 'EAST-REGION', '华东区域公司', 'company', { legalEntityId: 'org-east', leaderId: zhangwei, costCenter: 'CC-EAST', description: '华东区域经营管理主体' });
  addUnit('shBranch', 'org-hq', 'eastRegion', 'SH-BRANCH', '上海分公司', 'branch', { legalEntityId: 'org-hq', leaderId: admin, costCenter: 'CC-SH', description: '上海本地化经营与交付' });
  addUnit('szBranch', 'org-hq', 'eastRegion', 'SZ-BRANCH', '苏州分公司', 'branch', { legalEntityId: 'org-hq', leaderId: zhangwei, costCenter: 'CC-SZ', description: '苏州制造与供应链基地' });
  addUnit('deptZb', 'org-hq', 'shBranch', 'DEPT-ZB', '总经办', 'department', { departmentId: dept('总经办'), leaderId: admin, costCenter: 'CC-ZB', description: '公司总经理办公室' });
  addUnit('deptHr', 'org-hq', 'shBranch', 'DEPT-HR', '人力资源部', 'department', { departmentId: dept('人力资源部'), leaderId: lihua, costCenter: 'CC-HR', description: '招聘、培训、绩效与组织发展' });
  addUnit('deptFin', 'org-hq', 'shBranch', 'DEPT-FIN', '财务部', 'department', { departmentId: dept('财务部'), leaderId: wangfang, costCenter: 'CC-FIN', description: '财务核算、预算与资金管理' });
  addUnit('deptSales', 'org-hq', 'shBranch', 'DEPT-SALES', '销售部', 'department', { departmentId: dept('销售部'), leaderId: chenjun, costCenter: 'CC-SALES', description: '市场开拓与客户经营' });
  addUnit('deptIt', 'org-hq', 'shBranch', 'DEPT-IT', '信息技术部', 'department', { departmentId: dept('信息技术部'), leaderId: zhaoming, costCenter: 'CC-IT', description: 'IT 系统建设与运维' });
  addUnit('deptProd', 'org-hq', 'szBranch', 'DEPT-PROD', '生产部', 'department', { departmentId: dept('生产部'), leaderId: zhaoming, costCenter: 'CC-PROD', description: '产品生产与质量管理' });

  // 项目团队
  addUnit('prjGree', 'org-hq', 'deptSales', 'PRJ-GREE', '格力智能工厂项目组', 'project', { leaderId: zhaoming, costCenter: 'CC-PRJ-GREE', description: '格力智能工厂自动化改造交付团队' });
  addUnit('prjByd', 'org-hq', 'deptSales', 'PRJ-BYD', '比亚迪供应链项目组', 'project', { leaderId: chenjun, costCenter: 'CC-PRJ-BYD', description: '比亚迪供应链系统集成交付团队' });
  addUnit('prjErp', 'org-hq', 'deptIt', 'PRJ-ERP', 'ERP 实施项目组', 'project', { leaderId: zhaoming, costCenter: 'CC-PRJ-ERP', description: '集团 ERP 实施与推广团队' });

  // 工作组
  addUnit('teamFin', 'org-hq', 'deptFin', 'TEAM-FIN', '财务共享工作组', 'team', { leaderId: wangfang, costCenter: 'CC-TEAM-FIN', description: '财务共享中心运营与流程优化' });
  addUnit('teamDigital', 'org-hq', 'group', 'TEAM-DIGITAL', '数字化转型工作组', 'team', { leaderId: admin, costCenter: 'CC-TEAM-DIGITAL', description: '集团数字化转型跨部门工作组' });
  addUnit('teamQuality', 'org-hq', 'deptProd', 'TEAM-QUALITY', '质量攻坚小组', 'team', { leaderId: zhaoming, costCenter: 'CC-TEAM-QUALITY', description: '生产质量提升专项工作组' });

  // 华东分公司组织树
  addUnit('eastHq', 'org-east', null, 'EAST-HQ', '华东分公司', 'branch', { legalEntityId: 'org-east', leaderId: zhangwei, costCenter: 'CC-EAST-HQ', description: '华东分公司本部' });
  addUnit('eastSales', 'org-east', 'eastHq', 'EAST-SALES', '南京销售部', 'department', { leaderId: chenjun, costCenter: 'CC-EAST-SALES', description: '华东区域销售' });
  addUnit('eastDelivery', 'org-east', 'eastHq', 'EAST-DELIVERY', '南京交付部', 'department', { leaderId: zhaoming, costCenter: 'CC-EAST-DELIVERY', description: '华东区域项目交付' });
  addUnit('eastPrj', 'org-east', 'eastHq', 'EAST-PRJ', '华东项目组', 'project', { leaderId: zhaoming, costCenter: 'CC-EAST-PRJ', description: '华东区域重点项目交付团队' });
  addUnit('eastTeam', 'org-east', 'eastHq', 'EAST-TEAM', '华东共享服务组', 'team', { leaderId: wangfang, costCenter: 'CC-EAST-TEAM', description: '华东区域财务共享服务小组' });

  // ===================== 职位体系 =====================
  const insertJobSystem = db.prepare('INSERT INTO job_systems (id, org_id, code, name, description, is_default) VALUES (?, ?, ?, ?, ?, ?)');
  const jsMgmt = uuidv4();
  const jsProf = uuidv4();
  const jsOps = uuidv4();
  insertJobSystem.run(jsMgmt, 'org-hq', 'JS-MGMT', '管理序列', '管理岗位发展通道 M1-M6', 1);
  insertJobSystem.run(jsProf, 'org-hq', 'JS-PROF', '专业序列', '专业与专家发展通道 P1-P8', 0);
  insertJobSystem.run(jsOps, 'org-hq', 'JS-OPS', '操作序列', '一线操作与技能通道 O1-O5', 0);
  const jsEastMgmt = uuidv4();
  insertJobSystem.run(jsEastMgmt, 'org-east', 'JS-MGMT', '管理序列', '华东分公司管理岗位通道', 1);

  // ===================== 职位（Job Position） =====================
  const insertJobPosition = db.prepare('INSERT INTO job_positions (id, org_id, job_system_id, code, name, level, description, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
  const jp = {};
  const addJobPosition = (key, orgId, systemId, code, name, level, description) => {
    const id = uuidv4();
    jp[key] = id;
    insertJobPosition.run(id, orgId, systemId, code, name, level, description || null, 'active');
    logChange(orgId, 'job_position', id, name, 'create', null, { code, name, level }, admin, '初始化职位体系');
    return id;
  };
  addJobPosition('gm', 'org-hq', jsMgmt, 'JP-GM', '总经理', 'M5', '集团/公司经营负责人');
  addJobPosition('finMgr', 'org-hq', jsMgmt, 'JP-FIN-MGR', '财务经理', 'M3', '财务团队负责人');
  addJobPosition('salesMgr', 'org-hq', jsMgmt, 'JP-SALES-MGR', '销售经理', 'M3', '销售团队负责人');
  addJobPosition('prodMgr', 'org-hq', jsMgmt, 'JP-PROD-MGR', '生产主管', 'M2', '生产现场负责人');
  addJobPosition('projMgr', 'org-hq', jsProf, 'JP-PROJ-MGR', '项目经理', 'P4', '项目交付负责人');
  addJobPosition('rdEng', 'org-hq', jsProf, 'JP-RD-ENG', '研发工程师', 'P5', '产品研发与架构');
  addJobPosition('finSpec', 'org-hq', jsProf, 'JP-FIN-SPEC', '财务专员', 'P3', '核算、报销与资金');
  addJobPosition('hrbp', 'org-hq', jsProf, 'JP-HRBP', 'HRBP', 'P4', '业务伙伴与组织发展');
  addJobPosition('operator', 'org-hq', jsOps, 'JP-OP', '生产操作员', 'O2', '一线生产操作');
  addJobPosition('eastGm', 'org-east', jsEastMgmt, 'JP-EAST-GM', '分公司总经理', 'M4', '华东分公司负责人');
  addJobPosition('eastSales', 'org-east', jsEastMgmt, 'JP-EAST-SALES', '销售代表', 'P2', '华东区域销售');

  // ===================== 标准岗位 =====================
  const insertStd = db.prepare('INSERT INTO standard_positions (id, org_id, code, name, category, level, description) VALUES (?, ?, ?, ?, ?, ?, ?)');
  insertStd.run(uuidv4(), 'org-hq', 'STD-FIN-MGR', '标准财务经理', '财务', 'M3', '集团标准财务经理岗位画像');
  insertStd.run(uuidv4(), 'org-hq', 'STD-SALES-MGR', '标准销售经理', '销售', 'M3', '集团标准销售经理岗位画像');
  insertStd.run(uuidv4(), 'org-hq', 'STD-RD-ENG', '标准研发工程师', '研发', 'P5', '集团标准研发工程师岗位画像');
  insertStd.run(uuidv4(), 'org-hq', 'STD-PROJ-MGR', '标准项目经理', '项目管理', 'P4', '集团标准项目经理岗位画像');
  insertStd.run(uuidv4(), 'org-hq', 'STD-HRBP', '标准 HRBP', '人力资源', 'P4', '集团标准 HRBP 岗位画像');

  // ===================== 岗位（Position） =====================
  const insertPosition = db.prepare(`INSERT INTO positions
    (id, org_id, org_unit_id, job_position_id, code, name, reports_to_position_id, headcount_limit, status, effective_from, description)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`);
  const pos = {};
  const addPosition = (key, orgId, unitKey, jobKey, code, name, reportsToKey, limit, description) => {
    const id = uuidv4();
    pos[key] = id;
    insertPosition.run(id, orgId, unitIds[unitKey], jp[jobKey], code, name, reportsToKey ? pos[reportsToKey] : null, limit || 0, daysAgo(300), description || null);
    logChange(orgId, 'position', id, name, 'create', null, { code, name, org_unit_id: unitIds[unitKey], headcount_limit: limit || 0 }, admin, '初始化岗位');
    return id;
  };
  addPosition('gm', 'org-hq', 'deptZb', 'gm', 'POS-GM', '总经理', null, 1, '集团总经理岗位');
  addPosition('finMgr', 'org-hq', 'deptFin', 'finMgr', 'POS-FIN-MGR', '财务经理', 'gm', 1, '财务部负责人');
  addPosition('finSpec', 'org-hq', 'deptFin', 'finSpec', 'POS-FIN-SPEC', '财务专员', 'finMgr', 6, '财务核算与报销');
  addPosition('salesMgr', 'org-hq', 'deptSales', 'salesMgr', 'POS-SALES-MGR', '销售经理', 'gm', 1, '销售部负责人');
  addPosition('salesRep', 'org-hq', 'deptSales', 'eastSales', 'POS-SALES-REP', '销售代表', 'salesMgr', 8, '客户开发与维护');
  addPosition('rdEng', 'org-hq', 'deptIt', 'rdEng', 'POS-RD-ENG', '研发工程师', 'gm', 10, '系统研发与架构');
  addPosition('prodMgr', 'org-hq', 'deptProd', 'prodMgr', 'POS-PROD-MGR', '生产主管', 'gm', 2, '生产现场管理');
  addPosition('projMgr', 'org-hq', 'prjErp', 'projMgr', 'POS-PROJ-MGR', '项目经理', 'gm', 3, '项目交付负责人');
  addPosition('hrbp', 'org-hq', 'deptHr', 'hrbp', 'POS-HRBP', 'HRBP', 'gm', 2, '组织发展与业务伙伴');
  addPosition('eastGm', 'org-east', 'eastHq', 'eastGm', 'POS-EAST-GM', '分公司总经理', null, 1, '华东分公司负责人');
  addPosition('eastSales', 'org-east', 'eastSales', 'eastSales', 'POS-EAST-SALES', '销售代表', 'eastGm', 5, '华东区域销售');

  // ===================== 编制计划与规则 =====================
  const insertPlan = db.prepare('INSERT INTO headcount_plans (id, org_id, org_unit_id, year, planned_headcount, approved_headcount, status, notes, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
  const planIds = {};
  const addPlan = (key, orgId, unitKey, planned, approved, status, notes) => {
    const id = uuidv4();
    planIds[key] = id;
    insertPlan.run(id, orgId, unitIds[unitKey], year, planned, approved, status || 'approved', notes || null, admin);
    logChange(orgId, 'headcount_plan', id, `${year} 年度编制计划`, 'create', null, { org_unit_id: unitIds[unitKey], planned_headcount: planned, approved_headcount: approved, status: status || 'approved' }, admin, '初始化年度编制');
    return id;
  };
  addPlan('group', 'org-hq', 'group', 8, 6, 'approved', '集团总部编制');
  addPlan('eastRegion', 'org-hq', 'eastRegion', 6, 5, 'approved', '区域公司管理层编制');
  addPlan('shBranch', 'org-hq', 'shBranch', 10, 8, 'approved', '上海分公司管理编制');
  addPlan('szBranch', 'org-hq', 'szBranch', 8, 6, 'approved', '苏州分公司管理编制');
  addPlan('deptZb', 'org-hq', 'deptZb', 5, 4, 'approved', '总经办编制');
  addPlan('deptHr', 'org-hq', 'deptHr', 8, 7, 'approved', '人力资源部编制');
  addPlan('deptFin', 'org-hq', 'deptFin', 12, 10, 'approved', '财务部编制');
  addPlan('deptSales', 'org-hq', 'deptSales', 20, 18, 'approved', '销售部编制');
  addPlan('deptIt', 'org-hq', 'deptIt', 25, 22, 'approved', '信息技术部编制');
  addPlan('deptProd', 'org-hq', 'deptProd', 40, 36, 'approved', '生产部编制');
  addPlan('prjGree', 'org-hq', 'prjGree', 12, 10, 'approved', '格力项目组编制');
  addPlan('prjByd', 'org-hq', 'prjByd', 10, 8, 'approved', '比亚迪项目组编制');
  addPlan('prjErp', 'org-hq', 'prjErp', 8, 6, 'approved', 'ERP 实施项目组编制');
  addPlan('teamFin', 'org-hq', 'teamFin', 6, 5, 'approved', '财务共享工作组编制');
  addPlan('teamDigital', 'org-hq', 'teamDigital', 8, 6, 'approved', '数字化转型工作组编制');
  addPlan('teamQuality', 'org-hq', 'teamQuality', 6, 4, 'approved', '质量攻坚小组编制');
  addPlan('eastHq', 'org-east', 'eastHq', 4, 3, 'approved', '华东分公司本部编制');
  addPlan('eastSales', 'org-east', 'eastSales', 10, 8, 'approved', '南京销售部编制');
  addPlan('eastDelivery', 'org-east', 'eastDelivery', 15, 12, 'approved', '南京交付部编制');
  addPlan('eastPrj', 'org-east', 'eastPrj', 8, 6, 'approved', '华东项目组编制');
  addPlan('eastTeam', 'org-east', 'eastTeam', 5, 4, 'approved', '华东共享服务组编制');

  const insertRule = db.prepare('INSERT INTO headcount_rules (id, org_id, name, rule_type, org_unit_id, position_id, condition_json, max_occupancy, enabled, description) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  insertRule.run(uuidv4(), 'org-hq', '集团编制总量控制策略', 'control_strategy', unitIds.group, null, JSON.stringify({ max_total: 120, year, over_limit_action: 'warn' }), 120, 1, '集团年度编制总量不超过 120 人，超编需集团审批');
  insertRule.run(uuidv4(), 'org-hq', '销售部编制上限策略', 'control_strategy', unitIds.deptSales, null, JSON.stringify({ year, freeze_when_full: true }), 20, 1, '销售部编制满编后冻结新增');
  insertRule.run(uuidv4(), 'org-hq', '项目团队占编特殊规则', 'special_occupancy', null, null, JSON.stringify({ assignment_type: 'project', counts_headcount: false, max_allocation_pct: 50 }), 50, 1, '项目团队任职默认不占行政编制，分配比例不超过 50%');
  insertRule.run(uuidv4(), 'org-hq', '财务共享工作组占编规则', 'special_occupancy', unitIds.teamFin, null, JSON.stringify({ assignment_type: 'team', counts_headcount: false }), 0, 1, '工作组任职不占行政编制');
  insertRule.run(uuidv4(), 'org-east', '华东分公司编制总量控制', 'control_strategy', unitIds.eastHq, null, JSON.stringify({ max_total: 40, year }), 40, 1, '华东分公司年度编制总量不超过 40 人');

  // ===================== 矩阵任职与汇报关系 =====================
  const insertAssignment = db.prepare(`INSERT INTO employee_org_assignments
    (id, org_id, user_id, employee_id, org_unit_id, position_id, assignment_type, role, reporting_to_user_id, is_primary, allocation_pct, counts_headcount, start_date, status, matrix_line, notes, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)`);
  const addAssignment = (orgId, userId, unitKey, posKey, type, role, reportTo, primary, pct, counts, line, notes) => {
    const id = uuidv4();
    insertAssignment.run(id, orgId, userId, employeeOf(userId), unitIds[unitKey], posKey ? pos[posKey] : null, type, role || 'member', reportTo || null, primary ? 1 : 0, pct ?? 100, counts ? 1 : 0, daysAgo(180), line || null, notes || null, admin);
    return id;
  };
  addAssignment('org-hq', admin, 'deptZb', 'gm', 'admin', 'leader', null, true, 80, true, 'solid', '集团总经理，行政主岗');
  addAssignment('org-hq', admin, 'teamDigital', null, 'team', 'leader', null, false, 20, false, 'dotted', '数字化转型工作组组长');
  addAssignment('org-hq', zhangwei, 'eastRegion', null, 'admin', 'leader', admin, true, 80, true, 'solid', '华东区域公司负责人');
  addAssignment('org-hq', zhangwei, 'prjGree', null, 'project', 'sponsor', admin, false, 20, false, 'dotted', '格力项目赞助人');
  addAssignment('org-hq', wangfang, 'deptFin', 'finMgr', 'admin', 'leader', admin, true, 70, true, 'solid', '财务部负责人');
  addAssignment('org-hq', wangfang, 'teamFin', null, 'team', 'leader', admin, false, 30, false, 'dotted', '财务共享工作组组长');
  addAssignment('org-hq', chenjun, 'deptSales', 'salesMgr', 'admin', 'leader', zhangwei, true, 60, true, 'solid', '销售部负责人');
  addAssignment('org-hq', chenjun, 'prjGree', null, 'project', 'member', zhaoming, false, 40, false, 'dotted', '格力项目销售接口人');
  addAssignment('org-hq', lihua, 'deptHr', 'hrbp', 'admin', 'leader', admin, true, 80, true, 'solid', '人力资源部负责人');
  addAssignment('org-hq', lihua, 'teamDigital', null, 'team', 'member', admin, false, 20, false, 'dotted', '数字化转型工作组成员');
  addAssignment('org-hq', zhaoming, 'deptIt', 'rdEng', 'admin', 'leader', admin, true, 40, true, 'solid', '信息技术部负责人');
  addAssignment('org-hq', zhaoming, 'prjErp', 'projMgr', 'project', 'leader', admin, false, 30, false, 'dotted', 'ERP 实施项目组组长');
  addAssignment('org-hq', zhaoming, 'teamQuality', null, 'team', 'member', admin, false, 10, false, 'dotted', '质量攻坚小组成员');
  addAssignment('org-hq', zhaoming, 'prjGree', null, 'project', 'leader', chenjun, false, 20, false, 'dotted', '格力项目技术负责人');

  addAssignment('org-east', zhangwei, 'eastHq', 'eastGm', 'admin', 'leader', admin, true, 80, true, 'solid', '华东分公司总经理');
  addAssignment('org-east', zhangwei, 'eastPrj', null, 'project', 'sponsor', admin, false, 20, false, 'dotted', '华东项目组赞助人');
  addAssignment('org-east', admin, 'eastHq', null, 'function', 'reviewer', null, false, 10, false, 'dotted', '集团对华东分公司职能指导');

  const insertRelation = db.prepare(`INSERT INTO matrix_relations (id, org_id, user_id, manager_user_id, relation_type, org_unit_id, start_date, status, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?)`);
  insertRelation.run(uuidv4(), 'org-hq', zhangwei, admin, 'solid', unitIds.eastRegion, daysAgo(180), '华东区域公司向集团总经理汇报');
  insertRelation.run(uuidv4(), 'org-hq', wangfang, admin, 'solid', unitIds.deptFin, daysAgo(180), '财务部向集团总经理汇报');
  insertRelation.run(uuidv4(), 'org-hq', wangfang, zhangwei, 'dotted', unitIds.eastRegion, daysAgo(120), '财务部向华东区域公司虚线汇报');
  insertRelation.run(uuidv4(), 'org-hq', chenjun, zhangwei, 'solid', unitIds.deptSales, daysAgo(180), '销售部向华东区域公司汇报');
  insertRelation.run(uuidv4(), 'org-hq', chenjun, admin, 'dotted', unitIds.teamDigital, daysAgo(90), '销售部参与集团数字化转型虚线汇报');
  insertRelation.run(uuidv4(), 'org-hq', lihua, admin, 'solid', unitIds.deptHr, daysAgo(180), '人力资源部向集团总经理汇报');
  insertRelation.run(uuidv4(), 'org-hq', zhaoming, admin, 'solid', unitIds.deptIt, daysAgo(180), '信息技术部向集团总经理汇报');
  insertRelation.run(uuidv4(), 'org-hq', zhaoming, chenjun, 'dotted', unitIds.prjGree, daysAgo(120), '格力项目技术负责人向项目销售接口人虚线汇报');
  insertRelation.run(uuidv4(), 'org-east', zhangwei, admin, 'solid', unitIds.eastHq, daysAgo(180), '华东分公司向集团总经理汇报');

  // ===================== 样板间 =====================
  const insertTemplate = db.prepare(`INSERT INTO org_templates (id, org_id, code, name, type, description, payload_json, status, usage_count, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`);
  const tplRd = uuidv4();
  const tplSales = uuidv4();
  const tplFin = uuidv4();
  const tplProj = uuidv4();
  insertTemplate.run(tplRd, 'org-hq', 'TPL-ORG-RD', '研发中心组织模板', 'org', '标准研发中心组织架构与岗位配置', JSON.stringify({
    units: [
      { code: 'RD-CENTER', name: '研发中心', unit_type: 'department', description: '研发中心', children: [
        { code: 'RD-PLATFORM', name: '平台研发部', unit_type: 'department' },
        { code: 'RD-PRODUCT', name: '产品研发部', unit_type: 'department' },
      ] },
    ],
    positions: [
      { code: 'RD-DIRECTOR', name: '研发总监', job_position_code: 'JP-RD-ENG', org_unit_code: 'RD-CENTER', headcount_limit: 1 },
      { code: 'RD-ENG', name: '研发工程师', job_position_code: 'JP-RD-ENG', org_unit_code: 'RD-PLATFORM', headcount_limit: 8 },
    ],
  }), 2, admin);
  insertTemplate.run(tplSales, 'org-hq', 'TPL-ORG-SALES', '区域销售团队模板', 'org', '标准区域销售组织与岗位配置', JSON.stringify({
    units: [
      { code: 'SALES-REGION', name: '区域销售部', unit_type: 'department', description: '区域销售', children: [
        { code: 'SALES-KEY', name: '大客户组', unit_type: 'team' },
        { code: 'SALES-CHANNEL', name: '渠道组', unit_type: 'team' },
      ] },
    ],
    positions: [
      { code: 'SALES-DIRECTOR', name: '区域销售总监', job_position_code: 'JP-SALES-MGR', org_unit_code: 'SALES-REGION', headcount_limit: 1 },
      { code: 'SALES-REP', name: '销售代表', job_position_code: 'JP-EAST-SALES', org_unit_code: 'SALES-KEY', headcount_limit: 6 },
    ],
  }), 1, admin);
  insertTemplate.run(tplFin, 'org-hq', 'TPL-POS-FIN', '财务岗位模板', 'position', '标准财务岗位配置', JSON.stringify({
    positions: [
      { code: 'FIN-MGR', name: '财务经理', job_position_code: 'JP-FIN-MGR', headcount_limit: 1 },
      { code: 'FIN-SPEC', name: '财务专员', job_position_code: 'JP-FIN-SPEC', headcount_limit: 4 },
    ],
  }), 3, admin);
  insertTemplate.run(tplProj, 'org-hq', 'TPL-POS-PROJ', '项目经理岗位模板', 'position', '标准项目交付岗位配置', JSON.stringify({
    positions: [
      { code: 'PROJ-MGR', name: '项目经理', job_position_code: 'JP-PROJ-MGR', headcount_limit: 2 },
      { code: 'PROJ-ENG', name: '项目工程师', job_position_code: 'JP-RD-ENG', headcount_limit: 4 },
    ],
  }), 1, admin);

  const insertUsage = db.prepare('INSERT INTO org_template_usages (id, template_id, org_id, applied_by, created_units, created_positions, notes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
  insertUsage.run(uuidv4(), tplRd, 'org-hq', admin, 3, 2, '研发中心组织模板首次应用', daysAgo(60));
  insertUsage.run(uuidv4(), tplRd, 'org-hq', admin, 3, 2, '研发中心组织模板二次应用', daysAgo(20));
  insertUsage.run(uuidv4(), tplSales, 'org-hq', admin, 3, 2, '区域销售团队模板应用', daysAgo(45));
  insertUsage.run(uuidv4(), tplFin, 'org-hq', admin, 0, 2, '财务岗位模板应用', daysAgo(30));
  insertUsage.run(uuidv4(), tplFin, 'org-hq', admin, 0, 2, '财务岗位模板应用', daysAgo(10));
  insertUsage.run(uuidv4(), tplFin, 'org-hq', admin, 0, 2, '财务岗位模板应用', daysAgo(5));
  insertUsage.run(uuidv4(), tplProj, 'org-hq', admin, 0, 2, '项目经理岗位模板应用', daysAgo(15));

  // 历史轨迹示例：一次岗位变更与一次组织信息变更
  const finMgrPos = pos.finMgr;
  logChange('org-hq', 'position', finMgrPos, '财务经理', 'update', { headcount_limit: 1, description: '财务部负责人' }, { headcount_limit: 2, description: '财务部负责人（兼共享中心）' }, admin, '财务共享中心成立，岗位编制调整');
  logChange('org-hq', 'org_unit', unitIds.deptFin, '财务部', 'update', { description: '财务核算、预算与资金管理' }, { description: '财务核算、预算、资金与共享运营管理' }, admin, '财务部职责扩展');
  logChange('org-hq', 'headcount_plan', planIds.deptFin, `${year} 年度编制计划`, 'approve', { status: 'draft' }, { status: 'approved' }, admin, '年度编制计划审批通过');
}

module.exports = { seedOrgDev };
