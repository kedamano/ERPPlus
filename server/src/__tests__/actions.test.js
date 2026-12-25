/**
 * AI 洞察历史与行动中心测试
 * 覆盖：每日快照、趋势与风险关闭率、按用户隔离、行动提案/审批/拒绝、权限与幂等
 */
const request = require('supertest');
const { v4: uuidv4 } = require('uuid');

process.env.JWT_SECRET = 'test-jwt-secret-key-at-least-32-characters-long';

const app = require('../app');
const { getDb } = require('../database/db');

async function login(username) {
  const res = await request(app).post('/api/auth/login').send({ username, password: 'Admin@123' });
  return res.body.token;
}

function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

describe('AI 洞察历史与趋势', () => {
  let adminToken;

  beforeAll(async () => {
    adminToken = await login('admin');
  });

  it('GET /api/insights 应返回历史快照与趋势', async () => {
    const res = await request(app).get('/api/insights').set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    expect(res.body.history).toBeTruthy();
    expect(res.body.history.snapshots.length).toBeGreaterThanOrEqual(7);
    expect(res.body.history.trend).toHaveProperty('scoreChange');
    expect(res.body.history.trend).toHaveProperty('resolvedCount');
    expect(res.body.history.trend).toHaveProperty('resolutionRate');
    expect(Array.isArray(res.body.history.trend.dimensionChanges)).toBe(true);
    expect(res.body.history.trend.resolvedCount).toBeGreaterThanOrEqual(1);
  });

  it('同一天重复访问只保留一条当日快照', async () => {
    await request(app).get('/api/insights').set('Authorization', `Bearer ${adminToken}`);
    await request(app).get('/api/insights').set('Authorization', `Bearer ${adminToken}`);
    const db = getDb();
    const row = db.prepare(
      `SELECT COUNT(*) AS cnt FROM insight_snapshots
       WHERE user_id = (SELECT id FROM users WHERE username = 'admin') AND snapshot_date = ?`
    ).get(todayStr());
    expect(row.cnt).toBe(1);
  });

  it('GET /api/insights/history?days=7 应限制返回范围', async () => {
    const res = await request(app).get('/api/insights/history?days=7').set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    expect(res.body.snapshots.length).toBeGreaterThanOrEqual(2);
    expect(res.body.snapshots.length).toBeLessThanOrEqual(8);
    for (let i = 1; i < res.body.snapshots.length; i++) {
      expect(res.body.snapshots[i - 1].date <= res.body.snapshots[i].date).toBe(true);
    }
  });

  it('不同用户的历史快照互相隔离', async () => {
    const token = await login('chenjun');
    const res = await request(app).get('/api/insights/history').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.snapshots).toEqual([]);
    expect(res.body.trend).toBeNull();
  });

  it('未认证请求返回 401', async () => {
    const res = await request(app).get('/api/insights/history');
    expect(res.status).toBe(401);
  });
});

