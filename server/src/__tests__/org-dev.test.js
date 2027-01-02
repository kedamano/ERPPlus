/**
 * 组织发展云测试
 * 覆盖：集团组织层级、行政组织/项目团队/工作组、职位体系、岗位、标准岗位、
 *       编制管控、矩阵任职与汇报、样板间、历史回溯、洞察/工作台/对标/诊断、组织隔离
 */
const request = require('supertest');

process.env.JWT_SECRET = 'test-jwt-secret-key-at-least-32-characters-long';

const app = require('../app');
const { getDb } = require('../database/db');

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

async function createScopedUser(adminToken, permissions, label) {
  const roleRes = await request(app).post('/api/users/roles').set(auth(adminToken)).send({
    name: uniq(`${label}-role`),
    description: `${label} 权限角色`,
    permissions,
    menus: ['org_dev'],
    data_scope: 'all',
    fields: {},
  });
  expect(roleRes.status).toBe(200);
  const username = uniq(label).replace(/[^a-zA-Z0-9_]/g, '_');
  const userRes = await request(app).post('/api/users').set(auth(adminToken)).send({
    username,
    full_name: `${label} 用户`,
    email: `${username}@example.com`,
    password: 'TestPassword123',
    role_ids: [roleRes.body.id],
  });
  expect(userRes.status).toBe(200);
  const loginRes = await request(app).post('/api/auth/login').send({ username, password: 'TestPassword123' });
  expect(loginRes.status).toBe(200);
  return loginRes.body.token;
}

