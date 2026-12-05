/**
 * 幂等键与统一错误码测试
 *
 * 幂等：同 Idempotency-Key 重放不重复执行业务；同键不同体 409；并发重放 409。
 * 错误码：关键失败响应携带稳定 code，前端可按码处理。
 */
const request = require('supertest');
const { v4: uuidv4 } = require('uuid');
const app = require('../app');
const { getDb } = require('../database/db');

describe('幂等键与错误码', () => {
  let token;
  let customerId;
  let supplierId;

  beforeAll(async () => {
    const login = await request(app).post('/api/auth/login').send({ username: 'admin', password: 'Admin@123' });
    token = login.body.token;
    const db = getDb();
    customerId = db.prepare('SELECT id FROM customers LIMIT 1').get().id;
    supplierId = db.prepare('SELECT id FROM suppliers LIMIT 1').get().id;
  });

  const auth = (r) => r.set('Authorization', `Bearer ${token}`);

  describe('发票创建幂等', () => {
    it('同键同体重放：只创建一张发票，第二次返回相同响应', async () => {
      const key = uuidv4();
      const body = { type: 'sales', amount: 777, tax_rate: 0, customer_id: customerId };
      const first = await auth(request(app).post('/api/finance/invoices')).set('Idempotency-Key', key).send(body);
      expect(first.status).toBe(200);
      const second = await auth(request(app).post('/api/finance/invoices')).set('Idempotency-Key', key).send(body);
      expect(second.status).toBe(200);
      expect(second.body.id).toBe(first.body.id);
      expect(second.body.invoice_no).toBe(first.body.invoice_no);

      const db = getDb();
      const count = db.prepare('SELECT COUNT(*) as cnt FROM invoices WHERE invoice_no = ?').get(first.body.invoice_no).cnt;
      expect(count).toBe(1);
    });

    it('同键不同体：409 IDEMPOTENCY_CONFLICT', async () => {
      const key = uuidv4();
      await auth(request(app).post('/api/finance/invoices')).set('Idempotency-Key', key)
        .send({ type: 'sales', amount: 100, tax_rate: 0, customer_id: customerId });
      const res = await auth(request(app).post('/api/finance/invoices')).set('Idempotency-Key', key)
        .send({ type: 'sales', amount: 999, tax_rate: 0, customer_id: customerId });
      expect(res.status).toBe(409);
      expect(res.body.code).toBe(10010000007);
    });

    it('不同键：各自创建', async () => {
      const a = await auth(request(app).post('/api/finance/invoices')).set('Idempotency-Key', uuidv4())
        .send({ type: 'sales', amount: 10, tax_rate: 0, customer_id: customerId });
      const b = await auth(request(app).post('/api/finance/invoices')).set('Idempotency-Key', uuidv4())
        .send({ type: 'sales', amount: 10, tax_rate: 0, customer_id: customerId });
      expect(a.body.id).not.toBe(b.body.id);
    });

    it('无键请求不受影响（向后兼容）', async () => {
      const res = await auth(request(app).post('/api/finance/invoices'))
        .send({ type: 'sales', amount: 20, tax_rate: 0, customer_id: customerId });
      expect(res.status).toBe(200);
    });

    it('键过短被拒绝', async () => {
      const res = await auth(request(app).post('/api/finance/invoices')).set('Idempotency-Key', 'short')
        .send({ type: 'sales', amount: 20, tax_rate: 0, customer_id: customerId });
      expect(res.status).toBe(400);
      expect(res.body.code).toBe(10010000001);
    });
  });

  describe('付款幂等（最危险路径）', () => {
    it('同键重放付款不会重复扣款', async () => {
      const db = getDb();
      const created = await auth(request(app).post('/api/finance/invoices'))
        .send({ type: 'sales', amount: 500, tax_rate: 0, customer_id: customerId });
      const invId = created.body.id;

      const key = uuidv4();
      const first = await auth(request(app).patch(`/api/finance/invoices/${invId}/pay`))
        .set('Idempotency-Key', key).send({ amount: 200 });
      expect(first.status).toBe(200);
      expect(first.body.paid_amount).toBe(200);

      const replay = await auth(request(app).patch(`/api/finance/invoices/${invId}/pay`))
        .set('Idempotency-Key', key).send({ amount: 200 });
      expect(replay.status).toBe(200);
      expect(replay.body.paid_amount).toBe(200); // 仍是 200，不是 400

      const row = db.prepare('SELECT paid_amount, status FROM invoices WHERE id = ?').get(invId);
      expect(row.paid_amount).toBe(200);
      expect(row.status).toBe('partial');
    });

    it('无键的重复付款仍被业务规则拦截（已付清）', async () => {
      const created = await auth(request(app).post('/api/finance/invoices'))
        .send({ type: 'sales', amount: 100, tax_rate: 0, customer_id: customerId });
      const invId = created.body.id;
      await auth(request(app).patch(`/api/finance/invoices/${invId}/pay`)).send({});
      const again = await auth(request(app).patch(`/api/finance/invoices/${invId}/pay`)).send({ amount: 10 });
      expect(again.status).toBe(400);
      expect(again.body.code).toBe(1007003005); // INVOICE_ALREADY_PAID
    });
  });

  describe('采购收货幂等', () => {
    it('重复收货不重复加库存（业务级守卫）', async () => {
      const db = getDb();
      const product = db.prepare('SELECT id, stock_qty FROM products LIMIT 1').get();
      const orderId = uuidv4();
      db.prepare(`INSERT INTO purchase_orders (id, order_no, supplier_id, total_amount, status, created_by)
        VALUES (?, ?, ?, 100, 'approved', ?)`).run(orderId, 'IDEM-PO-001', supplierId, token ? db.prepare("SELECT id FROM users WHERE username='admin'").get().id : null);
      db.prepare(`INSERT INTO purchase_order_items (id, order_id, product_id, quantity, unit_price, amount)
        VALUES (?, ?, ?, ?, ?, ?)`).run(uuidv4(), orderId, product.id, 5, 20, 100);

      const first = await auth(request(app).put(`/api/inventory/purchase-orders/${orderId}/status`)).send({ status: 'received' });
      expect(first.status).toBe(200);
      const afterFirst = db.prepare('SELECT stock_qty FROM products WHERE id = ?').get(product.id).stock_qty;
      expect(afterFirst).toBe(product.stock_qty + 5);

      // 无键重复提交：业务守卫兜底，库存不再增加
      const second = await auth(request(app).put(`/api/inventory/purchase-orders/${orderId}/status`)).send({ status: 'received' });
      expect(second.status).toBe(200);
      const afterSecond = db.prepare('SELECT stock_qty FROM products WHERE id = ?').get(product.id).stock_qty;
      expect(afterSecond).toBe(afterFirst);

      db.prepare('DELETE FROM inventory_transactions WHERE reference_id = ?').run(orderId);
      db.prepare('DELETE FROM purchase_order_items WHERE order_id = ?').run(orderId);
      db.prepare('DELETE FROM purchase_orders WHERE id = ?').run(orderId);
    });

    it('不存在的订单返回 404 带错误码', async () => {
      const res = await auth(request(app).put(`/api/inventory/purchase-orders/${uuidv4()}/status`)).send({ status: 'received' });
      expect(res.status).toBe(404);
      expect(res.body.code).toBe(1006003000);
    });
  });

  describe('统一错误码', () => {
    it('未认证返回 401 带 UNAUTHORIZED 码', async () => {
      const res = await request(app).get('/api/finance/invoices');
      expect(res.status).toBe(401);
      expect(res.body.code).toBe(10010000002);
    });

    it('越权返回 403 带 PERMISSION_DENIED 码', async () => {
      const jwt = require('jsonwebtoken');
      const t = jwt.sign({ id: 'x', username: 'x', permissions: JSON.stringify(['hr']) }, process.env.JWT_SECRET);
      const res = await request(app).get('/api/finance/invoices').set('Authorization', `Bearer ${t}`);
      expect(res.status).toBe(403);
      expect(res.body.code).toBe(10020000004);
    });

    it('参数校验失败带 INVALID_PARAM 码与字段明细', async () => {
      const res = await auth(request(app).get('/api/crm/customers')).query({ limit: 9999 });
      expect(res.status).toBe(400);
      expect(res.body.code).toBe(10010000001);
      expect(res.body.details).toBeDefined();
    });

    it('发票校验失败带业务码', async () => {
      const res = await auth(request(app).post('/api/finance/invoices')).send({ type: 'sales', amount: -1, customer_id: customerId });
      expect(res.status).toBe(400);
      expect(res.body.code).toBe(1007003002);
    });

    it('未知路由带 NOT_FOUND 码', async () => {
      const res = await auth(request(app).get('/api/nope'));
      expect(res.status).toBe(404);
      expect(res.body.code).toBe(10010000004);
    });

    it('超额付款带 INVOICE_OVERPAY 码', async () => {
      const created = await auth(request(app).post('/api/finance/invoices'))
        .send({ type: 'sales', amount: 100, tax_rate: 0, customer_id: customerId });
      const res = await auth(request(app).patch(`/api/finance/invoices/${created.body.id}/pay`)).send({ amount: 9999 });
      expect(res.status).toBe(400);
      expect(res.body.code).toBe(1007003006);
    });
  });
});
