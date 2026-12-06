/**
 * 销售订单测试 —— 销售侧业务闭环
 *
 * 覆盖：创建/列表/详情、明细校验、状态机、出库扣库存与库存不足拦截、
 *       重复出库不重复扣减、开票关联与防重复开票、数据范围。
 */
const request = require('supertest');
const { v4: uuidv4 } = require('uuid');

process.env.JWT_SECRET = 'test-jwt-secret-key-at-least-32-characters-long';

const app = require('../app');
const { getDb } = require('../database/db');

describe('销售订单', () => {
  const db = () => getDb();
  let authToken;
  let customerId;
  let productId;
  let productBId;

  beforeAll(async () => {
    const login = await request(app).post('/api/auth/login').send({ username: 'admin', password: 'Admin@123' });
    authToken = login.body.token;

    customerId = db().prepare('SELECT id FROM customers LIMIT 1').get()?.id;
    // 独立的产品，库存充足，避免与其他套件互相干扰
    const p1 = await request(app).post('/api/inventory/products')
      .set('Authorization', `Bearer ${authToken}`)
      .send({ code: 'SO-P1-' + Date.now(), name: '销售测试产品A', stock_qty: 100, sale_price: 50, cost_price: 30 });
    productId = p1.body.id;
    const p2 = await request(app).post('/api/inventory/products')
      .set('Authorization', `Bearer ${authToken}`)
      .send({ code: 'SO-P2-' + Date.now(), name: '销售测试产品B', stock_qty: 3, sale_price: 20, cost_price: 10 });
    productBId = p2.body.id;
  });

  afterAll(() => {
    const cleanup = [
      () => db().prepare('DELETE FROM sales_order_items WHERE order_id IN (SELECT id FROM sales_orders WHERE order_no LIKE ?)').run('SO%'),
      () => db().prepare('DELETE FROM inventory_transactions WHERE reference_type = ?').run('sales_order'),
      () => db().prepare('DELETE FROM invoices WHERE notes LIKE ?').run('销售订单%开票'),
      () => db().prepare('DELETE FROM sales_orders WHERE order_no LIKE ?').run('SO%'),
      () => db().prepare('DELETE FROM products WHERE code LIKE ?').run('SO-P%'),
    ];
    for (const step of cleanup) { try { step() } catch { /* 清理失败不阻断 */ } }
  });

  const auth = (r) => r.set('Authorization', `Bearer ${authToken}`);
  const stockOf = (id) => db().prepare('SELECT stock_qty FROM products WHERE id = ?').get(id).stock_qty;

  async function createOrder(items) {
    return auth(request(app).post('/api/sales/sales-orders'))
      .send({ customer_id: customerId, items });
  }

  describe('创建与查询', () => {
    it('创建销售订单并返回单号与总额', async () => {
      const res = await createOrder([{ product_id: productId, quantity: 4, unit_price: 50 }]);
      expect(res.status).toBe(200);
      expect(res.body.order_no).toMatch(/^SO/);
      expect(res.body.total_amount).toBe(200);
    });

    it('列表返回订单与明细', async () => {
      const res = await auth(request(app).get('/api/sales/sales-orders'));
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('data');
      expect(res.body.data.length).toBeGreaterThan(0);
      const order = res.body.data.find(o => o.order_no.startsWith('SO'));
      expect(Array.isArray(order.items)).toBe(true);
    });

    it('详情返回明细与客户名', async () => {
      const created = await createOrder([{ product_id: productId, quantity: 2, unit_price: 50 }]);
      const res = await auth(request(app).get(`/api/sales/sales-orders/${created.body.id}`));
      expect(res.status).toBe(200);
      expect(res.body.items).toHaveLength(1);
      expect(res.body.items[0].product_id).toBe(productId);
      expect(res.body).toHaveProperty('customer_name');
    });

    it('不存在的订单返回 404', async () => {
      const res = await auth(request(app).get(`/api/sales/sales-orders/${uuidv4()}`));
      expect(res.status).toBe(404);
      expect(res.body.code).toBe(1006005000);
    });
  });

  describe('明细与客户校验', () => {
    it('缺少客户应被拒绝', async () => {
      const res = await auth(request(app).post('/api/sales/sales-orders'))
        .send({ items: [{ product_id: productId, quantity: 1, unit_price: 10 }] });
      expect(res.status).toBe(400);
      expect(res.body.code).toBe(1006005004);
    });

    it('不存在的客户应被拒绝', async () => {
      const res = await auth(request(app).post('/api/sales/sales-orders'))
        .send({ customer_id: uuidv4(), items: [{ product_id: productId, quantity: 1, unit_price: 10 }] });
      expect(res.status).toBe(400);
    });

    it('空明细应被拒绝', async () => {
      const res = await createOrder([]);
      expect(res.status).toBe(400);
      expect(res.body.code).toBe(1006005002);
    });

    it('数量为 0 或负数的明细应被拒绝', async () => {
      for (const qty of [0, -3]) {
        const res = await createOrder([{ product_id: productId, quantity: qty, unit_price: 10 }]);
        expect(res.status).toBe(400);
        expect(res.body.code).toBe(1006005003);
      }
    });

    it('明细产品不存在应被拒绝', async () => {
      const res = await createOrder([{ product_id: uuidv4(), quantity: 1, unit_price: 10 }]);
      expect(res.status).toBe(400);
    });
  });

  describe('出库与库存', () => {
    it('出库扣减库存并写入出库流水', async () => {
      const created = await createOrder([{ product_id: productId, quantity: 6, unit_price: 50 }]);
      const before = stockOf(productId);

      const res = await auth(request(app).put(`/api/sales/sales-orders/${created.body.id}/status`))
        .send({ status: 'shipped' });
      expect(res.status).toBe(200);

      expect(stockOf(productId)).toBe(before - 6);
      const tx = db().prepare("SELECT * FROM inventory_transactions WHERE reference_id = ? AND type = 'out'").all(created.body.id);
      expect(tx).toHaveLength(1);
      expect(tx[0].quantity).toBe(6);
      expect(tx[0].before_qty).toBe(before);
      expect(tx[0].after_qty).toBe(before - 6);
    });

    it('库存不足时整单拒绝出库且不改动库存', async () => {
      // productB 只有 3 件，下单 10 件
      const created = await createOrder([{ product_id: productBId, quantity: 10, unit_price: 20 }]);
      const before = stockOf(productBId);

      const res = await auth(request(app).put(`/api/sales/sales-orders/${created.body.id}/status`))
        .send({ status: 'shipped' });
      expect(res.status).toBe(400);
      expect(res.body.code).toBe(1006005005);
      expect(res.body.available).toBe(before);

      // 库存未变，订单状态也未变
      expect(stockOf(productBId)).toBe(before);
      const order = db().prepare('SELECT status FROM sales_orders WHERE id = ?').get(created.body.id);
      expect(order.status).toBe('draft');
    });

    it('一单多品中任一不足则整单拒绝（不允许部分出库）', async () => {
      const created = await createOrder([
        { product_id: productId, quantity: 1, unit_price: 50 },
        { product_id: productBId, quantity: 999, unit_price: 20 },
      ]);
      const beforeA = stockOf(productId);
      const beforeB = stockOf(productBId);

      const res = await auth(request(app).put(`/api/sales/sales-orders/${created.body.id}/status`))
        .send({ status: 'shipped' });
      expect(res.status).toBe(400);
      // 充足的那个产品也不能被扣减
      expect(stockOf(productId)).toBe(beforeA);
      expect(stockOf(productBId)).toBe(beforeB);
    });

    it('重复出库不会重复扣减库存', async () => {
      const created = await createOrder([{ product_id: productId, quantity: 2, unit_price: 50 }]);
      await auth(request(app).put(`/api/sales/sales-orders/${created.body.id}/status`)).send({ status: 'shipped' });
      const afterFirst = stockOf(productId);

      const again = await auth(request(app).put(`/api/sales/sales-orders/${created.body.id}/status`))
        .send({ status: 'shipped' });
      expect(again.status).toBe(200);
      expect(stockOf(productId)).toBe(afterFirst);
    });
  });

  describe('状态机', () => {
    it('正常流转 draft → confirmed → shipped → closed 可走通', async () => {
      const created = await createOrder([{ product_id: productId, quantity: 1, unit_price: 50 }]);
      for (const status of ['confirmed', 'shipped', 'closed']) {
        const res = await auth(request(app).put(`/api/sales/sales-orders/${created.body.id}/status`)).send({ status });
        expect(res.status).toBe(200);
      }
    });

    it('已发货的订单不能退回草稿', async () => {
      const created = await createOrder([{ product_id: productId, quantity: 1, unit_price: 50 }]);
      await auth(request(app).put(`/api/sales/sales-orders/${created.body.id}/status`)).send({ status: 'shipped' });
      const res = await auth(request(app).put(`/api/sales/sales-orders/${created.body.id}/status`)).send({ status: 'draft' });
      expect(res.status).toBe(400);
      expect(res.body.code).toBe(1006005001);
    });

    it('已关闭的订单不能再发货', async () => {
      const created = await createOrder([{ product_id: productId, quantity: 1, unit_price: 50 }]);
      for (const status of ['shipped', 'closed']) {
        await auth(request(app).put(`/api/sales/sales-orders/${created.body.id}/status`)).send({ status });
      }
      const res = await auth(request(app).put(`/api/sales/sales-orders/${created.body.id}/status`)).send({ status: 'shipped' });
      expect(res.status).toBe(400);
    });
  });

  describe('开票', () => {
    it('未发货的订单不能开票', async () => {
      const created = await createOrder([{ product_id: productId, quantity: 1, unit_price: 50 }]);
      const res = await auth(request(app).post(`/api/sales/sales-orders/${created.body.id}/invoice`)).send({});
      expect(res.status).toBe(400);
      expect(res.body.code).toBe(1006005001);
    });

    it('已发货订单开票生成应收发票并关联订单', async () => {
      const created = await createOrder([{ product_id: productId, quantity: 2, unit_price: 50 }]);
      await auth(request(app).put(`/api/sales/sales-orders/${created.body.id}/status`)).send({ status: 'shipped' });

      const res = await auth(request(app).post(`/api/sales/sales-orders/${created.body.id}/invoice`))
        .send({ tax_rate: 0.13 });
      expect(res.status).toBe(200);
      expect(res.body.invoice_no).toMatch(/^AR/);
      expect(res.body.total).toBe(113); // 100 + 13% 税

      const inv = db().prepare('SELECT * FROM invoices WHERE id = ?').get(res.body.id);
      expect(inv.type).toBe('sales');
      expect(inv.order_ref_id).toBe(created.body.id);
      expect(inv.customer_id).toBe(customerId);
      expect(inv.status).toBe('unpaid');
    });

    it('同一订单重复开票应被拒绝', async () => {
      const created = await createOrder([{ product_id: productId, quantity: 1, unit_price: 50 }]);
      await auth(request(app).put(`/api/sales/sales-orders/${created.body.id}/status`)).send({ status: 'shipped' });
      const first = await auth(request(app).post(`/api/sales/sales-orders/${created.body.id}/invoice`)).send({});
      expect(first.status).toBe(200);

      const second = await auth(request(app).post(`/api/sales/sales-orders/${created.body.id}/invoice`)).send({});
      expect(second.status).toBe(400);
      expect(second.body.code).toBe(1006005006);
      expect(second.body.invoice_no).toBe(first.body.invoice_no);
    });

    it('开票后的发票可正常付款核销（复用现有付款逻辑）', async () => {
      const created = await createOrder([{ product_id: productId, quantity: 2, unit_price: 50 }]);
      await auth(request(app).put(`/api/sales/sales-orders/${created.body.id}/status`)).send({ status: 'shipped' });
      const inv = await auth(request(app).post(`/api/sales/sales-orders/${created.body.id}/invoice`)).send({ tax_rate: 0 });
      expect(inv.status).toBe(200);

      const pay = await auth(request(app).patch(`/api/finance/invoices/${inv.body.id}/pay`)).send({ amount: 40 });
      expect(pay.status).toBe(200);
      expect(pay.body.status).toBe('partial');
      expect(pay.body.paid_amount).toBe(40);
    });
  });

  describe('权限', () => {
    it('未认证请求被拒绝', async () => {
      const res = await request(app).get('/api/sales/sales-orders');
      expect(res.status).toBe(401);
    });

    it('/api/v1 与 /api 行为一致', async () => {
      const v1 = await auth(request(app).get('/api/v1/sales/sales-orders'));
      const legacy = await auth(request(app).get('/api/sales/sales-orders'));
      expect(v1.status).toBe(200);
      expect(v1.body.total).toBe(legacy.body.total);
    });
  });
});
