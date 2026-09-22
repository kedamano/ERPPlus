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
});
