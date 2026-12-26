/**
 * Webhook 生产可靠性：SSRF 防护、失败重试、dead_letter 与人工 replay
 */
process.env.WEBHOOK_RETRY_INTERVAL_MS = '0';

const http = require('http');
const request = require('supertest');
const app = require('../app');
const { getDb } = require('../database/db');
const { dispatch, retryDueDeliveries } = require('../utils/webhookDispatcher');
const { isPrivateIp, validateWebhookUrl } = require('../utils/webhookUrl');

describe('Webhook 生产可靠性', () => {
  let adminToken;
  let receiver;
  let port;
  let failMode = false;
  let received = [];

  beforeAll(async () => {
    const login = await request(app).post('/api/auth/login').send({ username: 'admin', password: 'Admin@123' });
    adminToken = login.body.token;

    receiver = http.createServer((req, res) => {
      let body = '';
      req.on('data', chunk => { body += chunk; });
      req.on('end', () => {
        received.push({ headers: req.headers, body });
        if (failMode) {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end('{"ok":false}');
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end('{"ok":true}');
      });
    });
    await new Promise(resolve => receiver.listen(0, '127.0.0.1', resolve));
    port = receiver.address().port;
  });

  afterAll(async () => {
    const db = getDb();
    db.prepare("DELETE FROM webhook_subscriptions WHERE url LIKE '%127.0.0.1%'").run();
    if (receiver) {
      if (receiver.closeAllConnections) receiver.closeAllConnections();
      await new Promise(resolve => receiver.close(resolve));
    }
  });

  describe('URL 安全校验', () => {
    it('识别常见内网、回环、链路本地与云元数据地址', () => {
      expect(isPrivateIp('127.0.0.1')).toBe(true);
      expect(isPrivateIp('10.0.0.5')).toBe(true);
      expect(isPrivateIp('172.16.0.1')).toBe(true);
      expect(isPrivateIp('192.168.1.1')).toBe(true);
      expect(isPrivateIp('169.254.169.254')).toBe(true);
      expect(isPrivateIp('::1')).toBe(true);
      expect(isPrivateIp('fc00::1')).toBe(true);
      expect(isPrivateIp('8.8.8.8')).toBe(false);
    });

    it('生产模式拒绝内网与本机地址，开发/测试可显式放行', async () => {
      await expect(validateWebhookUrl('http://127.0.0.1:3000/hook', { allowPrivate: false })).rejects.toThrow('内网');
      await expect(validateWebhookUrl('http://169.254.169.254/latest/meta-data', { allowPrivate: false })).rejects.toThrow('内网');
      await expect(validateWebhookUrl('http://localhost/hook', { allowPrivate: false })).rejects.toThrow('内网');
      await expect(validateWebhookUrl('http://127.0.0.1:3000/hook', { allowPrivate: true })).resolves.toContain('127.0.0.1');
    });

    it('拒绝非 http(s)、带认证信息与非法 URL', async () => {
      await expect(validateWebhookUrl('ftp://example.com/hook', { allowPrivate: true })).rejects.toThrow('http(s)');
      await expect(validateWebhookUrl('http://user:pass@example.com/hook', { allowPrivate: true })).rejects.toThrow('认证信息');
      await expect(validateWebhookUrl('not-a-url', { allowPrivate: true })).rejects.toThrow('格式不正确');
    });

    it('创建订阅接口拒绝带认证信息的 URL', async () => {
      const res = await request(app).post('/api/webhooks')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ url: 'http://user:pass@example.com/hook', events: ['finance.invoice.paid'] });
      expect(res.status).toBe(400);
    });
  });

  describe('失败重试与死信', () => {
    it('首次失败进入 failed，重试成功后变为 delivered', async () => {
      const db = getDb();
      const create = await request(app).post('/api/webhooks')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ url: `http://127.0.0.1:${port}/retry`, events: ['finance.invoice.paid'] });
      expect(create.status).toBe(200);
      const subId = create.body.id;

      failMode = true;
      received = [];
      await dispatch({ type: 'finance.invoice.paid', occurredAt: new Date().toISOString(), data: { id: 'retry-1' } });

      let delivery = db.prepare('SELECT * FROM webhook_deliveries WHERE subscription_id = ? ORDER BY created_at DESC LIMIT 1').get(subId);
      expect(delivery.status).toBe('failed');
      expect(delivery.attempts).toBe(1);
      expect(delivery.next_retry_at).toBeTruthy();
      expect(delivery.last_error).toContain('500');

      failMode = false;
      const result = await retryDueDeliveries(new Date(Date.now() + 3600000));
      expect(result.processed).toBeGreaterThanOrEqual(1);
      delivery = db.prepare('SELECT * FROM webhook_deliveries WHERE id = ?').get(delivery.id);
      expect(delivery.status).toBe('delivered');
      expect(delivery.attempts).toBe(2);
      expect(delivery.delivered_at).toBeTruthy();
      expect(received.length).toBeGreaterThanOrEqual(1);

      db.prepare('DELETE FROM webhook_subscriptions WHERE id = ?').run(subId);
    });

    it('连续失败达到上限进入 dead_letter，可通过 replay 接口重新投递', async () => {
      const db = getDb();
      const create = await request(app).post('/api/webhooks')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ url: `http://127.0.0.1:${port}/dead`, events: ['finance.invoice.paid'] });
      const subId = create.body.id;

      failMode = true;
      await dispatch({ type: 'finance.invoice.paid', occurredAt: new Date().toISOString(), data: { id: 'dead-1' } });
      let delivery = db.prepare('SELECT * FROM webhook_deliveries WHERE subscription_id = ? ORDER BY created_at DESC LIMIT 1').get(subId);
      expect(delivery.status).toBe('failed');

      await retryDueDeliveries(new Date(Date.now() + 3600000));
      await retryDueDeliveries(new Date(Date.now() + 7200000));
      delivery = db.prepare('SELECT * FROM webhook_deliveries WHERE id = ?').get(delivery.id);
      expect(delivery.status).toBe('dead_letter');
      expect(delivery.attempts).toBe(3);
      expect(delivery.next_retry_at).toBeNull();

      failMode = false;
      const replay = await request(app)
        .post(`/api/webhooks/${subId}/deliveries/${delivery.id}/replay`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(replay.status).toBe(200);
      expect(replay.body.result.delivered).toBe(true);

      delivery = db.prepare('SELECT * FROM webhook_deliveries WHERE id = ?').get(delivery.id);
      expect(delivery.status).toBe('delivered');
      expect(delivery.attempts).toBe(1);

      const list = await request(app)
        .get(`/api/webhooks/${subId}/deliveries?status=delivered`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(list.status).toBe(200);
      expect(list.body.data.every(d => d.status === 'delivered')).toBe(true);

      db.prepare('DELETE FROM webhook_subscriptions WHERE id = ?').run(subId);
    });
  });
});
