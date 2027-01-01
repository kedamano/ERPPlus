/**
 * 运营协同云测试：生产、物流、协同工作流、开放集成、合规风控与备份管理
 */
const fs = require('fs');
const path = require('path');
const request = require('supertest');

process.env.JWT_SECRET = 'test-jwt-secret-key-at-least-32-characters-long';

const app = require('../app');
const { getDb } = require('../database/db');

const login = async (username) => {
  const res = await request(app).post('/api/auth/login').send({ username, password: 'Admin@123' });
  return res.body.token;
};
const auth = (token) => ({ Authorization: `Bearer ${token}` });
let seq = 0;
const uniq = (prefix) => `${prefix}-${Date.now()}-${++seq}`;

describe('运营协同云', () => {
  let adminToken;
  let salesToken;
  let db;
  let productId;
  let customerId;
  let userId;

  beforeAll(async () => {
    db = getDb();
    adminToken = await login('admin');
    salesToken = await login('chenjun');
    productId = db.prepare('SELECT id FROM products ORDER BY code LIMIT 1').get().id;
    customerId = db.prepare('SELECT id FROM customers ORDER BY name LIMIT 1').get().id;
    userId = db.prepare("SELECT id FROM users WHERE username = 'admin'").get().id;
  });

  describe('权限与汇总', () => {
    it('未认证访问返回 401', async () => {
      const res = await request(app).get('/api/operations/production/summary');
      expect(res.status).toBe(401);
    });

    it('无运营权限用户返回 403', async () => {
      const res = await request(app).get('/api/operations/production/summary').set(auth(salesToken));
      expect(res.status).toBe(403);
    });

    it('管理员可读取各模块汇总', async () => {
      for (const path of ['production', 'logistics', 'collaboration', 'integration', 'compliance']) {
        const res = await request(app).get(`/api/operations/${path}/summary`).set(auth(adminToken));
        expect(res.status).toBe(200);
      }
    });

    it('v1 路径可用', async () => {
      const res = await request(app).get('/api/v1/operations/production/plans').set(auth(adminToken));
      expect(res.status).toBe(200);
      expect(Array.isArray(res.body.data)).toBe(true);
    });
  });

  describe('生产管理', () => {
    let planId;
    let orderId;

    it('创建、更新并删除生产计划', async () => {
      const created = await request(app).post('/api/operations/production/plans').set(auth(adminToken)).send({
        plan_no: uniq('PP'), product_id: productId, planned_qty: 100, workshop: '测试车间',
      });
      expect(created.status).toBe(200);
      planId = created.body.id;
      const updated = await request(app).put(`/api/operations/production/plans/${planId}`).set(auth(adminToken)).send({ planned_qty: 120 });
      expect(updated.status).toBe(200);
      const list = await request(app).get('/api/operations/production/plans?keyword=' + encodeURIComponent('测试车间')).set(auth(adminToken));
      expect(list.status).toBe(200);
      expect(list.body.data.some(p => p.id === planId)).toBe(true);
    });

    it('创建工单并完成时同步计划进度', async () => {
      const created = await request(app).post('/api/operations/production/work-orders').set(auth(adminToken)).send({
        order_no: uniq('WO'), plan_id: planId, product_id: productId, quantity: 50, workshop: '测试车间',
      });
      expect(created.status).toBe(200);
      orderId = created.body.id;
      const done = await request(app).put(`/api/operations/production/work-orders/${orderId}`).set(auth(adminToken)).send({ status: 'completed' });
      expect(done.status).toBe(200);
      const plan = db.prepare('SELECT completed_qty FROM production_plans WHERE id = ?').get(planId);
      expect(plan.completed_qty).toBe(50);
      const deleted = await request(app).delete(`/api/operations/production/work-orders/${orderId}`).set(auth(adminToken));
      expect(deleted.status).toBe(200);
      const deletedPlan = await request(app).delete(`/api/operations/production/plans/${planId}`).set(auth(adminToken));
      expect(deletedPlan.status).toBe(200);
    });

    it('创建质检记录并计算合格率', async () => {
      const created = await request(app).post('/api/operations/production/quality').set(auth(adminToken)).send({
        inspection_no: uniq('QI'), product_id: productId, sample_qty: 20, qualified_qty: 18, batch_no: 'B-TEST',
      });
      expect(created.status).toBe(200);
      const row = db.prepare('SELECT defect_qty, result FROM quality_inspections WHERE id = ?').get(created.body.id);
      expect(row.defect_qty).toBe(2);
      expect(row.result).toBe('fail');
      await request(app).delete(`/api/operations/production/quality/${created.body.id}`).set(auth(adminToken));
    });
  });

  describe('物流管理', () => {
    it('创建物流单、查询详情、追加轨迹并删除', async () => {
      const created = await request(app).post('/api/operations/logistics/shipments').set(auth(adminToken)).send({
        shipment_no: uniq('SH'), customer_id: customerId, destination: '测试目的地', carrier: '测试物流',
        items: [{ product_id: productId, quantity: 5 }],
      });
      expect(created.status).toBe(200);
      const id = created.body.id;
      const detail = await request(app).get(`/api/operations/logistics/shipments/${id}`).set(auth(adminToken));
      expect(detail.status).toBe(200);
      expect(detail.body.items.length).toBe(1);
      const event = await request(app).post(`/api/operations/logistics/shipments/${id}/events`).set(auth(adminToken)).send({
        description: '已到达测试中转站', status: 'in_transit', location: '测试中转站',
      });
      expect(event.status).toBe(200);
      const after = await request(app).get(`/api/operations/logistics/shipments/${id}`).set(auth(adminToken));
      expect(after.body.status).toBe('in_transit');
      expect(after.body.events.length).toBeGreaterThanOrEqual(2);
      const deleted = await request(app).delete(`/api/operations/logistics/shipments/${id}`).set(auth(adminToken));
      expect(deleted.status).toBe(200);
    });
  });

  describe('协同与工作流', () => {
    it('创建、更新并删除协同任务', async () => {
      const created = await request(app).post('/api/operations/collaboration/tasks').set(auth(adminToken)).send({
        title: uniq('协同任务'), assignee_id: userId, priority: 'high', due_date: '2027-12-31',
      });
      expect(created.status).toBe(200);
      const updated = await request(app).put(`/api/operations/collaboration/tasks/${created.body.id}`).set(auth(adminToken)).send({ status: 'done' });
      expect(updated.status).toBe(200);
      const row = db.prepare('SELECT status, completed_at FROM collab_tasks WHERE id = ?').get(created.body.id);
      expect(row.status).toBe('done');
      expect(row.completed_at).toBeTruthy();
      await request(app).delete(`/api/operations/collaboration/tasks/${created.body.id}`).set(auth(adminToken));
    });

    it('审批流程按节点流转直至通过', async () => {
      const def = await request(app).post('/api/operations/collaboration/workflows').set(auth(adminToken)).send({
        name: uniq('测试审批'), steps: [{ name: '主管审批', role: '主管' }, { name: '财务审批', role: '财务' }],
      });
      expect(def.status).toBe(200);
      const inst = await request(app).post('/api/operations/collaboration/workflow-instances').set(auth(adminToken)).send({
        definition_id: def.body.id, title: uniq('审批申请'), payload: { amount: 100 },
      });
      expect(inst.status).toBe(200);
      const first = await request(app).post(`/api/operations/collaboration/workflow-instances/${inst.body.id}/action`).set(auth(adminToken)).send({ action: 'approve', comment: '同意' });
      expect(first.body.status).toBe('pending');
      const second = await request(app).post(`/api/operations/collaboration/workflow-instances/${inst.body.id}/action`).set(auth(adminToken)).send({ action: 'approve', comment: '同意' });
      expect(second.body.status).toBe('approved');
      const detail = await request(app).get(`/api/operations/collaboration/workflow-instances/${inst.body.id}`).set(auth(adminToken));
      expect(detail.body.actions.length).toBe(2);
      await request(app).delete(`/api/operations/collaboration/workflow-instances/${inst.body.id}`).set(auth(adminToken));
      await request(app).delete(`/api/operations/collaboration/workflows/${def.body.id}`).set(auth(adminToken));
    });
  });

  describe('开放集成', () => {
    it('API 客户端密钥仅创建时返回，列表不泄露哈希', async () => {
      const created = await request(app).post('/api/operations/integration/api-clients').set(auth(adminToken)).send({
        name: uniq('测试客户端'), scopes: ['inventory:read'], rate_limit: 30,
      });
      expect(created.status).toBe(200);
      expect(created.body.client_secret).toMatch(/^sk_live_/);
      const list = await request(app).get('/api/operations/integration/api-clients').set(auth(adminToken));
      expect(list.status).toBe(200);
      const row = list.body.data.find(c => c.id === created.body.id);
      expect(row).toBeTruthy();
      expect(row.secret_hash).toBeUndefined();
      const rotated = await request(app).post(`/api/operations/integration/api-clients/${created.body.id}/rotate`).set(auth(adminToken));
      expect(rotated.body.client_secret).toMatch(/^sk_live_/);
      await request(app).delete(`/api/operations/integration/api-clients/${created.body.id}`).set(auth(adminToken));
    });

    it('连接器创建、同步与自定义字段校验', async () => {
      const connector = await request(app).post('/api/operations/integration/connectors').set(auth(adminToken)).send({
        name: uniq('测试连接器'), provider: '测试平台', endpoint: 'https://example.com/api',
      });
      expect(connector.status).toBe(200);
      const sync = await request(app).post(`/api/operations/integration/connectors/${connector.body.id}/sync`).set(auth(adminToken));
      expect(sync.status).toBe(200);
      await request(app).delete(`/api/operations/integration/connectors/${connector.body.id}`).set(auth(adminToken));
      const bad = await request(app).post('/api/operations/integration/custom-fields').set(auth(adminToken)).send({
        entity_type: 'customer', field_key: 'bad key', label: '非法字段',
      });
      expect(bad.status).toBe(400);
    });
  });

  describe('合规风控', () => {
    it('风险评估自动计算等级，合规检查可闭环', async () => {
      const risk = await request(app).post('/api/operations/compliance/risks').set(auth(adminToken)).send({
        title: uniq('测试风险'), likelihood: 4, impact: 4, mitigation: '制定缓解措施',
      });
      expect(risk.status).toBe(200);
      expect(risk.body.risk_score).toBe(16);
      expect(risk.body.level).toBe('critical');
      const policy = await request(app).post('/api/operations/compliance/policies').set(auth(adminToken)).send({
        title: uniq('测试制度'), category: 'internal',
      });
      expect(policy.status).toBe(200);
      const check = await request(app).post('/api/operations/compliance/checks').set(auth(adminToken)).send({
        policy_id: policy.body.id, title: uniq('测试检查'), result: 'pass', status: 'closed',
      });
      expect(check.status).toBe(200);
      await request(app).delete(`/api/operations/compliance/checks/${check.body.id}`).set(auth(adminToken));
      await request(app).delete(`/api/operations/compliance/policies/${policy.body.id}`).set(auth(adminToken));
      await request(app).delete(`/api/operations/compliance/risks/${risk.body.id}`).set(auth(adminToken));
    });
  });

  describe('数据备份', () => {
    it('可创建、校验并列出数据库备份', async () => {
      const created = await request(app).post('/api/system/backups').set(auth(adminToken)).send({ keep: 5 });
      expect(created.status).toBe(200);
      expect(created.body.verification.ok).toBe(true);
      const verify = await request(app).post('/api/system/backups/verify').set(auth(adminToken)).send({ name: created.body.name });
      expect(verify.status).toBe(200);
      expect(verify.body.ok).toBe(true);
      const list = await request(app).get('/api/system/backups').set(auth(adminToken));
      expect(list.status).toBe(200);
      expect(list.body.data.some(b => b.name === created.body.name)).toBe(true);
      const backupFile = path.join(path.dirname(require('../database/db').getDatabasePath()), 'backups', created.body.name);
      if (fs.existsSync(backupFile)) fs.rmSync(backupFile, { force: true });
    });
  });
});
