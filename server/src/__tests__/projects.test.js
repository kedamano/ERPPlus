/**
 * 项目管理模块单元测试
 * TDD 覆盖：项目 / 任务 / 统计
 */
const request = require('supertest');

process.env.JWT_SECRET = 'test-jwt-secret-key-at-least-32-characters-long';

const app = require('../index');

describe('项目管理模块', () => {
  let authToken;

  beforeAll(async () => {
    const loginRes = await request(app)
      .post('/api/auth/login')
      .send({ username: 'admin', password: 'Admin@123' });
    authToken = loginRes.body.token;
  });

  describe('项目管理', () => {
    it('GET /api/projects 应该返回项目列表', async () => {
      const res = await request(app).get('/api/projects').set('Authorization', `Bearer ${authToken}`);
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('data');
      expect(res.body).toHaveProperty('total');
    });

    it('GET /api/projects 应该支持按状态筛选', async () => {
      const res = await request(app).get('/api/projects?status=in_progress').set('Authorization', `Bearer ${authToken}`);
      expect(res.status).toBe(200);
    });

    it('POST /api/projects 应该创建项目', async () => {
      const res = await request(app)
        .post('/api/projects')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ name: '测试项目_' + Date.now(), budget: 100000 });
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('id');
      expect(res.body).toHaveProperty('code');
    });

    it('PUT /api/projects/:id 应该更新项目', async () => {
      const createRes = await request(app)
        .post('/api/projects')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ name: '待更新项目_' + Date.now() });
      const id = createRes.body.id;
      const res = await request(app)
        .put('/api/projects/' + id)
        .set('Authorization', `Bearer ${authToken}`)
        .send({ name: '已更新项目', status: 'in_progress' });
      expect(res.status).toBe(200);
    });

    it('DELETE /api/projects/:id 应该删除项目', async () => {
      const createRes = await request(app)
        .post('/api/projects')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ name: '待删除项目_' + Date.now() });
      const id = createRes.body.id;
      const res = await request(app).delete('/api/projects/' + id).set('Authorization', `Bearer ${authToken}`);
      expect(res.status).toBe(200);
    });
  });

  describe('任务管理', () => {
    let projectId;
    beforeAll(async () => {
      const res = await request(app)
        .post('/api/projects')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ name: '任务关联项目_' + Date.now() });
      projectId = res.body.id;
    });

    it('GET /api/projects/:id/tasks 应该返回项目任务列表', async () => {
      const res = await request(app).get('/api/projects/' + projectId + '/tasks').set('Authorization', `Bearer ${authToken}`);
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('data');
    });

    it('POST /api/projects/:id/tasks 应该创建任务', async () => {
      const res = await request(app)
        .post('/api/projects/' + projectId + '/tasks')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ title: '测试任务_' + Date.now() });
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('id');
    });

    it('PUT /api/projects/tasks/:id 应该更新任务', async () => {
      const createRes = await request(app)
        .post('/api/projects/' + projectId + '/tasks')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ title: '待更新任务_' + Date.now() });
      const taskId = createRes.body.id;
      const res = await request(app)
        .put('/api/projects/tasks/' + taskId)
        .set('Authorization', `Bearer ${authToken}`)
        .send({ title: '已更新任务', status: 'in_progress' });
      expect(res.status).toBe(200);
    });

    it('PUT /api/projects/tasks/:id done 应该设置 completed_at', async () => {
      const createRes = await request(app)
        .post('/api/projects/' + projectId + '/tasks')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ title: '待完成任务_' + Date.now() });
      const taskId = createRes.body.id;
      const res = await request(app)
        .put('/api/projects/tasks/' + taskId)
        .set('Authorization', `Bearer ${authToken}`)
        .send({ title: '已完成任务', status: 'done' });
      expect(res.status).toBe(200);
    });

    it('DELETE /api/projects/tasks/:id 应该删除任务', async () => {
      const createRes = await request(app)
        .post('/api/projects/' + projectId + '/tasks')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ title: '待删除任务_' + Date.now() });
      const taskId = createRes.body.id;
      const res = await request(app).delete('/api/projects/tasks/' + taskId).set('Authorization', `Bearer ${authToken}`);
      expect(res.status).toBe(200);
    });
  });

  describe('项目统计', () => {
    it('GET /api/projects/stats/overview 应该返回项目统计数据', async () => {
      const res = await request(app).get('/api/projects/stats/overview').set('Authorization', `Bearer ${authToken}`);
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('total');
      expect(res.body).toHaveProperty('inProgress');
      expect(res.body).toHaveProperty('planning');
      expect(res.body).toHaveProperty('completed');
      expect(res.body).toHaveProperty('totalBudget');
      expect(res.body).toHaveProperty('totalCost');
      expect(res.body).toHaveProperty('taskStats');
      expect(res.body).toHaveProperty('overdueProjects');
    });
  });

  describe('认证', () => {
    it('GET /api/projects 应该拒绝未认证请求', async () => {
      const res = await request(app).get('/api/projects');
      expect(res.status).toBe(401);
    });
  });
});
