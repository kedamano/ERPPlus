/**
 * 人力资源模块单元测试
 * TDD 覆盖：员工 / 招聘职位 / 应聘者 / 绩效考核 / 培训 / 统计
 */
const request = require('supertest');

process.env.JWT_SECRET = 'test-jwt-secret-key-at-least-32-characters-long';

const app = require('../index');
const { getDb } = require('../database/db');

describe('人力资源模块', () => {
  let db;
  let authToken;

  beforeAll(async () => {
    db = getDb();
    const loginRes = await request(app)
      .post('/api/auth/login')
      .send({ username: 'admin', password: 'Admin@123' });
    authToken = loginRes.body.token;
  });

  describe('员工管理', () => {
    it('GET /api/hr/employees 应该返回员工列表（分页）', async () => {
      const res = await request(app).get('/api/hr/employees').set('Authorization', `Bearer ${authToken}`);
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('data');
      expect(res.body).toHaveProperty('total');
      expect(Array.isArray(res.body.data)).toBe(true);
    });

    it('GET /api/hr/employees 应该拒绝未认证请求', async () => {
      const res = await request(app).get('/api/hr/employees');
      expect(res.status).toBe(401);
    });

    it('GET /api/hr/employees 应该支持搜索', async () => {
      const res = await request(app).get('/api/hr/employees?search=').set('Authorization', `Bearer ${authToken}`);
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('data');
    });

    it('POST /api/hr/employees 应该创建员工', async () => {
      const res = await request(app)
        .post('/api/hr/employees')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ full_name: '测试员工_' + Date.now(), gender: '男', phone: '13800000000' });
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('id');
      expect(res.body).toHaveProperty('employee_no');
    });

    it('POST /api/hr/employees 创建后应该能被查询到', async () => {
      const createRes = await request(app)
        .post('/api/hr/employees')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ full_name: 'TDD员工_' + Date.now() });
      expect(createRes.status).toBe(200);
      const id = createRes.body.id;
      const allRes = await request(app).get('/api/hr/employees?limit=100').set('Authorization', `Bearer ${authToken}`);
      const found = allRes.body.data.find(e => e.id === id);
      expect(found).toBeDefined();
    });

    it('PUT /api/hr/employees/:id 应该更新员工', async () => {
      const createRes = await request(app)
        .post('/api/hr/employees')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ full_name: '待更新员工_' + Date.now() });
      const id = createRes.body.id;
      const res = await request(app)
        .put('/api/hr/employees/' + id)
        .set('Authorization', `Bearer ${authToken}`)
        .send({ full_name: '已更新员工' });
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('message');
    });
  });

  describe('招聘职位', () => {
    it('GET /api/hr/jobs 应该返回职位列表', async () => {
      const res = await request(app).get('/api/hr/jobs').set('Authorization', `Bearer ${authToken}`);
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('data');
      expect(res.body).toHaveProperty('total');
    });

    it('POST /api/hr/jobs 应该创建职位', async () => {
      const res = await request(app)
        .post('/api/hr/jobs')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ title: '测试职位_' + Date.now(), headcount: 2, salary_min: 8000, salary_max: 15000 });
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('id');
    });

    it('POST /api/hr/jobs 创建后应该在列表中出现', async () => {
      const title = 'TDD职位_' + Date.now();
      const createRes = await request(app)
        .post('/api/hr/jobs')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ title });
      expect(createRes.status).toBe(200);
      const listRes = await request(app).get('/api/hr/jobs?limit=100').set('Authorization', `Bearer ${authToken}`);
      const found = listRes.body.data.find(j => j.id === createRes.body.id);
      expect(found).toBeDefined();
    });

    it('PUT /api/hr/jobs/:id 应该更新职位', async () => {
      const createRes = await request(app)
        .post('/api/hr/jobs')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ title: '待更新职位_' + Date.now() });
      const id = createRes.body.id;
      const res = await request(app)
        .put('/api/hr/jobs/' + id)
        .set('Authorization', `Bearer ${authToken}`)
        .send({ title: '已更新职位' });
      expect(res.status).toBe(200);
    });

    it('DELETE /api/hr/jobs/:id 应该删除职位', async () => {
      const createRes = await request(app)
        .post('/api/hr/jobs')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ title: '待删除职位_' + Date.now() });
      const id = createRes.body.id;
      const res = await request(app).delete('/api/hr/jobs/' + id).set('Authorization', `Bearer ${authToken}`);
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('message');
    });

    it('DELETE /api/hr/jobs/:id 删除不存在的职位返回 200（无 404）', async () => {
      const res = await request(app)
        .delete('/api/hr/jobs/99999999-9999-9999-9999-999999999999')
        .set('Authorization', `Bearer ${authToken}`);
      expect(res.status).toBe(200);
    });
  });

  describe('应聘者', () => {
    it('GET /api/hr/candidates 应该返回应聘者列表', async () => {
      const res = await request(app).get('/api/hr/candidates').set('Authorization', `Bearer ${authToken}`);
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('data');
      expect(res.body).toHaveProperty('total');
    });

    it('GET /api/hr/candidates 应该支持分页', async () => {
      const res = await request(app).get('/api/hr/candidates?page=1&limit=5').set('Authorization', `Bearer ${authToken}`);
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('page', 1);
      expect(res.body).toHaveProperty('limit', 5);
    });
  });

  describe('绩效考核', () => {
    it('GET /api/hr/performance 应该返回绩效考核列表', async () => {
      const res = await request(app).get('/api/hr/performance').set('Authorization', `Bearer ${authToken}`);
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('data');
      expect(res.body).toHaveProperty('total');
    });
  });

  describe('培训管理', () => {
    it('GET /api/hr/trainings 应该返回培训列表', async () => {
      const res = await request(app).get('/api/hr/trainings').set('Authorization', `Bearer ${authToken}`);
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('data');
    });

    it('POST /api/hr/trainings 应该创建培训', async () => {
      const res = await request(app)
        .post('/api/hr/trainings')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ title: '测试培训_' + Date.now(), type: 'internal', trainer: '张老师' });
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('id');
    });
  });

  describe('HR统计', () => {
    it('GET /api/hr/stats 应该返回 HR 统计数据', async () => {
      const res = await request(app).get('/api/hr/stats').set('Authorization', `Bearer ${authToken}`);
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('totalEmployees');
      expect(res.body).toHaveProperty('newHires');
      expect(res.body).toHaveProperty('openJobs');
      expect(res.body).toHaveProperty('totalCandidates');
      expect(res.body).toHaveProperty('deptStats');
      expect(res.body).toHaveProperty('avgSalary');
    });
  });
});
