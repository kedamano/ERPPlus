/**
 * 参数验证中间件单元测试（适配 express-validator v7）
 * 说明：v7 的校验链不再提供 .run(req) 方法，因此通过挂载到真实路由 + supertest 来验证。
 */
const express = require('express');
const request = require('supertest');
const {
  paginationValidation,
  userValidation,
  customerValidation,
  loginValidation,
} = require('../middleware/validation');

// 构造一个最小测试应用，把校验中间件挂到路由上
function buildApp() {
  const app = express();
  app.use(express.json());

  app.get('/test/pagination', paginationValidation, (req, res) => res.json({ ok: true }));
  app.post('/test/users', userValidation.create, (req, res) => res.json({ ok: true }));
  app.put('/test/users/:id', userValidation.update, (req, res) => res.json({ ok: true }));
  app.post('/test/customers', customerValidation.create, (req, res) => res.json({ ok: true }));
  app.post('/test/login', loginValidation, (req, res) => res.json({ ok: true }));

  // 兜底错误处理
  app.use((err, req, res, next) => {
    res.status(500).json({ error: err.message });
  });
  return app;
}

describe('参数验证中间件', () => {
  let app;
  beforeAll(() => { app = buildApp(); });

  describe('paginationValidation', () => {
    it('应该接受有效的分页参数', async () => {
      const res = await request(app).get('/test/pagination?page=1&limit=10');
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ ok: true });
    });

    it('应该拒绝负数页码', async () => {
      const res = await request(app).get('/test/pagination?page=-1');
      expect(res.status).toBe(400);
      expect(res.body).toHaveProperty('error', '请求参数验证失败');
    });

    it('应该拒绝超过最大限制的 limit', async () => {
      const res = await request(app).get('/test/pagination?limit=9999');
      expect(res.status).toBe(400);
      expect(res.body).toHaveProperty('error', '请求参数验证失败');
    });
  });

  describe('userValidation.create', () => {
    it('应该接受有效的用户数据', async () => {
      const res = await request(app)
        .post('/test/users')
        .send({ username: 'testuser', full_name: '测试用户', password: 'Password123', email: 'test@example.com' });
      expect(res.status).toBe(200);
    });

    it('应该拒绝无效的邮箱格式', async () => {
      const res = await request(app)
        .post('/test/users')
        .send({ username: 'testuser', full_name: '测试用户', password: 'Password123', email: 'not-an-email' });
      expect(res.status).toBe(400);
    });

    it('应该拒绝过短的用户名', async () => {
      const res = await request(app)
        .post('/test/users')
        .send({ username: 'ab', full_name: '测试用户', password: 'Password123', email: 'test@example.com' });
      expect(res.status).toBe(400);
    });

    it('应该拒绝过短的密码', async () => {
      const res = await request(app)
        .post('/test/users')
        .send({ username: 'testuser', full_name: '测试用户', password: '123', email: 'test@example.com' });
      expect(res.status).toBe(400);
    });
  });

  describe('customerValidation.create', () => {
    it('应该接受有效的客户数据', async () => {
      const res = await request(app)
        .post('/test/customers')
        .send({ name: '测试客户', contact_person: '张三' });
      expect(res.status).toBe(200);
    });

    it('应该拒绝缺少必填字段 name', async () => {
      const res = await request(app)
        .post('/test/customers')
        .send({ contact_person: '张三' });
      expect(res.status).toBe(400);
    });
  });

  describe('loginValidation', () => {
    it('应该接受有效的登录数据', async () => {
      const res = await request(app)
        .post('/test/login')
        .send({ username: 'admin', password: 'Admin@123' });
      expect(res.status).toBe(200);
    });

    it('应该拒绝缺少用户名的请求', async () => {
      const res = await request(app)
        .post('/test/login')
        .send({ password: 'Admin@123' });
      expect(res.status).toBe(400);
    });

    it('应该拒绝缺少密码的请求', async () => {
      const res = await request(app)
        .post('/test/login')
        .send({ username: 'admin' });
      expect(res.status).toBe(400);
    });
  });
});
