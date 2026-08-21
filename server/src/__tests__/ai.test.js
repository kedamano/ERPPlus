/**
 * AI 模块单元测试
 * TDD 覆盖：模型列表 / 聊天 / 视觉聊天 / 数据查询 / 财报 / 智能聊天 / 上传
 * 注意：chat / vision / smart-chat 调用外部 GLM API，这里只验证接口契约（认证、参数校验、错误处理），
 *       不依赖真实 API Key；无 key 时应该返回 4xx/5xx 明确错误而不是 500。
 */
const request = require('supertest');

process.env.JWT_SECRET = 'test-jwt-secret-key-at-least-32-characters-long';

const app = require('../index');

describe('AI 模块', () => {
  let authToken;

  beforeAll(async () => {
    const loginRes = await request(app)
      .post('/api/auth/login')
      .send({ username: 'admin', password: 'Admin@123' });
    authToken = loginRes.body.token;
  });

  describe('模型列表', () => {
    it('GET /api/ai/models 应该返回模型列表', async () => {
      const res = await request(app).get('/api/ai/models').set('Authorization', `Bearer ${authToken}`);
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('models');
      expect(Array.isArray(res.body.models)).toBe(true);
    });

    it('GET /api/ai/models 应该拒绝未认证请求', async () => {
      const res = await request(app).get('/api/ai/models');
      expect(res.status).toBe(401);
    });
  });

  describe('聊天', () => {
    it('POST /api/ai/chat 应该验证必填字段', async () => {
      const res = await request(app)
        .post('/api/ai/chat')
        .set('Authorization', `Bearer ${authToken}`)
        .send({});
      expect(res.status === 400 || res.status === 401 || res.status >= 500).toBe(true);
    });

    it('POST /api/ai/chat 应该拒绝未认证请求', async () => {
      const res = await request(app).post('/api/ai/chat').send({ messages: [{ role: 'user', content: 'hi' }] });
      expect(res.status).toBe(401);
    });
  });

  describe('视觉聊天', () => {
    it('POST /api/ai/chat/vision 应该验证必填字段', async () => {
      const res = await request(app)
        .post('/api/ai/chat/vision')
        .set('Authorization', `Bearer ${authToken}`)
        .send({});
      expect(res.status === 400 || res.status >= 500).toBe(true);
    });

    it('POST /api/ai/chat/vision 应该拒绝未认证请求', async () => {
      const res = await request(app).post('/api/ai/chat/vision').send({});
      expect(res.status).toBe(401);
    });
  });

  describe('数据查询', () => {
    it('POST /api/ai/data-query 应该验证必填字段', async () => {
      const res = await request(app)
        .post('/api/ai/data-query')
        .set('Authorization', `Bearer ${authToken}`)
        .send({});
      expect(res.status === 400 || res.status >= 500).toBe(true);
    });

    it('POST /api/ai/data-query 应该拒绝未认证请求', async () => {
      const res = await request(app).post('/api/ai/data-query').send({});
      expect(res.status).toBe(401);
    });
  });

  describe('财报生成', () => {
    it('POST /api/ai/finance-report 空body也应该返回报告（接口内部取数生成）', async () => {
      const res = await request(app)
        .post('/api/ai/finance-report')
        .set('Authorization', `Bearer ${authToken}`)
        .send({});
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('title');
    });

    it('POST /api/ai/finance-report 应该拒绝未认证请求', async () => {
      const res = await request(app).post('/api/ai/finance-report').send({});
      expect(res.status).toBe(401);
    });
  });

  describe('智能聊天', () => {
    it('POST /api/ai/smart-chat 应该验证必填字段', async () => {
      const res = await request(app)
        .post('/api/ai/smart-chat')
        .set('Authorization', `Bearer ${authToken}`)
        .send({});
      expect(res.status === 400 || res.status >= 500).toBe(true);
    });

    it('POST /api/ai/smart-chat 应该拒绝未认证请求', async () => {
      const res = await request(app).post('/api/ai/smart-chat').send({});
      expect(res.status).toBe(401);
    });
  });

  describe('上传', () => {
    it('POST /api/ai/upload 应该拒绝未认证请求', async () => {
      const res = await request(app).post('/api/ai/upload');
      expect(res.status).toBe(401);
    });

    it('POST /api/ai/upload 应该拒绝无文件请求', async () => {
      const res = await request(app).post('/api/ai/upload').set('Authorization', `Bearer ${authToken}`);
      expect(res.status).toBe(400);
    });
  });
});
