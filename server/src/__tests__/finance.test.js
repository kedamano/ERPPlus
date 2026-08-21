/**
 * 财务管理模块单元测试
 * TDD 覆盖：科目 / 凭证 / 发票 / 统计
 */
const request = require('supertest');

process.env.JWT_SECRET = 'test-jwt-secret-key-at-least-32-characters-long';

const app = require('../index');

describe('财务管理模块', () => {
  let authToken;
  let accountId;

  beforeAll(async () => {
    const loginRes = await request(app)
      .post('/api/auth/login')
      .send({ username: 'admin', password: 'Admin@123' });
    authToken = loginRes.body.token;
    const accountsRes = await request(app).get('/api/finance/accounts').set('Authorization', `Bearer ${authToken}`);
    if (accountsRes.body.length > 0) accountId = accountsRes.body[0].id;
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
  });

  describe('发票管理', () => {
    it('GET /api/finance/invoices 应该返回发票列表', async () => {
      const res = await request(app).get('/api/finance/invoices').set('Authorization', `Bearer ${authToken}`);
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('data');
    });

    it('POST /api/finance/invoices 应该创建发票', async () => {
      const res = await request(app)
        .post('/api/finance/invoices')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ type: 'receivable', amount: 1000, tax_rate: 0.13, due_date: '2026-12-31' });
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('id');
      expect(res.body).toHaveProperty('invoice_no');
    });

    it('PATCH /api/finance/invoices/:id/pay 应该更新付款状态', async () => {
      const createRes = await request(app)
        .post('/api/finance/invoices')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ type: 'receivable', amount: 500, due_date: '2026-12-31' });
      const id = createRes.body.id;
      const res = await request(app)
        .patch('/api/finance/invoices/' + id + '/pay')
        .set('Authorization', `Bearer ${authToken}`)
        .send({});
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('status');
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
        .send({ type: 'receivable', amount: 200, due_date: '2026-12-31' });
      const id = createRes.body.id;
      const res = await request(app).delete('/api/finance/invoices/' + id).set('Authorization', `Bearer ${authToken}`);
      expect(res.status).toBe(200);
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
