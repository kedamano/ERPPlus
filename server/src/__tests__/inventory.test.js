/**
 * 供应链模块单元测试
 * TDD 覆盖：供应商 / 产品 / 采购订单 / 库存统计
 */
const request = require('supertest');

process.env.JWT_SECRET = 'test-jwt-secret-key-at-least-32-characters-long';

const app = require('../app');

describe('供应链模块', () => {
  let authToken;

  beforeAll(async () => {
    const loginRes = await request(app)
      .post('/api/auth/login')
      .send({ username: 'admin', password: 'Admin@123' });
    authToken = loginRes.body.token;
  });

  describe('供应商管理', () => {
    it('GET /api/inventory/suppliers 应该返回供应商列表', async () => {
      const res = await request(app).get('/api/inventory/suppliers').set('Authorization', `Bearer ${authToken}`);
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('data');
      expect(res.body).toHaveProperty('total');
    });

    it('POST /api/inventory/suppliers 应该创建供应商', async () => {
      const res = await request(app)
        .post('/api/inventory/suppliers')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ name: '测试供应商_' + Date.now(), contact_person: '张三', contact_phone: '13800000001' });
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('id');
    });

    it('POST /api/inventory/suppliers 应该验证必填字段', async () => {
      const res = await request(app)
        .post('/api/inventory/suppliers')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ contact_person: '无名称' });
      expect(res.status).toBe(400);
    });

    it('PUT /api/inventory/suppliers/:id 应该更新供应商', async () => {
      const createRes = await request(app)
        .post('/api/inventory/suppliers')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ name: '待更新供应商_' + Date.now() });
      const id = createRes.body.id;
      const res = await request(app)
        .put('/api/inventory/suppliers/' + id)
        .set('Authorization', `Bearer ${authToken}`)
        .send({ name: '已更新供应商' });
      expect(res.status).toBe(200);
    });

    it('DELETE /api/inventory/suppliers/:id 应该删除供应商', async () => {
      const createRes = await request(app)
        .post('/api/inventory/suppliers')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ name: '待删除供应商_' + Date.now() });
      const id = createRes.body.id;
      const res = await request(app).delete('/api/inventory/suppliers/' + id).set('Authorization', `Bearer ${authToken}`);
      expect(res.status).toBe(200);
    });
  });

  describe('产品管理', () => {
    let supplierId;
    beforeAll(async () => {
      const res = await request(app)
        .post('/api/inventory/suppliers')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ name: '产品关联供应商_' + Date.now() });
      supplierId = res.body.id;
    });

    it('GET /api/inventory/products 应该返回产品列表', async () => {
      const res = await request(app).get('/api/inventory/products').set('Authorization', `Bearer ${authToken}`);
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('data');
    });

    it('GET /api/inventory/products?low_stock=1 应该返回低库存产品', async () => {
      const res = await request(app).get('/api/inventory/products?low_stock=1').set('Authorization', `Bearer ${authToken}`);
      expect(res.status).toBe(200);
    });

    it('POST /api/inventory/products 应该创建产品', async () => {
      const res = await request(app)
        .post('/api/inventory/products')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ code: 'P' + Date.now(), name: '测试产品_' + Date.now(), category: '电子', supplier_id: supplierId });
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('id');
    });

    it('POST /api/inventory/products 应该验证必填字段', async () => {
      const res = await request(app)
        .post('/api/inventory/products')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ name: '无编码' });
      expect(res.status).toBe(400);
    });

    it('PUT /api/inventory/products/:id 应该更新产品', async () => {
      const createRes = await request(app)
        .post('/api/inventory/products')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ code: 'P' + Date.now(), name: '待更新产品_' + Date.now() });
      const id = createRes.body.id;
      const res = await request(app)
        .put('/api/inventory/products/' + id)
        .set('Authorization', `Bearer ${authToken}`)
        .send({ name: '已更新产品' });
      expect(res.status).toBe(200);
    });
  });

  describe('采购订单', () => {
    let supplierId;
    let productId;
    beforeAll(async () => {
      const sRes = await request(app)
        .post('/api/inventory/suppliers')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ name: '订单供应商_' + Date.now() });
      supplierId = sRes.body.id;
      const pRes = await request(app)
        .post('/api/inventory/products')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ code: 'P' + Date.now(), name: '订单产品_' + Date.now(), supplier_id: supplierId });
      productId = pRes.body.id;
    });

    it('GET /api/inventory/purchase-orders 应该返回采购订单列表', async () => {
      const res = await request(app).get('/api/inventory/purchase-orders').set('Authorization', `Bearer ${authToken}`);
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('data');
    });

    it('采购订单支持按单号 / 供应商名称搜索（服务端过滤 + 分页）', async () => {
      const created = await request(app)
        .post('/api/inventory/purchase-orders')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ supplier_id: supplierId, items: [{ product_id: productId, quantity: 2, unit_price: 30 }] });
      expect(created.status).toBe(200);
      const byNo = await request(app)
        .get('/api/inventory/purchase-orders')
        .query({ search: created.body.order_no })
        .set('Authorization', `Bearer ${authToken}`);
      expect(byNo.status).toBe(200);
      expect(byNo.body.data.some(o => o.id === created.body.id)).toBe(true);
      const suppliers = await request(app).get('/api/inventory/suppliers?limit=100').set('Authorization', `Bearer ${authToken}`);
      const supList = suppliers.body.data || suppliers.body;
      const sup = supList.find(s => s.id === supplierId);
      expect(sup).toBeTruthy();
      const bySup = await request(app)
        .get('/api/inventory/purchase-orders')
        .query({ search: sup.name, limit: 100 })
        .set('Authorization', `Bearer ${authToken}`);
      expect(bySup.status).toBe(200);
      expect(bySup.body.data.some(o => o.id === created.body.id)).toBe(true);
      for (const o of bySup.body.data) expect(o.supplier_name).toBe(sup.name);
    });

    it('POST /api/inventory/purchase-orders 应该创建采购订单', async () => {
      const res = await request(app)
        .post('/api/inventory/purchase-orders')
        .set('Authorization', `Bearer ${authToken}`)
        .send({
          supplier_id: supplierId,
          items: [{ product_id: productId, quantity: 5, unit_price: 100 }],
        });
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('id');
      expect(res.body).toHaveProperty('order_no');
    });

    it('PUT /api/inventory/purchase-orders/:id/status received 应该增加库存', async () => {
      const createRes = await request(app)
        .post('/api/inventory/purchase-orders')
        .set('Authorization', `Bearer ${authToken}`)
        .send({
          supplier_id: supplierId,
          items: [{ product_id: productId, quantity: 3, unit_price: 50 }],
        });
      const id = createRes.body.id;
      const res = await request(app)
        .put('/api/inventory/purchase-orders/' + id + '/status')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ status: 'received' });
      expect(res.status).toBe(200);
    });

    // 空明细 / 非法数量会让入库数字失真
    it('空明细的采购订单应被拒绝', async () => {
      const res = await request(app)
        .post('/api/inventory/purchase-orders')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ supplier_id: supplierId, items: [] });
      expect(res.status).toBe(400);
      expect(res.body.code).toBe(1006003002);
    });

    it('数量为 0 或负数的明细应被拒绝', async () => {
      for (const qty of [0, -5]) {
        const res = await request(app)
          .post('/api/inventory/purchase-orders')
          .set('Authorization', `Bearer ${authToken}`)
          .send({ supplier_id: supplierId, items: [{ product_id: productId, quantity: qty, unit_price: 10 }] });
        expect(res.status).toBe(400);
        expect(res.body.code).toBe(1006003003);
      }
    });

    it('未选择供应商的采购订单应被拒绝', async () => {
      const res = await request(app)
        .post('/api/inventory/purchase-orders')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ items: [{ product_id: productId, quantity: 1, unit_price: 10 }] });
      expect(res.status).toBe(400);
    });

    // 状态机：已收货是终态，退回草稿再收货会让库存重复增加
    it('已收货的订单不能退回草稿', async () => {
      const createRes = await request(app)
        .post('/api/inventory/purchase-orders')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ supplier_id: supplierId, items: [{ product_id: productId, quantity: 2, unit_price: 10 }] });
      const id = createRes.body.id;
      await request(app).put('/api/inventory/purchase-orders/' + id + '/status')
        .set('Authorization', `Bearer ${authToken}`).send({ status: 'received' });

      const res = await request(app).put('/api/inventory/purchase-orders/' + id + '/status')
        .set('Authorization', `Bearer ${authToken}`).send({ status: 'draft' });
      expect(res.status).toBe(400);
      expect(res.body.code).toBe(1006003001);
      expect(res.body.allowed).toEqual([]);
    });

    it('已收货的订单再次收货不会重复增加库存', async () => {
      const { getDb } = require('../database/db');
      const db = getDb();
      const createRes = await request(app)
        .post('/api/inventory/purchase-orders')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ supplier_id: supplierId, items: [{ product_id: productId, quantity: 7, unit_price: 10 }] });
      const id = createRes.body.id;

      const before = db.prepare('SELECT stock_qty FROM products WHERE id = ?').get(productId).stock_qty;
      await request(app).put('/api/inventory/purchase-orders/' + id + '/status')
        .set('Authorization', `Bearer ${authToken}`).send({ status: 'received' });
      const afterFirst = db.prepare('SELECT stock_qty FROM products WHERE id = ?').get(productId).stock_qty;
      expect(afterFirst).toBe(before + 7);

      // 换一个新的幂等键重复收货：状态未变化，库存不叠加
      const again = await request(app).put('/api/inventory/purchase-orders/' + id + '/status')
        .set('Authorization', `Bearer ${authToken}`).send({ status: 'received' });
      expect(again.status).toBe(200);
      expect(db.prepare('SELECT stock_qty FROM products WHERE id = ?').get(productId).stock_qty).toBe(afterFirst);
    });

    it('正常状态流转 draft → approved → received 可走通', async () => {
      const createRes = await request(app)
        .post('/api/inventory/purchase-orders')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ supplier_id: supplierId, items: [{ product_id: productId, quantity: 1, unit_price: 10 }] });
      const id = createRes.body.id;
      for (const status of ['approved', 'received']) {
        const res = await request(app).put('/api/inventory/purchase-orders/' + id + '/status')
          .set('Authorization', `Bearer ${authToken}`).send({ status });
        expect(res.status).toBe(200);
      }
    });
  });

  describe('库存统计', () => {
    it('GET /api/inventory/inventory/stats 应该返回库存统计数据', async () => {
      const res = await request(app).get('/api/inventory/inventory/stats').set('Authorization', `Bearer ${authToken}`);
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('totalProducts');
      expect(res.body).toHaveProperty('lowStock');
      expect(res.body).toHaveProperty('totalValue');
      expect(res.body).toHaveProperty('categoryStats');
      expect(res.body).toHaveProperty('recentTx');
    });
  });

  describe('认证', () => {
    it('GET /api/inventory/products 应该拒绝未认证请求', async () => {
      const res = await request(app).get('/api/inventory/products');
      expect(res.status).toBe(401);
    });
  });
});
