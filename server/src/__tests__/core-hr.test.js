/**
 * 核心人力云测试
 * 覆盖：人事工作台、入职管理、试用与转正、调配管理、外派管理、劳动合同与模板、
 *       离职管理、人员信息与信息变更、自助服务中心、分析洞察、用工风控、基础服务与业务输出
 */
const request = require('supertest');

process.env.JWT_SECRET = 'test-jwt-secret-key-at-least-32-characters-long';

const app = require('../app');

const login = async (username) => {
  const res = await request(app).post('/api/auth/login').send({ username, password: 'Admin@123' });
  return res.body.token;
};

const auth = (token, orgId) => {
  const headers = { Authorization: `Bearer ${token}` };
  if (orgId) headers['X-Org-Id'] = orgId;
  return headers;
};

let seq = 0;
const uniq = (prefix) => `${prefix}-${Date.now()}-${++seq}`;
const future = (days) => {
  const d = new Date(Date.now() + days * 86400000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

describe('核心人力云', () => {
  let adminToken;
  let employeeToken;
  let employees;
  let deptId;

  beforeAll(async () => {
    adminToken = await login('admin');
    employeeToken = await login('chenjun');
    const res = await request(app).get('/api/core-hr/people?limit=100').set(auth(adminToken));
    employees = res.body.data;
    deptId = employees.find(e => e.department_id)?.department_id;
  });

  describe('权限与路径', () => {
    it('未认证访问返回 401', async () => {
      const res = await request(app).get('/api/core-hr/workbench');
      expect(res.status).toBe(401);
    });

    it('普通员工不能访问管理接口', async () => {
      const res = await request(app).get('/api/core-hr/workbench').set(auth(employeeToken));
      expect(res.status).toBe(403);
    });

    it('普通员工可以访问自助服务中心', async () => {
      const res = await request(app).get('/api/core-hr/self-service/summary').set(auth(employeeToken));
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('request_types');
    });

    it('v1 路径可用', async () => {
      const res = await request(app).get('/api/v1/core-hr/workbench').set(auth(adminToken));
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('stats');
    });

    it('组织隔离：华东分公司默认无核心人力数据', async () => {
      const res = await request(app).get('/api/core-hr/onboarding').set(auth(adminToken, 'org-east'));
      expect(res.status).toBe(200);
      expect(res.body.total).toBe(0);
    });
  });

  describe('人事工作台', () => {
    it('GET /workbench 返回统计、团队成员、待办与近期变动', async () => {
      const res = await request(app).get('/api/core-hr/workbench').set(auth(adminToken));
      expect(res.status).toBe(200);
      expect(res.body.stats.total_employees).toBeGreaterThanOrEqual(11);
      expect(res.body.stats.active_employees).toBeGreaterThan(0);
      expect(Array.isArray(res.body.team_members)).toBe(true);
      expect(Array.isArray(res.body.todos)).toBe(true);
      expect(res.body.todos.length).toBe(6);
      expect(Array.isArray(res.body.recent_changes)).toBe(true);
    });

    it('GET /team-members 返回团队成员', async () => {
      const res = await request(app).get('/api/core-hr/team-members').set(auth(adminToken));
      expect(res.status).toBe(200);
      expect(Array.isArray(res.body.data)).toBe(true);
    });

    it('GET /department-reports 返回待报到列表', async () => {
      const res = await request(app).get('/api/core-hr/department-reports').set(auth(adminToken));
      expect(res.status).toBe(200);
      expect(Array.isArray(res.body.data)).toBe(true);
    });
  });

  describe('入职管理', () => {
    let onboardingId;

    it('GET /onboarding 返回入职列表与候选人', async () => {
      const res = await request(app).get('/api/core-hr/onboarding').set(auth(adminToken));
      expect(res.status).toBe(200);
      expect(res.body.data.length).toBeGreaterThan(0);
      expect(Array.isArray(res.body.candidates)).toBe(true);
      expect(res.body.data[0]).toHaveProperty('info');
    });

    it('GET /onboarding/candidates 返回候选人', async () => {
      const res = await request(app).get('/api/core-hr/onboarding/candidates').set(auth(adminToken));
      expect(res.status).toBe(200);
      expect(Array.isArray(res.body.data)).toBe(true);
    });

    it('POST /onboarding 创建入职记录', async () => {
      const res = await request(app).post('/api/core-hr/onboarding').set(auth(adminToken)).send({
        name: uniq('入职测试'), phone: '13900001111', email: 'onboard@test.com', department_id: deptId,
        position: '测试工程师', planned_hire_date: future(7), notes: '测试入职',
      });
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('id');
      onboardingId = res.body.id;
    });

    it('POST /onboarding 缺少姓名返回 400', async () => {
      const res = await request(app).post('/api/core-hr/onboarding').set(auth(adminToken)).send({});
      expect(res.status).toBe(400);
    });

    it('GET /onboarding/:id 返回详情', async () => {
      const res = await request(app).get(`/api/core-hr/onboarding/${onboardingId}`).set(auth(adminToken));
      expect(res.status).toBe(200);
      expect(res.body.id).toBe(onboardingId);
      expect(res.body).toHaveProperty('info');
    });

    it('PUT /onboarding/:id 更新入职信息', async () => {
      const res = await request(app).put(`/api/core-hr/onboarding/${onboardingId}`).set(auth(adminToken)).send({
        position: '高级测试工程师', notes: '已更新',
      });
      expect(res.status).toBe(200);
      expect(res.body.message).toBe('入职信息已更新');
    });

    it('POST /onboarding/:id/appointment 预约入职', async () => {
      const res = await request(app).post(`/api/core-hr/onboarding/${onboardingId}/appointment`).set(auth(adminToken)).send({
        appointment_date: future(3), appointment_time: '10:00', appointment_location: '上海总部 2F',
      });
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('appointed');
    });

    it('POST /onboarding/:id/collect 采集信息', async () => {
      const res = await request(app).post(`/api/core-hr/onboarding/${onboardingId}/collect`).set(auth(adminToken)).send({
        info: { gender: '男', id_card: '310101199001011234', education: '本科', salary: 18000, emergency_contact: '张三' },
      });
      expect(res.status).toBe(200);
      expect(res.body.info_status).toBe('submitted');
    });

    it('POST /onboarding/:id/review 审核通过', async () => {
      const res = await request(app).post(`/api/core-hr/onboarding/${onboardingId}/review`).set(auth(adminToken)).send({
        decision: 'approve', notes: '资料齐全',
      });
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('approved');
    });

    it('POST /onboarding/:id/report 部门报到', async () => {
      const res = await request(app).post(`/api/core-hr/onboarding/${onboardingId}/report`).set(auth(adminToken)).send({});
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('reported');
    });

    it('POST /onboarding/:id/guide 推送入职指引', async () => {
      const res = await request(app).post(`/api/core-hr/onboarding/${onboardingId}/guide`).set(auth(adminToken)).send({});
      expect(res.status).toBe(200);
      expect(res.body.guide_sent).toBe(1);
    });

    it('POST /onboarding/:id/complete 完成入职并创建员工与试用期', async () => {
      const res = await request(app).post(`/api/core-hr/onboarding/${onboardingId}/complete`).set(auth(adminToken)).send({
        employee_no: uniq('EMP'), hire_date: future(0), probation_end_date: future(90),
      });
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('completed');
      expect(res.body).toHaveProperty('employee_id');
      expect(res.body).toHaveProperty('probation_id');
      const emp = await request(app).get(`/api/core-hr/people/${res.body.employee_id}`).set(auth(adminToken));
      expect(emp.status).toBe(200);
      expect(emp.body.employment_status).toBe('probation');
      expect(emp.body.full_name).toContain('入职测试');
    });

    it('已关联员工的入职记录不可删除', async () => {
      const res = await request(app).delete(`/api/core-hr/onboarding/${onboardingId}`).set(auth(adminToken));
      expect(res.status).toBe(400);
    });

    it('未完成入职记录可删除', async () => {
      const created = await request(app).post('/api/core-hr/onboarding').set(auth(adminToken)).send({ name: uniq('待删除入职') });
      const res = await request(app).delete(`/api/core-hr/onboarding/${created.body.id}`).set(auth(adminToken));
      expect(res.status).toBe(200);
    });

    it('未审核通过不能完成入职', async () => {
      const created = await request(app).post('/api/core-hr/onboarding').set(auth(adminToken)).send({ name: uniq('未审核入职') });
      const res = await request(app).post(`/api/core-hr/onboarding/${created.body.id}/complete`).set(auth(adminToken)).send({});
      expect(res.status).toBe(400);
    });
  });

  describe('试用与转正', () => {
    let probationId;
    let empId;

    it('GET /probation 返回试用期列表', async () => {
      const res = await request(app).get('/api/core-hr/probation').set(auth(adminToken));
      expect(res.status).toBe(200);
      expect(res.body.data.length).toBeGreaterThan(0);
      expect(res.body.data[0]).toHaveProperty('days_to_end');
    });

    it('POST /probation 创建试用期', async () => {
      const emp = employees.find(e => e.status === 'active' && e.employment_status !== 'probation');
      empId = emp.id;
      const res = await request(app).post('/api/core-hr/probation').set(auth(adminToken)).send({
        employee_id: empId, probation_months: 3, probation_end: future(60),
      });
      expect(res.status).toBe(200);
      probationId = res.body.id;
    });

    it('GET /probation/:id 返回详情', async () => {
      const res = await request(app).get(`/api/core-hr/probation/${probationId}`).set(auth(adminToken));
      expect(res.status).toBe(200);
      expect(res.body.id).toBe(probationId);
    });

    it('PUT /probation/:id 更新评估', async () => {
      const res = await request(app).put(`/api/core-hr/probation/${probationId}`).set(auth(adminToken)).send({
        evaluation_score: 88, evaluation_notes: '表现良好',
      });
      expect(res.status).toBe(200);
    });

    it('POST /probation/:id/inquiry 发送问询', async () => {
      const res = await request(app).post(`/api/core-hr/probation/${probationId}/inquiry`).set(auth(adminToken)).send({});
      expect(res.status).toBe(200);
      expect(res.body.inquiry_status).toBe('sent');
    });

    it('POST /probation/:id/inquiry-response 记录回复', async () => {
      const res = await request(app).post(`/api/core-hr/probation/${probationId}/inquiry-response`).set(auth(adminToken)).send({
        response: '已完成目标',
      });
      expect(res.status).toBe(200);
      expect(res.body.inquiry_status).toBe('responded');
    });

    it('POST /probation/:id/extend 延长试用期', async () => {
      const res = await request(app).post(`/api/core-hr/probation/${probationId}/extend`).set(auth(adminToken)).send({
        probation_end: future(90), evaluation_notes: '延长一个月',
      });
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('extended');
    });

    it('POST /probation/:id/regularize 转正', async () => {
      const res = await request(app).post(`/api/core-hr/probation/${probationId}/regularize`).set(auth(adminToken)).send({
        evaluation_score: 92, evaluation_notes: '同意转正',
      });
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('regularized');
      const emp = await request(app).get(`/api/core-hr/people/${empId}`).set(auth(adminToken));
      expect(emp.body.employment_status).toBe('active');
      expect(emp.body.regularization_date).toBeTruthy();
    });

    it('重复转正返回 400', async () => {
      const res = await request(app).post(`/api/core-hr/probation/${probationId}/regularize`).set(auth(adminToken)).send({});
      expect(res.status).toBe(400);
    });

    it('POST /probation/:id/terminate 终止试用期', async () => {
      const created = await request(app).post('/api/core-hr/probation').set(auth(adminToken)).send({
        employee_id: employees.find(e => e.status === 'active' && e.id !== empId).id, probation_end: future(30),
      });
      const res = await request(app).post(`/api/core-hr/probation/${created.body.id}/terminate`).set(auth(adminToken)).send({
        reason: '试用期未通过', leave_date: future(0),
      });
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('terminated');
    });
  });

  describe('调配管理', () => {
    let transferId;
    let empId;

    it('GET /transfers 返回调配列表', async () => {
      const res = await request(app).get('/api/core-hr/transfers').set(auth(adminToken));
      expect(res.status).toBe(200);
      expect(Array.isArray(res.body.data)).toBe(true);
    });

    it('POST /transfers 创建调配申请', async () => {
      const emp = employees.find(e => e.status === 'active');
      empId = emp.id;
      const res = await request(app).post('/api/core-hr/transfers').set(auth(adminToken)).send({
        employee_id: empId, transfer_type: 'internal', to_department_id: deptId, to_position: '调配测试岗位',
        effective_date: future(10), reason: '业务需要',
      });
      expect(res.status).toBe(200);
      transferId = res.body.id;
    });

    it('POST /transfers 不支持的调配类型返回 400', async () => {
      const res = await request(app).post('/api/core-hr/transfers').set(auth(adminToken)).send({
        employee_id: empId, transfer_type: 'invalid', to_position: 'X',
      });
      expect(res.status).toBe(400);
    });

    it('GET /transfers/:id 返回详情', async () => {
      const res = await request(app).get(`/api/core-hr/transfers/${transferId}`).set(auth(adminToken));
      expect(res.status).toBe(200);
      expect(res.body.id).toBe(transferId);
    });

    it('PUT /transfers/:id 更新调配申请', async () => {
      const res = await request(app).put(`/api/core-hr/transfers/${transferId}`).set(auth(adminToken)).send({
        to_position: '高级调配岗位', notes: '已更新',
      });
      expect(res.status).toBe(200);
    });

    it('POST /transfers/:id/approve 审批通过', async () => {
      const res = await request(app).post(`/api/core-hr/transfers/${transferId}/approve`).set(auth(adminToken)).send({ notes: '同意' });
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('approved');
    });

    it('POST /transfers/:id/complete 完成调配并更新员工', async () => {
      const res = await request(app).post(`/api/core-hr/transfers/${transferId}/complete`).set(auth(adminToken)).send({});
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('completed');
      const emp = await request(app).get(`/api/core-hr/people/${empId}`).set(auth(adminToken));
      expect(emp.body.position).toBe('高级调配岗位');
    });

    it('已完成的调配不可删除', async () => {
      const res = await request(app).delete(`/api/core-hr/transfers/${transferId}`).set(auth(adminToken));
      expect(res.status).toBe(400);
    });

    it('调配驳回与删除草稿流程', async () => {
      const created = await request(app).post('/api/core-hr/transfers').set(auth(adminToken)).send({
        employee_id: empId, to_position: '待驳回岗位',
      });
      const rejected = await request(app).post(`/api/core-hr/transfers/${created.body.id}/reject`).set(auth(adminToken)).send({ notes: '暂缓' });
      expect(rejected.status).toBe(200);
      expect(rejected.body.status).toBe('rejected');
      const deleted = await request(app).delete(`/api/core-hr/transfers/${created.body.id}`).set(auth(adminToken));
      expect(deleted.status).toBe(200);
    });
  });

  describe('外派管理', () => {
    let secondmentId;
    let empId;

    it('GET /secondments 返回外派列表', async () => {
      const res = await request(app).get('/api/core-hr/secondments').set(auth(adminToken));
      expect(res.status).toBe(200);
      expect(res.body.data.length).toBeGreaterThan(0);
    });

    it('POST /secondments 创建外派计划', async () => {
      const emp = employees.find(e => e.status === 'active');
      empId = emp.id;
      const res = await request(app).post('/api/core-hr/secondments').set(auth(adminToken)).send({
        employee_id: empId, secondment_type: 'dispatch', host_unit: '华东分公司', host_department: '销售部',
        host_location: '上海', start_date: future(5), end_date: future(180), allowance: 3000,
      });
      expect(res.status).toBe(200);
      secondmentId = res.body.id;
    });

    it('POST /secondments 缺少派驻单位返回 400', async () => {
      const res = await request(app).post('/api/core-hr/secondments').set(auth(adminToken)).send({ employee_id: empId });
      expect(res.status).toBe(400);
    });

    it('GET /secondments/:id 返回详情与日志', async () => {
      const res = await request(app).get(`/api/core-hr/secondments/${secondmentId}`).set(auth(adminToken));
      expect(res.status).toBe(200);
      expect(Array.isArray(res.body.logs)).toBe(true);
      expect(res.body.logs.length).toBeGreaterThan(0);
    });

    it('PUT /secondments/:id 更新外派计划', async () => {
      const res = await request(app).put(`/api/core-hr/secondments/${secondmentId}`).set(auth(adminToken)).send({
        host_location: '杭州', allowance: 3500,
      });
      expect(res.status).toBe(200);
    });

    it('POST /secondments/:id/dispatch 派出', async () => {
      const res = await request(app).post(`/api/core-hr/secondments/${secondmentId}/dispatch`).set(auth(adminToken)).send({});
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('dispatched');
    });

    it('POST /secondments/:id/station 派驻', async () => {
      const res = await request(app).post(`/api/core-hr/secondments/${secondmentId}/station`).set(auth(adminToken)).send({});
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('stationed');
    });

    it('POST /secondments/:id/change 信息变更', async () => {
      const res = await request(app).post(`/api/core-hr/secondments/${secondmentId}/change`).set(auth(adminToken)).send({
        host_department: '华东销售部', end_date: future(200), notes: '调整派驻部门',
      });
      expect(res.status).toBe(200);
      expect(res.body.host_department).toBe('华东销售部');
    });

    it('POST /secondments/:id/return 派返', async () => {
      const res = await request(app).post(`/api/core-hr/secondments/${secondmentId}/return`).set(auth(adminToken)).send({ notes: '外派结束' });
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('returned');
    });

    it('已派返不可变更', async () => {
      const res = await request(app).post(`/api/core-hr/secondments/${secondmentId}/change`).set(auth(adminToken)).send({ host_unit: 'X' });
      expect(res.status).toBe(400);
    });

    it('草稿外派可删除', async () => {
      const created = await request(app).post('/api/core-hr/secondments').set(auth(adminToken)).send({
        employee_id: empId, host_unit: '待删除单位',
      });
      const res = await request(app).delete(`/api/core-hr/secondments/${created.body.id}`).set(auth(adminToken));
      expect(res.status).toBe(200);
    });
  });

  describe('劳动合同与模板', () => {
    let contractId;
    let templateId;
    let empId;

    it('GET /contracts 返回合同列表', async () => {
      const res = await request(app).get('/api/core-hr/contracts').set(auth(adminToken));
      expect(res.status).toBe(200);
      expect(res.body.data.length).toBeGreaterThan(0);
      expect(res.body.data[0]).toHaveProperty('days_to_end');
    });

    it('GET /contract-templates 返回模板列表', async () => {
      const res = await request(app).get('/api/core-hr/contract-templates').set(auth(adminToken));
      expect(res.status).toBe(200);
      expect(res.body.data.length).toBeGreaterThan(0);
    });

    it('POST /contract-templates 创建模板', async () => {
      const res = await request(app).post('/api/core-hr/contract-templates').set(auth(adminToken)).send({
        code: uniq('TPL'), name: '测试合同模板', contract_type: 'employee_labor', content: '模板内容',
      });
      expect(res.status).toBe(200);
      templateId = res.body.id;
    });

    it('重复模板编码返回 400', async () => {
      const list = await request(app).get('/api/core-hr/contract-templates').set(auth(adminToken));
      const code = list.body.data[0].code;
      const res = await request(app).post('/api/core-hr/contract-templates').set(auth(adminToken)).send({ code, name: '重复模板' });
      expect(res.status).toBe(400);
    });

    it('PUT /contract-templates/:id 更新模板', async () => {
      const res = await request(app).put(`/api/core-hr/contract-templates/${templateId}`).set(auth(adminToken)).send({ name: '更新后的模板' });
      expect(res.status).toBe(200);
    });

    it('POST /contracts 创建合同', async () => {
      const emp = employees.find(e => e.status === 'active');
      empId = emp.id;
      const res = await request(app).post('/api/core-hr/contracts').set(auth(adminToken)).send({
        employee_id: empId, contract_type: 'employee_labor', template_id: templateId,
        start_date: future(0), end_date: future(365), notes: '测试合同',
      });
      expect(res.status).toBe(200);
      contractId = res.body.id;
      expect(res.body).toHaveProperty('contract_no');
    });

    it('GET /contracts/:id 返回详情', async () => {
      const res = await request(app).get(`/api/core-hr/contracts/${contractId}`).set(auth(adminToken));
      expect(res.status).toBe(200);
      expect(res.body.id).toBe(contractId);
    });

    it('PUT /contracts/:id 更新合同', async () => {
      const res = await request(app).put(`/api/core-hr/contracts/${contractId}`).set(auth(adminToken)).send({ notes: '合同已更新' });
      expect(res.status).toBe(200);
    });

    it('POST /contracts/:id/sign 签署合同', async () => {
      const res = await request(app).post(`/api/core-hr/contracts/${contractId}/sign`).set(auth(adminToken)).send({});
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('active');
    });

    it('POST /contracts/:id/change 变更合同', async () => {
      const res = await request(app).post(`/api/core-hr/contracts/${contractId}/change`).set(auth(adminToken)).send({
        end_date: future(400), notes: '变更结束日期',
      });
      expect(res.status).toBe(200);
    });

    it('POST /contracts/:id/renew 续签合同', async () => {
      const res = await request(app).post(`/api/core-hr/contracts/${contractId}/renew`).set(auth(adminToken)).send({
        start_date: future(0), end_date: future(730), notes: '续签两年',
      });
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('active');
    });

    it('POST /contracts/:id/esign 电子签署', async () => {
      const res = await request(app).post(`/api/core-hr/contracts/${contractId}/esign`).set(auth(adminToken)).send({});
      expect(res.status).toBe(200);
      expect(res.body.electronic_signed).toBe(1);
    });

    it('POST /contracts/:id/terminate 终止合同', async () => {
      const res = await request(app).post(`/api/core-hr/contracts/${contractId}/terminate`).set(auth(adminToken)).send({ notes: '协商解除' });
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('terminated');
    });

    it('已终止合同不可修改', async () => {
      const res = await request(app).put(`/api/core-hr/contracts/${contractId}`).set(auth(adminToken)).send({ notes: 'X' });
      expect(res.status).toBe(400);
    });

    it('草稿合同可删除', async () => {
      const created = await request(app).post('/api/core-hr/contracts').set(auth(adminToken)).send({
        employee_id: empId, start_date: future(0), end_date: future(30),
      });
      const res = await request(app).delete(`/api/core-hr/contracts/${created.body.id}`).set(auth(adminToken));
      expect(res.status).toBe(200);
    });

    it('被引用的模板不可删除', async () => {
      const res = await request(app).delete(`/api/core-hr/contract-templates/${templateId}`).set(auth(adminToken));
      expect(res.status).toBe(400);
    });

    it('未被引用的模板可删除', async () => {
      const created = await request(app).post('/api/core-hr/contract-templates').set(auth(adminToken)).send({
        code: uniq('DEL'), name: '待删除模板',
      });
      const res = await request(app).delete(`/api/core-hr/contract-templates/${created.body.id}`).set(auth(adminToken));
      expect(res.status).toBe(200);
    });
  });

  describe('离职管理', () => {
    let offboardingId;
    let empId;

    it('GET /offboarding 返回离职列表', async () => {
      const res = await request(app).get('/api/core-hr/offboarding').set(auth(adminToken));
      expect(res.status).toBe(200);
      expect(res.body.data.length).toBeGreaterThan(0);
    });

    it('POST /offboarding 创建离职申请', async () => {
      const emp = employees.find(e => e.status === 'active' && e.employment_status !== 'probation');
      empId = emp.id;
      const res = await request(app).post('/api/core-hr/offboarding').set(auth(adminToken)).send({
        employee_id: empId, last_working_date: future(30), leave_type: 'voluntary', reason: '个人发展',
      });
      expect(res.status).toBe(200);
      offboardingId = res.body.id;
    });

    it('GET /offboarding/:id 返回详情', async () => {
      const res = await request(app).get(`/api/core-hr/offboarding/${offboardingId}`).set(auth(adminToken));
      expect(res.status).toBe(200);
      expect(res.body.id).toBe(offboardingId);
    });

    it('PUT /offboarding/:id 更新离职信息', async () => {
      const res = await request(app).put(`/api/core-hr/offboarding/${offboardingId}`).set(auth(adminToken)).send({ notes: '已沟通' });
      expect(res.status).toBe(200);
    });

    it('POST /offboarding/:id/approve 审批通过', async () => {
      const res = await request(app).post(`/api/core-hr/offboarding/${offboardingId}/approve`).set(auth(adminToken)).send({ notes: '同意离职' });
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('approved');
    });

    it('POST /offboarding/:id/handover 工作交接', async () => {
      const res = await request(app).post(`/api/core-hr/offboarding/${offboardingId}/handover`).set(auth(adminToken)).send({ handover_status: 'completed' });
      expect(res.status).toBe(200);
      expect(res.body.handover_status).toBe('completed');
    });

    it('POST /offboarding/:id/interview 离职访谈', async () => {
      const res = await request(app).post(`/api/core-hr/offboarding/${offboardingId}/interview`).set(auth(adminToken)).send({ notes: '访谈完成' });
      expect(res.status).toBe(200);
      expect(res.body.exit_interview_status).toBe('completed');
    });

    it('POST /offboarding/:id/certificate 开具离职证明', async () => {
      const res = await request(app).post(`/api/core-hr/offboarding/${offboardingId}/certificate`).set(auth(adminToken)).send({});
      expect(res.status).toBe(200);
      expect(res.body.certificate_issued).toBe(1);
    });

    it('POST /offboarding/:id/guide 推送离职指引', async () => {
      const res = await request(app).post(`/api/core-hr/offboarding/${offboardingId}/guide`).set(auth(adminToken)).send({});
      expect(res.status).toBe(200);
      expect(res.body.guide_sent).toBe(1);
    });

    it('POST /offboarding/:id/complete 完成离职并更新员工与合同', async () => {
      const res = await request(app).post(`/api/core-hr/offboarding/${offboardingId}/complete`).set(auth(adminToken)).send({});
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('completed');
      const emp = await request(app).get(`/api/core-hr/people/${empId}`).set(auth(adminToken));
      expect(emp.body.status).toBe('inactive');
      expect(emp.body.employment_status).toBe('terminated');
    });

    it('已完成的离职不可删除', async () => {
      const res = await request(app).delete(`/api/core-hr/offboarding/${offboardingId}`).set(auth(adminToken));
      expect(res.status).toBe(400);
    });

    it('离职驳回与删除流程', async () => {
      const fresh = await request(app).post('/api/core-hr/people').set(auth(adminToken)).send({ full_name: uniq('离职驳回测试'), hire_date: future(0) });
      const created = await request(app).post('/api/core-hr/offboarding').set(auth(adminToken)).send({
        employee_id: fresh.body.id, last_working_date: future(20), reason: '测试驳回',
      });
      const rejected = await request(app).post(`/api/core-hr/offboarding/${created.body.id}/reject`).set(auth(adminToken)).send({ notes: '挽留成功' });
      expect(rejected.status).toBe(200);
      expect(rejected.body.status).toBe('rejected');
      const deleted = await request(app).delete(`/api/core-hr/offboarding/${created.body.id}`).set(auth(adminToken));
      expect(deleted.status).toBe(200);
    });
  });

  describe('人员信息与信息变更', () => {
    let personId;

    it('GET /people 返回分页人员列表', async () => {
      const res = await request(app).get('/api/core-hr/people?limit=5&page=1').set(auth(adminToken));
      expect(res.status).toBe(200);
      expect(res.body.data.length).toBeLessThanOrEqual(5);
      expect(res.body).toHaveProperty('total');
      expect(res.body).toHaveProperty('totalPages');
    });

    it('GET /people 支持关键字与用工类型筛选', async () => {
      const res = await request(app).get('/api/core-hr/people?keyword=EMP&employment_type=employee').set(auth(adminToken));
      expect(res.status).toBe(200);
      expect(Array.isArray(res.body.data)).toBe(true);
    });

    it('GET /people/roster 返回花名册与汇总', async () => {
      const res = await request(app).get('/api/core-hr/people/roster').set(auth(adminToken));
      expect(res.status).toBe(200);
      expect(res.body.summary.total).toBeGreaterThan(0);
      expect(res.body.summary.by_type).toHaveProperty('employee');
      expect(Array.isArray(res.body.views)).toBe(true);
    });

    it('GET /people/views 返回视图与采集配置', async () => {
      const res = await request(app).get('/api/core-hr/people/views').set(auth(adminToken));
      expect(res.status).toBe(200);
      expect(Array.isArray(res.body.data)).toBe(true);
    });

    it('POST /people 创建人员档案', async () => {
      const res = await request(app).post('/api/core-hr/people').set(auth(adminToken)).send({
        full_name: uniq('新员工'), gender: '女', phone: '13700002222', department_id: deptId,
        position: '产品经理', hire_date: future(0), employment_type: 'employee', employment_status: 'active',
      });
      expect(res.status).toBe(200);
      personId = res.body.id;
      expect(res.body).toHaveProperty('employee_no');
    });

    it('POST /people 缺少姓名返回 400', async () => {
      const res = await request(app).post('/api/core-hr/people').set(auth(adminToken)).send({});
      expect(res.status).toBe(400);
    });

    it('GET /people/:id 返回详情与合同、变更记录', async () => {
      const res = await request(app).get(`/api/core-hr/people/${personId}`).set(auth(adminToken));
      expect(res.status).toBe(200);
      expect(res.body.id).toBe(personId);
      expect(Array.isArray(res.body.contracts)).toBe(true);
      expect(Array.isArray(res.body.employment_changes)).toBe(true);
    });

    it('PUT /people/:id 更新人员档案', async () => {
      const res = await request(app).put(`/api/core-hr/people/${personId}`).set(auth(adminToken)).send({
        position: '高级产品经理', work_location: '杭州',
      });
      expect(res.status).toBe(200);
      const detail = await request(app).get(`/api/core-hr/people/${personId}`).set(auth(adminToken));
      expect(detail.body.position).toBe('高级产品经理');
    });

    it('POST /people/:id/collect 采集人员信息', async () => {
      const res = await request(app).post(`/api/core-hr/people/${personId}/collect`).set(auth(adminToken)).send({
        education: '硕士', marital_status: '未婚', bank_account: '6222000011112222',
      });
      expect(res.status).toBe(200);
      const detail = await request(app).get(`/api/core-hr/people/${personId}`).set(auth(adminToken));
      expect(detail.body.education).toBe('硕士');
    });

    it('信息变更申请、审批与驳回', async () => {
      const created = await request(app).post('/api/core-hr/info-changes').set(auth(adminToken)).send({
        employee_id: personId, change_fields: { phone: '13700003333', address: '上海市测试路 1 号' }, reason: '联系方式变更',
      });
      expect(created.status).toBe(200);
      const list = await request(app).get('/api/core-hr/info-changes?status=pending').set(auth(adminToken));
      expect(list.status).toBe(200);
      expect(list.body.data.some(c => c.id === created.body.id)).toBe(true);
      const approved = await request(app).post(`/api/core-hr/info-changes/${created.body.id}/approve`).set(auth(adminToken)).send({});
      expect(approved.status).toBe(200);
      expect(approved.body.status).toBe('approved');
      const detail = await request(app).get(`/api/core-hr/people/${personId}`).set(auth(adminToken));
      expect(detail.body.phone).toBe('13700003333');

      const second = await request(app).post('/api/core-hr/info-changes').set(auth(adminToken)).send({
        employee_id: personId, change_fields: { email: 'reject@test.com' }, reason: '测试驳回',
      });
      const rejected = await request(app).post(`/api/core-hr/info-changes/${second.body.id}/reject`).set(auth(adminToken)).send({});
      expect(rejected.status).toBe(200);
      expect(rejected.body.status).toBe('rejected');
    });

    it('信息变更缺少内容返回 400', async () => {
      const res = await request(app).post('/api/core-hr/info-changes').set(auth(adminToken)).send({ employee_id: personId, change_fields: {} });
      expect(res.status).toBe(400);
    });
  });

  describe('自助服务中心', () => {
    let requestId;

    it('GET /self-service/summary 返回当前员工与申请统计', async () => {
      const res = await request(app).get('/api/core-hr/self-service/summary').set(auth(employeeToken));
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('employee');
      expect(res.body.counts).toHaveProperty('pending');
      expect(res.body.request_types.length).toBe(4);
    });

    it('POST /self-service/requests 提交信息变更申请', async () => {
      const res = await request(app).post('/api/core-hr/self-service/requests').set(auth(employeeToken)).send({
        request_type: 'info_change', title: '更新手机号', payload: { phone: '13800009999' },
      });
      expect(res.status).toBe(200);
      requestId = res.body.id;
    });

    it('不支持的申请类型返回 400', async () => {
      const res = await request(app).post('/api/core-hr/self-service/requests').set(auth(employeeToken)).send({
        request_type: 'unknown', payload: {},
      });
      expect(res.status).toBe(400);
    });

    it('GET /self-service/requests 返回我的申请', async () => {
      const res = await request(app).get('/api/core-hr/self-service/requests').set(auth(employeeToken));
      expect(res.status).toBe(200);
      expect(res.body.data.some(r => r.id === requestId)).toBe(true);
      expect(res.body.data[0]).toHaveProperty('payload');
    });

    it('普通员工不能审批申请', async () => {
      const res = await request(app).post(`/api/core-hr/self-service/requests/${requestId}/approve`).set(auth(employeeToken)).send({});
      expect(res.status).toBe(403);
    });

    it('HR 可查看全部申请并审批通过信息变更', async () => {
      const all = await request(app).get('/api/core-hr/self-service/requests?all=1').set(auth(adminToken));
      expect(all.status).toBe(200);
      expect(all.body.total).toBeGreaterThanOrEqual(1);
      const res = await request(app).post(`/api/core-hr/self-service/requests/${requestId}/approve`).set(auth(adminToken)).send({ notes: '同意' });
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('approved');
      expect(res.body.fields).toContain('phone');
    });

    it('提交后可撤回', async () => {
      const created = await request(app).post('/api/core-hr/self-service/requests').set(auth(employeeToken)).send({
        request_type: 'info_change', payload: { email: 'cancel@test.com' },
      });
      const res = await request(app).post(`/api/core-hr/self-service/requests/${created.body.id}/cancel`).set(auth(employeeToken)).send({});
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('cancelled');
    });

    it('HR 可驳回申请', async () => {
      const created = await request(app).post('/api/core-hr/self-service/requests').set(auth(employeeToken)).send({
        request_type: 'info_change', payload: { email: 'reject@test.com' },
      });
      const res = await request(app).post(`/api/core-hr/self-service/requests/${created.body.id}/reject`).set(auth(adminToken)).send({ notes: '信息不完整' });
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('rejected');
    });

    it('调动申请审批通过生成调配记录', async () => {
      const created = await request(app).post('/api/core-hr/self-service/requests').set(auth(employeeToken)).send({
        request_type: 'transfer', payload: { to_position: '自助调动岗位', effective_date: future(15), reason: '个人申请' },
      });
      const res = await request(app).post(`/api/core-hr/self-service/requests/${created.body.id}/approve`).set(auth(adminToken)).send({});
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('transfer_id');
    });

    it('离职申请审批通过生成离职记录', async () => {
      const created = await request(app).post('/api/core-hr/self-service/requests').set(auth(employeeToken)).send({
        request_type: 'resignation', payload: { last_working_date: future(30), reason: '个人发展' },
      });
      const res = await request(app).post(`/api/core-hr/self-service/requests/${created.body.id}/approve`).set(auth(adminToken)).send({});
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('offboarding_id');
    });

    it('转正申请审批通过更新员工状态', async () => {
      const emp = employees.find(e => e.status === 'active');
      const created = await request(app).post('/api/core-hr/self-service/requests').set(auth(employeeToken)).send({
        request_type: 'regularization', payload: { employee_id: emp.id, evaluation_notes: '自助转正' },
      });
      const res = await request(app).post(`/api/core-hr/self-service/requests/${created.body.id}/approve`).set(auth(adminToken)).send({});
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('regularization_date');
    });
  });

  describe('分析洞察', () => {
    it('GET /analytics/structure 返回人员结构', async () => {
      const res = await request(app).get('/api/core-hr/analytics/structure').set(auth(adminToken));
      expect(res.status).toBe(200);
      expect(res.body.total).toBeGreaterThan(0);
      expect(res.body).toHaveProperty('by_dept');
      expect(res.body).toHaveProperty('by_tenure');
      expect(res.body).toHaveProperty('by_age');
    });

    it('GET /analytics/flow 返回近 6 个月人员流动', async () => {
      const res = await request(app).get('/api/core-hr/analytics/flow').set(auth(adminToken));
      expect(res.status).toBe(200);
      expect(res.body.months.length).toBe(6);
      expect(res.body.series.length).toBe(6);
      expect(res.body).toHaveProperty('totals');
    });

    it('GET /analytics/attrition 返回流失分析', async () => {
      const res = await request(app).get('/api/core-hr/analytics/attrition').set(auth(adminToken));
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('turnover_rate');
      expect(Array.isArray(res.body.by_dept)).toBe(true);
      expect(Array.isArray(res.body.by_reason)).toBe(true);
      expect(Array.isArray(res.body.risk_list)).toBe(true);
    });
  });

  describe('用工风控', () => {
    let riskId;
    let blacklistId;

    it('GET /risk 返回风险事件与汇总', async () => {
      const res = await request(app).get('/api/core-hr/risk').set(auth(adminToken));
      expect(res.status).toBe(200);
      expect(res.body.summary).toHaveProperty('total');
      expect(res.body.summary).toHaveProperty('blacklist_count');
      expect(Array.isArray(res.body.data)).toBe(true);
    });

    it('POST /risk 创建风险事件', async () => {
      const res = await request(app).post('/api/core-hr/risk').set(auth(adminToken)).send({
        risk_type: 'compliance', severity: 'high', title: uniq('测试风险'), detail: '测试详情',
      });
      expect(res.status).toBe(200);
      riskId = res.body.id;
    });

    it('POST /risk 缺少标题返回 400', async () => {
      const res = await request(app).post('/api/core-hr/risk').set(auth(adminToken)).send({});
      expect(res.status).toBe(400);
    });

    it('POST /risk/:id/resolve 处理风险事件', async () => {
      const res = await request(app).post(`/api/core-hr/risk/${riskId}/resolve`).set(auth(adminToken)).send({});
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('resolved');
    });

    it('GET /blacklist 返回黑名单', async () => {
      const res = await request(app).get('/api/core-hr/blacklist').set(auth(adminToken));
      expect(res.status).toBe(200);
      expect(Array.isArray(res.body.data)).toBe(true);
    });

    it('POST /blacklist 添加黑名单', async () => {
      const res = await request(app).post('/api/core-hr/blacklist').set(auth(adminToken)).send({
        name: uniq('黑名单'), phone: '13600004444', reason: '严重违纪', source: '手工录入',
      });
      expect(res.status).toBe(200);
      blacklistId = res.body.id;
    });

    it('DELETE /blacklist/:id 移除黑名单', async () => {
      const res = await request(app).delete(`/api/core-hr/blacklist/${blacklistId}`).set(auth(adminToken));
      expect(res.status).toBe(200);
    });
  });

  describe('人事业务基础服务与业务输出', () => {
    let configId;

    it('GET /basic/configs 返回基础配置与类型', async () => {
      const res = await request(app).get('/api/core-hr/basic/configs').set(auth(adminToken));
      expect(res.status).toBe(200);
      expect(res.body.data.length).toBeGreaterThan(0);
      expect(res.body.types).toHaveProperty('legal_entity');
      expect(res.body.summary).toHaveProperty('employment_type');
    });

    it('GET /basic/configs 支持按类型筛选', async () => {
      const res = await request(app).get('/api/core-hr/basic/configs?config_type=legal_entity').set(auth(adminToken));
      expect(res.status).toBe(200);
      expect(res.body.data.every(c => c.config_type === 'legal_entity')).toBe(true);
    });

    it('POST /basic/configs 创建配置', async () => {
      const res = await request(app).post('/api/core-hr/basic/configs').set(auth(adminToken)).send({
        config_type: 'employment_type', code: uniq('TYPE'), name: '测试用工类型', description: '测试',
      });
      expect(res.status).toBe(200);
      configId = res.body.id;
    });

    it('PUT /basic/configs/:id 更新配置', async () => {
      const res = await request(app).put(`/api/core-hr/basic/configs/${configId}`).set(auth(adminToken)).send({
        name: '更新后的用工类型', enabled: false,
      });
      expect(res.status).toBe(200);
    });

    it('DELETE /basic/configs/:id 删除配置', async () => {
      const res = await request(app).delete(`/api/core-hr/basic/configs/${configId}`).set(auth(adminToken));
      expect(res.status).toBe(200);
    });

    it('GET /basic/outputs 返回业务输出模块', async () => {
      const res = await request(app).get('/api/core-hr/basic/outputs').set(auth(adminToken));
      expect(res.status).toBe(200);
      expect(res.body.modules.length).toBe(6);
      expect(res.body).toHaveProperty('templates_count');
      expect(res.body).toHaveProperty('configs_count');
    });
  });
});
