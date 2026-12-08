const request = require('supertest');
const app = require('../app');
const { getDb } = require('../database/db');

describe('系统管理模块', () => {
  let adminToken;
  let employeeToken;
  let tag;

  beforeAll(async () => {
    tag = 'SYS-' + Date.now();
    const admin = await request(app).post('/api/auth/login').send({ username: 'admin', password: 'Admin@123' });
    adminToken = admin.body.token;
    const employee = await request(app).post('/api/auth/login').send({ username: 'lihua', password: 'Admin@123' });
    employeeToken = employee.body.token;
  });

  afterAll(() => {
    const db = getDb();
    db.prepare('DELETE FROM announcements WHERE title LIKE ?').run(tag + '%');
    db.prepare('DELETE FROM system_configs WHERE config_key LIKE ?').run(tag + '%');
  });

  test('匿名可读已发布公告，但不能读草稿；管理员可读全部', async () => {
    const db = getDb();
    db.prepare("INSERT OR REPLACE INTO announcements (id,title,status,content) VALUES (?,?,?,?)")
      .run(tag + '-published', tag + '-published', 'published', 'published');
    db.prepare("INSERT OR REPLACE INTO announcements (id,title,status,content) VALUES (?,?,?,?)")
      .run(tag + '-draft', tag + '-draft', 'draft', 'draft');

    const anonList = await request(app).get('/api/system/announcements');
    expect(anonList.status).toBe(200);
    expect(anonList.body.data.map(x => x.title)).toContain(tag + '-published');
    expect(anonList.body.data.map(x => x.title)).not.toContain(tag + '-draft');

    const anonDraft = await request(app).get(`/api/system/announcements/${tag}-draft`);
    expect(anonDraft.status).toBe(404);

    const adminList = await request(app).get('/api/v1/system/announcements')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminList.status).toBe(200);
    expect(adminList.body.data.map(x => x.title)).toContain(tag + '-draft');
  });

  test('公开配置匿名可读，私有配置匿名和普通用户不可读', async () => {
    const db = getDb();
    db.prepare("INSERT OR REPLACE INTO system_configs (id,config_key,config_value,is_public) VALUES (?,?,?,?)")
      .run(tag + '-public', tag + '-public', '公开值', 1);
    db.prepare("INSERT OR REPLACE INTO system_configs (id,config_key,config_value,is_public) VALUES (?,?,?,?)")
      .run(tag + '-private', tag + '-private', '私密值', 0);

    const publicRes = await request(app).get(`/api/system/configs/${tag}-public`);
    expect(publicRes.status).toBe(200);
    expect(publicRes.body.config_value).toBe('公开值');

    const privateAnon = await request(app).get(`/api/system/configs/${tag}-private`);
    expect(privateAnon.status).toBe(403);

    const privateEmployee = await request(app).get(`/api/v1/system/configs/${tag}-private`)
      .set('Authorization', `Bearer ${employeeToken}`);
    expect(privateEmployee.status).toBe(403);

    const privateAdmin = await request(app).get(`/api/system/configs/${tag}-private`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(privateAdmin.status).toBe(200);
    expect(privateAdmin.body.config_value).toBe('私密值');
  });

  test('公告、配置和日志的写操作仅超级管理员可用', async () => {
    const employeeHeaders = { Authorization: `Bearer ${employeeToken}` };

    const employeeCreate = await request(app).post('/api/system/announcements')
      .set(employeeHeaders).send({ title: tag + '-blocked', content: 'blocked' });
    expect(employeeCreate.status).toBe(403);

    const employeeConfig = await request(app).post('/api/system/configs')
      .set(employeeHeaders).send({ config_key: tag + '-blocked', config_value: 'blocked' });
    expect(employeeConfig.status).toBe(403);

    for (const path of ['/api/system/logs/summary', '/api/system/logs/api', '/api/system/logs/login', '/api/system/logs/audit']) {
      const employeeLog = await request(app).get(path).set(employeeHeaders);
      expect(employeeLog.status).toBe(403);
    }

    const adminCreate = await request(app).post('/api/v1/system/announcements')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ title: tag + '-created', content: 'created', status: 'draft' });
    expect(adminCreate.status).toBe(200);

    const db = getDb();
    const created = db.prepare('SELECT id FROM announcements WHERE title = ?').get(tag + '-created');
    expect(created).toBeTruthy();

    const adminUpdate = await request(app).put(`/api/system/announcements/${created.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ title: tag + '-updated', content: 'updated', status: 'published' });
    expect(adminUpdate.status).toBe(200);

    const adminDelete = await request(app).delete(`/api/system/announcements/${created.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminDelete.status).toBe(200);

    const adminConfigCreate = await request(app).post('/api/system/configs')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ config_key: tag + '-new', config_value: 'new', is_public: 1 });
    expect(adminConfigCreate.status).toBe(200);

    const adminConfigDelete = await request(app).delete(`/api/system/configs/${tag}-new`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminConfigDelete.status).toBe(200);

    for (const path of ['/api/system/logs/summary', '/api/system/logs/api', '/api/system/logs/login', '/api/system/logs/audit']) {
      const adminLog = await request(app).get(path).set('Authorization', `Bearer ${adminToken}`);
      expect(adminLog.status).toBe(200);
    }
  });

  test('无效标题、配置键和不存在的配置返回业务错误', async () => {
    const h = { Authorization: `Bearer ${adminToken}` };

    const badAnnouncement = await request(app).post('/api/system/announcements').set(h).send({ content: 'no title' });
    expect(badAnnouncement.status).toBe(400);

    const badConfig = await request(app).post('/api/system/configs').set(h).send({ config_value: 'no key' });
    expect(badConfig.status).toBe(400);

    const missingConfig = await request(app).get(`/api/system/configs/${tag}-missing`).set(h);
    expect(missingConfig.status).toBe(404);
  });
});
