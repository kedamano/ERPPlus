/**
 * 数据看板模块单元测试
 * TDD 覆盖：看板数据 / 通知已读
 */
const request = require('supertest');

process.env.JWT_SECRET = 'test-jwt-secret-key-at-least-32-characters-long';

const app = require('../index');

describe('数据看板模块', () => {
  let authToken;

  beforeAll(async () => {
    const loginRes = await request(app)
      .post('/api/auth/login')
      .send({ username: 'admin', password: 'Admin@123' });
    authToken = loginRes.body.token;
  });

  describe('看板数据', () => {
    it('GET /api/dashboard 应该返回看板数据', async () => {
      const res = await request(app).get('/api/dashboard').set('Authorization', `Bearer ${authToken}`);
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('kpis');
      expect(res.body).toHaveProperty('revenueTrend');
      expect(res.body).toHaveProperty('salesFunnel');
      expect(res.body).toHaveProperty('deptDistribution');
      expect(res.body).toHaveProperty('projectProgress');
      expect(res.body).toHaveProperty('stockAlerts');
      expect(res.body).toHaveProperty('notifications');
      expect(res.body).toHaveProperty('recentTasks');
      expect(res.body).toHaveProperty('customerByProvince');
    });

    it('GET /api/dashboard kpis 应该包含核心指标', async () => {
      const res = await request(app).get('/api/dashboard').set('Authorization', `Bearer ${authToken}`);
      expect(res.body.kpis).toHaveProperty('totalRevenue');
      expect(res.body.kpis).toHaveProperty('totalCustomers');
      expect(res.body.kpis).toHaveProperty('totalEmployees');
      expect(res.body.kpis).toHaveProperty('activeProjects');
      expect(res.body.kpis).toHaveProperty('totalOrders');
      expect(res.body.kpis).toHaveProperty('pendingOrders');
      expect(res.body.kpis).toHaveProperty('bankBalance');
      expect(res.body.kpis).toHaveProperty('lowStockItems');
      expect(res.body.kpis).toHaveProperty('receivables');
    });

    it('GET /api/dashboard 应该拒绝未认证请求', async () => {
      const res = await request(app).get('/api/dashboard');
      expect(res.status).toBe(401);
    });
  });

  describe('通知已读', () => {
    it('PUT /api/dashboard/notifications/:id/read 应该标记单条已读', async () => {
      const res = await request(app)
        .put('/api/dashboard/notifications/some-id/read')
        .set('Authorization', `Bearer ${authToken}`);
      expect(res.status).toBe(200);
    });

    it('PUT /api/dashboard/notifications/read-all 应该全部标记已读', async () => {
      const res = await request(app)
        .put('/api/dashboard/notifications/read-all')
        .set('Authorization', `Bearer ${authToken}`);
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('message');
    });
  });
});
