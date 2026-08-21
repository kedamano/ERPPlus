/**
 * 客户关系模块单元测试
 * TDD 覆盖：客户 / 销售线索 / 服务工单 / 统计
 */
const request = require('supertest');

process.env.JWT_SECRET = 'test-jwt-secret-key-at-least-32-characters-long';

const app = require('../index');

describe('客户关系模块', () => {
  let authToken;

  beforeAll(async () => {
    const loginRes = await request(app)
      .post('/api/auth/login')
      .send({ username: 'admin', password: 'Admin@123' });
    authToken = loginRes.body.token;
  });

  describe('客户管理', () => {
    it('GET /api/crm/customers 应该返回客户列表', async () => {
      const res = await request(app).get('/api/crm/customers').set('Authorization', `Bearer ${authToken}`);
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('data');
      expect(res.body).toHaveProperty('total');
      expect(Array.isArray(res.body.data)).toBe(true);
    });

    it('GET /api/crm/customers 应该支持按类型筛选', async () => {
      const res = await request(app).get('/api/crm/customers?type=enterprise').set('Authorization', `Bearer ${authToken}`);
      expect(res.status).toBe(200);
    });

    it('POST /api/crm/customers 应该创建客户', async () => {
      const res = await request(app)
        .post('/api/crm/customers')
        .set('Authorization', `Bearer ${authToken}`)
        .send({
          name: '测试客户_' + Date.now(),
          type: 'enterprise',
          contact_person: '张三',
          contact_phone: '13800000001',
        });
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('id');
    });

    it('POST /api/crm/customers 应该验证必填字段（缺少 name）', async () => {
      const res = await request(app)
        .post('/api/crm/customers')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ type: 'enterprise' });
      expect(res.status).toBe(400);
      expect(res.body).toHaveProperty('error');
    });

    it('PUT /api/crm/customers/:id 应该更新客户', async () => {
      const createRes = await request(app)
        .post('/api/crm/customers')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ name: '待更新客户_' + Date.now(), contact_person: '张三' });
      const id = createRes.body.id;
      const res = await request(app)
        .put('/api/crm/customers/' + id)
        .set('Authorization', `Bearer ${authToken}`)
        .send({ name: '已更新客户', contact_person: '李四' });
      expect(res.status).toBe(200);
    });
  });

  describe('销售线索', () => {
    it('GET /api/crm/leads 应该返回线索列表', async () => {
      const res = await request(app).get('/api/crm/leads').set('Authorization', `Bearer ${authToken}`);
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('data');
      expect(res.body).toHaveProperty('total');
    });

    it('POST /api/crm/leads 应该创建线索', async () => {
      const res = await request(app)
        .post('/api/crm/leads')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ title: '测试线索_' + Date.now(), amount: 50000 });
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('id');
    });

    it('POST /api/crm/leads 应该验证必填字段', async () => {
      const res = await request(app)
        .post('/api/crm/leads')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ amount: 50000 });
      expect(res.status).toBe(400);
    });

    it('PUT /api/crm/leads/:id 应该更新线索', async () => {
      const createRes = await request(app)
        .post('/api/crm/leads')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ title: '待更新线索_' + Date.now() });
      const id = createRes.body.id;
      const res = await request(app)
        .put('/api/crm/leads/' + id)
        .set('Authorization', `Bearer ${authToken}`)
        .send({ title: '已更新线索', stage: 'qualified' });
      expect(res.status).toBe(200);
    });

    it('GET /api/crm/leads?stage= 应该按阶段筛选', async () => {
      const res = await request(app).get('/api/crm/leads?stage=won').set('Authorization', `Bearer ${authToken}`);
      expect(res.status).toBe(200);
      expect(Array.isArray(res.body.data)).toBe(true);
    });
  });

  describe('服务工单', () => {
    it('GET /api/crm/service 应该返回服务请求列表', async () => {
      const res = await request(app).get('/api/crm/service').set('Authorization', `Bearer ${authToken}`);
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('data');
    });

    it('POST /api/crm/service 应该创建服务请求', async () => {
      const res = await request(app)
        .post('/api/crm/service')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ title: '测试工单_' + Date.now(), type: 'support', priority: 'high' });
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('id');
    });

    it('GET /api/crm/service/:id 应该返回工单详情', async () => {
      const createRes = await request(app)
        .post('/api/crm/service')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ title: '详情测试_' + Date.now() });
      const id = createRes.body.id;
      const res = await request(app).get('/api/crm/service/' + id).set('Authorization', `Bearer ${authToken}`);
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('id', id);
    });

    it('GET /api/crm/service/:id 无效UUID应该返回 400（路由挂在 serviceValidation.update 上）', async () => {
      const res = await request(app)
        .get('/api/crm/service/99999999-9999-9999-9999-999999999999')
        .set('Authorization', `Bearer ${authToken}`);
      expect(res.status).toBe(400);
    });
    it('GET /api/crm/service/:id 有效UUID但不存在应该返回 404', async () => {
      const res = await request(app)
        .get('/api/crm/service/00000000-0000-0000-0000-000000000000')
        .set('Authorization', `Bearer ${authToken}`);
      expect(res.status).toBe(404);
    });

    it('PUT /api/crm/service/:id 应该更新工单', async () => {
      const createRes = await request(app)
        .post('/api/crm/service')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ title: '待更新工单_' + Date.now() });
      const id = createRes.body.id;
      const res = await request(app)
        .put('/api/crm/service/' + id)
        .set('Authorization', `Bearer ${authToken}`)
        .send({ title: '已更新工单' });
      expect(res.status).toBe(200);
    });

    it('PUT /api/crm/service/:id 无效UUID应该返回 400（路由挂在 serviceValidation.update 上）', async () => {
      const res = await request(app)
        .put('/api/crm/service/99999999-9999-9999-9999-999999999999')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ title: '已更新工单' });
      expect(res.status).toBe(400);
    });
    it('PUT /api/crm/service/:id 有效UUID但不存在应该返回 404', async () => {
      const res = await request(app)
        .put('/api/crm/service/00000000-0000-0000-0000-000000000000')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ title: '已更新工单' });
      expect(res.status).toBe(404);
    });

    it('PATCH /api/crm/service/:id/status 应该更新工单状态', async () => {
      const createRes = await request(app)
        .post('/api/crm/service')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ title: '状态测试_' + Date.now() });
      const id = createRes.body.id;
      const res = await request(app)
        .patch('/api/crm/service/' + id + '/status')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ status: 'in_progress' });
      expect(res.status).toBe(200);
    });

    it('PATCH /api/crm/service/:id/status 无效UUID应该返回 400（路由挂在 serviceValidation.updateStatus 上）', async () => {
      const res = await request(app)
        .patch('/api/crm/service/99999999-9999-9999-9999-999999999999/status')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ status: 'resolved' });
      expect(res.status).toBe(400);
    });
    it('PATCH /api/crm/service/:id/status 有效UUID但不存在应该返回 404', async () => {
      const res = await request(app)
        .patch('/api/crm/service/00000000-0000-0000-0000-000000000000/status')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ status: 'resolved' });
      expect(res.status).toBe(404);
    });

    it('DELETE /api/crm/service/:id 应该删除工单', async () => {
      const createRes = await request(app)
        .post('/api/crm/service')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ title: '待删除工单_' + Date.now() });
      const id = createRes.body.id;
      const res = await request(app).delete('/api/crm/service/' + id).set('Authorization', `Bearer ${authToken}`);
      expect(res.status).toBe(200);
    });
  });

  describe('CRM统计', () => {
    it('GET /api/crm/stats 应该返回 CRM 统计数据', async () => {
      const res = await request(app).get('/api/crm/stats').set('Authorization', `Bearer ${authToken}`);
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('totalCustomers');
      expect(res.body).toHaveProperty('totalLeadValue');
      expect(res.body).toHaveProperty('wonDeals');
      expect(res.body).toHaveProperty('openService');
      expect(res.body).toHaveProperty('stageStats');
      expect(res.body).toHaveProperty('topCustomers');
      expect(res.body).toHaveProperty('monthlyLeads');
    });
  });

  describe('认证', () => {
    it('GET /api/crm/customers 应该拒绝未认证请求', async () => {
      const res = await request(app).get('/api/crm/customers');
      expect(res.status).toBe(401);
    });
  });
});
