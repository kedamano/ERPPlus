/**
 * 核心人力云演示数据：入职、试用转正、调配、外派、劳动合同、离职、
 * 人员信息、自助申请、分析洞察、用工风控与人事基础服务。
 */
const { v4: uuidv4 } = require('uuid');
const { buildShardKey } = require('./sharding');

function seedCoreHr(db) {
  const existing = db.prepare('SELECT COUNT(*) as cnt FROM hr_basic_configs').get();
  if (existing.cnt > 0) return;

  const pad = (n) => String(n).padStart(2, '0');
  const fmtDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const daysAgo = (n) => fmtDate(new Date(Date.now() - n * 86400000));
  const daysLater = (n) => fmtDate(new Date(Date.now() + n * 86400000));

  const user = (name) => db.prepare('SELECT id FROM users WHERE username = ?').get(name)?.id || null;
  const admin = user('admin');
  const lihua = user('lihua');
  const zhangwei = user('zhangwei');
  const wangfang = user('wangfang');
  const chenjun = user('chenjun');
  const zhaoming = user('zhaoming');

  const deptRows = db.prepare('SELECT id, name FROM departments').all();
  const dept = (name) => deptRows.find(d => d.name === name)?.id || null;
  const empByNo = (no) => db.prepare('SELECT id, full_name FROM employees WHERE employee_no = ?').get(no);
  const candidateByName = (name) => db.prepare('SELECT id, name, email, phone FROM candidates WHERE name = ?').get(name);

  // 关联员工与用户账号（既有种子员工未写 user_id）
  db.prepare(`UPDATE employees SET user_id = (SELECT id FROM users WHERE users.email = employees.email)
    WHERE user_id IS NULL AND EXISTS (SELECT 1 FROM users WHERE users.email = employees.email)`).run();

  // 扩展既有员工档案
  const updateEmp = db.prepare(`UPDATE employees SET org_id = 'org-hq', employment_type = ?, employment_status = ?,
    assignment_type = ?, assignment_status = ?, legal_entity_id = ?, employer_unit_id = ?, employee_group = ?,
    nationality = '中国', work_location = ?, probation_end_date = ?, regularization_date = ?, contract_start = ?,
    contract_no = ?, contract_status = ?, education = ?, marital_status = ? WHERE employee_no = ?`);
  const existingProfiles = [
    ['EMP001', 'employee', 'active', 'primary', 'active', 'org-hq', 'EMP-HQ', 'MGMT', '上海', null, '2020-04-01', '2020-01-01', 'HT-2020-001', 'active', '硕士', '已婚'],
    ['EMP002', 'employee', 'active', 'primary', 'active', 'org-hq', 'EMP-HQ', 'PROF', '上海', null, '2020-06-01', '2020-03-01', 'HT-2020-002', 'active', '本科', '已婚'],
    ['EMP003', 'employee', 'active', 'primary', 'active', 'org-hq', 'EMP-HQ', 'PROF', '上海', null, '2020-06-15', '2020-03-15', 'HT-2020-003', 'active', '本科', '已婚'],
    ['EMP004', 'employee', 'active', 'primary', 'active', 'org-hq', 'EMP-HQ', 'PROF', '上海', null, '2020-08-01', '2020-05-01', 'HT-2020-004', 'active', '本科', '已婚'],
    ['EMP005', 'employee', 'active', 'primary', 'active', 'org-hq', 'EMP-HQ', 'PROF', '上海', null, '2021-04-01', '2021-01-01', 'HT-2021-005', 'active', '硕士', '已婚'],
    ['EMP006', 'employee', 'active', 'primary', 'active', 'org-hq', 'EMP-HQ', 'PROF', '上海', daysAgo(90), daysAgo(90), '2021-06-01', 'HT-2021-006', 'active', '本科', '未婚'],
    ['EMP007', 'employee', 'probation', 'primary', 'active', 'org-hq', 'EMP-HQ', 'PROF', '上海', daysLater(30), null, '2022-03-01', 'HT-2022-007', 'expiring', '本科', '未婚'],
    ['EMP008', 'employee', 'active', 'primary', 'active', 'org-hq', 'EMP-HQ', 'OPS', '苏州', null, '2021-12-01', '2021-09-01', 'HT-2021-008', 'active', '大专', '已婚'],
  ];
  for (const p of existingProfiles) updateEmp.run(...p.slice(1), p[0]);

  // 新增实习生 / 非雇员 / 离职员工
  const insertEmp = db.prepare(`INSERT INTO employees
    (id, user_id, employee_no, full_name, gender, birth_date, id_card, phone, email, department_id, position, hire_date,
     contract_type, contract_end, salary, status, address, emergency_contact, notes, org_id, employment_type,
     employment_status, assignment_type, assignment_status, legal_entity_id, employer_unit_id, employee_group,
     nationality, work_location, probation_end_date, regularization_date, leave_date, leave_reason, contract_start,
     contract_no, contract_status, education, marital_status, bank_account, emergency_contact_phone)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'org-hq', ?, ?, ?, ?, ?, ?, ?, '中国', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const internId = uuidv4();
  insertEmp.run(internId, null, 'EMP009', '林晓', '女', '2003-05-12', '310101200305120028', '13800000010', 'linxiao@erp.com',
    dept('人力资源部'), '招聘实习生', daysAgo(20), 'intern', daysLater(70), 4000, 'active', '上海市浦东新区', '林建国', '实习生',
    'intern', 'probation', 'primary', 'active', 'org-hq', 'EMP-HQ', 'INTERN', '上海', daysLater(70), null, null, null,
    daysAgo(20), 'HT-2026-009', 'active', '本科', '未婚', '6222021000000000009', '13900000010');
  const nonEmpId = uuidv4();
  insertEmp.run(nonEmpId, null, 'EMP010', '周顾问', '男', '1980-08-20', '310101198008200015', '13800000011', 'zhouguwen@example.com',
    dept('总经办'), '管理顾问', daysAgo(90), 'contract', daysLater(180), 0, 'active', '上海市静安区', '周太太', '外部管理顾问',
    'non_employee', 'active', 'primary', 'active', 'org-hq', 'EMP-HQ', 'PROF', '上海', null, null, null, null,
    daysAgo(90), 'HT-2026-010', 'active', '硕士', '已婚', '6222021000000000010', '13900000011');
  const leftEmpId = uuidv4();
  insertEmp.run(leftEmpId, null, 'EMP011', '郑凯', '男', '1995-11-03', '310101199511030031', '13800000012', 'zhengkai@erp.com',
    dept('销售部'), '销售代表', daysAgo(500), 'fulltime', daysAgo(15), 9000, 'inactive', '上海市闵行区', '郑父', '已离职',
    'employee', 'terminated', 'primary', 'terminated', 'org-hq', 'EMP-HQ', 'PROF', '上海', null, null, daysAgo(15), '个人发展',
    daysAgo(500), 'HT-2024-011', 'terminated', '本科', '未婚', '6222021000000000011', '13900000012');

  const emp = {
    zhangwei: empByNo('EMP001'), lihua: empByNo('EMP002'), wangfang: empByNo('EMP003'), chenjun: empByNo('EMP004'),
    zhaoming: empByNo('EMP005'), liuyang: empByNo('EMP006'), sunjing: empByNo('EMP007'), zhouqiang: empByNo('EMP008'),
    linxiao: { id: internId, full_name: '林晓' }, zhouguwen: { id: nonEmpId, full_name: '周顾问' }, zhengkai: { id: leftEmpId, full_name: '郑凯' },
  };

  const logChange = (employeeId, changeType, effectiveDate, from, to, status = 'completed', sourceType = null, sourceId = null, notes = null) => {
    db.prepare(`INSERT INTO hr_employment_changes (id, org_id, employee_id, change_type, effective_date, from_json, to_json, status, source_type, source_id, operator_id, notes, shard_key)
      VALUES (?, 'org-hq', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      uuidv4(), employeeId, changeType, effectiveDate, from ? JSON.stringify(from) : null, to ? JSON.stringify(to) : null,
      status, sourceType, sourceId, admin, notes, buildShardKey('org-hq', effectiveDate)
    );
  };

  // ===================== 入职管理 =====================
  const insertOnboarding = db.prepare(`INSERT INTO hr_onboarding
    (id, org_id, candidate_id, employee_id, name, phone, email, department_id, position, planned_hire_date,
     appointment_date, appointment_time, appointment_location, status, info_status, info_json, guide_sent, guide_sent_at,
     buddy_id, mentor_id, notes, created_by)
    VALUES (?, 'org-hq', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const onboardings = [
    ['林晓峰', 'pending_appointment', 'pending', daysLater(7), null, null, null, 0, null, null, null, '高级前端工程师候选人，待预约入职'],
    ['陈思雨', 'appointed', 'collecting', daysLater(5), daysLater(3), '10:00', '上海总部 3F 人力资源部', 0, null, lihua, lihua, '已预约入职，待完成信息采集'],
    ['王浩然', 'checking', 'submitted', daysLater(2), daysAgo(1), '14:00', '上海总部 3F 人力资源部', 1, daysAgo(1), lihua, chenjun, '销售经理候选人，信息审核中'],
  ];
  for (const [name, status, infoStatus, planned, apptDate, apptTime, apptLoc, guideSent, guideAt, buddy, mentor, notes] of onboardings) {
    const c = candidateByName(name);
    const id = uuidv4();
    insertOnboarding.run(id, c?.id || null, null, name, c?.phone || null, c?.email || null,
      name === '王浩然' ? dept('销售部') : dept('信息技术部'), name === '王浩然' ? '销售经理' : '高级前端工程师',
      planned, apptDate, apptTime, apptLoc, status, infoStatus, JSON.stringify({ source: '招聘候选人', candidate_name: name }),
      guideSent, guideAt, buddy, mentor, notes, lihua);
    logChange(null, 'onboarding', planned, null, { name, status }, 'pending', 'onboarding', id, notes);
  }
  const onboardSun = uuidv4();
  insertOnboarding.run(onboardSun, null, emp.sunjing.id, '孙静', '13800000008', 'sunjing@erp.com', dept('人力资源部'), 'HR专员',
    daysAgo(300), daysAgo(300), '09:30', '上海总部 3F 人力资源部', 'completed', 'approved',
    JSON.stringify({ source: '内部推荐', education: '本科' }), 1, daysAgo(300), lihua, lihua, '已完成入职', lihua);
  const onboardLiu = uuidv4();
  insertOnboarding.run(onboardLiu, null, emp.liuyang.id, '刘洋', '13800000007', 'liuyang@erp.com', dept('销售部'), '销售代表',
    daysAgo(10), daysAgo(10), '09:00', '上海总部 3F 人力资源部', 'reported', 'approved',
    JSON.stringify({ source: '社会招聘', education: '本科' }), 1, daysAgo(10), chenjun, chenjun, '已报到，待完成入职办理', lihua);
  logChange(emp.sunjing.id, 'onboarding', daysAgo(300), null, { name: '孙静', status: 'completed' }, 'completed', 'onboarding', onboardSun, '入职完成');
  logChange(emp.liuyang.id, 'onboarding', daysAgo(10), null, { name: '刘洋', status: 'reported' }, 'completed', 'onboarding', onboardLiu, '部门报到');

  // ===================== 试用与转正 =====================
  const insertProbation = db.prepare(`INSERT INTO hr_probation
    (id, org_id, employee_id, probation_start, probation_end, probation_months, status, regularization_date,
     evaluation_score, evaluation_notes, inquiry_status, inquiry_response, manager_id)
    VALUES (?, 'org-hq', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const probations = [
    [emp.wangfang.id, daysAgo(400), daysAgo(310), 3, 'regularized', daysAgo(310), 95, '业务能力突出，提前转正', 'responded', '同意转正', admin],
    [emp.liuyang.id, daysAgo(180), daysAgo(90), 3, 'regularized', daysAgo(90), 88, '销售业绩达标，同意转正', 'responded', '同意转正', chenjun],
    [emp.sunjing.id, daysAgo(60), daysLater(30), 3, 'probation', null, null, null, 'pending', null, lihua],
    [emp.linxiao.id, daysAgo(20), daysLater(70), 3, 'probation', null, null, null, 'pending', null, lihua],
  ];
  for (const p of probations) {
    const id = uuidv4();
    insertProbation.run(id, ...p);
    if (p[4] === 'regularized') logChange(p[0], 'regularization', p[5], { status: 'probation' }, { status: 'regularized' }, 'completed', 'probation', id, '转正办理');
  }

  // ===================== 调配管理 =====================
  const insertTransfer = db.prepare(`INSERT INTO hr_transfers
    (id, org_id, employee_id, transfer_type, from_department_id, to_department_id, from_legal_entity_id, to_legal_entity_id,
     from_position, to_position, effective_date, status, reason, notes, created_by)
    VALUES (?, 'org-hq', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const transfers = [
    [emp.liuyang.id, 'internal', dept('生产部'), dept('销售部'), 'org-hq', 'org-hq', '生产专员', '销售代表', daysAgo(120), 'completed', '业务调整，转入销售团队', '已完成调动', lihua],
    [emp.sunjing.id, 'cross_company', dept('人力资源部'), dept('人力资源部'), 'org-hq', 'org-east', 'HR专员', '华东HRBP', daysLater(15), 'pending', '支持华东分公司组织发展', '待审批', lihua],
    [emp.zhaoming.id, 'part_time', dept('信息技术部'), dept('信息技术部'), 'org-hq', 'org-hq', '技术总监', 'ERP 项目经理（兼职）', daysAgo(30), 'approved', '兼任 ERP 实施项目组负责人', '兼职审批通过', lihua],
    [emp.chenjun.id, 'internal', dept('销售部'), dept('销售部'), 'org-hq', 'org-hq', '销售经理', '大客户总监', daysLater(30), 'pending', '大客户业务扩张', '待审批', lihua],
  ];
  for (const t of transfers) {
    const id = uuidv4();
    insertTransfer.run(id, ...t);
    logChange(t[0], 'transfer', t[8], { department_id: t[2], position: t[6] }, { department_id: t[3], position: t[7] }, t[9] === 'completed' ? 'completed' : 'pending', 'transfer', id, t[10]);
  }

  // ===================== 外派管理 =====================
  const insertSecondment = db.prepare(`INSERT INTO hr_secondments
    (id, org_id, employee_id, secondment_type, host_unit, host_department, host_location, start_date, end_date, status, allowance, notes, created_by)
    VALUES (?, 'org-hq', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const insertSecondmentLog = db.prepare(`INSERT INTO hr_secondment_logs
    (id, org_id, secondment_id, event_type, effective_date, detail_json, notes, operator_id)
    VALUES (?, 'org-hq', ?, ?, ?, ?, ?, ?)`);
  const secondments = [
    [emp.zhouqiang.id, 'dispatch', '华东分公司', '南京交付部', '南京', daysAgo(60), daysLater(120), 'stationed', 3000, '支持华东交付项目', lihua],
    [emp.zhaoming.id, 'dispatch', '比亚迪供应链项目组', '项目交付', '深圳', daysAgo(200), daysAgo(30), 'returned', 5000, '项目交付完成已派返', lihua],
    [emp.wangfang.id, 'dispatch', '华东区域公司', '财务部', '上海', daysLater(10), daysLater(100), 'draft', 2000, '拟派驻华东财务共享中心', lihua],
  ];
  for (const s of secondments) {
    const id = uuidv4();
    insertSecondment.run(id, ...s);
    insertSecondmentLog.run(uuidv4(), id, 'dispatch', s[5], JSON.stringify({ host_unit: s[2], host_department: s[3] }), '派出登记', lihua);
    if (s[7] === 'stationed' || s[7] === 'returned') insertSecondmentLog.run(uuidv4(), id, 'station', s[5], JSON.stringify({ host_unit: s[2] }), '派驻确认', lihua);
    if (s[7] === 'returned') insertSecondmentLog.run(uuidv4(), id, 'return', s[6], JSON.stringify({ host_unit: s[2] }), '派返完成', lihua);
    logChange(s[0], 'secondment', s[5], null, { host_unit: s[2], status: s[7] }, s[7] === 'returned' ? 'completed' : 'pending', 'secondment', id, s[9]);
  }

  // ===================== 劳动合同模板与合同 =====================
  const insertTpl = db.prepare(`INSERT INTO hr_contract_templates (id, org_id, code, name, contract_type, content, status)
    VALUES (?, 'org-hq', ?, ?, ?, ?, 'active')`);
  const tplIds = {};
  const templates = [
    ['TPL-LABOR-FULL', '标准劳动合同（全职）', 'employee_labor', '第一条 合同期限：自入职之日起三年。第二条 工作内容与地点。第三条 劳动报酬与福利。'],
    ['TPL-LABOR-PROB', '试用期劳动合同', 'employee_labor', '第一条 试用期期限：三个月。第二条 试用期考核标准。第三条 转正流程。'],
    ['TPL-NON-EMP', '非雇员服务协议', 'non_employee', '第一条 服务内容与期限。第二条 服务费用与结算。第三条 保密与知识产权。'],
    ['TPL-INTERN', '实习协议', 'employee_labor', '第一条 实习期限与岗位。第二条 实习补贴与保险。第三条 实习考核。'],
    ['TPL-CONFIDENTIAL', '保密与竞业限制协议', 'ancillary', '第一条 保密范围。第二条 竞业限制期限与补偿。第三条 违约责任。'],
  ];
  for (const [code, name, type, content] of templates) {
    const id = uuidv4();
    tplIds[code] = id;
    insertTpl.run(id, code, name, type, content);
  }

  const insertContract = db.prepare(`INSERT INTO hr_contracts
    (id, org_id, employee_id, contract_type, contract_no, employer_unit_id, legal_entity_id, template_id,
     start_date, end_date, sign_date, status, electronic_signed, signed_at, notes, created_by)
    VALUES (?, 'org-hq', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const contracts = [
    [emp.zhangwei.id, 'employee_labor', 'HT-2020-001', 'EMP-HQ', 'org-hq', tplIds['TPL-LABOR-FULL'], '2020-01-01', '2028-12-31', '2020-01-01', 'active', 1, '2020-01-01 09:00:00', '无固定期限前首签', lihua],
    [emp.lihua.id, 'employee_labor', 'HT-2020-002', 'EMP-HQ', 'org-hq', tplIds['TPL-LABOR-FULL'], '2020-03-01', '2027-02-28', '2020-03-01', 'active', 1, '2020-03-01 09:00:00', '标准劳动合同', lihua],
    [emp.wangfang.id, 'employee_labor', 'HT-2020-003', 'EMP-HQ', 'org-hq', tplIds['TPL-LABOR-FULL'], '2020-03-15', '2027-03-14', '2020-03-15', 'active', 1, '2020-03-15 09:00:00', '标准劳动合同', lihua],
    [emp.chenjun.id, 'employee_labor', 'HT-2020-004', 'EMP-HQ', 'org-hq', tplIds['TPL-LABOR-FULL'], '2020-05-01', '2027-04-30', '2020-05-01', 'active', 1, '2020-05-01 09:00:00', '标准劳动合同', lihua],
    [emp.zhaoming.id, 'employee_labor', 'HT-2021-005', 'EMP-HQ', 'org-hq', tplIds['TPL-LABOR-FULL'], '2021-01-01', '2027-12-31', '2021-01-01', 'active', 1, '2021-01-01 09:00:00', '标准劳动合同', lihua],
    [emp.liuyang.id, 'employee_labor', 'HT-2021-006', 'EMP-HQ', 'org-hq', tplIds['TPL-LABOR-FULL'], '2021-06-01', '2027-05-31', '2021-06-01', 'active', 1, '2021-06-01 09:00:00', '标准劳动合同', lihua],
    [emp.sunjing.id, 'employee_labor', 'HT-2022-007', 'EMP-HQ', 'org-hq', tplIds['TPL-LABOR-FULL'], '2022-03-01', daysLater(20), '2022-03-01', 'expiring', 1, '2022-03-01 09:00:00', '合同即将到期，待续签', lihua],
    [emp.zhouqiang.id, 'employee_labor', 'HT-2021-008', 'EMP-HQ', 'org-hq', tplIds['TPL-LABOR-FULL'], '2021-09-01', '2027-08-31', '2021-09-01', 'active', 1, '2021-09-01 09:00:00', '标准劳动合同', lihua],
    [emp.linxiao.id, 'employee_labor', 'HT-2026-009', 'EMP-HQ', 'org-hq', tplIds['TPL-INTERN'], daysAgo(20), daysLater(70), null, 'pending_signing', 0, null, '实习协议待签署', lihua],
    [emp.zhouguwen.id, 'non_employee', 'HT-2026-010', 'EMP-HQ', 'org-hq', tplIds['TPL-NON-EMP'], daysAgo(90), daysLater(180), daysAgo(90), 'active', 1, daysAgo(90) + ' 10:00:00', '非雇员服务协议', lihua],
    [emp.zhengkai.id, 'employee_labor', 'HT-2024-011', 'EMP-HQ', 'org-hq', tplIds['TPL-LABOR-FULL'], daysAgo(500), daysAgo(15), daysAgo(500), 'terminated', 1, daysAgo(500) + ' 09:00:00', '离职终止', lihua],
  ];
  for (const c of contracts) {
    const id = uuidv4();
    insertContract.run(id, ...c);
    if (c[9] === 'active' || c[9] === 'expiring') logChange(c[0], 'contract_sign', c[6], null, { contract_no: c[2], status: c[9] }, 'completed', 'contract', id, '合同签署');
  }

  // ===================== 离职管理 =====================
  const insertOffboarding = db.prepare(`INSERT INTO hr_offboarding
    (id, org_id, employee_id, apply_date, last_working_date, leave_type, reason, status, handover_status,
     exit_interview_status, exit_interview_notes, certificate_issued, certificate_no, guide_sent, notes, created_by)
    VALUES (?, 'org-hq', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const offboardings = [
    [emp.zhengkai.id, daysAgo(30), daysAgo(15), 'voluntary', '个人发展', 'completed', 'completed', 'completed', '对团队认可，希望寻求更大发展', 1, 'LZ-2026-001', 1, '离职手续已完成', lihua],
    [emp.liuyang.id, daysAgo(2), daysLater(28), 'voluntary', '家庭原因', 'pending', 'pending', 'pending', null, 0, null, 0, '待审批', lihua],
    [emp.zhouqiang.id, daysAgo(5), daysLater(20), 'voluntary', '个人发展', 'approved', 'in_progress', 'pending', null, 0, null, 1, '已审批，交接进行中', lihua],
  ];
  for (const o of offboardings) {
    const id = uuidv4();
    insertOffboarding.run(id, ...o);
    logChange(o[0], 'offboarding', o[2], null, { last_working_date: o[2], status: o[5] }, o[5] === 'completed' ? 'completed' : 'pending', 'offboarding', id, o[12]);
  }

  // ===================== 自助申请 =====================
  const insertRequest = db.prepare(`INSERT INTO hr_self_service_requests
    (id, org_id, user_id, employee_id, request_type, title, payload_json, status, approver_id, approved_at, approval_notes)
    VALUES (?, 'org-hq', ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const requests = [
    [lihua, emp.lihua.id, 'transfer', '申请调任华东分公司 HRBP', JSON.stringify({ to_department_id: dept('人力资源部'), to_position: '华东HRBP', effective_date: daysLater(15), reason: '支持华东组织发展' }), 'pending', null, null, null],
    [zhaoming, emp.zhaoming.id, 'info_change', '申请更新手机号码', JSON.stringify({ phone: '13800000066' }), 'pending', null, null, null],
    [chenjun, emp.chenjun.id, 'resignation', '离职申请', JSON.stringify({ last_working_date: daysLater(30), reason: '个人发展' }), 'pending', null, null, null],
    [wangfang, emp.wangfang.id, 'regularization', '转正申请', JSON.stringify({ employee_id: emp.wangfang.id, evaluation_notes: '试用期表现优秀' }), 'approved', admin, daysAgo(10), '同意转正'],
    [zhangwei, emp.zhangwei.id, 'transfer', '申请跨公司调动', JSON.stringify({ to_legal_entity_id: 'org-east', to_position: '华东区域总经理', effective_date: daysLater(30), reason: '区域业务需要' }), 'approved', admin, daysAgo(5), '同意调动'],
  ];
  for (const r of requests) insertRequest.run(uuidv4(), ...r);

  // ===================== 信息变更 =====================
  const insertInfoChange = db.prepare(`INSERT INTO hr_employee_info_changes
    (id, org_id, employee_id, change_fields_json, reason, status, applicant_id, approver_id)
    VALUES (?, 'org-hq', ?, ?, ?, ?, ?, ?)`);
  insertInfoChange.run(uuidv4(), emp.liuyang.id, JSON.stringify({ phone: '13800000077', address: '上海市浦东新区张江路 88 号' }), '搬家及手机号变更', 'pending', lihua, null);
  insertInfoChange.run(uuidv4(), emp.sunjing.id, JSON.stringify({ email: 'sunjing@erp.com' }), '邮箱变更', 'approved', lihua, admin);

  // ===================== 黑名单与风控 =====================
  const insertBlacklist = db.prepare(`INSERT INTO hr_blacklist (id, org_id, name, id_card, phone, reason, source, status, created_by)
    VALUES (?, 'org-hq', ?, ?, ?, ?, ?, 'active', ?)`);
  insertBlacklist.run(uuidv4(), '王某', '310101199001011234', '13900001111', '严重违纪，解除劳动合同', '内部审计', admin);
  insertBlacklist.run(uuidv4(), '李某', '320101199202022345', '13900002222', '简历造假，背调不通过', '招聘背调', lihua);

  const insertRisk = db.prepare(`INSERT INTO hr_risk_events (id, org_id, risk_type, severity, title, detail, related_employee_id, status)
    VALUES (?, 'org-hq', ?, ?, ?, ?, ?, ?)`);
  insertRisk.run(uuidv4(), 'compliance', 'high', '3 份劳动合同即将到期', '孙静、刘洋、林晓的劳动合同将在 30 天内到期，请及时续签或终止。', emp.sunjing.id, 'open');
  insertRisk.run(uuidv4(), 'privacy', 'medium', '员工敏感信息访问异常', '近 7 天有 2 次非 HR 角色访问员工薪资字段被拦截，请关注数据隐私合规。', null, 'open');
  insertRisk.run(uuidv4(), 'blacklist', 'high', '入职背调命中黑名单', '候选人 王某 身份证号命中黑名单，请暂停入职办理并复核。', null, 'open');
  insertRisk.run(uuidv4(), 'transaction', 'medium', '2 笔人事变动事务待审批', '孙静跨公司调动、陈军内部调动待审批，请及时处理。', emp.sunjing.id, 'open');
  insertRisk.run(uuidv4(), 'compliance', 'low', '试用期到期提醒', '孙静、林晓试用期将在 30 天内到期，请安排转正评估。', emp.sunjing.id, 'open');

  // ===================== 人事业务基础服务 =====================
  const insertConfig = db.prepare(`INSERT INTO hr_basic_configs
    (id, org_id, config_type, code, name, description, extra_json, enabled, sort_order)
    VALUES (?, 'org-hq', ?, ?, ?, ?, ?, 1, ?)`);
  const configs = [
    ['hr_org', 'HR-ORG-HQ', '集团人力资源部', '集团人力资源政策与共享服务', { level: 'group' }],
    ['hr_org', 'HR-ORG-EAST', '华东人力资源部', '华东分公司人力资源业务伙伴', { level: 'region' }],
    ['hr_org', 'HR-ORG-SH', '上海人事共享中心', '入转调离与合同共享服务', { level: 'shared' }],
    ['legal_entity', 'LE-HQ', '上海总部', 'ERPPlus 集团总部法人主体', { tax_no: '91310000MA1FL0001X' }],
    ['legal_entity', 'LE-EAST', '华东分公司', '华东区域经营法人主体', { tax_no: '91320100MA1FL0002X' }],
    ['employer_unit', 'EMP-HQ', '集团总部用人单位', '集团总部劳动合同签约主体', { legal_entity: 'LE-HQ' }],
    ['employer_unit', 'EMP-EAST', '华东分公司用人单位', '华东分公司劳动合同签约主体', { legal_entity: 'LE-EAST' }],
    ['employer_unit', 'EMP-SH', '上海分公司用人单位', '上海本地化用工主体', { legal_entity: 'LE-HQ' }],
    ['employment_type', 'employee', '雇员', '签订劳动合同的正式员工', { color: 'primary' }],
    ['employment_type', 'intern', '实习生', '在校实习生，签订实习协议', { color: 'info' }],
    ['employment_type', 'non_employee', '非雇员', '外部顾问、劳务派遣等非雇员', { color: 'warning' }],
    ['employment_status', 'probation', '试用期', '处于试用期考核阶段', { color: 'warning' }],
    ['employment_status', 'active', '在职', '正式在职员工', { color: 'success' }],
    ['employment_status', 'leave', '休假/停薪', '长期休假或停薪留职', { color: 'info' }],
    ['employment_status', 'terminated', '离职', '已办理离职手续', { color: 'neutral' }],
    ['assignment_type', 'primary', '主职', '主要任职岗位', { color: 'primary' }],
    ['assignment_type', 'part_time', '兼职', '兼任其他岗位或项目', { color: 'info' }],
    ['assignment_type', 'secondment', '外派', '派驻外部单位或项目', { color: 'warning' }],
    ['assignment_status', 'active', '在职', '正常任职', { color: 'success' }],
    ['assignment_status', 'seconded', '外派中', '当前处于外派状态', { color: 'warning' }],
    ['assignment_status', 'leave', '休假', '任职暂停', { color: 'info' }],
    ['assignment_status', 'terminated', '已终止', '任职已结束', { color: 'neutral' }],
    ['country_region', 'CN', '中国', '中国大陆地区', { code: 'CN' }],
    ['country_region', 'HK', '中国香港', '中国香港特别行政区', { code: 'HK' }],
    ['country_region', 'SG', '新加坡', '新加坡共和国', { code: 'SG' }],
    ['country_region', 'US', '美国', '美利坚合众国', { code: 'US' }],
    ['employee_group', 'MGMT', '管理层', '集团及部门管理层', { color: 'primary' }],
    ['employee_group', 'PROF', '专业序列', '专业与专家岗位', { color: 'info' }],
    ['employee_group', 'OPS', '操作序列', '一线操作与技能岗位', { color: 'success' }],
    ['employee_group', 'INTERN', '实习生', '在校实习生群体', { color: 'warning' }],
    ['view_scheme', 'VIEW-ALL', '全员视图', '展示全部人员信息', { columns: ['employee_no', 'full_name', 'dept_name', 'position', 'employment_type', 'employment_status'] }],
    ['view_scheme', 'VIEW-ACTIVE', '在职视图', '仅展示在职人员', { filter: { employment_status: 'active' } }],
    ['view_scheme', 'VIEW-PROBATION', '试用期视图', '展示试用期人员与到期日', { filter: { employment_status: 'probation' } }],
    ['view_scheme', 'VIEW-CONTRACT', '合同到期视图', '展示合同即将到期人员', { filter: { contract_status: 'expiring' } }],
    ['collection_config', 'COLLECT-ONBOARD', '入职信息采集', '入职前采集个人基础信息与证件', { fields: ['full_name', 'gender', 'birth_date', 'id_card', 'phone', 'email', 'address', 'emergency_contact'] }],
    ['collection_config', 'COLLECT-ACTIVE', '在职信息采集', '在职人员信息补全与核验', { fields: ['phone', 'email', 'address', 'bank_account', 'emergency_contact'] }],
    ['collection_config', 'COLLECT-INFO', '信息变更采集', '员工自助提交信息变更', { fields: ['phone', 'email', 'address', 'emergency_contact'] }],
    ['esign_service', 'ESIGN-GL', '电子签章服务', '对接第三方电子签章平台', { provider: 'e-sign', status: 'connected' }],
    ['esign_service', 'ESIGN-MOBILE', '移动端签署', '员工移动端签署劳动合同', { provider: 'mobile-sign', status: 'connected' }],
  ];
  configs.forEach(([type, code, name, description, extra], idx) => {
    insertConfig.run(uuidv4(), type, code, name, description, JSON.stringify(extra || {}), idx);
  });

  // 额外人事变动事务，用于流动分析
  logChange(emp.liuyang.id, 'transfer', daysAgo(120), { department_id: dept('生产部'), position: '生产专员' }, { department_id: dept('销售部'), position: '销售代表' }, 'completed', 'transfer', null, '内部调动');
  logChange(emp.zhaoming.id, 'transfer', daysAgo(30), { position: '技术总监' }, { position: 'ERP 项目经理（兼职）' }, 'completed', 'transfer', null, '兼职');
  logChange(emp.zhouqiang.id, 'secondment', daysAgo(60), null, { host_unit: '华东分公司' }, 'completed', 'secondment', null, '外派');
  logChange(emp.zhengkai.id, 'offboarding', daysAgo(15), null, { status: 'terminated' }, 'completed', 'offboarding', null, '离职完成');
  logChange(emp.sunjing.id, 'onboarding', daysAgo(300), null, { status: 'completed' }, 'completed', 'onboarding', null, '入职完成');
}

module.exports = { seedCoreHr };
