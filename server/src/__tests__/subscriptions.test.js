/**
 * 经营洞察订阅与推送测试
 * 覆盖：订阅设置读写、手动摘要推送、自动新增洞察提醒、事件发布、参数校验
 */
const request = require('supertest');

process.env.JWT_SECRET = 'test-jwt-secret-key-at-least-32-characters-long';

const app = require('../app');
const { getDb } = require('../database/db');
const { subscribe } = require('../utils/events');

async function login(username) {
  const res = await request(app).post('/api/auth/login').send({ username, password: 'Admin@123' });
  return res.body.token;
}

describe('经营洞察订阅与推送', () => {
  let adminToken;
  let adminId;

  beforeAll(async () => {
    adminToken = await login('admin');
    const db = getDb();
    const admin = db.prepare("SELECT id FROM users WHERE username = 'admin'").get();
    adminId = admin.id;
    db.prepare('DELETE FROM insight_subscriptions WHERE user_id = ?').run(adminId);
  });

  afterAll(() => {
    const db = getDb();
    db.prepare('DELETE FROM insight_subscriptions WHERE user_id = ?').run(adminId);
  });

  it('未认证请求应被拒绝', async () => {
    const res = await request(app).get('/api/insights/subscription');
    expect(res.status).toBe(401);
  });

  it('默认订阅为关闭状态', async () => {
    const res = await request(app).get('/api/insights/subscription').set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    expect(res.body.subscription).toMatchObject({ enabled: false, min_severity: 'warning', channels: ['in_app'] });
  });

  it('可以保存订阅设置并过滤非法参数', async () => {
    const res = await request(app)
      .put('/api/insights/subscription')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ enabled: true, min_severity: 'invalid', channels: ['in_app', 'sms'] });
    expect(res.status).toBe(200);
    expect(res.body.subscription.enabled).toBe(true);
    expect(res.body.subscription.min_severity).toBe('warning');
    expect(res.body.subscription.channels).toEqual(['in_app']);

    const saved = await request(app).get('/api/insights/subscription').set('Authorization', `Bearer ${adminToken}`);
    expect(saved.body.subscription.enabled).toBe(true);
  });

  it('手动推送摘要应写入站内通知并发布 insights.digest 事件', async () => {
    const db = getDb();
    const before = db.prepare('SELECT COUNT(*) as cnt FROM notifications WHERE user_id = ?').get(adminId).cnt;
    const events = [];
    const off = subscribe('insights.digest', (e) => events.push(e));

    const res = await request(app)
      .post('/api/insights/subscription/digest')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({});
    expect(res.status).toBe(200);
    expect(res.body.sent).toBe(1);
    expect(res.body.matched).toBeGreaterThan(0);
    expect(res.body.title).toContain('经营洞察提醒');

    const after = db.prepare('SELECT COUNT(*) as cnt FROM notifications WHERE user_id = ?').get(adminId).cnt;
    expect(after).toBe(before + 1);

    await new Promise(r => setTimeout(r, 30));
    off();
    expect(events.length).toBe(1);
    expect(events[0].data.count).toBe(res.body.matched);
    expect(events[0].data.insightIds.length).toBe(res.body.matched);
  });

  it('自动提醒只推送新增洞察，且首次只建立基线', async () => {
    const db = getDb();
    db.prepare('UPDATE insight_subscriptions SET enabled = 1, min_severity = ?, last_insight_ids = NULL WHERE user_id = ?')
      .run('warning', adminId);
    const before = db.prepare('SELECT COUNT(*) as cnt FROM notifications WHERE user_id = ?').get(adminId).cnt;

    // 第一次：建立基线，不发送通知
    const first = await request(app).get('/api/insights').set('Authorization', `Bearer ${adminToken}`);
    expect(first.status).toBe(200);
    const afterBaseline = db.prepare('SELECT COUNT(*) as cnt FROM notifications WHERE user_id = ?').get(adminId).cnt;
    expect(afterBaseline).toBe(before);

    // 模拟出现全新洞察：清空已记录 ID
    db.prepare('UPDATE insight_subscriptions SET last_insight_ids = ? WHERE user_id = ?').run('[]', adminId);
    const events = [];
    const off = subscribe('insights.alert', (e) => events.push(e));

    const second = await request(app).get('/api/insights').set('Authorization', `Bearer ${adminToken}`);
    expect(second.status).toBe(200);
    const afterAlert = db.prepare('SELECT COUNT(*) as cnt FROM notifications WHERE user_id = ?').get(adminId).cnt;
    expect(afterAlert).toBe(before + 1);

    await new Promise(r => setTimeout(r, 30));
    off();
    expect(events.length).toBe(1);
    expect(events[0].data.count).toBeGreaterThan(0);
  });

  it('关闭订阅后不再自动推送', async () => {
    const db = getDb();
    db.prepare('UPDATE insight_subscriptions SET enabled = 0, last_insight_ids = ? WHERE user_id = ?').run('[]', adminId);
    const before = db.prepare('SELECT COUNT(*) as cnt FROM notifications WHERE user_id = ?').get(adminId).cnt;
    const res = await request(app).get('/api/insights').set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    const after = db.prepare('SELECT COUNT(*) as cnt FROM notifications WHERE user_id = ?').get(adminId).cnt;
    expect(after).toBe(before);
  });

  it('仅紧急级别时过滤掉非紧急洞察', async () => {
    const db = getDb();
    db.prepare('UPDATE insight_subscriptions SET enabled = 1, min_severity = ?, last_insight_ids = ? WHERE user_id = ?')
      .run('critical', '[]', adminId);
    const res = await request(app).get('/api/insights').set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    const criticalCount = res.body.insights.filter(i => i.severity === 'critical').length;
    const row = db.prepare('SELECT last_notified_at FROM insight_subscriptions WHERE user_id = ?').get(adminId);
    if (criticalCount > 0) {
      expect(row.last_notified_at).toBeTruthy();
    } else {
      expect(row.last_notified_at).toBeFalsy();
    }
  });
});
