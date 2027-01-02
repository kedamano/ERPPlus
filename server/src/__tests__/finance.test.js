/**
 * 财务管理模块单元测试
 * TDD 覆盖：科目 / 凭证 / 发票 / 统计
 */
const request = require('supertest');

process.env.JWT_SECRET = 'test-jwt-secret-key-at-least-32-characters-long';

const app = require('../app');

describe('财务管理模块', () => {
  let authToken;
  let accountId;
  let customerId;
  let supplierId;

  beforeAll(async () => {
    const loginRes = await request(app)
      .post('/api/auth/login')
      .send({ username: 'admin', password: 'Admin@123' });
    authToken = loginRes.body.token;
    const accountsRes = await request(app).get('/api/finance/accounts').set('Authorization', `Bearer ${authToken}`);
    if (accountsRes.body.length > 0) accountId = accountsRes.body[0].id;

    // 发票必须关联真实存在的客户/供应商
    const { getDb } = require('../database/db');
    const db = getDb();
    customerId = db.prepare('SELECT id FROM customers LIMIT 1').get()?.id;
    supplierId = db.prepare('SELECT id FROM suppliers LIMIT 1').get()?.id;
  });

  describe('会计科目', () => {
    it('GET /api/finance/accounts 应该返回科目列表', async () => {
      const res = await request(app).get('/api/finance/accounts').set('Authorization', `Bearer ${authToken}`);
      expect(res.status).toBe(200);
      expect(Array.isArray(res.body)).toBe(true);
    });

    it('GET /api/finance/accounts 应该拒绝未认证请求', async () => {
      const res = await request(app).get('/api/finance/accounts');
      expect(res.status).toBe(401);
    });
  });

  describe('凭证管理', () => {
    it('GET /api/finance/vouchers 应该返回凭证列表', async () => {
      const res = await request(app).get('/api/finance/vouchers').set('Authorization', `Bearer ${authToken}`);
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('data');
      expect(res.body).toHaveProperty('total');
    });

    it('POST /api/finance/vouchers 应该创建凭证', async () => {
      if (!accountId) return;
      const res = await request(app)
        .post('/api/finance/vouchers')
        .set('Authorization', `Bearer ${authToken}`)
        .send({
          date: new Date().toISOString().slice(0, 10),
          items: [
            { account_id: accountId, debit: 1000, credit: 0 },
            { account_id: accountId, debit: 0, credit: 1000 },
          ],
        });
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('id');
      expect(res.body).toHaveProperty('voucher_no');
    });

    it('POST /api/finance/vouchers 缺少日期应该返回 400', async () => {
      if (!accountId) return;
      const res = await request(app)
        .post('/api/finance/vouchers')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ items: [{ account_id: accountId, debit: 100, credit: 100 }] });
      expect(res.status).toBe(400);
    });

    it('POST /api/finance/vouchers 缺少明细应该返回 400', async () => {
      const res = await request(app)
        .post('/api/finance/vouchers')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ date: new Date().toISOString().slice(0, 10), items: [] });
      expect(res.status).toBe(400);
    });

    // 复式记账的硬约束：不平衡凭证会让账簿与报表全部失真
    it('借贷不平衡的凭证应被拒绝', async () => {
      if (!accountId) return;
      const res = await request(app)
        .post('/api/finance/vouchers')
        .set('Authorization', `Bearer ${authToken}`)
        .send({
          date: new Date().toISOString().slice(0, 10),
          items: [
            { account_id: accountId, debit: 1000, credit: 0 },
            { account_id: accountId, debit: 0, credit: 900 },
          ],
        });
      expect(res.status).toBe(400);
      expect(res.body.code).toBe(1007002001); // VOUCHER_NOT_BALANCED
      expect(res.body.total_debit).toBe(1000);
      expect(res.body.total_credit).toBe(900);
    });

    it('借贷相等但存在零金额明细应被拒绝', async () => {
      if (!accountId) return;
      const res = await request(app)
        .post('/api/finance/vouchers')
        .set('Authorization', `Bearer ${authToken}`)
        .send({
          date: new Date().toISOString().slice(0, 10),
          items: [
            { account_id: accountId, debit: 1000, credit: 0 },
            { account_id: accountId, debit: 0, credit: 1000 },
            { account_id: accountId, debit: 0, credit: 0 },
          ],
        });
      expect(res.status).toBe(400);
    });

    it('负数金额的明细应被拒绝', async () => {
      if (!accountId) return;
      const res = await request(app)
        .post('/api/finance/vouchers')
        .set('Authorization', `Bearer ${authToken}`)
        .send({
          date: new Date().toISOString().slice(0, 10),
          items: [
            { account_id: accountId, debit: -1000, credit: 0 },
            { account_id: accountId, debit: 0, credit: -1000 },
          ],
        });
      expect(res.status).toBe(400);
    });

    it('浮点累加误差不应把平衡凭证判为不平衡', async () => {
      if (!accountId) return;
      // 0.1 + 0.2 !== 0.3，按两位小数比较应当通过
      const res = await request(app)
        .post('/api/finance/vouchers')
        .set('Authorization', `Bearer ${authToken}`)
        .send({
          date: new Date().toISOString().slice(0, 10),
          items: [
            { account_id: accountId, debit: 0.1, credit: 0 },
            { account_id: accountId, debit: 0.2, credit: 0 },
            { account_id: accountId, debit: 0, credit: 0.3 },
          ],
        });
      expect(res.status).toBe(200);
    });
  });

  describe('发票管理', () => {
    it('GET /api/finance/invoices 应该返回发票列表', async () => {
      const res = await request(app).get('/api/finance/invoices').set('Authorization', `Bearer ${authToken}`);
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('data');
    });

    it('POST /api/finance/invoices 应该创建发票并写入关联客户', async () => {
      const res = await request(app)
        .post('/api/finance/invoices')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ type: 'sales', amount: 1000, tax_rate: 0.13, due_date: '2026-12-31', customer_id: customerId });
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('id');
      expect(res.body).toHaveProperty('invoice_no');

      const { getDb } = require('../database/db');
      const row = getDb().prepare('SELECT * FROM invoices WHERE id = ?').get(res.body.id);
      expect(row.customer_id).toBe(customerId);
      expect(row.supplier_id).toBeNull();
      expect(row.tax).toBeCloseTo(130, 2);
      expect(row.total).toBeCloseTo(1130, 2);
    });

    it('发票列表应能联查出客户名称', async () => {
      const res = await request(app)
        .get('/api/finance/invoices')
        .query({ type: 'sales', limit: 100 })
        .set('Authorization', `Bearer ${authToken}`);
      expect(res.status).toBe(200);
      const withCustomer = res.body.data.filter(i => i.customer_id);
      expect(withCustomer.length).toBeGreaterThan(0);
      for (const inv of withCustomer) expect(inv.customer_name).toBeTruthy();
    });

    it('status=overdue 应由服务端筛选未结清且已到期发票并按到期日升序', async () => {
      const created = await request(app)
        .post('/api/finance/invoices')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ type: 'sales', amount: 200, tax_rate: 0, due_date: '2020-01-15', customer_id: customerId });
      expect(created.status).toBe(200);
      const res = await request(app)
        .get('/api/finance/invoices')
        .query({ type: 'sales', status: 'overdue', page: 1, limit: 100 })
        .set('Authorization', `Bearer ${authToken}`);
      expect(res.status).toBe(200);
      expect(res.body.data.length).toBeGreaterThan(0);
      expect(res.body.data.some(inv => inv.id === created.body.id)).toBe(true);
      for (const inv of res.body.data) {
        expect(['unpaid', 'partial']).toContain(inv.status);
        expect(inv.due_date).toBeTruthy();
        expect(inv.due_date < new Date().toISOString().slice(0, 10)).toBe(true);
      }
      const dueDates = res.body.data.map(inv => inv.due_date);
      expect(dueDates).toEqual([...dueDates].sort());
      expect(res.body.total).toBeGreaterThanOrEqual(res.body.data.length);
    });

    it('应付发票应关联供应商并支持零税率', async () => {
      const res = await request(app)
        .post('/api/finance/invoices')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ type: 'purchase', amount: 500, tax_rate: 0, supplier_id: supplierId });
      expect(res.status).toBe(200);
      const { getDb } = require('../database/db');
      const row = getDb().prepare('SELECT * FROM invoices WHERE id = ?').get(res.body.id);
      expect(row.supplier_id).toBe(supplierId);
      expect(row.customer_id).toBeNull();
      expect(row.tax).toBe(0);
      expect(row.total).toBe(500);
    });

    it('应收发票缺少关联客户应返回 400', async () => {
      const res = await request(app)
        .post('/api/finance/invoices')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ type: 'sales', amount: 100, due_date: '2026-12-31' });
      expect(res.status).toBe(400);
    });

    it('应付发票缺少关联供应商应返回 400', async () => {
      const res = await request(app)
        .post('/api/finance/invoices')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ type: 'purchase', amount: 100 });
      expect(res.status).toBe(400);
    });

    it('不存在的客户 ID 应返回 400', async () => {
      const res = await request(app)
        .post('/api/finance/invoices')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ type: 'sales', amount: 100, customer_id: '00000000-0000-0000-0000-000000000000' });
      expect(res.status).toBe(400);
    });

    it('旧的 party_name 自由文本不再作为关联依据', async () => {
      const res = await request(app)
        .post('/api/finance/invoices')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ type: 'sales', amount: 100, party_name: '随便写的公司名' });
      expect(res.status).toBe(400);
    });

    it.each([[0], [-5], ['abc']])('非法金额 %s 应返回 400', async amount => {
      const res = await request(app)
        .post('/api/finance/invoices')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ type: 'sales', amount, customer_id: customerId });
      expect(res.status).toBe(400);
    });

    it('非法发票类型应返回 400', async () => {
      const res = await request(app)
        .post('/api/finance/invoices')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ type: 'other', amount: 100, customer_id: customerId });
      expect(res.status).toBe(400);
    });

    it('PATCH /api/finance/invoices/:id/pay 应该更新付款状态', async () => {
      const createRes = await request(app)
        .post('/api/finance/invoices')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ type: 'sales', amount: 500, due_date: '2026-12-31', customer_id: customerId });
      const id = createRes.body.id;
      const res = await request(app)
        .patch('/api/finance/invoices/' + id + '/pay')
        .set('Authorization', `Bearer ${authToken}`)
        .send({});
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('status');
    });

    it('重复全额付款应被拒绝', async () => {
      const createRes = await request(app)
        .post('/api/finance/invoices')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ type: 'sales', amount: 300, tax_rate: 0, customer_id: customerId });
      const id = createRes.body.id;
      const pay = () => request(app)
        .patch('/api/finance/invoices/' + id + '/pay')
        .set('Authorization', `Bearer ${authToken}`);
      expect((await pay().send({})).body.status).toBe('paid');
      expect((await pay().send({ amount: 10 })).status).toBe(400);
    });

    it('超过未付余额的付款应被拒绝', async () => {
      const createRes = await request(app)
        .post('/api/finance/invoices')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ type: 'sales', amount: 100, tax_rate: 0, customer_id: customerId });
      const res = await request(app)
        .patch('/api/finance/invoices/' + createRes.body.id + '/pay')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ amount: 99999 });
      expect(res.status).toBe(400);
    });

    it('PATCH /api/finance/invoices/:id/pay 不存在的发票应该返回 404', async () => {
      const res = await request(app)
        .patch('/api/finance/invoices/99999999-9999-9999-9999-999999999999/pay')
        .set('Authorization', `Bearer ${authToken}`)
        .send({});
      expect(res.status).toBe(404);
    });

    it('DELETE /api/finance/invoices/:id 应该删除发票', async () => {
      const createRes = await request(app)
        .post('/api/finance/invoices')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ type: 'sales', amount: 200, due_date: '2026-12-31', customer_id: customerId });
      const id = createRes.body.id;
      const res = await request(app).delete('/api/finance/invoices/' + id).set('Authorization', `Bearer ${authToken}`);
      expect(res.status).toBe(200);
    });

    // 已付款的发票删掉会连同付款记录一起消失，账目无法追溯
    it('已有付款记录的发票不能删除', async () => {
      const createRes = await request(app)
        .post('/api/finance/invoices')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ type: 'sales', amount: 300, tax_rate: 0, customer_id: customerId });
      const id = createRes.body.id;
      await request(app).patch(`/api/finance/invoices/${id}/pay`)
        .set('Authorization', `Bearer ${authToken}`).send({ amount: 100 });

      const res = await request(app).delete('/api/finance/invoices/' + id).set('Authorization', `Bearer ${authToken}`);
      expect(res.status).toBe(400);
      expect(res.body.code).toBe(1007003008); // INVOICE_HAS_PAYMENT

      // 确认记录仍在
      const list = await request(app).get('/api/finance/invoices').set('Authorization', `Bearer ${authToken}`);
      expect(list.body.data.some(i => i.id === id)).toBe(true);
    });

    it('删除不存在的发票返回 404', async () => {
      const res = await request(app).delete('/api/finance/invoices/not-exists').set('Authorization', `Bearer ${authToken}`);
      expect(res.status).toBe(404);
    });
  });

  describe('财务统计', () => {
    it('GET /api/finance/stats 应该返回财务统计数据', async () => {
      const res = await request(app).get('/api/finance/stats').set('Authorization', `Bearer ${authToken}`);
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('cashBalance');
      expect(res.body).toHaveProperty('bankBalance');
      expect(res.body).toHaveProperty('receivables');
      expect(res.body).toHaveProperty('payables');
      expect(res.body).toHaveProperty('overdueReceivables');
      expect(res.body).toHaveProperty('monthlyIncome');
      expect(res.body).toHaveProperty('monthlyExpense');
      expect(res.body).toHaveProperty('totalAssets');
      expect(res.body).toHaveProperty('taxPayable');
    });
  });
});