describe('AI 行动中心', () => {
  let adminToken;
  let salesToken;
  const fixture = {
    supplierId: uuidv4(),
    productId: uuidv4(),
    orderId: uuidv4(),
    invoiceId: uuidv4(),
    customerId: uuidv4(),
  };

  beforeAll(async () => {
    adminToken = await login('admin');
    salesToken = await login('chenjun');
    const db = getDb();
    const admin = db.prepare("SELECT id FROM users WHERE username = 'admin'").get();
    const sales = db.prepare("SELECT id FROM users WHERE username = 'chenjun'").get();
    // 自建夹具，避免依赖可能被其他测试清理的种子数据
    db.prepare("INSERT INTO suppliers (id, name, category, status) VALUES (?, ?, '测试', 'active')")
      .run(fixture.supplierId, 'AI行动测试供应商');
    db.prepare(
      `INSERT INTO products (id, code, name, category, unit, cost_price, sale_price, stock_qty, min_stock, max_stock, supplier_id, status)
       VALUES (?, 'ACT-TEST-PROD', 'AI行动测试低库存产品', '测试', '件', 50, 100, 0, 10, 100, ?, 'active')`
    ).run(fixture.productId, fixture.supplierId);
    db.prepare("INSERT INTO customers (id, name, credit_level, owner_id, status) VALUES (?, 'AI行动测试客户', 'B', ?, 'active')")
      .run(fixture.customerId, sales.id);
    db.prepare(
      `INSERT INTO sales_orders (id, order_no, customer_id, total_amount, status, order_date, created_by, created_at)
       VALUES (?, 'SO-ACT-TEST-001', ?, 1000, 'draft', date('now', '-10 days'), ?, datetime('now', '-10 days'))`
    ).run(fixture.orderId, fixture.customerId, sales.id);
    db.prepare(
      `INSERT INTO invoices (id, invoice_no, type, customer_id, amount, tax, total, due_date, status, paid_amount, created_by, created_at)
       VALUES (?, 'INV-ACT-TEST-001', 'sales', ?, 5000, 0, 5000, date('now', '-10 days'), 'unpaid', 0, ?, datetime('now', '-20 days'))`
    ).run(fixture.invoiceId, fixture.customerId, admin.id);
  });

  afterAll(() => {
    const db = getDb();
    db.prepare("DELETE FROM purchase_order_items WHERE order_id IN (SELECT id FROM purchase_orders WHERE notes LIKE 'AI 智能补货建议自动生成%')").run();
    db.prepare("DELETE FROM purchase_orders WHERE notes LIKE 'AI 智能补货建议自动生成%'").run();
    db.prepare('DELETE FROM ai_actions').run();
    db.prepare('DELETE FROM sales_orders WHERE id = ?').run(fixture.orderId);
    db.prepare('DELETE FROM invoices WHERE id = ?').run(fixture.invoiceId);
    db.prepare('DELETE FROM products WHERE id = ?').run(fixture.productId);
    db.prepare('DELETE FROM suppliers WHERE id = ?').run(fixture.supplierId);
    db.prepare('DELETE FROM customers WHERE id = ?').run(fixture.customerId);
  });

  it('创建补货行动提案并出现在列表中', async () => {
    const res = await request(app)
      .post('/api/insights/actions')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ type: 'replenish' });
    expect(res.status).toBe(201);
    expect(res.body.action.status).toBe('pending');
    expect(res.body.action.type).toBe('replenish');
    expect(res.body.action.summary).toContain('低库存');

    const list = await request(app).get('/api/insights/actions').set('Authorization', `Bearer ${adminToken}`);
    expect(list.status).toBe(200);
    expect(list.body.actions.some(a => a.id === res.body.action.id)).toBe(true);
  });

  it('批准补货行动后生成采购草稿并标记已执行', async () => {
    const created = await request(app)
      .post('/api/insights/actions')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ type: 'replenish' });
    const id = created.body.action.id;
    const res = await request(app)
      .post(`/api/insights/actions/${id}/approve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({});
    expect(res.status).toBe(200);
    expect(res.body.action.status).toBe('executed');
    expect(res.body.result.created.length).toBeGreaterThan(0);
    expect(res.body.result.totalAmount).toBeGreaterThan(0);

    const again = await request(app)
      .post(`/api/insights/actions/${id}/approve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({});
    expect(again.status).toBe(409);
  });

  it('拒绝行动后状态为 rejected 并记录原因', async () => {
    const created = await request(app)
      .post('/api/insights/actions')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ type: 'notify_overdue' });
    const id = created.body.action.id;
    const res = await request(app)
      .post(`/api/insights/actions/${id}/reject`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ note: '本月已安排催收' });
    expect(res.status).toBe(200);
    expect(res.body.action.status).toBe('rejected');
    expect(res.body.action.decision_note).toBe('本月已安排催收');
  });

  it('批准催收行动应通知财务人员', async () => {
    const created = await request(app)
      .post('/api/insights/actions')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ type: 'notify_overdue' });
    const res = await request(app)
      .post(`/api/insights/actions/${created.body.action.id}/approve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({});
    expect(res.status).toBe(200);
    expect(res.body.result.notified).toBeGreaterThan(0);
    expect(res.body.result.count).toBeGreaterThan(0);
  });

  it('批准订单跟进行动应通知销售负责人', async () => {
    const created = await request(app)
      .post('/api/insights/actions')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ type: 'notify_stale_orders' });
    const res = await request(app)
      .post(`/api/insights/actions/${created.body.action.id}/approve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({});
    expect(res.status).toBe(200);
    expect(res.body.result.notified).toBeGreaterThan(0);
    expect(res.body.result.count).toBeGreaterThan(0);
  });

  it('销售经理无权发起补货行动', async () => {
    const res = await request(app)
      .post('/api/insights/actions')
      .set('Authorization', `Bearer ${salesToken}`)
      .send({ type: 'replenish' });
    expect(res.status).toBe(403);
  });

  it('销售经理可以发起订单跟进行动，但列表只包含 CRM 行动', async () => {
    const created = await request(app)
      .post('/api/insights/actions')
      .set('Authorization', `Bearer ${salesToken}`)
      .send({ type: 'notify_stale_orders' });
    expect(created.status).toBe(201);
    const list = await request(app).get('/api/insights/actions').set('Authorization', `Bearer ${salesToken}`);
    expect(list.status).toBe(200);
    expect(list.body.actions.length).toBeGreaterThan(0);
    expect(list.body.actions.every(a => a.module === 'crm')).toBe(true);
  });

  it('不支持的 action 类型返回 400', async () => {
    const res = await request(app)
      .post('/api/insights/actions')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ type: 'drop_database' });
    expect(res.status).toBe(400);
  });

  it('审批不存在的行动返回 404', async () => {
    const res = await request(app)
      .post('/api/insights/actions/not-exist/approve')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({});
    expect(res.status).toBe(404);
  });

  it('未认证请求返回 401', async () => {
    const res = await request(app).get('/api/insights/actions');
    expect(res.status).toBe(401);
  });
});
