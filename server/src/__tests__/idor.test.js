/**
 * 写操作数据范围越权测试（IDOR）
 *
 * 列表接口按数据范围过滤，但按 ID 直接写入的接口如果不做同样的过滤，
 * self / dept 范围的用户只要拿到别人的记录 ID 就能改到别人的数据。
 * 本套件锁死这些接口必须做归属校验。
 */
const request = require('supertest');
const { v4: uuidv4 } = require('uuid');

process.env.JWT_SECRET = 'test-jwt-secret-key-at-least-32-characters-long';

const app = require('../app');
const { getDb } = require('../database/db');
const { invalidateDeptCache } = require('../utils/scope');

describe('写操作数据范围（防越权改他人数据）', () => {
  const db = () => getDb();
  let adminToken;
  let adminId;
  let selfUserId;
  let selfToken;
  let otherUserId;
  let ownCustomerId;
  let otherCustomerId;
  let ownLeadId;
  let otherLeadId;
  let ownRequestId;
  let otherRequestId;

  beforeAll(async () => {
    const login = await request(app).post('/api/auth/login').send({ username: 'admin', password: 'Admin@123' });
    adminToken = login.body.token;
    adminId = db().prepare("SELECT id FROM users WHERE username = 'admin'").get().id;

    // self 范围用户：只能看到 / 改到自己名下的数据
    const deptId = uuidv4();
    db().prepare('INSERT INTO departments (id, name) VALUES (?, ?)').run(deptId, '越权测试部');
    const hash = require('bcryptjs').hashSync('Test@123', 10);
    selfUserId = uuidv4();
    otherUserId = uuidv4();
    const insUser = db().prepare(`INSERT INTO users (id, username, email, password_hash, full_name, department_id, status)
      VALUES (?, ?, ?, ?, ?, ?, 'active')`);
    insUser.run(selfUserId, 'idor_self', 'idor_self@erp.com', hash, '越权本人', deptId);
    insUser.run(otherUserId, 'idor_other', 'idor_other@erp.com', hash, '越权他人', deptId);

    const roleRes = await request(app).post('/api/users/roles')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: '越权测试self', permissions: ['crm'], menus: ['crm'], data_scope: 'self', fields: {} });
    const roleId = roleRes.body.id;
    await request(app).put(`/api/users/${selfUserId}/roles`)
      .set('Authorization', `Bearer ${adminToken}`).send({ role_ids: [roleId] });
    const selfLogin = await request(app).post('/api/auth/login').send({ username: 'idor_self', password: 'Test@123' });
    selfToken = selfLogin.body.token;

    // 两个客户的归属：本人 / 他人
    ownCustomerId = uuidv4();
    otherCustomerId = uuidv4();
    const insCust = db().prepare('INSERT INTO customers (id, name, owner_id, status) VALUES (?, ?, ?, ?)');
    insCust.run(ownCustomerId, '越权测试客户-本人', selfUserId, 'active');
    insCust.run(otherCustomerId, '越权测试客户-他人', otherUserId, 'active');

    ownLeadId = uuidv4();
    otherLeadId = uuidv4();
    const insLead = db().prepare('INSERT INTO sales_leads (id, title, amount, owner_id) VALUES (?, ?, ?, ?)');
    insLead.run(ownLeadId, '越权测试线索-本人', 100, selfUserId);
    insLead.run(otherLeadId, '越权测试线索-他人', 200, otherUserId);

    ownRequestId = uuidv4();
    otherRequestId = uuidv4();
    const insReq = db().prepare('INSERT INTO service_requests (id, title, status, assignee_id, created_by) VALUES (?, ?, ?, ?, ?)');
    insReq.run(ownRequestId, '越权测试工单-本人', 'open', selfUserId, selfUserId);
    insReq.run(otherRequestId, '越权测试工单-他人', 'open', otherUserId, otherUserId);

    invalidateDeptCache();
  });

  afterAll(() => {
    const steps = [
      () => db().prepare('DELETE FROM customers WHERE id IN (?, ?)').run(ownCustomerId, otherCustomerId),
      () => db().prepare('DELETE FROM sales_leads WHERE id IN (?, ?)').run(ownLeadId, otherLeadId),
      () => db().prepare('DELETE FROM service_requests WHERE id IN (?, ?)').run(ownRequestId, otherRequestId),
      () => db().prepare('DELETE FROM audit_logs WHERE user_id IN (?, ?)').run(selfUserId, otherUserId),
      () => db().prepare('DELETE FROM api_logs WHERE user_id IN (?, ?)').run(selfUserId, otherUserId),
      () => db().prepare('DELETE FROM login_logs WHERE user_id IN (?, ?)').run(selfUserId, otherUserId),
      () => db().prepare('DELETE FROM user_roles WHERE user_id IN (?, ?)').run(selfUserId, otherUserId),
      () => db().prepare("DELETE FROM users WHERE username IN ('idor_self', 'idor_other')"),
      () => db().prepare('DELETE FROM user_roles WHERE role_id IN (SELECT id FROM roles WHERE name LIKE ?)').run('越权测试%'),
      () => db().prepare('DELETE FROM roles WHERE name LIKE ?').run('越权测试%'),
      () => db().prepare("DELETE FROM departments WHERE name = '越权测试部'"),
    ];
    for (const step of steps) { try { step() } catch { /* 清理失败不阻断 */ } }
  });

  const auth = (r) => r.set('Authorization', `Bearer ${selfToken}`);

  describe('客户', () => {
    it('self 范围可以更新本人负责的客户', async () => {
      const res = await auth(request(app).put(`/api/crm/customers/${ownCustomerId}`))
        .send({ name: '越权测试客户-本人-已改', type: 'enterprise', status: 'active' });
      expect(res.status).toBe(200);
      expect(db().prepare('SELECT name FROM customers WHERE id = ?').get(ownCustomerId).name).toBe('越权测试客户-本人-已改');
    });

    it('self 范围不能更新他人负责的客户（403）', async () => {
      const res = await auth(request(app).put(`/api/crm/customers/${otherCustomerId}`))
        .send({ name: '被越权改掉的名字', type: 'enterprise', status: 'active' });
      expect(res.status).toBe(403);
      expect(res.body.code).toBe(10010000203);
      // 数据未被改动
      expect(db().prepare('SELECT name FROM customers WHERE id = ?').get(otherCustomerId).name).toBe('越权测试客户-他人');
    });

    it('更新不存在的客户返回 404', async () => {
      const res = await auth(request(app).put(`/api/crm/customers/${uuidv4()}`))
        .send({ name: '不存在的客户', type: 'enterprise', status: 'active' });
      expect(res.status).toBe(404);
      expect(res.body.code).toBe(10010000204);
    });
  });

  describe('销售线索', () => {
    it('self 范围可以更新本人的线索', async () => {
      const res = await auth(request(app).put(`/api/crm/leads/${ownLeadId}`))
        .send({ title: '越权测试线索-本人-已改', amount: 150, stage: 'qualified', probability: 50 });
      expect(res.status).toBe(200);
    });

    it('self 范围不能更新他人的线索（403）', async () => {
      const res = await auth(request(app).put(`/api/crm/leads/${otherLeadId}`))
        .send({ title: '被越权改掉的线索', amount: 999, stage: 'won', probability: 100 });
      expect(res.status).toBe(403);
      const row = db().prepare('SELECT title, amount FROM sales_leads WHERE id = ?').get(otherLeadId);
      expect(row.title).toBe('越权测试线索-他人');
      expect(row.amount).toBe(200);
    });
  });

  describe('服务工单', () => {
    it('self 范围不能读取他人工单详情（404）', async () => {
      const res = await auth(request(app).get(`/api/crm/service/${otherRequestId}`));
      expect(res.status).toBe(404);

      const own = await auth(request(app).get(`/api/crm/service/${ownRequestId}`));
      expect(own.status).toBe(200);
      expect(own.body.id).toBe(ownRequestId);
    });

    it('self 范围不能更新他人的工单（403）', async () => {
      const res = await auth(request(app).put(`/api/crm/service/${otherRequestId}`))
        .send({ title: '被越权改掉的工单', status: 'closed' });
      expect(res.status).toBe(403);
      expect(db().prepare('SELECT title FROM service_requests WHERE id = ?').get(otherRequestId).title).toBe('越权测试工单-他人');
    });

    it('self 范围不能删除他人的工单（403）', async () => {
      const res = await auth(request(app).delete(`/api/crm/service/${otherRequestId}`));
      expect(res.status).toBe(403);
      expect(db().prepare('SELECT COUNT(*) c FROM service_requests WHERE id = ?').get(otherRequestId).c).toBe(1);
    });

    it('self 范围不能改他人的工单状态（403）', async () => {
      const res = await auth(request(app).patch(`/api/crm/service/${otherRequestId}/status`))
        .send({ status: 'resolved' });
      expect(res.status).toBe(403);
      expect(db().prepare('SELECT status FROM service_requests WHERE id = ?').get(otherRequestId).status).toBe('open');
    });
  });

  describe('超管不受数据范围限制', () => {
    it('超管可以更新任何人的客户', async () => {
      const res = await request(app).put(`/api/crm/customers/${otherCustomerId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: '越权测试客户-他人-超管改', type: 'enterprise', status: 'active' });
      expect(res.status).toBe(200);
      expect(db().prepare('SELECT name FROM customers WHERE id = ?').get(otherCustomerId).name).toBe('越权测试客户-他人-超管改');
      void adminId;
    });
  });
});
