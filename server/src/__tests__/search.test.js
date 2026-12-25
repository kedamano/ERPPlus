/**
 * 全局搜索模块测试
 * 覆盖：跨模块检索、通配符转义、权限与数据范围过滤、鉴权与 v1 兼容
 */
const request = require('supertest');

process.env.JWT_SECRET = 'test-jwt-secret-key-at-least-32-characters-long';

const app = require('../app');

async function login(username) {
  const res = await request(app).post('/api/auth/login').send({ username, password: 'Admin@123' });
  return res.body.token;
}

describe('全局搜索模块', () => {
  let adminToken;

  beforeAll(async () => {
    adminToken = await login('admin');
  });

  it('应该拒绝未认证请求', async () => {
    const res = await request(app).get('/api/search?q=格力');
    expect(res.status).toBe(401);
  });

  it('空关键词应返回空结果', async () => {
    const res = await request(app).get('/api/search?q=').set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(0);
    expect(res.body.groups).toEqual([]);
  });

  it('管理员搜索客户名称应命中客户与线索', async () => {
    const res = await request(app).get('/api/search?q=格力').set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    const types = res.body.groups.map(g => g.type);
    expect(types).toContain('customers');
    expect(types).toContain('leads');
    const customerGroup = res.body.groups.find(g => g.type === 'customers');
    expect(customerGroup.items[0].title).toContain('格力');
    expect(customerGroup.items[0].path).toContain('/crm');
  });

  it('搜索产品编码应命中产品', async () => {
    const res = await request(app).get('/api/search?q=PRD001').set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    const products = res.body.groups.find(g => g.type === 'products');
    expect(products).toBeTruthy();
    expect(products.items[0].title).toContain('智能传感器');
  });

  it('limit 参数应限制每组返回数量', async () => {
    const res = await request(app).get('/api/search?q=有限公司&limit=1').set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    for (const group of res.body.groups) {
      expect(group.items.length).toBeLessThanOrEqual(1);
    }
  });

  it('LIKE 通配符应被转义，不能匹配全部数据', async () => {
    const res = await request(app).get('/api/search?q=%25').set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(0);
  });

  it('普通员工无业务模块权限时不应返回任何业务数据', async () => {
    const token = await login('zhaoming');
    const res = await request(app).get('/api/search?q=格力').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(0);
    expect(res.body.groups).toEqual([]);
  });

  it('销售经理只能搜索 CRM 与项目数据', async () => {
    const token = await login('chenjun');
    const res = await request(app).get('/api/search?q=有限公司').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    const types = res.body.groups.map(g => g.type);
    expect(types).toContain('customers');
    expect(types).not.toContain('products');
    expect(types).not.toContain('invoices');
    expect(types).not.toContain('employees');
  });

  it('应支持 /api/v1 版本化路径', async () => {
    const res = await request(app).get('/api/v1/search?q=PRD001').set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    expect(res.body.total).toBeGreaterThan(0);
  });
});
