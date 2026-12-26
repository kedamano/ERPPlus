/**
 * 生产加固测试：请求追踪、健康检查、日志脱敏、指标鉴权
 */
const request = require('supertest');
const app = require('../app');
const { getDb } = require('../database/db');
const { redact, sanitizeUrl } = require('../utils/redact');
const { sanitizeBody } = require('../middleware/audit');
const { shouldSkip } = require('../middleware/apiLogger');

describe('生产加固', () => {
  describe('请求追踪', () => {
    it('响应携带 X-Request-Id，并沿用合法的上游请求 ID', async () => {
      const res = await request(app).get('/health').set('X-Request-Id', 'trace-abc-123');
      expect(res.status).toBe(200);
      expect(res.headers['x-request-id']).toBe('trace-abc-123');
    });

    it('非法上游请求 ID 会被替换为新的 UUID', async () => {
      const res = await request(app).get('/health').set('X-Request-Id', 'bad id with spaces');
      expect(res.status).toBe(200);
      expect(res.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/i);
    });

    it('404 响应携带 requestId', async () => {
      const res = await request(app).get('/api/not-exist-route').set('X-Request-Id', 'trace-404');
      expect(res.status).toBe(404);
      expect(res.body.requestId).toBe('trace-404');
    });

    it('API 响应默认 no-store', async () => {
      const res = await request(app).get('/api/system/announcements');
      expect(res.status).toBe(200);
      expect(res.headers['cache-control']).toBe('no-store');
    });
  });

  describe('健康检查', () => {
    it('GET /health/live 返回存活状态', async () => {
      const res = await request(app).get('/health/live');
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('ok');
      expect(res.body.uptime).toBeGreaterThanOrEqual(0);
    });

    it('GET /health/ready 校验数据库与 schema', async () => {
      const res = await request(app).get('/health/ready');
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('ready');
      expect(res.body.db).toBe('ok');
    });

    it('GET /health 保留兼容字段并补充版本信息', async () => {
      const res = await request(app).get('/health');
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('status', 'ok');
      expect(res.body).toHaveProperty('time');
      expect(res.body).toHaveProperty('version');
    });
  });

  describe('指标鉴权', () => {
    const originalToken = process.env.METRICS_TOKEN;

    afterEach(() => {
      if (originalToken === undefined) delete process.env.METRICS_TOKEN;
      else process.env.METRICS_TOKEN = originalToken;
    });

    it('配置 METRICS_TOKEN 后无令牌返回 401，携带 Bearer 返回 200', async () => {
      process.env.METRICS_TOKEN = 'metrics-secret';
      const denied = await request(app).get('/metrics');
      expect(denied.status).toBe(401);

      const allowed = await request(app).get('/metrics').set('Authorization', 'Bearer metrics-secret');
      expect(allowed.status).toBe(200);
      expect(allowed.headers['content-type']).toContain('text/plain');
    });
  });

  describe('日志脱敏', () => {
    it('递归脱敏密码、令牌、密钥、证件号与银行卡', () => {
      const result = redact({
        username: 'alice',
        password: 'p@ss',
        nested: { token: 'jwt', api_key: 'k', id_card: '110101', bank_account: '6222' },
        list: [{ secret: 's' }, { ok: true }],
      });
      expect(result.username).toBe('alice');
      expect(result.password).toBe('***REDACTED***');
      expect(result.nested.token).toBe('***REDACTED***');
      expect(result.nested.api_key).toBe('***REDACTED***');
      expect(result.nested.id_card).toBe('***REDACTED***');
      expect(result.nested.bank_account).toBe('***REDACTED***');
      expect(result.list[0].secret).toBe('***REDACTED***');
      expect(result.list[1].ok).toBe(true);
    });

    it('处理循环引用与超长字符串', () => {
      const obj = { name: 'x'.repeat(50) };
      obj.self = obj;
      const result = redact(obj, { maxStringLength: 10 });
      expect(result.name).toBe('xxxxxxxxxx...[truncated]');
      expect(result.self).toBe('[Circular]');
    });

    it('URL 查询串中的 token/secret 被脱敏', () => {
      expect(sanitizeUrl('/api/export?token=abc&page=1')).toBe('/api/export?token=***REDACTED***&page=1');
      expect(sanitizeUrl('/api/users?page=1')).toBe('/api/users?page=1');
    });

    it('审计 body 复用同一套脱敏规则', () => {
      const body = sanitizeBody({ username: 'u', password: 'p', profile: { token: 't' } });
      expect(body.password).toBe('***REDACTED***');
      expect(body.profile.token).toBe('***REDACTED***');
    });

    it('API 日志跳过健康检查、指标与静态资源', () => {
      expect(shouldSkip({ path: '/health' })).toBe(true);
      expect(shouldSkip({ path: '/health/ready' })).toBe(true);
      expect(shouldSkip({ path: '/metrics' })).toBe(true);
      expect(shouldSkip({ path: '/assets/app.js' })).toBe(true);
      expect(shouldSkip({ path: '/api/users' })).toBe(false);
    });
  });

  describe('登录日志与 API 日志写入 request_id', () => {
    it('登录请求的 request_id 会写入 login_logs 与 api_logs', async () => {
      const requestId = 'trace-login-' + Date.now();
      const res = await request(app)
        .post('/api/auth/login')
        .set('X-Request-Id', requestId)
        .send({ username: 'admin', password: 'Admin@123' });
      expect(res.status).toBe(200);
      await new Promise(r => setTimeout(r, 30));

      const db = getDb();
      const loginLog = db.prepare('SELECT request_id FROM login_logs WHERE request_id = ? ORDER BY created_at DESC LIMIT 1').get(requestId);
      expect(loginLog?.request_id).toBe(requestId);
      const apiLog = db.prepare('SELECT request_id, path FROM api_logs WHERE request_id = ? ORDER BY created_at DESC LIMIT 1').get(requestId);
      expect(apiLog?.request_id).toBe(requestId);
      expect(apiLog?.path).toContain('/api/auth/login');
    });
  });
});
