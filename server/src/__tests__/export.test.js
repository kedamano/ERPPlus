/**
 * 数据导出模块鉴权测试
 *
 * 回归目标：导出接口返回全量业务数据，此前完全未鉴权，
 * 匿名请求即可下载客户/财务/员工等敏感 CSV。
 */
const request = require('supertest');
const jwt = require('jsonwebtoken');
const app = require('../app');

const secret = process.env.JWT_SECRET;

function token(permissions) {
  return jwt.sign({ id: 'export-test-user', username: 'tester', permissions }, secret);
}

// 每个导出资源及其所属模块权限
const RESOURCES = [
  ['customers.csv', 'crm'],
  ['sales_leads.csv', 'crm'],
  ['products.csv', 'inventory'],
  ['suppliers.csv', 'inventory'],
  ['vouchers.csv', 'finance'],
  ['invoices.csv', 'finance'],
  ['employees.csv', 'hr'],
  ['projects.csv', 'projects'],
  ['tasks.csv', 'projects'],
];

describe('数据导出鉴权', () => {
  it('匿名请求一律 401，不能拿到任何 CSV', async () => {
    for (const [resource] of RESOURCES) {
      const res = await request(app).get(`/api/export/${resource}`);
      expect(res.status).toBe(401);
      expect(res.headers['content-type']).not.toMatch(/text\/csv/);
    }
  });

  it('只有 dashboard 权限的用户导出任何模块都是 403', async () => {
    for (const [resource] of RESOURCES) {
      const res = await request(app)
        .get(`/api/export/${resource}`)
        .set('Authorization', `Bearer ${token(JSON.stringify(['dashboard']))}`);
      expect(res.status).toBe(403);
    }
  });

  it.each(RESOURCES)('%s 需要 %s 权限，越权模块返回 403', async (resource) => {
    // 用一个与本资源无关的模块权限，验证不是"登录即可导出"
    const res = await request(app)
      .get(`/api/export/${resource}`)
      .set('Authorization', `Bearer ${token(JSON.stringify(['dashboard']))}`);
    expect(res.status).toBe(403);
  });

  it.each(RESOURCES)('%s 对持有 %s 权限的用户返回 CSV', async (resource, permission) => {
    const res = await request(app)
      .get(`/api/export/${resource}`)
      .set('Authorization', `Bearer ${token(JSON.stringify([permission]))}`);

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/csv/);
    expect(res.headers['content-disposition']).toMatch(/attachment/);
    // UTF-8 BOM，保证 Excel 打开中文不乱码
    expect(res.text.charCodeAt(0)).toBe(0xfeff);
  });

  it('超级管理员 * 可导出全部资源', async () => {
    for (const [resource] of RESOURCES) {
      const res = await request(app)
        .get(`/api/export/${resource}`)
        .set('Authorization', `Bearer ${token(JSON.stringify(['*']))}`);
      expect(res.status).toBe(200);
    }
  });

  it('模块通配权限（如 crm.*）也可导出对应资源', async () => {
    const res = await request(app)
      .get('/api/export/customers.csv')
      .set('Authorization', `Bearer ${token(JSON.stringify(['crm.*']))}`);
    expect(res.status).toBe(200);
  });

  it('损坏的权限 JSON 返回 403 而不是 500', async () => {
    const res = await request(app)
      .get('/api/export/customers.csv')
      .set('Authorization', `Bearer ${token('{broken')}`);
    expect(res.status).toBe(403);
  });

  it('伪造 / 过期 token 不能导出', async () => {
    const res = await request(app)
      .get('/api/export/employees.csv')
      .set('Authorization', 'Bearer not-a-real-token');
    expect(res.status).toBe(401);
  });

  it('未登记的导出资源默认 404（防止新增端点漏配权限）', async () => {
    const res = await request(app)
      .get('/api/export/users.csv')
      .set('Authorization', `Bearer ${token(JSON.stringify(['*']))}`);
    expect(res.status).toBe(404);
  });
});
