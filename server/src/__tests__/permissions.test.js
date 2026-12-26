const request = require('supertest');
const jwt = require('jsonwebtoken');
const app = require('../app');

const secret = process.env.JWT_SECRET;

function token(permissions) {
  return jwt.sign({ id: 'permission-test-user', username: 'tester', permissions }, secret);
}

describe('后端模块权限', () => {
  it('拒绝没有财务权限的已认证用户', async () => {
    const res = await request(app)
      .get('/api/finance/stats')
      .set('Authorization', `Bearer ${token(JSON.stringify(['hr']))}`);

    expect(res.status).toBe(403);
  });

  it('允许模块通配权限访问对应模块', async () => {
    const res = await request(app)
      .get('/api/finance/stats')
      .set('Authorization', `Bearer ${token(JSON.stringify(['finance.*']))}`);

    expect(res.status).toBe(200);
  });

  it('非法权限 JSON 返回 403 而不是 500', async () => {
    const res = await request(app)
      .get('/api/hr/stats')
      .set('Authorization', `Bearer ${token('{invalid')}`);

    expect(res.status).toBe(403);
  });

  it('普通登录用户可以读取最小用户目录但看不到敏感字段', async () => {
    const res = await request(app)
      .get('/api/users/directory')
      .set('Authorization', `Bearer ${token(JSON.stringify(['dashboard']))}`);

    expect(res.status).toBe(200);
    expect(res.body.length).toBeGreaterThan(0);
    expect(Object.keys(res.body[0]).sort()).toEqual(['department_id', 'full_name', 'id', 'status', 'username']);
  });

  it('没有 users 权限不能读取完整用户列表', async () => {
    const res = await request(app)
      .get('/api/users')
      .set('Authorization', `Bearer ${token(JSON.stringify(['dashboard']))}`);

    expect(res.status).toBe(403);
  });

  it('仅 finance.gl 可访问总账，不可访问固定资产与旧财务模块', async () => {
    const headers = { Authorization: `Bearer ${token(JSON.stringify(['finance.gl']))}` };
    const gl = await request(app).get('/api/finance/gl/periods').set(headers);
    expect(gl.status).toBe(200);
    const assets = await request(app).get('/api/finance/assets/assets').set(headers);
    expect(assets.status).toBe(403);
    const legacy = await request(app).get('/api/finance/stats').set(headers);
    expect(legacy.status).toBe(403);
  });

  it('父级 finance 权限覆盖 finance.gl 子模块', async () => {
    const res = await request(app)
      .get('/api/finance/gl/periods')
      .set('Authorization', `Bearer ${token(JSON.stringify(['finance']))}`);
    expect(res.status).toBe(200);
  });

  it('仅 hr.onboarding 可访问入职，不可访问合同、旧 HR 与自助审批', async () => {
    const headers = { Authorization: `Bearer ${token(JSON.stringify(['hr.onboarding']))}` };
    const onboarding = await request(app).get('/api/core-hr/onboarding').set(headers);
    expect(onboarding.status).toBe(200);
    const contracts = await request(app).get('/api/core-hr/contracts').set(headers);
    expect(contracts.status).toBe(403);
    const legacy = await request(app).get('/api/hr/stats').set(headers);
    expect(legacy.status).toBe(403);
    const approve = await request(app).post('/api/core-hr/self-service/requests/not-exist/approve').set(headers).send({});
    expect(approve.status).toBe(403);
  });

  it('org_dev 可写组织发展，普通员工不可写', async () => {
    const allowed = await request(app)
      .post('/api/org-dev/units')
      .set('Authorization', `Bearer ${token(JSON.stringify(['org_dev']))}`)
      .send({});
    expect(allowed.status).toBe(400);
    const denied = await request(app)
      .post('/api/org-dev/units')
      .set('Authorization', `Bearer ${token(JSON.stringify(['dashboard']))}`)
      .send({});
    expect(denied.status).toBe(403);
  });
});
