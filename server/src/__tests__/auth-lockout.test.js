/**
 * 登录安全：连续失败锁定、成功登录重置、锁定日志
 */
const request = require('supertest');
const app = require('../app');
const { getDb } = require('../database/db');

describe('登录失败锁定', () => {
  let adminToken;
  let username;
  let userId;
  const password = 'LockTest123';

  beforeAll(async () => {
    const login = await request(app).post('/api/auth/login').send({ username: 'admin', password: 'Admin@123' });
    adminToken = login.body.token;
    username = 'lock_' + Date.now();
    const created = await request(app)
      .post('/api/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ username, full_name: '锁定测试用户', email: `${username}@example.com`, password });
    expect(created.status).toBe(200);
    userId = created.body.id;
  });

  afterAll(() => {
    const db = getDb();
    db.prepare('DELETE FROM login_logs WHERE username = ? OR user_id = ?').run(username, userId);
    db.prepare('DELETE FROM api_logs WHERE user_id = ?').run(userId);
    db.prepare('DELETE FROM audit_logs WHERE target_id = ? OR user_id = ?').run(userId, userId);
    db.prepare('DELETE FROM notifications WHERE user_id = ?').run(userId);
    db.prepare('DELETE FROM insight_subscriptions WHERE user_id = ?').run(userId);
    db.prepare('DELETE FROM user_organizations WHERE user_id = ?').run(userId);
    db.prepare('DELETE FROM user_roles WHERE user_id = ?').run(userId);
    db.prepare('DELETE FROM users WHERE id = ?').run(userId);
  });

  it('连续 5 次密码错误后锁定，第 6 次返回 429 并记录锁定日志', async () => {
    for (let i = 0; i < 5; i++) {
      const res = await request(app).post('/api/auth/login').send({ username, password: 'WrongPass123' });
      expect(res.status).toBe(401);
    }

    const locked = await request(app).post('/api/auth/login').send({ username, password });
    expect(locked.status).toBe(429);
    expect(locked.body.code).toBe(10010000006);
    expect(locked.headers['retry-after']).toBeDefined();

    const db = getDb();
    const user = db.prepare('SELECT failed_login_attempts, locked_until FROM users WHERE id = ?').get(userId);
    expect(user.locked_until).toBeTruthy();
    expect(user.failed_login_attempts).toBe(0);
    const log = db.prepare("SELECT fail_reason FROM login_logs WHERE username = ? AND fail_reason LIKE '%锁定%' ORDER BY created_at DESC LIMIT 1").get(username);
    expect(log?.fail_reason).toContain('锁定');
  });

  it('锁定到期或管理员解锁后可正常登录，并重置失败计数', async () => {
    const db = getDb();
    db.prepare('UPDATE users SET locked_until = NULL, failed_login_attempts = 0 WHERE id = ?').run(userId);

    const res = await request(app).post('/api/auth/login').send({ username, password });
    expect(res.status).toBe(200);
    expect(res.body.token).toBeTruthy();
    expect(res.body.user.failed_login_attempts).toBeUndefined();
    expect(res.body.user.locked_until).toBeUndefined();

    const user = db.prepare('SELECT failed_login_attempts, locked_until FROM users WHERE id = ?').get(userId);
    expect(user.failed_login_attempts).toBe(0);
    expect(user.locked_until).toBeNull();
  });

  it('修改密码要求至少 8 位且包含字母与数字', async () => {
    const login = await request(app).post('/api/auth/login').send({ username, password });
    const token = login.body.token;
    const short = await request(app).post('/api/auth/change-password')
      .set('Authorization', `Bearer ${token}`)
      .send({ oldPassword: password, newPassword: 'abc123' });
    expect(short.status).toBe(400);
    const weak = await request(app).post('/api/auth/change-password')
      .set('Authorization', `Bearer ${token}`)
      .send({ oldPassword: password, newPassword: 'abcdefgh' });
    expect(weak.status).toBe(400);
    const ok = await request(app).post('/api/auth/change-password')
      .set('Authorization', `Bearer ${token}`)
      .send({ oldPassword: password, newPassword: 'NewLock123' });
    expect(ok.status).toBe(200);
    const audit = getDb().prepare("SELECT action FROM audit_logs WHERE user_id = ? AND action = 'change_password' ORDER BY created_at DESC LIMIT 1").get(userId);
    expect(audit?.action).toBe('change_password');
  });
});
