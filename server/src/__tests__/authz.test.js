/**
 * 授权体系测试
 *
 * 覆盖：
 *  - 多角色并集（权限/菜单/字段），数据范围取最宽
 *  - 数据范围：all / dept_and_child / dept / self 的行级过滤
 *  - 字段权限：敏感字段默认保护，显式授权后可见
 *  - 角色管理 API：CRUD、用户多角色分配、超管保护
 */
const request = require('supertest');
const jwt = require('jsonwebtoken');
const { v4: uuidv4 } = require('uuid');
const app = require('../app');
const { getDb } = require('../database/db');

const secret = process.env.JWT_SECRET;
const token = (permissions) => jwt.sign({ id: 'authz-test-user', username: 'tester', permissions }, secret);

describe('授权体系', () => {
  const db = () => getDb();
  let adminToken;
  let deptHrId;
  let deptHrChildId;
  let deptSalesId;
  let userHrId;
  let userSalesId;
  let empHrId;
  let empSalesId;
  let empChildId;

  beforeAll(async () => {
    const login = await request(app).post('/api/auth/login').send({ username: 'admin', password: 'Admin@123' });
    adminToken = login.body.token;

    // 部门树：人力资源部 -> 招聘组（下级）；销售部（平级）
    deptHrId = db().prepare("SELECT id FROM departments WHERE name = '人力资源部'").get()?.id || uuidv4();
    if (!db().prepare('SELECT id FROM departments WHERE id = ?').get(deptHrId)) {
      db().prepare('INSERT INTO departments (id, name) VALUES (?, ?)').run(deptHrId, '人力资源部');
    }
    deptHrChildId = uuidv4();
    db().prepare('INSERT INTO departments (id, name, parent_id) VALUES (?, ?, ?)').run(deptHrChildId, '招聘组', deptHrId);
    deptSalesId = db().prepare("SELECT id FROM departments WHERE name = '销售部'").get()?.id || uuidv4();
    if (!db().prepare('SELECT id FROM departments WHERE id = ?').get(deptSalesId)) {
      db().prepare('INSERT INTO departments (id, name) VALUES (?, ?)').run(deptSalesId, '销售部');
    }

    // 两个测试用户：HR 部门、销售部门
    const hash = require('bcryptjs').hashSync('Test@123', 10);
    userHrId = uuidv4();
    userSalesId = uuidv4();
    db().prepare(`INSERT INTO users (id, username, email, password_hash, full_name, department_id, status)
      VALUES (?, ?, ?, ?, ?, ?, 'active')`).run(userHrId, 'authz_hr', 'authz_hr@erp.com', hash, '授权HR', deptHrId);
    db().prepare(`INSERT INTO users (id, username, email, password_hash, full_name, department_id, status)
      VALUES (?, ?, ?, ?, ?, ?, 'active')`).run(userSalesId, 'authz_sales', 'authz_sales@erp.com', hash, '授权销售', deptSalesId);

    // 三名员工：HR 部门、招聘组（HR 下级）、销售部门
    empHrId = uuidv4(); empChildId = uuidv4(); empSalesId = uuidv4();
    const insEmp = db().prepare(`INSERT INTO employees (id, employee_no, full_name, department_id, salary, id_card, status)
      VALUES (?, ?, ?, ?, ?, ?, 'active')`);
    insEmp.run(empHrId, 'AUTHZ01', '授权员工A', deptHrId, 20000, '110101199001011234');
    insEmp.run(empChildId, 'AUTHZ02', '授权员工B', deptHrChildId, 15000, '110101199001011235');
    insEmp.run(empSalesId, 'AUTHZ03', '授权员工C', deptSalesId, 18000, '110101199001011236');
  });

  afterAll(() => {
    // 防御式清理：按外键依赖顺序删除，单步失败不影响套件结果
    const d = db();
    const steps = [
      () => d.prepare('DELETE FROM employees WHERE employee_no LIKE ?').run('AUTHZ%'),
      () => d.prepare('DELETE FROM api_logs WHERE user_id IN (?, ?)').run(userHrId, userSalesId),
      () => d.prepare('DELETE FROM login_logs WHERE user_id IN (?, ?)').run(userHrId, userSalesId),
      () => d.prepare('DELETE FROM audit_logs WHERE user_id IN (?, ?)').run(userHrId, userSalesId),
      () => d.prepare('DELETE FROM customers WHERE name LIKE ?').run('授权测试客户%'),
      () => d.prepare('DELETE FROM user_roles WHERE user_id IN (?, ?)').run(userHrId, userSalesId),
      () => d.prepare("DELETE FROM users WHERE username IN ('authz_hr', 'authz_sales')"),
      () => d.prepare('DELETE FROM user_roles WHERE role_id IN (SELECT id FROM roles WHERE name LIKE ?)').run('授权测试%'),
      () => d.prepare('DELETE FROM roles WHERE name LIKE ?').run('授权测试%'),
      () => d.prepare('DELETE FROM departments WHERE id = ?').run(deptHrChildId),
    ];
    for (const step of steps) { try { step() } catch (e) { /* 清理失败不阻断 */ } }
  });

  /** 创建角色并绑定到用户 */
  async function makeRole(name, cfg, userIds) {
    const res = await request(app).post('/api/users/roles')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name, ...cfg });
    expect(res.status).toBe(200);
    const roleId = res.body.id;
    for (const uid of userIds) {
      const bind = await request(app).put(`/api/users/${uid}/roles`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ role_ids: [roleId] });
      expect(bind.status).toBe(200);
    }
    return roleId;
  }

  // 登录有速率限制（10 次/15 分钟），同一用户复用令牌。
  // 授权聚合在每次请求时实时从数据库加载，复用令牌不影响授权断言。
  const tokenCache = {};
  async function loginAs(username) {
    if (tokenCache[username]) return tokenCache[username];
    const res = await request(app).post('/api/auth/login').send({ username, password: 'Test@123' });
    expect(res.status).toBe(200);
    tokenCache[username] = res.body;
    return res.body;
  }

  describe('多角色聚合', () => {
    it('登录返回聚合后的权限、菜单、数据范围与角色列表', async () => {
      const roleId = await makeRole('授权测试聚合', {
        permissions: ['hr'],
        menus: ['hr', 'dashboard'],
        data_scope: 'dept',
        fields: {},
      }, [userHrId]);
      // 追加第二个角色，验证并集与最宽范围
      const roleId2 = await makeRole('授权测试聚合2', {
        permissions: ['crm'],
        menus: ['crm'],
        data_scope: 'dept_and_child',
        fields: {},
      }, []);
      await request(app).put(`/api/users/${userHrId}/roles`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ role_ids: [roleId, roleId2] });

      const body = await loginAs('authz_hr');
      const perms = JSON.parse(body.user.permissions);
      const menus = JSON.parse(body.user.menus);
      expect(perms).toEqual(expect.arrayContaining(['hr', 'crm']));
      expect(menus).toEqual(expect.arrayContaining(['hr', 'crm', 'dashboard']));
      expect(body.user.data_scope).toBe('dept_and_child'); // 取最宽
      expect(body.user.role_ids).toHaveLength(2);
    });

    it('聚合权限生效：拥有任一角色权限即可访问对应模块', async () => {
      const body = await loginAs('authz_hr');
      const res = await request(app).get('/api/crm/stats').set('Authorization', `Bearer ${body.token}`);
      expect(res.status).toBe(200);
    });

    it('无权限模块仍被拒绝', async () => {
      const body = await loginAs('authz_hr');
      const res = await request(app).get('/api/finance/stats').set('Authorization', `Bearer ${body.token}`);
      expect(res.status).toBe(403);
    });
  });

  describe('数据范围（行级过滤）', () => {
    it('dept 范围只见本部门员工', async () => {
      const roleId = await makeRole('授权测试范围dept', {
        permissions: ['hr'], menus: ['hr'], data_scope: 'dept', fields: {},
      }, [userSalesId]);
      const body = await loginAs('authz_sales');
      const res = await request(app).get('/api/hr/employees').set('Authorization', `Bearer ${body.token}`);
      expect(res.status).toBe(200);
      const nos = res.body.data.map(e => e.employee_no);
      expect(nos).toContain('AUTHZ03');       // 本部门
      expect(nos).not.toContain('AUTHZ01');   // 其他部门不可见
      expect(nos).not.toContain('AUTHZ02');
    });

    it('dept_and_child 范围可见本部门及下级部门', async () => {
      const roleId = await makeRole('授权测试范围deptchild', {
        permissions: ['hr'], menus: ['hr'], data_scope: 'dept_and_child', fields: {},
      }, [userHrId]);
      await request(app).put(`/api/users/${userHrId}/roles`)
        .set('Authorization', `Bearer ${adminToken}`).send({ role_ids: [roleId] });
      const body = await loginAs('authz_hr');
      const res = await request(app).get('/api/hr/employees').set('Authorization', `Bearer ${body.token}`);
      const nos = res.body.data.map(e => e.employee_no);
      expect(nos).toContain('AUTHZ01'); // 本部门
      expect(nos).toContain('AUTHZ02'); // 下级部门
      expect(nos).not.toContain('AUTHZ03'); // 平级部门不可见
    });

    it('self 范围仅见本人负责的客户', async () => {
      // 两个客户：一个归 authz_sales，一个归 admin
      const custOwn = uuidv4();
      const custOther = uuidv4();
      const adminId = db().prepare("SELECT id FROM users WHERE username = 'admin'").get().id;
      db().prepare(`INSERT INTO customers (id, name, owner_id, status) VALUES (?, ?, ?, 'active')`).run(custOwn, '授权测试客户A', userSalesId);
      db().prepare(`INSERT INTO customers (id, name, owner_id, status) VALUES (?, ?, ?, 'active')`).run(custOther, '授权测试客户B', adminId);

      const roleId = await makeRole('授权测试范围self', {
        permissions: ['crm'], menus: ['crm'], data_scope: 'self', fields: {},
      }, [userSalesId]);
      await request(app).put(`/api/users/${userSalesId}/roles`)
        .set('Authorization', `Bearer ${adminToken}`).send({ role_ids: [roleId] });
      const body = await loginAs('authz_sales');
      const res = await request(app).get('/api/crm/customers').set('Authorization', `Bearer ${body.token}`);
      const names = res.body.data.map(c => c.name);
      expect(names).toContain('授权测试客户A');
      expect(names).not.toContain('授权测试客户B');
      db().prepare('DELETE FROM customers WHERE id IN (?, ?)').run(custOwn, custOther);
    });

    it('all 范围（超管）可见全部', async () => {
      const res = await request(app).get('/api/hr/employees').set('Authorization', `Bearer ${adminToken}`);
      const nos = res.body.data.map(e => e.employee_no);
      expect(nos).toEqual(expect.arrayContaining(['AUTHZ01', 'AUTHZ02', 'AUTHZ03']));
    });
  });

  describe('字段权限（默认保护）', () => {
    it('未授权薪资字段时列表脱敏', async () => {
      const roleId = await makeRole('授权测试字段无', {
        permissions: ['hr'], menus: ['hr'], data_scope: 'dept_and_child', fields: {},
      }, [userHrId]);
      await request(app).put(`/api/users/${userHrId}/roles`)
        .set('Authorization', `Bearer ${adminToken}`).send({ role_ids: [roleId] });
      const body = await loginAs('authz_hr');
      const res = await request(app).get('/api/hr/employees').set('Authorization', `Bearer ${body.token}`);
      const row = res.body.data.find(e => e.employee_no === 'AUTHZ01');
      expect(row.salary).toBe('***');
      expect(row.id_card).toBe('***');
    });

    it('显式授权薪资字段后可见明文', async () => {
      const roleId = await makeRole('授权测试字段有', {
        permissions: ['hr'], menus: ['hr'], data_scope: 'dept_and_child',
        fields: { employees: ['salary'] },
      }, [userHrId]);
      await request(app).put(`/api/users/${userHrId}/roles`)
        .set('Authorization', `Bearer ${adminToken}`).send({ role_ids: [roleId] });
      const body = await loginAs('authz_hr');
      const res = await request(app).get('/api/hr/employees').set('Authorization', `Bearer ${body.token}`);
      const row = res.body.data.find(e => e.employee_no === 'AUTHZ01');
      expect(row.salary).toBe(20000);
      expect(row.id_card).toBe('***'); // 未授权的仍脱敏
    });

    it('HR 统计在无薪资权限时隐藏平均薪资', async () => {
      const roleId = await makeRole('授权测试字段无2', {
        permissions: ['hr'], menus: ['hr'], data_scope: 'dept_and_child', fields: {},
      }, [userHrId]);
      await request(app).put(`/api/users/${userHrId}/roles`)
        .set('Authorization', `Bearer ${adminToken}`).send({ role_ids: [roleId] });
      const body = await loginAs('authz_hr');
      const res = await request(app).get('/api/hr/stats').set('Authorization', `Bearer ${body.token}`);
      expect(res.body.salaryMasked).toBe(true);
      expect(res.body.avgSalary).toBeNull();
    });
  });

  describe('角色管理 API', () => {
    it('字段注册表接口返回敏感字段与数据范围枚举', async () => {
      const res = await request(app).get('/api/users/authz/fields').set('Authorization', `Bearer ${adminToken}`);
      expect(res.status).toBe(200);
      expect(res.body.dataScopes).toEqual(['all', 'dept_and_child', 'dept', 'self']);
      const emp = res.body.entities.find(e => e.entity === 'employees');
      expect(emp.fields).toContain('salary');
    });

    it('创建角色校验数据范围取值', async () => {
      const res = await request(app).post('/api/users/roles')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: '授权测试非法范围', data_scope: 'everything' });
      expect(res.status).toBe(400);
    });

    it('角色重名被拒绝', async () => {
      const res = await request(app).post('/api/users/roles')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: '授权测试非法范围', permissions: [] });
      expect(res.status).toBe(200);
      const dup = await request(app).post('/api/users/roles')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: '授权测试非法范围', permissions: [] });
      expect(dup.status).toBe(400);
    });

    it('不允许移除最后一个超管角色的 * 权限', async () => {
      const superRole = db().prepare("SELECT id FROM roles WHERE permissions = ?").get(JSON.stringify(['*']));
      const res = await request(app).put(`/api/users/roles/${superRole.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ permissions: ['dashboard'] });
      expect(res.status).toBe(400);
    });

    it('超管角色不可删除', async () => {
      const superRole = db().prepare("SELECT id FROM roles WHERE permissions = ?").get(JSON.stringify(['*']));
      const res = await request(app).delete(`/api/users/roles/${superRole.id}`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status).toBe(400);
    });

    it('有用户使用的角色不可删除', async () => {
      const roleId = await makeRole('授权测试在用', {
        permissions: ['dashboard'], menus: ['dashboard'], data_scope: 'self', fields: {},
      }, [userSalesId]);
      const res = await request(app).delete(`/api/users/roles/${roleId}`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status).toBe(400);
      expect(res.body.error).toMatch(/用户在使用/);
    });

    it('无 users 权限不能管理角色', async () => {
      const body = await loginAs('authz_hr');
      const res = await request(app).post('/api/users/roles')
        .set('Authorization', `Bearer ${body.token}`)
        .send({ name: '授权测试越权', permissions: ['*'] });
      expect(res.status).toBe(403);
    });
  });
});
