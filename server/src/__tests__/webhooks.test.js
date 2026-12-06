/**
 * 事件总线与 Webhook 测试
 *
 * - 事件发布/订阅、订阅者异常隔离
 * - Webhook 订阅管理（超管限制、URL/事件校验、secret 仅创建时返回）
 * - HMAC 签名投递与投递记录
 */
const http = require('http');
const crypto = require('crypto');
const request = require('supertest');
const app = require('../app');
const { getDb } = require('../database/db');
const { publish, subscribe, clearSubscribers } = require('../utils/events');
const { signPayload } = require('../utils/webhookDispatcher');

describe('事件总线与 Webhook', () => {
  let adminToken;
  let hrToken;
  let receiver;
  let received = [];

  beforeAll(async () => {
    const login = await request(app).post('/api/auth/login').send({ username: 'admin', password: 'Admin@123' });
    adminToken = login.body.token;
    const hrLogin = await request(app).post('/api/auth/login').send({ username: 'lihua', password: 'Admin@123' });
    hrToken = hrLogin.body.token;

    // 本地接收服务器，验证签名与 payload
    receiver = http.createServer((req, res) => {
      let body = '';
      req.on('data', c => { body += c; });
      req.on('end', () => {
        received.push({ headers: req.headers, body });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end('{"ok":true}');
      });
    });
    await new Promise(r => receiver.listen(0, '127.0.0.1', r));
  });

  afterAll(async () => {
    clearSubscribers();
    const { startWebhookDispatcher } = require('../utils/webhookDispatcher');
    // 清理测试订阅
    getDb().prepare("DELETE FROM webhook_subscriptions WHERE url LIKE '%127.0.0.1%'").run();
    if (receiver) await new Promise(r => receiver.close(r));
    void startWebhookDispatcher;
  });

  describe('事件总线', () => {
    it('订阅者收到发布的事件', async () => {
      const got = [];
      const off = subscribe('test.event', e => got.push(e));
      publish('test.event', { foo: 1 }, { actorId: 'u1' });
      await new Promise(r => setTimeout(r, 20));
      off();
      expect(got).toHaveLength(1);
      expect(got[0].type).toBe('test.event');
      expect(got[0].data.foo).toBe(1);
      expect(got[0].actorId).toBe('u1');
      expect(got[0].occurredAt).toBeTruthy();
    });

    it('通配订阅者收到所有事件', async () => {
      const got = [];
      const off = subscribe('*', e => got.push(e.type));
      publish('test.wild', {});
      await new Promise(r => setTimeout(r, 20));
      off();
      expect(got).toContain('test.wild');
    });

    it('订阅者抛错不影响发布者与其他订阅者', async () => {
      const got = [];
      const off1 = subscribe('test.err', () => { throw new Error('boom'); });
      const off2 = subscribe('test.err', e => got.push(e.type));
      expect(() => publish('test.err', {})).not.toThrow();
      await new Promise(r => setTimeout(r, 30));
      off1(); off2();
      expect(got).toContain('test.err');
    });
  });

  describe('Webhook 管理 API', () => {
    it('事件清单接口返回可订阅类型', async () => {
      const res = await request(app).get('/api/webhooks/events').set('Authorization', `Bearer ${adminToken}`);
      expect(res.status).toBe(200);
      expect(res.body.events).toContain('finance.invoice.paid');
    });

    it('非超管不能管理 Webhook', async () => {
      const res = await request(app).get('/api/webhooks').set('Authorization', `Bearer ${hrToken}`);
      expect(res.status).toBe(403);
    });

    it('非法 URL 被拒绝', async () => {
      const res = await request(app).post('/api/webhooks')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ url: 'ftp://bad', events: ['finance.invoice.paid'] });
      expect(res.status).toBe(400);
    });

    it('未知事件类型被拒绝', async () => {
      const res = await request(app).post('/api/webhooks')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ url: 'http://127.0.0.1:9/x', events: ['nope.nope'] });
      expect(res.status).toBe(400);
    });

    it('创建订阅返回一次性 secret，列表不返回', async () => {
      const port = receiver.address().port;
      const create = await request(app).post('/api/webhooks')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ url: `http://127.0.0.1:${port}/hook`, events: ['finance.invoice.paid'], description: 'e2e' });
      expect(create.status).toBe(200);
      expect(create.body.secret).toMatch(/^whsec_/);

      const list = await request(app).get('/api/webhooks').set('Authorization', `Bearer ${adminToken}`);
      const row = list.body.data.find(s => s.id === create.body.id);
      expect(row).toBeDefined();
      expect(row.secret).toBeUndefined();
    });
  });

  describe('Webhook 投递', () => {
    it('业务事件触发带 HMAC 签名的投递', async () => {
      received = [];
      const port = receiver.address().port;
      const db = getDb();
      const create = await request(app).post('/api/webhooks')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ url: `http://127.0.0.1:${port}/hook2`, events: ['finance.invoice.paid'] });
      const secret = create.body.secret;
      const subId = create.body.id;

      const customer = db.prepare('SELECT id FROM customers LIMIT 1').get();
      const inv = await request(app).post('/api/finance/invoices')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ type: 'sales', amount: 50, tax_rate: 0, customer_id: customer.id });
      await request(app).patch(`/api/finance/invoices/${inv.body.id}/pay`)
        .set('Authorization', `Bearer ${adminToken}`).send({});

      // 等待异步投递
      await new Promise(r => setTimeout(r, 600));
      expect(received.length).toBeGreaterThan(0);
      const last = received[received.length - 1];
      expect(last.headers['x-erpplus-event']).toBe('finance.invoice.paid');
      const expected = signPayload(secret, last.body);
      expect(last.headers['x-erpplus-signature']).toBe(expected);

      // 投递记录为 delivered
      const deliveries = await request(app).get(`/api/webhooks/${subId}/deliveries`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(deliveries.body.data.some(d => d.status === 'delivered')).toBe(true);

      db.prepare('DELETE FROM webhook_subscriptions WHERE id = ?').run(subId);
    });

    it('未订阅的事件不投递', async () => {
      received = [];
      publish('hr.employee.created', { id: 'x' });
      await new Promise(r => setTimeout(r, 300));
      expect(received).toHaveLength(0);
    });

    it('签名函数可被接收方独立验签', () => {
      const secret = 'whsec_test';
      const body = JSON.stringify({ type: 't', data: {} });
      const sig = signPayload(secret, body);
      const verify = crypto.createHmac('sha256', secret).update(body).digest('hex');
      expect(sig).toBe(verify);
    });
  });
});