describe('组织发展云', () => {
  let adminToken;
  let salesToken;
  let db;
  let adminId;
  let wangfangId;
  let chenjunId;
  let deptFinId;
  let deptItId;
  let deptSalesId;

  beforeAll(async () => {
    db = getDb();
    adminToken = await login('admin');
    salesToken = await login('chenjun');
    const user = (name) => db.prepare('SELECT id FROM users WHERE username = ?').get(name)?.id;
    adminId = user('admin');
    wangfangId = user('wangfang');
    chenjunId = user('chenjun');
    const unit = (code) => db.prepare("SELECT id FROM org_units WHERE org_id = 'org-hq' AND code = ?").get(code)?.id;
    deptFinId = unit('DEPT-FIN');
    deptItId = unit('DEPT-IT');
    deptSalesId = unit('DEPT-SALES');
  });

  describe('权限与版本化路径', () => {
    it('未认证访问返回 401', async () => {
      const res = await request(app).get('/api/org-dev/insights');
      expect(res.status).toBe(401);
    });

    it('普通员工不能读取或写入组织发展数据', async () => {
      const read = await request(app).get('/api/org-dev/insights').set(auth(salesToken));
      expect(read.status).toBe(403);
      const write = await request(app).post('/api/org-dev/units').set(auth(salesToken)).send({ code: uniq('DENY'), name: '越权组织' });
      expect(write.status).toBe(403);
    });

    it('仅授权单个模块时只能读取对应模块数据', async () => {
      const roleRes = await request(app).post('/api/users/roles').set(auth(adminToken)).send({
        name: uniq('org-dev-overview-role'),
        description: '仅组织架构只读',
        permissions: ['org_dev.overview'],
        menus: ['org_dev'],
        data_scope: 'all',
        fields: {},
      });
      expect(roleRes.status).toBe(200);
      const username = uniq('orgview').replace(/[^a-zA-Z0-9_]/g, '_');
      const userRes = await request(app).post('/api/users').set(auth(adminToken)).send({
        username,
        full_name: '组织架构只读用户',
        email: `${username}@example.com`,
        password: 'TestPassword123',
        role_ids: [roleRes.body.id],
      });
      expect(userRes.status).toBe(200);
      const loginRes = await request(app).post('/api/auth/login').send({ username, password: 'TestPassword123' });
      expect(loginRes.status).toBe(200);
      const token = loginRes.body.token;

      const chart = await request(app).get('/api/org-dev/org-chart').set(auth(token));
      expect(chart.status).toBe(200);
      const units = await request(app).get('/api/org-dev/units').set(auth(token));
      expect(units.status).toBe(200);
      const headcount = await request(app).get('/api/org-dev/headcount/plans').set(auth(token));
      expect(headcount.status).toBe(403);
      const workspace = await request(app).get('/api/org-dev/workspace/hrbp').set(auth(token));
      expect(workspace.status).toBe(403);
      const write = await request(app).post('/api/org-dev/units').set(auth(token)).send({ code: uniq('DENY'), name: '越权组织' });
      expect(write.status).toBe(403);
    });

    it('v1 路径可用', async () => {
      const res = await request(app).get('/api/v1/org-dev/insights').set(auth(adminToken));
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('total_units');
    });
  });

  describe('模块级写权限', () => {
    let tokens;
    let adminUnitId;
    let positionId;
    let jobPositionId;
    let headcountPlanId;
    let orgUnitUpdateLogId;
    let positionUpdateLogId;
    let jobPositionUpdateLogId;
    let headcountUpdateLogId;

    beforeAll(async () => {
      tokens = {
        overview: await createScopedUser(adminToken, ['org_dev.overview'], 'orgwrite-overview'),
        admin: await createScopedUser(adminToken, ['org_dev.admin'], 'orgwrite-admin'),
        project: await createScopedUser(adminToken, ['org_dev.project'], 'orgwrite-project'),
        team: await createScopedUser(adminToken, ['org_dev.team'], 'orgwrite-team'),
        headcount: await createScopedUser(adminToken, ['org_dev.headcount'], 'orgwrite-headcount'),
        positions: await createScopedUser(adminToken, ['org_dev.positions'], 'orgwrite-positions'),
        jobSystem: await createScopedUser(adminToken, ['org_dev.job_system'], 'orgwrite-job-system'),
        templates: await createScopedUser(adminToken, ['org_dev.templates'], 'orgwrite-templates'),
        matrix: await createScopedUser(adminToken, ['org_dev.matrix'], 'orgwrite-matrix'),
        parent: await createScopedUser(adminToken, ['org_dev'], 'orgwrite-parent'),
      };

      const adminUnit = await request(app).post('/api/org-dev/units').set(auth(adminToken)).send({
        code: uniq('PERM-ADMIN').toUpperCase(), name: '权限测试行政组织', unit_type: 'department', parent_id: deptFinId,
      });
      expect(adminUnit.status).toBe(200);
      adminUnitId = adminUnit.body.id;
      const adminUpdate = await request(app).put(`/api/org-dev/units/${adminUnitId}`).set(auth(adminToken)).send({ name: '权限测试行政组织-改' });
      expect(adminUpdate.status).toBe(200);
      const unitHistory = await request(app).get(`/api/org-dev/units/${adminUnitId}/history`).set(auth(adminToken));
      orgUnitUpdateLogId = unitHistory.body.data.find(h => h.action === 'update').id;

      const position = await request(app).post('/api/org-dev/positions').set(auth(adminToken)).send({
        code: uniq('PERM-POS').toUpperCase(), name: '权限测试岗位', org_unit_id: deptItId, headcount_limit: 1,
      });
      expect(position.status).toBe(200);
      positionId = position.body.id;
      const posUpdate = await request(app).put(`/api/org-dev/positions/${positionId}`).set(auth(adminToken)).send({ headcount_limit: 2 });
      expect(posUpdate.status).toBe(200);
      const posHistory = await request(app).get(`/api/org-dev/positions/${positionId}/history`).set(auth(adminToken));
      positionUpdateLogId = posHistory.body.data.find(h => h.action === 'update').id;

      const systems = await request(app).get('/api/org-dev/job-systems').set(auth(adminToken));
      const jobPosition = await request(app).post('/api/org-dev/job-positions').set(auth(adminToken)).send({
        code: uniq('PERM-JP').toUpperCase(), name: '权限测试职位', job_system_id: systems.body.data[0].id, level: 'P4',
      });
      expect(jobPosition.status).toBe(200);
      jobPositionId = jobPosition.body.id;
      const jpUpdate = await request(app).put(`/api/org-dev/job-positions/${jobPositionId}`).set(auth(adminToken)).send({ level: 'P5' });
      expect(jpUpdate.status).toBe(200);
      const jpHistory = await request(app).get(`/api/org-dev/job-positions/${jobPositionId}/history`).set(auth(adminToken));
      jobPositionUpdateLogId = jpHistory.body.data.find(h => h.action === 'update').id;

      const plan = await request(app).post('/api/org-dev/headcount/plans').set(auth(adminToken)).send({
        org_unit_id: adminUnitId, year: 2099, planned_headcount: 5, approved_headcount: 5,
      });
      expect(plan.status).toBe(200);
      headcountPlanId = plan.body.id;
      const planUpdate = await request(app).put(`/api/org-dev/headcount/plans/${headcountPlanId}`).set(auth(adminToken)).send({ planned_headcount: 6, approved_headcount: 6 });
      expect(planUpdate.status).toBe(200);
      const planHistory = await request(app).get(`/api/org-dev/headcount/plans/${headcountPlanId}/history`).set(auth(adminToken));
      headcountUpdateLogId = planHistory.body.data.find(h => h.action === 'update').id;
    });

    it('编制模块写权限仅限编制接口', async () => {
      const rule = await request(app).post('/api/org-dev/headcount/rules').set(auth(tokens.headcount)).send({
        name: uniq('权限规则'), rule_type: 'control_strategy', max_occupancy: 100,
      });
      expect(rule.status).toBe(200);
      const unit = await request(app).post('/api/org-dev/units').set(auth(tokens.headcount)).send({
        code: uniq('DENY-HC').toUpperCase(), name: '越权组织', unit_type: 'department',
      });
      expect(unit.status).toBe(403);
      const position = await request(app).post('/api/org-dev/positions').set(auth(tokens.headcount)).send({
        code: uniq('DENY-HC-POS').toUpperCase(), name: '越权岗位',
      });
      expect(position.status).toBe(403);
      const template = await request(app).post('/api/org-dev/templates').set(auth(tokens.headcount)).send({
        code: uniq('DENY-HC-TPL').toUpperCase(), name: '越权模板', type: 'org',
      });
      expect(template.status).toBe(403);
    });

    it('岗位与职位体系写权限相互隔离', async () => {
      const position = await request(app).post('/api/org-dev/positions').set(auth(tokens.positions)).send({
        code: uniq('PERM-POS-W').toUpperCase(), name: '权限岗位', org_unit_id: deptItId,
      });
      expect(position.status).toBe(200);
      const deniedSystem = await request(app).post('/api/org-dev/job-systems').set(auth(tokens.positions)).send({
        code: uniq('DENY-POS-JS').toUpperCase(), name: '越权职位体系',
      });
      expect(deniedSystem.status).toBe(403);
      const system = await request(app).post('/api/org-dev/job-systems').set(auth(tokens.jobSystem)).send({
        code: uniq('PERM-JS-W').toUpperCase(), name: '权限职位体系',
      });
      expect(system.status).toBe(200);
      const deniedPosition = await request(app).post('/api/org-dev/positions').set(auth(tokens.jobSystem)).send({
        code: uniq('DENY-JS-POS').toUpperCase(), name: '越权岗位',
      });
      expect(deniedPosition.status).toBe(403);
    });

    it('矩阵与样板间写权限相互隔离', async () => {
      const assignment = await request(app).post('/api/org-dev/matrix/assignments').set(auth(tokens.matrix)).send({
        user_id: chenjunId, org_unit_id: deptItId, assignment_type: 'project', is_primary: false, allocation_pct: 10,
      });
      expect(assignment.status).toBe(200);
      const delAssignment = await request(app).delete(`/api/org-dev/matrix/assignments/${assignment.body.id}`).set(auth(tokens.matrix));
      expect(delAssignment.status).toBe(200);
      const relation = await request(app).post('/api/org-dev/matrix/relations').set(auth(tokens.matrix)).send({
        user_id: chenjunId, manager_user_id: wangfangId, relation_type: 'dotted', org_unit_id: deptItId,
      });
      expect(relation.status).toBe(200);
      const delRelation = await request(app).delete(`/api/org-dev/matrix/relations/${relation.body.id}`).set(auth(tokens.matrix));
      expect(delRelation.status).toBe(200);
      const deniedTemplate = await request(app).post('/api/org-dev/templates').set(auth(tokens.matrix)).send({
        code: uniq('DENY-MX-TPL').toUpperCase(), name: '越权模板', type: 'org',
      });
      expect(deniedTemplate.status).toBe(403);
      const template = await request(app).post('/api/org-dev/templates').set(auth(tokens.templates)).send({
        code: uniq('PERM-TPL-W').toUpperCase(), name: '权限模板', type: 'org', payload: { units: [], positions: [] },
      });
      expect(template.status).toBe(200);
      const apply = await request(app).post(`/api/org-dev/templates/${template.body.id}/apply`).set(auth(tokens.templates)).send({});
      expect(apply.status).toBe(200);
      const deniedAssignment = await request(app).post('/api/org-dev/matrix/assignments').set(auth(tokens.templates)).send({
        user_id: chenjunId, org_unit_id: deptItId, assignment_type: 'project', is_primary: false, allocation_pct: 10,
      });
      expect(deniedAssignment.status).toBe(403);
    });

    it('组织单元写权限按组织类型隔离', async () => {
      const adminUnit = await request(app).post('/api/org-dev/units').set(auth(tokens.admin)).send({
        code: uniq('PERM-ADMIN-W').toUpperCase(), name: '权限行政组织', unit_type: 'department', parent_id: deptFinId,
      });
      expect(adminUnit.status).toBe(200);
      const deniedProject = await request(app).post('/api/org-dev/units').set(auth(tokens.admin)).send({
        code: uniq('DENY-ADMIN-PRJ').toUpperCase(), name: '越权项目团队', unit_type: 'project', parent_id: deptFinId,
      });
      expect(deniedProject.status).toBe(403);
      const deniedTeam = await request(app).post('/api/org-dev/units').set(auth(tokens.admin)).send({
        code: uniq('DENY-ADMIN-TEAM').toUpperCase(), name: '越权工作组', unit_type: 'team', parent_id: deptFinId,
      });
      expect(deniedTeam.status).toBe(403);
      const projectUnit = await request(app).post('/api/org-dev/units').set(auth(tokens.project)).send({
        code: uniq('PERM-PROJECT-W').toUpperCase(), name: '权限项目团队', unit_type: 'project', parent_id: deptFinId,
      });
      expect(projectUnit.status).toBe(200);
      const deniedUpdate = await request(app).put(`/api/org-dev/units/${adminUnit.body.id}`).set(auth(tokens.project)).send({ name: '越权修改' });
      expect(deniedUpdate.status).toBe(403);
      const projectUpdate = await request(app).put(`/api/org-dev/units/${projectUnit.body.id}`).set(auth(tokens.project)).send({ name: '权限项目团队-改' });
      expect(projectUpdate.status).toBe(200);
      const deniedTypeChange = await request(app).put(`/api/org-dev/units/${adminUnit.body.id}`).set(auth(tokens.admin)).send({ unit_type: 'project' });
      expect(deniedTypeChange.status).toBe(403);
      const teamUnit = await request(app).post('/api/org-dev/units').set(auth(tokens.team)).send({
        code: uniq('PERM-TEAM-W').toUpperCase(), name: '权限工作组', unit_type: 'team', parent_id: deptFinId,
      });
      expect(teamUnit.status).toBe(200);
      const deniedTeamUpdate = await request(app).put(`/api/org-dev/units/${projectUnit.body.id}`).set(auth(tokens.team)).send({ name: '越权修改' });
      expect(deniedTeamUpdate.status).toBe(403);
      const adminDelete = await request(app).delete(`/api/org-dev/units/${adminUnit.body.id}`).set(auth(tokens.admin));
      expect(adminDelete.status).toBe(200);
    });

    it('历史回溯按实体类型校验模块写权限', async () => {
      const overviewRestore = await request(app).post(`/api/org-dev/history/${orgUnitUpdateLogId}/restore`).set(auth(tokens.overview));
      expect(overviewRestore.status).toBe(200);
      const adminRestore = await request(app).post(`/api/org-dev/history/${orgUnitUpdateLogId}/restore`).set(auth(tokens.admin));
      expect(adminRestore.status).toBe(200);
      const projectRestoreAdmin = await request(app).post(`/api/org-dev/history/${orgUnitUpdateLogId}/restore`).set(auth(tokens.project));
      expect(projectRestoreAdmin.status).toBe(403);
      const positionsRestore = await request(app).post(`/api/org-dev/history/${positionUpdateLogId}/restore`).set(auth(tokens.positions));
      expect(positionsRestore.status).toBe(200);
      const headcountRestorePosition = await request(app).post(`/api/org-dev/history/${positionUpdateLogId}/restore`).set(auth(tokens.headcount));
      expect(headcountRestorePosition.status).toBe(403);
      const jobSystemRestore = await request(app).post(`/api/org-dev/history/${jobPositionUpdateLogId}/restore`).set(auth(tokens.jobSystem));
      expect(jobSystemRestore.status).toBe(200);
      const positionsRestoreJob = await request(app).post(`/api/org-dev/history/${jobPositionUpdateLogId}/restore`).set(auth(tokens.positions));
      expect(positionsRestoreJob.status).toBe(403);
      const headcountRestore = await request(app).post(`/api/org-dev/history/${headcountUpdateLogId}/restore`).set(auth(tokens.headcount));
      expect(headcountRestore.status).toBe(200);
      const overviewRestoreHeadcount = await request(app).post(`/api/org-dev/history/${headcountUpdateLogId}/restore`).set(auth(tokens.overview));
      expect(overviewRestoreHeadcount.status).toBe(403);
    });

    it('父级 org_dev 仍可写入全部模块', async () => {
      const unit = await request(app).post('/api/org-dev/units').set(auth(tokens.parent)).send({
        code: uniq('PERM-PARENT-UNIT').toUpperCase(), name: '父级权限组织', unit_type: 'project', parent_id: deptFinId,
      });
      expect(unit.status).toBe(200);
      const rule = await request(app).post('/api/org-dev/headcount/rules').set(auth(tokens.parent)).send({
        name: uniq('父级权限规则'), rule_type: 'control_strategy', max_occupancy: 100,
      });
      expect(rule.status).toBe(200);
      const position = await request(app).post('/api/org-dev/positions').set(auth(tokens.parent)).send({
        code: uniq('PERM-PARENT-POS').toUpperCase(), name: '父级权限岗位', org_unit_id: deptItId,
      });
      expect(position.status).toBe(200);
      const template = await request(app).post('/api/org-dev/templates').set(auth(tokens.parent)).send({
        code: uniq('PERM-PARENT-TPL').toUpperCase(), name: '父级权限模板', type: 'org', payload: { units: [], positions: [] },
      });
      expect(template.status).toBe(200);
      const delUnit = await request(app).delete(`/api/org-dev/units/${unit.body.id}`).set(auth(tokens.parent));
      expect(delUnit.status).toBe(200);
    });
  });

  describe('集团组织层级', () => {
    it('组织树包含集团总部与华东分公司层级', async () => {
      const res = await request(app).get('/api/organizations/tree').set(auth(adminToken));
      expect(res.status).toBe(200);
      const hq = res.body.find(o => o.id === 'org-hq');
      expect(hq).toBeTruthy();
      expect(hq.org_type).toBe('group');
      expect(hq.children.some(c => c.id === 'org-east')).toBe(true);
      const east = hq.children.find(c => c.id === 'org-east');
      expect(east.parent_id).toBe('org-hq');
      expect(east.level).toBe(2);
    });

    it('组织列表返回负责人、上级与层级字段', async () => {
      const res = await request(app).get('/api/organizations').set(auth(adminToken));
      expect(res.status).toBe(200);
      const hq = res.body.find(o => o.id === 'org-hq');
      expect(hq.leader_name).toBeTruthy();
      const east = res.body.find(o => o.id === 'org-east');
      expect(east.parent_name).toBeTruthy();
      expect(east.path).toContain('org-east');
    });

    it('可创建带上级与负责人的集团下级组织', async () => {
      const code = uniq('SUB').toUpperCase();
      const created = await request(app).post('/api/organizations').set(auth(adminToken)).send({
        code, name: '华南区域公司', parent_id: 'org-hq', org_type: 'branch', leader_id: adminId, sort_order: 3, description: '华南区域',
      });
      expect(created.status).toBe(200);
      const detail = await request(app).get(`/api/organizations/${created.body.id}`).set(auth(adminToken));
      expect(detail.status).toBe(200);
      expect(detail.body.parent_id).toBe('org-hq');
      expect(detail.body.level).toBe(2);
      expect(detail.body.path).toBe(`/org-hq/${created.body.id}`);
      const updated = await request(app).put(`/api/organizations/${created.body.id}`).set(auth(adminToken)).send({ description: '华南区域（更新）', leader_id: wangfangId });
      expect(updated.status).toBe(200);
      const after = await request(app).get(`/api/organizations/${created.body.id}`).set(auth(adminToken));
      expect(after.body.description).toBe('华南区域（更新）');
      expect(after.body.leader_name).toBe('王芳');
    });
  });

  describe('行政组织 / 项目团队 / 工作组', () => {
    let unitId;

    it('按类型筛选行政组织、项目团队与工作组', async () => {
      const admin = await request(app).get('/api/org-dev/units?unit_type=admin').set(auth(adminToken));
      expect(admin.status).toBe(200);
      expect(admin.body.total).toBeGreaterThanOrEqual(10);
      expect(admin.body.data.every(u => ['group', 'company', 'branch', 'department'].includes(u.unit_type))).toBe(true);
      const projects = await request(app).get('/api/org-dev/units?unit_type=project').set(auth(adminToken));
      expect(projects.body.total).toBeGreaterThanOrEqual(3);
      expect(projects.body.data.every(u => u.unit_type === 'project')).toBe(true);
      const teams = await request(app).get('/api/org-dev/units?unit_type=team').set(auth(adminToken));
      expect(teams.body.total).toBeGreaterThanOrEqual(3);
      expect(teams.body.data.every(u => u.unit_type === 'team')).toBe(true);
    });

    it('组织树与组织架构图返回层级与岗位', async () => {
      const tree = await request(app).get('/api/org-dev/units/tree').set(auth(adminToken));
      expect(tree.status).toBe(200);
      expect(tree.body.data.length).toBeGreaterThanOrEqual(1);
      expect(tree.body.data[0].children.length).toBeGreaterThan(0);
      const chart = await request(app).get('/api/org-dev/org-chart').set(auth(adminToken));
      expect(chart.status).toBe(200);
      expect(chart.body.data.length).toBeGreaterThanOrEqual(1);
      const finance = chart.body.data[0];
      expect(Array.isArray(finance.positions)).toBe(true);
    });

    it('新增、变更、停用、启用与历史回溯', async () => {
      const code = uniq('UNIT').toUpperCase();
      const created = await request(app).post('/api/org-dev/units').set(auth(adminToken)).send({
        code, name: '测试组织A', unit_type: 'department', parent_id: deptFinId, leader_id: wangfangId, cost_center: 'CC-TEST',
      });
      expect(created.status).toBe(200);
      unitId = created.body.id;
      const detail = await request(app).get(`/api/org-dev/units/${unitId}`).set(auth(adminToken));
      expect(detail.status).toBe(200);
      expect(detail.body.level).toBeGreaterThan(1);
      expect(detail.body.path).toContain(code);
      expect(detail.body.headcount).toBeTruthy();

      const updated = await request(app).put(`/api/org-dev/units/${unitId}`).set(auth(adminToken)).send({ name: '测试组织B', comment: '改名' });
      expect(updated.status).toBe(200);
      expect(updated.body.unit.name).toBe('测试组织B');

      const history = await request(app).get(`/api/org-dev/units/${unitId}/history`).set(auth(adminToken));
      expect(history.status).toBe(200);
      expect(history.body.total).toBeGreaterThanOrEqual(2);
      const updateLog = history.body.data.find(h => h.action === 'update');
      expect(updateLog.before.name).toBe('测试组织A');

      const restore = await request(app).post(`/api/org-dev/history/${updateLog.id}/restore`).set(auth(adminToken));
      expect(restore.status).toBe(200);
      const afterRestore = await request(app).get(`/api/org-dev/units/${unitId}`).set(auth(adminToken));
      expect(afterRestore.body.name).toBe('测试组织A');

      const deactivate = await request(app).post(`/api/org-dev/units/${unitId}/deactivate`).set(auth(adminToken));
      expect(deactivate.status).toBe(200);
      const activate = await request(app).post(`/api/org-dev/units/${unitId}/activate`).set(auth(adminToken));
      expect(activate.status).toBe(200);
      const history2 = await request(app).get(`/api/org-dev/units/${unitId}/history`).set(auth(adminToken));
      expect(history2.body.data.some(h => h.action === 'deactivate')).toBe(true);
      expect(history2.body.data.some(h => h.action === 'activate')).toBe(true);
    });

    it('组织架构图可查看指定组织子树', async () => {
      const res = await request(app).get(`/api/org-dev/units/${deptFinId}/org-chart`).set(auth(adminToken));
      expect(res.status).toBe(200);
      expect(res.body.id).toBe(deptFinId);
      expect(Array.isArray(res.body.positions)).toBe(true);
      expect(res.body.positions.length).toBeGreaterThan(0);
    });

    it('存在下级或岗位的组织不可删除，空组织可删除', async () => {
      const blocked = await request(app).delete(`/api/org-dev/units/${deptFinId}`).set(auth(adminToken));
      expect(blocked.status).toBe(400);
      const del = await request(app).delete(`/api/org-dev/units/${unitId}`).set(auth(adminToken));
      expect(del.status).toBe(200);
    });

    it('组织编码重复与非法上级被拒绝', async () => {
      const dup = await request(app).post('/api/org-dev/units').set(auth(adminToken)).send({ code: 'DEPT-FIN', name: '重复编码' });
      expect(dup.status).toBe(400);
      const badParent = await request(app).post('/api/org-dev/units').set(auth(adminToken)).send({ code: uniq('BAD').toUpperCase(), name: '非法上级', parent_id: 'not-exists' });
      expect(badParent.status).toBe(400);
    });
  });

  describe('职位体系 / 职位 / 标准岗位 / 岗位', () => {
    let systemId;
    let jobPositionId;
    let positionId;

    it('职位体系 CRUD', async () => {
      const list = await request(app).get('/api/org-dev/job-systems').set(auth(adminToken));
      expect(list.status).toBe(200);
      expect(list.body.total).toBeGreaterThanOrEqual(3);
      const code = uniq('JS').toUpperCase();
      const created = await request(app).post('/api/org-dev/job-systems').set(auth(adminToken)).send({ code, name: '测试序列', description: '测试' });
      expect(created.status).toBe(200);
      systemId = created.body.id;
      const updated = await request(app).put(`/api/org-dev/job-systems/${systemId}`).set(auth(adminToken)).send({ name: '测试序列2' });
      expect(updated.status).toBe(200);
      const del = await request(app).delete(`/api/org-dev/job-systems/${systemId}`).set(auth(adminToken));
      expect(del.status).toBe(200);
    });

    it('职位新增、变更、禁用、启用与历史', async () => {
      const systems = await request(app).get('/api/org-dev/job-systems').set(auth(adminToken));
      systemId = systems.body.data[0].id;
      const code = uniq('JP').toUpperCase();
      const created = await request(app).post('/api/org-dev/job-positions').set(auth(adminToken)).send({ code, name: '测试职位', job_system_id: systemId, level: 'P4' });
      expect(created.status).toBe(200);
      jobPositionId = created.body.id;
      const updated = await request(app).put(`/api/org-dev/job-positions/${jobPositionId}`).set(auth(adminToken)).send({ level: 'P5', description: '升级' });
      expect(updated.status).toBe(200);
      const disable = await request(app).post(`/api/org-dev/job-positions/${jobPositionId}/disable`).set(auth(adminToken));
      expect(disable.status).toBe(200);
      const enable = await request(app).post(`/api/org-dev/job-positions/${jobPositionId}/enable`).set(auth(adminToken));
      expect(enable.status).toBe(200);
      const history = await request(app).get(`/api/org-dev/job-positions/${jobPositionId}/history`).set(auth(adminToken));
      expect(history.body.total).toBeGreaterThanOrEqual(4);
      const list = await request(app).get(`/api/org-dev/job-positions?keyword=${code}`).set(auth(adminToken));
      expect(list.body.total).toBe(1);
    });

    it('标准岗位 CRUD', async () => {
      const list = await request(app).get('/api/org-dev/standard-positions').set(auth(adminToken));
      expect(list.body.total).toBeGreaterThanOrEqual(5);
      const code = uniq('STD').toUpperCase();
      const created = await request(app).post('/api/org-dev/standard-positions').set(auth(adminToken)).send({ code, name: '测试标准岗位', category: '测试', level: 'P3' });
      expect(created.status).toBe(200);
      const updated = await request(app).put(`/api/org-dev/standard-positions/${created.body.id}`).set(auth(adminToken)).send({ level: 'P4' });
      expect(updated.status).toBe(200);
      const del = await request(app).delete(`/api/org-dev/standard-positions/${created.body.id}`).set(auth(adminToken));
      expect(del.status).toBe(200);
    });

    it('岗位新增、汇报关系、变更、停用与历史', async () => {
      const list = await request(app).get('/api/org-dev/positions').set(auth(adminToken));
      expect(list.status).toBe(200);
      expect(list.body.total).toBeGreaterThanOrEqual(8);
      const tree = await request(app).get('/api/org-dev/positions/reporting-tree').set(auth(adminToken));
      expect(tree.status).toBe(200);
      expect(tree.body.data.length).toBeGreaterThanOrEqual(1);
      const code = uniq('POS').toUpperCase();
      const created = await request(app).post('/api/org-dev/positions').set(auth(adminToken)).send({
        code, name: '测试岗位', org_unit_id: deptItId, job_position_id: jobPositionId, headcount_limit: 2,
      });
      expect(created.status).toBe(200);
      positionId = created.body.id;
      const updated = await request(app).put(`/api/org-dev/positions/${positionId}`).set(auth(adminToken)).send({ headcount_limit: 3, description: '扩编' });
      expect(updated.status).toBe(200);
      const disable = await request(app).post(`/api/org-dev/positions/${positionId}/disable`).set(auth(adminToken));
      expect(disable.status).toBe(200);
      const enable = await request(app).post(`/api/org-dev/positions/${positionId}/enable`).set(auth(adminToken));
      expect(enable.status).toBe(200);
      const history = await request(app).get(`/api/org-dev/positions/${positionId}/history`).set(auth(adminToken));
      expect(history.body.total).toBeGreaterThanOrEqual(4);
      const updateLog = history.body.data.find(h => h.action === 'update');
      const restore = await request(app).post(`/api/org-dev/history/${updateLog.id}/restore`).set(auth(adminToken));
      expect(restore.status).toBe(200);
      const detail = await request(app).get(`/api/org-dev/positions?keyword=${code}`).set(auth(adminToken));
      expect(detail.body.data[0].headcount_limit).toBe(2);
    });

    it('岗位删除与职位删除约束', async () => {
      const delPos = await request(app).delete(`/api/org-dev/positions/${positionId}`).set(auth(adminToken));
      expect(delPos.status).toBe(200);
      const delJp = await request(app).delete(`/api/org-dev/job-positions/${jobPositionId}`).set(auth(adminToken));
      expect(delJp.status).toBe(200);
    });
  });

  describe('编制管控', () => {
    let unitId;
    let planId;

    it('年度编制计划与使用情况', async () => {
      const plans = await request(app).get('/api/org-dev/headcount/plans').set(auth(adminToken));
      expect(plans.status).toBe(200);
      expect(plans.body.total).toBeGreaterThanOrEqual(16);
      expect(plans.body.totals.approved_headcount).toBeGreaterThan(0);
      const usage = await request(app).get('/api/org-dev/headcount/usage').set(auth(adminToken));
      expect(usage.status).toBe(200);
      expect(usage.body.rows.length).toBeGreaterThanOrEqual(16);
      expect(usage.body.totals.used_headcount).toBeGreaterThan(0);
      const overview = await request(app).get('/api/org-dev/headcount/overview').set(auth(adminToken));
      expect(overview.status).toBe(200);
      expect(overview.body.rules_count).toBeGreaterThanOrEqual(4);
      expect(Array.isArray(overview.body.top_usage)).toBe(true);
    });

    it('编制计划创建、变更、审批与历史', async () => {
      const code = uniq('HC').toUpperCase();
      const createdUnit = await request(app).post('/api/org-dev/units').set(auth(adminToken)).send({ code, name: '编制测试组织', unit_type: 'department', parent_id: deptFinId });
      expect(createdUnit.status).toBe(200);
      unitId = createdUnit.body.id;
      const created = await request(app).post('/api/org-dev/headcount/plans').set(auth(adminToken)).send({ org_unit_id: unitId, year: 2099, planned_headcount: 5, approved_headcount: 3 });
      expect(created.status).toBe(200);
      planId = created.body.id;
      const updated = await request(app).put(`/api/org-dev/headcount/plans/${planId}`).set(auth(adminToken)).send({ approved_headcount: 4, notes: '调整' });
      expect(updated.status).toBe(200);
      const approve = await request(app).post(`/api/org-dev/headcount/plans/${planId}/approve`).set(auth(adminToken));
      expect(approve.status).toBe(200);
      const history = await request(app).get(`/api/org-dev/headcount/plans/${planId}/history`).set(auth(adminToken));
      expect(history.body.total).toBeGreaterThanOrEqual(3);
      const usage = await request(app).get('/api/org-dev/headcount/usage?year=2099').set(auth(adminToken));
      const row = usage.body.rows.find(r => r.org_unit_id === unitId);
      expect(row.approved_headcount).toBe(4);
    });

    it('编制规则 CRUD', async () => {
      const created = await request(app).post('/api/org-dev/headcount/rules').set(auth(adminToken)).send({
        name: '测试管控策略', rule_type: 'control_strategy', org_unit_id: deptSalesId, condition: { max_total: 30 }, max_occupancy: 30,
      });
      expect(created.status).toBe(200);
      const updated = await request(app).put(`/api/org-dev/headcount/rules/${created.body.id}`).set(auth(adminToken)).send({ max_occupancy: 25, enabled: false });
      expect(updated.status).toBe(200);
      const list = await request(app).get('/api/org-dev/headcount/rules').set(auth(adminToken));
      expect(list.body.data.some(r => r.id === created.body.id && r.max_occupancy === 25)).toBe(true);
      const del = await request(app).delete(`/api/org-dev/headcount/rules/${created.body.id}`).set(auth(adminToken));
      expect(del.status).toBe(200);
    });

    it('编制超编触发预警与冲突', async () => {
      const currentYear = new Date().getFullYear();
      const plan = await request(app).post('/api/org-dev/headcount/plans').set(auth(adminToken)).send({ org_unit_id: unitId, year: currentYear, planned_headcount: 1, approved_headcount: 1, status: 'approved' });
      expect(plan.status).toBe(200);
      const a1 = await request(app).post('/api/org-dev/matrix/assignments').set(auth(adminToken)).send({ user_id: adminId, org_unit_id: unitId, assignment_type: 'admin', is_primary: false, counts_headcount: true, allocation_pct: 10 });
      const a2 = await request(app).post('/api/org-dev/matrix/assignments').set(auth(adminToken)).send({ user_id: wangfangId, org_unit_id: unitId, assignment_type: 'admin', is_primary: false, counts_headcount: true, allocation_pct: 10 });
      expect(a1.status).toBe(200);
      expect(a2.status).toBe(200);
      const usage = await request(app).get(`/api/org-dev/headcount/usage?year=${currentYear}`).set(auth(adminToken));
      const row = usage.body.rows.find(r => r.org_unit_id === unitId);
      expect(row.used_headcount).toBe(2);
      expect(row.over_limit).toBe(true);
      const conflicts = await request(app).get('/api/org-dev/matrix/conflicts').set(auth(adminToken));
      expect(conflicts.body.data.some(c => c.type === 'headcount_over_limit' && c.org_unit_id === unitId)).toBe(true);
      await request(app).delete(`/api/org-dev/matrix/assignments/${a1.body.id}`).set(auth(adminToken));
      await request(app).delete(`/api/org-dev/matrix/assignments/${a2.body.id}`).set(auth(adminToken));
    });
  });

  describe('矩阵任职与汇报关系', () => {
    let assignmentId;
    let relationId;

    it('任职列表支持筛选与主岗/矩阵区分', async () => {
      const list = await request(app).get('/api/org-dev/matrix/assignments').set(auth(adminToken));
      expect(list.status).toBe(200);
      expect(list.body.total).toBeGreaterThanOrEqual(14);
      const primary = await request(app).get('/api/org-dev/matrix/assignments?is_primary=1').set(auth(adminToken));
      expect(primary.body.data.every(a => a.is_primary === 1)).toBe(true);
      const projects = await request(app).get('/api/org-dev/matrix/assignments?assignment_type=project').set(auth(adminToken));
      expect(projects.body.total).toBeGreaterThanOrEqual(3);
      expect(projects.body.data.every(a => a.assignment_type === 'project')).toBe(true);
    });

    it('新增、变更、结束与删除任职', async () => {
      const created = await request(app).post('/api/org-dev/matrix/assignments').set(auth(adminToken)).send({
        user_id: adminId, org_unit_id: deptSalesId, assignment_type: 'project', role: 'member', allocation_pct: 20, counts_headcount: false, matrix_line: 'dotted',
      });
      expect(created.status).toBe(200);
      assignmentId = created.body.id;
      const updated = await request(app).put(`/api/org-dev/matrix/assignments/${assignmentId}`).set(auth(adminToken)).send({ allocation_pct: 30, role: 'reviewer' });
      expect(updated.status).toBe(200);
      const ended = await request(app).post(`/api/org-dev/matrix/assignments/${assignmentId}/end`).set(auth(adminToken));
      expect(ended.status).toBe(200);
      const list = await request(app).get('/api/org-dev/matrix/assignments?status=ended').set(auth(adminToken));
      expect(list.body.data.some(a => a.id === assignmentId)).toBe(true);
      const del = await request(app).delete(`/api/org-dev/matrix/assignments/${assignmentId}`).set(auth(adminToken));
      expect(del.status).toBe(200);
    });

    it('主岗唯一：设置新主岗自动取消旧主岗', async () => {
      const before = await request(app).get(`/api/org-dev/matrix/assignments?user_id=${chenjunId}&is_primary=1`).set(auth(adminToken));
      const oldPrimary = before.body.data[0];
      expect(oldPrimary).toBeTruthy();
      const created = await request(app).post('/api/org-dev/matrix/assignments').set(auth(adminToken)).send({
        user_id: chenjunId, org_unit_id: deptItId, assignment_type: 'admin', is_primary: true, allocation_pct: 50,
      });
      expect(created.status).toBe(200);
      const primaries = await request(app).get(`/api/org-dev/matrix/assignments?user_id=${chenjunId}&is_primary=1`).set(auth(adminToken));
      expect(primaries.body.total).toBe(1);
      expect(primaries.body.data[0].id).toBe(created.body.id);
      await request(app).delete(`/api/org-dev/matrix/assignments/${created.body.id}`).set(auth(adminToken));
      const restore = await request(app).put(`/api/org-dev/matrix/assignments/${oldPrimary.id}`).set(auth(adminToken)).send({ is_primary: true });
      expect(restore.status).toBe(200);
    });

    it('汇报人不能是本人', async () => {
      const badAssign = await request(app).post('/api/org-dev/matrix/assignments').set(auth(adminToken)).send({
        user_id: adminId, org_unit_id: deptSalesId, reporting_to_user_id: adminId,
      });
      expect(badAssign.status).toBe(400);
      const badRelation = await request(app).post('/api/org-dev/matrix/relations').set(auth(adminToken)).send({
        user_id: adminId, manager_user_id: adminId, relation_type: 'dotted',
      });
      expect(badRelation.status).toBe(400);
    });

    it('矩阵汇报关系 CRUD 与结束', async () => {
      const list = await request(app).get('/api/org-dev/matrix/relations').set(auth(adminToken));
      expect(list.status).toBe(200);
      expect(list.body.total).toBeGreaterThanOrEqual(8);
      const created = await request(app).post('/api/org-dev/matrix/relations').set(auth(adminToken)).send({
        user_id: wangfangId, manager_user_id: chenjunId, relation_type: 'dotted', org_unit_id: deptSalesId, notes: '测试虚线汇报',
      });
      expect(created.status).toBe(200);
      relationId = created.body.id;
      const updated = await request(app).put(`/api/org-dev/matrix/relations/${relationId}`).set(auth(adminToken)).send({ relation_type: 'functional' });
      expect(updated.status).toBe(200);
      const ended = await request(app).post(`/api/org-dev/matrix/relations/${relationId}/end`).set(auth(adminToken));
      expect(ended.status).toBe(200);
      const del = await request(app).delete(`/api/org-dev/matrix/relations/${relationId}`).set(auth(adminToken));
      expect(del.status).toBe(200);
    });

    it('矩阵总览返回任职、汇报与分配比例', async () => {
      const overview = await request(app).get('/api/org-dev/matrix/overview').set(auth(adminToken));
      expect(overview.status).toBe(200);
      expect(overview.body.total).toBeGreaterThanOrEqual(5);
      const admin = overview.body.data.find(u => u.id === adminId);
      expect(admin.primary_unit_name).toBeTruthy();
      expect(admin.total_allocation_pct).toBeGreaterThanOrEqual(100);
      expect(admin.assignments.length).toBeGreaterThanOrEqual(2);
      const single = await request(app).get(`/api/org-dev/matrix/overview?user_id=${adminId}`).set(auth(adminToken));
      expect(single.body.total).toBe(1);
    });

    it('冲突检测：分配超 100% 与循环汇报', async () => {
      const over = await request(app).post('/api/org-dev/matrix/assignments').set(auth(adminToken)).send({
        user_id: adminId, org_unit_id: deptSalesId, assignment_type: 'project', allocation_pct: 60, counts_headcount: false,
      });
      expect(over.status).toBe(200);
      const conflicts = await request(app).get('/api/org-dev/matrix/conflicts').set(auth(adminToken));
      expect(conflicts.status).toBe(200);
      expect(conflicts.body.data.some(c => c.type === 'over_allocation' && c.user_id === adminId)).toBe(true);
      await request(app).delete(`/api/org-dev/matrix/assignments/${over.body.id}`).set(auth(adminToken));

      const cycle = await request(app).post('/api/org-dev/matrix/relations').set(auth(adminToken)).send({
        user_id: adminId, manager_user_id: wangfangId, relation_type: 'dotted',
      });
      expect(cycle.status).toBe(200);
      const conflicts2 = await request(app).get('/api/org-dev/matrix/conflicts').set(auth(adminToken));
      expect(conflicts2.body.data.some(c => c.type === 'circular_reporting')).toBe(true);
      await request(app).delete(`/api/org-dev/matrix/relations/${cycle.body.id}`).set(auth(adminToken));
    });

    it('矩阵图谱返回节点与边', async () => {
      const graph = await request(app).get('/api/org-dev/matrix/graph').set(auth(adminToken));
      expect(graph.status).toBe(200);
      expect(graph.body.nodes.length).toBeGreaterThan(0);
      expect(graph.body.edges.some(e => e.type === 'dotted')).toBe(true);
      expect(graph.body.edges.some(e => e.type === 'admin')).toBe(true);
    });
  });

  describe('样板间', () => {
    let templateId;

    it('模板列表与创建、变更、历史', async () => {
      const list = await request(app).get('/api/org-dev/templates').set(auth(adminToken));
      expect(list.status).toBe(200);
      expect(list.body.total).toBeGreaterThanOrEqual(4);
      const code = uniq('TPL').toUpperCase();
      const created = await request(app).post('/api/org-dev/templates').set(auth(adminToken)).send({
        code, name: '测试组织模板', type: 'org', description: '测试',
        payload: {
          units: [{ code: 'TEST-ROOT', name: '测试中心', unit_type: 'department', children: [{ code: 'TEST-SUB', name: '测试小组', unit_type: 'team' }] }],
          positions: [{ code: 'TEST-POS', name: '测试岗位', job_position_code: 'JP-RD-ENG', org_unit_code: 'TEST-ROOT', headcount_limit: 2 }],
        },
      });
      expect(created.status).toBe(200);
      templateId = created.body.id;
      const updated = await request(app).put(`/api/org-dev/templates/${templateId}`).set(auth(adminToken)).send({ name: '测试组织模板2' });
      expect(updated.status).toBe(200);
      const history = await request(app).get(`/api/org-dev/templates/${templateId}/history`).set(auth(adminToken));
      expect(history.body.total).toBeGreaterThanOrEqual(2);
    });

    it('应用组织模板创建组织与岗位', async () => {
      const prefix = uniq('AP').toUpperCase();
      const res = await request(app).post(`/api/org-dev/templates/${templateId}/apply`).set(auth(adminToken)).send({ parent_id: deptItId, code_prefix: prefix });
      expect(res.status).toBe(200);
      expect(res.body.created_units).toBe(2);
      expect(res.body.created_positions).toBe(1);
      const units = await request(app).get(`/api/org-dev/units?keyword=${prefix}`).set(auth(adminToken));
      expect(units.body.total).toBe(2);
      const positions = await request(app).get(`/api/org-dev/positions?keyword=${prefix}`).set(auth(adminToken));
      expect(positions.body.total).toBe(1);
    });

    it('应用岗位模板与使用情况统计', async () => {
      const templates = await request(app).get('/api/org-dev/templates?type=position').set(auth(adminToken));
      const tpl = templates.body.data.find(t => t.code === 'TPL-POS-FIN');
      expect(tpl).toBeTruthy();
      const prefix = uniq('PF').toUpperCase();
      const res = await request(app).post(`/api/org-dev/templates/${tpl.id}/apply`).set(auth(adminToken)).send({ org_unit_id: deptFinId, code_prefix: prefix });
      expect(res.status).toBe(200);
      expect(res.body.created_positions).toBe(2);
      const usage = await request(app).get('/api/org-dev/templates/usage').set(auth(adminToken));
      expect(usage.status).toBe(200);
      expect(usage.body.templates.find(t => t.id === tpl.id).usage_count).toBeGreaterThanOrEqual(4);
      expect(usage.body.usages.length).toBeGreaterThanOrEqual(8);
    });

    it('删除模板', async () => {
      const del = await request(app).delete(`/api/org-dev/templates/${templateId}`).set(auth(adminToken));
      expect(del.status).toBe(200);
    });
  });

  describe('洞察、工作台、数据服务与外部服务', () => {
    it('组织洞察返回指标、预警与编制分布', async () => {
      const res = await request(app).get('/api/org-dev/insights').set(auth(adminToken));
      expect(res.status).toBe(200);
      expect(res.body.total_units).toBeGreaterThanOrEqual(16);
      expect(res.body.project_teams).toBeGreaterThanOrEqual(3);
      expect(res.body.work_groups).toBeGreaterThanOrEqual(3);
      expect(res.body.matrix.assignments).toBeGreaterThanOrEqual(14);
      expect(res.body.matrix.dual_reporting_users).toBeGreaterThanOrEqual(1);
      expect(res.body.headcount.approved).toBeGreaterThan(0);
      expect(Array.isArray(res.body.alerts)).toBe(true);
      expect(Array.isArray(res.body.headcount_by_unit)).toBe(true);
    });

    it('全文搜索覆盖组织、岗位、职位、人员与模板', async () => {
      const res = await request(app).get('/api/org-dev/search?q=财务').set(auth(adminToken));
      expect(res.status).toBe(200);
      expect(res.body.total).toBeGreaterThan(0);
      expect(res.body.groups.units.length).toBeGreaterThan(0);
      expect(res.body.groups.positions.length).toBeGreaterThan(0);
      const empty = await request(app).get('/api/org-dev/search?q=').set(auth(adminToken));
      expect(empty.body.total).toBe(0);
    });

    it('HRBP 工作台返回团队运营、空缺岗位与最近变更', async () => {
      const res = await request(app).get('/api/org-dev/workspace/hrbp').set(auth(adminToken));
      expect(res.status).toBe(200);
      expect(res.body.role).toBe('hrbp');
      expect(res.body.team_operations.units).toBeGreaterThan(0);
      expect(Array.isArray(res.body.team_units)).toBe(true);
      expect(Array.isArray(res.body.recent_changes)).toBe(true);
      expect(res.body.recent_changes.length).toBeGreaterThan(0);
    });

    it('经理人工作台返回我的任职、团队与赋能数据', async () => {
      const res = await request(app).get('/api/org-dev/workspace/manager').set(auth(adminToken));
      expect(res.status).toBe(200);
      expect(res.body.role).toBe('manager');
      expect(res.body.user.id).toBe(adminId);
      expect(res.body.my_assignments.length).toBeGreaterThan(0);
      expect(res.body.team_operations.team_members).toBeGreaterThan(0);
      expect(res.body.team_enablement).toHaveProperty('trainings');
    });

    it('业务协同返回 8 个协同模块与计数', async () => {
      const res = await request(app).get('/api/org-dev/collaboration').set(auth(adminToken));
      expect(res.status).toBe(200);
      expect(res.body.modules.length).toBe(8);
      expect(res.body.modules.map(m => m.key)).toEqual(expect.arrayContaining(['employee_relations', 'payroll', 'performance', 'training', 'recruitment', 'talent', 'labor_contract', 'attendance']));
    });

    it('数据服务与外部服务目录', async () => {
      const res = await request(app).get('/api/org-dev/services').set(auth(adminToken));
      expect(res.status).toBe(200);
      expect(res.body.data_services.length).toBe(6);
      expect(res.body.external_services.length).toBe(2);
      expect(res.body.total).toBe(8);
    });

    it('行业对标返回 6 项指标与评分', async () => {
      const res = await request(app).get('/api/org-dev/external/benchmarks').set(auth(adminToken));
      expect(res.status).toBe(200);
      expect(res.body.rows.length).toBe(6);
      expect(res.body.summary.total).toBe(6);
      expect(res.body.summary.score).toBeGreaterThanOrEqual(0);
      expect(res.body.rows.find(r => r.key === 'span_of_control')).toHaveProperty('gap');
    });

    it('组织诊断返回评分、等级与发现项', async () => {
      const res = await request(app).get('/api/org-dev/external/diagnostics').set(auth(adminToken));
      expect(res.status).toBe(200);
      expect(res.body.score).toBeGreaterThanOrEqual(0);
      expect(['A', 'B', 'C', 'D']).toContain(res.body.grade);
      expect(res.body.findings.length).toBeGreaterThan(0);
      expect(res.body.findings[0]).toHaveProperty('suggestion');
    });
  });

  describe('多组织隔离', () => {
    it('华东分公司只看到本组织单元、任职与编制', async () => {
      const units = await request(app).get('/api/org-dev/units').set(auth(adminToken, 'org-east'));
      expect(units.status).toBe(200);
      expect(units.body.total).toBeGreaterThanOrEqual(5);
      expect(units.body.data.every(u => u.org_id === 'org-east')).toBe(true);
      const assignments = await request(app).get('/api/org-dev/matrix/assignments').set(auth(adminToken, 'org-east'));
      expect(assignments.body.data.every(a => a.org_id === 'org-east')).toBe(true);
      const plans = await request(app).get('/api/org-dev/headcount/plans').set(auth(adminToken, 'org-east'));
      expect(plans.body.data.every(p => p.org_id === 'org-east')).toBe(true);
      const insights = await request(app).get('/api/org-dev/insights').set(auth(adminToken, 'org-east'));
      expect(insights.body.total_units).toBe(units.body.total);
    });

    it('华东分公司创建的组织不会出现在总部视图', async () => {
      const code = uniq('EASTU').toUpperCase();
      const created = await request(app).post('/api/org-dev/units').set(auth(adminToken, 'org-east')).send({ code, name: '华东测试组织', unit_type: 'department' });
      expect(created.status).toBe(200);
      const hq = await request(app).get(`/api/org-dev/units?keyword=${code}`).set(auth(adminToken));
      expect(hq.body.total).toBe(0);
      const east = await request(app).get(`/api/org-dev/units?keyword=${code}`).set(auth(adminToken, 'org-east'));
      expect(east.body.total).toBe(1);
    });

    it('华东分公司洞察与总部口径不同', async () => {
      const hq = await request(app).get('/api/org-dev/insights').set(auth(adminToken));
      const east = await request(app).get('/api/org-dev/insights').set(auth(adminToken, 'org-east'));
      expect(east.body.total_units).toBeLessThan(hq.body.total_units);
      expect(east.body.headcount.approved).toBeLessThan(hq.body.headcount.approved);
    });
  });
});
