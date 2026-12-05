/**
 * BI 分析模块单元测试
 * TDD 覆盖：概览 / 多维 / 趋势 / 预测 / 报表 / 导出
 */
const request = require('supertest');

process.env.JWT_SECRET = 'test-jwt-secret-key-at-least-32-characters-long';

const app = require('../app');

describe('BI 分析模块', () => {
  let authToken;

  beforeAll(async () => {
    const loginRes = await request(app)
      .post('/api/auth/login')
      .send({ username: 'admin', password: 'Admin@123' });
    authToken = loginRes.body.token;

    // 自足数据：BI 报表/导出依赖发票存在，种子数据不含发票，
    // 不能依赖其他测试套件遗留的数据。
    const { getDb } = require('../database/db');
    const db = getDb();
    const customer = db.prepare('SELECT id FROM customers LIMIT 1').get();
    const supplier = db.prepare('SELECT id FROM suppliers LIMIT 1').get();
    if (customer && supplier) {
      db.prepare(`INSERT INTO invoices (id, invoice_no, type, customer_id, amount, tax, total, due_date, status, created_by)
        VALUES (?, ?, 'sales', ?, 1000, 130, 1130, '2026-12-31', 'unpaid', ?)`)
        .run('bi-test-inv-1', 'BI-AR-0001', customer.id, loginRes.body.user.id);
      db.prepare(`INSERT INTO invoices (id, invoice_no, type, supplier_id, amount, tax, total, due_date, status, created_by)
        VALUES (?, ?, 'purchase', ?, 500, 0, 500, '2026-12-31', 'unpaid', ?)`)
        .run('bi-test-inv-2', 'BI-AP-0001', supplier.id, loginRes.body.user.id);
    }
  });

  describe('综合概览', () => {
    it('GET /api/bi/overview 应该返回各模块 KPI', async () => {
      const res = await request(app).get('/api/bi/overview').set('Authorization', `Bearer ${authToken}`);
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('hr');
      expect(res.body).toHaveProperty('crm');
      expect(res.body).toHaveProperty('inventory');
      expect(res.body).toHaveProperty('finance');
      expect(res.body).toHaveProperty('projects');
    });

    it('GET /api/bi/overview hr 应该包含人力指标', async () => {
      const res = await request(app).get('/api/bi/overview').set('Authorization', `Bearer ${authToken}`);
      expect(res.body.hr).toHaveProperty('totalEmployees');
      expect(res.body.hr).toHaveProperty('newEmployeesMonth');
      expect(res.body.hr).toHaveProperty('avgSalary');
      expect(res.body.hr).toHaveProperty('openJobs');
      expect(res.body.hr).toHaveProperty('totalCandidates');
    });

    it('GET /api/bi/overview 应该拒绝未认证请求', async () => {
      const res = await request(app).get('/api/bi/overview');
      expect(res.status).toBe(401);
    });
  });

  describe('多维分析', () => {
    it('GET /api/bi/multi-dimension 应该返回多维分析数据', async () => {
      const res = await request(app).get('/api/bi/multi-dimension').set('Authorization', `Bearer ${authToken}`);
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('byIndustry');
      expect(res.body).toHaveProperty('byRegion');
      expect(res.body).toHaveProperty('byProductCategory');
      expect(res.body).toHaveProperty('bySupplierRating');
      expect(res.body).toHaveProperty('byDepartment');
      expect(res.body).toHaveProperty('byProjectStatus');
      expect(res.body).toHaveProperty('byTaskPriority');
      expect(res.body).toHaveProperty('byOrderStatus');
      expect(res.body).toHaveProperty('byInvoiceStatus');
      expect(res.body).toHaveProperty('salesTrend');
    });
  });

  describe('趋势分析', () => {
    it('GET /api/bi/trend 应该返回趋势数据', async () => {
      const res = await request(app).get('/api/bi/trend').set('Authorization', `Bearer ${authToken}`);
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('financeTrend');
      expect(res.body).toHaveProperty('arApTrend');
      expect(res.body).toHaveProperty('customerTrend');
      expect(res.body).toHaveProperty('leadTrend');
      expect(res.body).toHaveProperty('inventoryTrend');
      expect(res.body).toHaveProperty('taskTrend');
      expect(res.body).toHaveProperty('ticketTrend');
    });

    it('GET /api/bi/trend?period=12m 应该支持 12 个月', async () => {
      const res = await request(app).get('/api/bi/trend?period=12m').set('Authorization', `Bearer ${authToken}`);
      expect(res.status).toBe(200);
    });

    it('GET /api/bi/trend?period=3m 应该支持 3 个月', async () => {
      const res = await request(app).get('/api/bi/trend?period=3m').set('Authorization', `Bearer ${authToken}`);
      expect(res.status).toBe(200);
    });
  });

  describe('预测分析', () => {
    it('GET /api/bi/forecast 应该返回预测数据', async () => {
      const res = await request(app).get('/api/bi/forecast').set('Authorization', `Bearer ${authToken}`);
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('consumption');
      expect(res.body).toHaveProperty('winRate');
      expect(res.body).toHaveProperty('pipelineValue');
      expect(res.body).toHaveProperty('overdueInvoices');
      expect(res.body).toHaveProperty('incomeHistory');
      expect(res.body).toHaveProperty('expenseHistory');
    });
  });

  describe('自定义报表', () => {
    it('GET /api/bi/report/sales 应该返回销售报表', async () => {
      const res = await request(app).get('/api/bi/report/sales').set('Authorization', `Bearer ${authToken}`);
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('main');
      expect(res.body).toHaveProperty('summary');
    });

    it('GET /api/bi/report/finance 应该返回财务报表', async () => {
      const res = await request(app).get('/api/bi/report/finance').set('Authorization', `Bearer ${authToken}`);
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('main');
      expect(res.body).toHaveProperty('summary');
    });

    it('GET /api/bi/report/inventory 应该返回库存报表', async () => {
      const res = await request(app).get('/api/bi/report/inventory').set('Authorization', `Bearer ${authToken}`);
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('main');
      expect(res.body).toHaveProperty('summary');
    });

    it('GET /api/bi/report/hr 应该返回 HR 报表', async () => {
      const res = await request(app).get('/api/bi/report/hr').set('Authorization', `Bearer ${authToken}`);
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('employees');
      expect(res.body).toHaveProperty('summary');
    });

    it('GET /api/bi/report/projects 应该返回项目报表', async () => {
      const res = await request(app).get('/api/bi/report/projects').set('Authorization', `Bearer ${authToken}`);
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('projects');
      expect(res.body).toHaveProperty('summary');
    });

    it('GET /api/bi/report/unknown 应该返回 400', async () => {
      const res = await request(app).get('/api/bi/report/unknown').set('Authorization', `Bearer ${authToken}`);
      expect(res.status).toBe(400);
    });
  });

  describe('报表导出', () => {
    it('GET /api/bi/export/sales 应该返回 CSV', async () => {
      const res = await request(app).get('/api/bi/export/sales').set('Authorization', `Bearer ${authToken}`);
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toContain('text/csv');
    });

    it('GET /api/bi/export/finance 应该返回 CSV', async () => {
      const res = await request(app).get('/api/bi/export/finance').set('Authorization', `Bearer ${authToken}`);
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toContain('text/csv');
    });

    it('GET /api/bi/export/inventory 应该返回 CSV', async () => {
      const res = await request(app).get('/api/bi/export/inventory').set('Authorization', `Bearer ${authToken}`);
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toContain('text/csv');
    });

    it('GET /api/bi/export/employees 应该返回 CSV', async () => {
      const res = await request(app).get('/api/bi/export/employees').set('Authorization', `Bearer ${authToken}`);
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toContain('text/csv');
    });

    it('GET /api/bi/export/projects 应该返回 CSV', async () => {
      const res = await request(app).get('/api/bi/export/projects').set('Authorization', `Bearer ${authToken}`);
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toContain('text/csv');
    });

    it('GET /api/bi/export/unknown 应该返回 400', async () => {
      const res = await request(app).get('/api/bi/export/unknown').set('Authorization', `Bearer ${authToken}`);
      expect(res.status).toBe(400);
    });
  });
});
