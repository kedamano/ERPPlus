/**
 * 单据 OCR 测试
 * 覆盖：服务状态、未配置提示、图片校验、权限、GLM 响应解析、失败/超时、审计与事件、v1 路径
 */
const request = require('supertest');

process.env.JWT_SECRET = 'test-jwt-secret-key-at-least-32-characters-long';

const app = require('../app');
const { getDb } = require('../database/db');
const { subscribe } = require('../utils/events');

const PNG_1X1 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=';

async function login(username) {
  const res = await request(app).post('/api/auth/login').send({ username, password: 'Admin@123' });
  return res.body.token;
}

describe('单据 OCR', () => {
  let adminToken;
  let originalKey;
  let originalFetch;

  beforeAll(async () => {
    adminToken = await login('admin');
    originalKey = process.env.GLM_API_KEY;
    originalFetch = global.fetch;
  });

  beforeEach(() => {
    delete process.env.GLM_API_KEY;
    global.fetch = originalFetch;
  });

  afterAll(() => {
    if (originalKey === undefined) delete process.env.GLM_API_KEY;
    else process.env.GLM_API_KEY = originalKey;
    global.fetch = originalFetch;
  });

  it('未认证请求应被拒绝', async () => {
    const res = await request(app).get('/api/ocr/status');
    expect(res.status).toBe(401);
  });

  it('未配置密钥时状态返回 configured=false', async () => {
    const res = await request(app).get('/api/ocr/status').set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    expect(res.body.configured).toBe(false);
    expect(res.body.supportedTypes.map(t => t.key)).toEqual(['invoice', 'purchase_order', 'sales_order', 'receipt']);
  });

  it('配置密钥后状态返回 configured=true', async () => {
    process.env.GLM_API_KEY = 'test-key';
    const res = await request(app).get('/api/ocr/status').set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    expect(res.body.configured).toBe(true);
  });

  it('未配置密钥时识别返回 503 与明确错误码', async () => {
    const res = await request(app)
      .post('/api/ocr/extract')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ image: PNG_1X1, docType: 'invoice' });
    expect(res.status).toBe(503);
    expect(res.body.code).toBe(1010000001);
    expect(res.body.error).toContain('GLM_API_KEY');
  });

  it('非法图片与不支持的 MIME 返回 400', async () => {
    process.env.GLM_API_KEY = 'test-key';
    const bad = await request(app)
      .post('/api/ocr/extract')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ image: 'data:image/png;base64,AAAA', docType: 'invoice' });
    expect(bad.status).toBe(400);
    expect(bad.body.code).toBe(1010000002);

    const txt = await request(app)
      .post('/api/ocr/extract')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ image: 'data:text/plain;base64,aGVsbG8=', docType: 'invoice' });
    expect(txt.status).toBe(400);
    expect(txt.body.code).toBe(1010000002);
  });

  it('不支持的单据类型返回 400', async () => {
    process.env.GLM_API_KEY = 'test-key';
    const res = await request(app)
      .post('/api/ocr/extract')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ image: PNG_1X1, docType: 'unknown' });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe(1010000006);
  });

  it('无对应模块权限的用户不能识别该类型单据', async () => {
    process.env.GLM_API_KEY = 'test-key';
    const token = await login('zhaoming');
    const res = await request(app)
      .post('/api/ocr/extract')
      .set('Authorization', `Bearer ${token}`)
      .send({ image: PNG_1X1, docType: 'invoice' });
    expect(res.status).toBe(403);
  });

  it('成功识别应返回规范化字段、写审计日志并发布事件', async () => {
    process.env.GLM_API_KEY = 'test-key';
    const modelJson = {
      doc_type: 'invoice',
      document_no: 'INV-2026-888',
      date: '2026/12/20',
      due_date: '2027年01月19日',
      counterparty: '武汉钢铁集团有限公司',
      amount: '10,000.50',
      tax: '1,300.07',
      total: '11,300.57',
      currency: 'cny',
      items: [
        { name: '智能传感器模块A型', quantity: 10, unit_price: 1000.05, amount: 10000.5 },
        { name: '', quantity: 1, unit_price: 1 },
      ],
      confidence: 92,
      notes: '合同编号 HT-001',
    };
    global.fetch = jest.fn(async () => ({
      ok: true,
      json: async () => ({ choices: [{ message: { content: `\`\`\`json\n${JSON.stringify(modelJson)}\n\`\`\`` } }] }),
    }));
    const events = [];
    const off = subscribe('ocr.extracted', (e) => events.push(e));

    const res = await request(app)
      .post('/api/ocr/extract')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ image: PNG_1X1, docType: 'invoice' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      docType: 'invoice',
      docTypeLabel: '发票',
      documentNo: 'INV-2026-888',
      date: '2026-12-20',
      dueDate: '2027-01-19',
      counterparty: '武汉钢铁集团有限公司',
      amount: 10000.5,
      tax: 1300.07,
      total: 11300.57,
      currency: 'CNY',
      confidence: 0.92,
      model: 'glm-4v-flash',
      provider: 'glm',
    });
    expect(res.body.items).toHaveLength(1);
    expect(res.body.items[0]).toMatchObject({ name: '智能传感器模块A型', quantity: 10, unitPrice: 1000.05, amount: 10000.5 });

    const db = getDb();
    const log = db.prepare("SELECT * FROM audit_logs WHERE action = 'ocr_extract' ORDER BY created_at DESC LIMIT 1").get();
    expect(log).toBeTruthy();
    expect(log.module).toBe('ocr');
    expect(log.target_id).toBe('invoice');
    const detail = JSON.parse(log.detail);
    expect(detail).toMatchObject({ document_no: 'INV-2026-888', confidence: 0.92 });

    await new Promise(r => setTimeout(r, 30));
    off();
    expect(events.length).toBe(1);
    expect(events[0].data).toMatchObject({ docType: 'invoice', documentNo: 'INV-2026-888', total: 11300.57 });
  });

  it('GLM 返回非 2xx 时返回 502', async () => {
    process.env.GLM_API_KEY = 'test-key';
    global.fetch = jest.fn(async () => ({ ok: false, status: 500, json: async () => ({}) }));
    const res = await request(app)
      .post('/api/ocr/extract')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ image: PNG_1X1, docType: 'invoice' });
    expect(res.status).toBe(502);
    expect(res.body.code).toBe(1010000004);
  });

  it('GLM 超时返回 504', async () => {
    process.env.GLM_API_KEY = 'test-key';
    global.fetch = jest.fn(async () => {
      const err = new Error('aborted');
      err.name = 'AbortError';
      throw err;
    });
    const res = await request(app)
      .post('/api/ocr/extract')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ image: PNG_1X1, docType: 'invoice' });
    expect(res.status).toBe(504);
    expect(res.body.code).toBe(1010000005);
  });

  it('应支持 /api/v1 版本化路径', async () => {
    const res = await request(app).get('/api/v1/ocr/status').set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('supportedTypes');
  });
});
