/**
 * AI 经营洞察模块测试
 * 覆盖：洞察总览结构、健康度、预测、简报（规则兜底）、权限裁剪、鉴权与 v1 兼容
 */
const request = require('supertest');

process.env.JWT_SECRET = 'test-jwt-secret-key-at-least-32-characters-long';

const app = require('../app');

async function login(username) {
  const res = await request(app).post('/api/auth/login').send({ username, password: 'Admin@123' });
  return res.body.token;
}

describe('AI 经营洞察模块', () => {
  let adminToken;

  beforeAll(async () => {
    adminToken = await login('admin');
  });

  describe('GET /api/insights', () => {
    it('应该拒绝未认证请求', async () => {
      const res = await request(app).get('/api/insights');
      expect(res.status).toBe(401);
    });

    it('管理员应获得完整洞察结构', async () => {
      const res = await request(app).get('/api/insights').set('Authorization', `Bearer ${adminToken}`);
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('generatedAt');
      expect(res.body).toHaveProperty('health');
      expect(res.body).toHaveProperty('summary');
      expect(Array.isArray(res.body.insights)).toBe(true);
      expect(res.body.finance).not.toBeNull();
      expect(res.body.inventory).not.toBeNull();
      expect(res.body.crm).not.toBeNull();
      expect(res.body.projects).not.toBeNull();
      expect(res.body.hr).not.toBeNull();
    });

    it('健康度分数应在 0-100 且包含维度明细', async () => {
      const res = await request(app).get('/api/insights').set('Authorization', `Bearer ${adminToken}`);
      const { health } = res.body;
      expect(health.score).toBeGreaterThanOrEqual(0);
      expect(health.score).toBeLessThanOrEqual(100);
      expect(['优秀', '良好', '关注', '风险']).toContain(health.grade);
      expect(Array.isArray(health.dimensions)).toBe(true);
      expect(health.dimensions.length).toBeGreaterThan(0);
      for (const d of health.dimensions) {
        expect(d.score).toBeGreaterThanOrEqual(0);
        expect(d.score).toBeLessThanOrEqual(100);
      }
    });

    it('财务洞察应包含 12 个月趋势与 3 个月预测', async () => {
      const res = await request(app).get('/api/insights').set('Authorization', `Bearer ${adminToken}`);
      const { finance, forecast } = res.body;
      expect(finance.monthly).toHaveLength(12);
      expect(finance.forecast).toHaveLength(3);
      expect(forecast).toHaveLength(3);
      expect(finance).toHaveProperty('aging');
      expect(finance.aging).toHaveProperty('current');
      expect(finance.aging).toHaveProperty('90_plus');
      expect(finance).toHaveProperty('topDebtors');
      expect(finance).toHaveProperty('runwayMonths');
    });

    it('库存洞察应给出补货建议与预计成本', async () => {
      const res = await request(app).get('/api/insights').set('Authorization', `Bearer ${adminToken}`);
      const { inventory } = res.body;
      expect(inventory).toHaveProperty('totalProducts');
      expect(Array.isArray(inventory.reorder)).toBe(true);
      for (const item of inventory.reorder) {
        expect(item.suggested_qty).toBeGreaterThan(0);
        expect(item.estimated_cost).toBeGreaterThanOrEqual(0);
      }
    });

    it('洞察应按严重程度排序且包含可执行建议', async () => {
      const res = await request(app).get('/api/insights').set('Authorization', `Bearer ${adminToken}`);
      const rank = { critical: 0, warning: 1, opportunity: 2, info: 3 };
      const list = res.body.insights;
      for (let i = 1; i < list.length; i++) {
        expect(rank[list[i - 1].severity]).toBeLessThanOrEqual(rank[list[i].severity]);
      }
      for (const item of list) {
        expect(item).toHaveProperty('title');
        expect(item).toHaveProperty('recommendation');
        expect(item).toHaveProperty('action');
        expect(item.action.path).toMatch(/^\//);
      }
    });

    it('应支持 /api/v1 版本化路径', async () => {
      const res = await request(app).get('/api/v1/insights').set('Authorization', `Bearer ${adminToken}`);
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('health');
    });
  });

  describe('权限裁剪', () => {
    it('普通员工（仅 dashboard/ai）不应看到财务、库存、CRM、项目、HR 洞察', async () => {
      const token = await login('zhaoming');
      const res = await request(app).get('/api/insights').set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(200);
      expect(res.body.finance).toBeNull();
      expect(res.body.inventory).toBeNull();
      expect(res.body.crm).toBeNull();
      expect(res.body.projects).toBeNull();
      expect(res.body.hr).toBeNull();
      expect(res.body.insights).toEqual([]);
    });

    it('销售经理应看到 CRM 与项目洞察，但看不到财务与库存', async () => {
      const token = await login('chenjun');
      const res = await request(app).get('/api/insights').set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(200);
      expect(res.body.finance).toBeNull();
      expect(res.body.inventory).toBeNull();
      expect(res.body.crm).not.toBeNull();
      expect(res.body.projects).not.toBeNull();
      expect(res.body.insights.every(i => ['crm', 'projects'].includes(i.module))).toBe(true);
    });

    it('财务经理应看到财务与库存洞察，但看不到 CRM 与 HR', async () => {
      const token = await login('wangfang');
      const res = await request(app).get('/api/insights').set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(200);
      expect(res.body.finance).not.toBeNull();
      expect(res.body.inventory).not.toBeNull();
      expect(res.body.crm).toBeNull();
      expect(res.body.hr).toBeNull();
    });
  });

  describe('POST /api/insights/replenish', () => {
    it('管理员应能根据低库存一键生成采购草稿', async () => {
      const res = await request(app)
        .post('/api/insights/replenish')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({});
      expect(res.status).toBe(200);
      expect(Array.isArray(res.body.created)).toBe(true);
      expect(res.body.created.length).toBeGreaterThan(0);
      expect(res.body.totalAmount).toBeGreaterThan(0);
      for (const order of res.body.created) {
        expect(order.order_no).toMatch(/^PO\d{11}$/);
        expect(order.items.length).toBeGreaterThan(0);
        for (const item of order.items) {
          expect(item.quantity).toBeGreaterThan(0);
          expect(item.amount).toBeCloseTo(item.quantity * item.unit_price, 2);
        }
      }
    });

    it('相同幂等键重放不应重复生成采购单', async () => {
      const key = 'replenish-idem-' + Date.now();
      const first = await request(app)
        .post('/api/insights/replenish')
        .set('Authorization', `Bearer ${adminToken}`)
        .set('Idempotency-Key', key)
        .send({});
      expect(first.status).toBe(200);
      const second = await request(app)
        .post('/api/insights/replenish')
        .set('Authorization', `Bearer ${adminToken}`)
        .set('Idempotency-Key', key)
        .send({});
      expect(second.status).toBe(200);
      expect(second.body.created.map(o => o.order_no)).toEqual(first.body.created.map(o => o.order_no));
    });

    it('无库存权限的用户应被拒绝', async () => {
      const token = await login('chenjun');
      const res = await request(app)
        .post('/api/insights/replenish')
        .set('Authorization', `Bearer ${token}`)
        .send({});
      expect(res.status).toBe(403);
    });

    it('应该拒绝未认证请求', async () => {
      const res = await request(app).post('/api/insights/replenish').send({});
      expect(res.status).toBe(401);
    });
  });

  describe('POST /api/insights/brief', () => {
    it('未配置 GLM 密钥时应返回规则版经营简报', async () => {
      const res = await request(app)
        .post('/api/insights/brief')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({});
      expect(res.status).toBe(200);
      expect(res.body.source).toBe('rules');
      expect(res.body.brief).toContain('经营简报');
      expect(res.body.brief).toContain('综合健康度');
      expect(res.body).toHaveProperty('health');
    });

    it('应该拒绝未认证请求', async () => {
      const res = await request(app).post('/api/insights/brief').send({});
      expect(res.status).toBe(401);
    });
  });
});
