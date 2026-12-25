/**
 * 多组织与多币种测试
 * 覆盖：组织列表/切换权限、组织数据隔离、组织维护、币种列表/汇率/换算、多币种单据与 base_total、v1 路径
 */
const request = require('supertest');
const XLSX = require('xlsx');

process.env.JWT_SECRET = 'test-jwt-secret-key-at-least-32-characters-long';

const app = require('../app');
const { getDb } = require('../database/db');

async function login(username) {
  const res = await request(app).post('/api/auth/login').send({ username, password: 'Admin@123' });
  return res.body.token;
}

describe('多组织与多币种', () => {
  let adminToken;
  let salesToken;
  let eastCustomerId;
  let eastSupplierId;
  let eastProductId;

  beforeAll(async () => {
    adminToken = await login('admin');
    salesToken = await login('chenjun');
    const db = getDb();
    eastCustomerId = db.prepare("SELECT id FROM customers WHERE org_id = 'org-east' LIMIT 1").get()?.id;
    eastSupplierId = db.prepare("SELECT id FROM suppliers WHERE org_id = 'org-east' LIMIT 1").get()?.id;
    eastProductId = db.prepare("SELECT id FROM products WHERE org_id = 'org-east' LIMIT 1").get()?.id;
  });

  describe('组织列表与切换权限', () => {
    it('未认证请求应被拒绝', async () => {
      const res = await request(app).get('/api/organizations');
      expect(res.status).toBe(401);
    });

    it('超级管理员可访问总部与华东分公司', async () => {
      const res = await request(app).get('/api/organizations').set('Authorization', `Bearer ${adminToken}`);
      expect(res.status).toBe(200);
      const ids = res.body.map(o => o.id);
      expect(ids).toContain('org-hq');
      expect(ids).toContain('org-east');
      expect(res.body.find(o => o.id === 'org-hq').is_default).toBe(true);
    });

    it('普通员工仅能访问已授权组织', async () => {
      const res = await request(app).get('/api/organizations').set('Authorization', `Bearer ${salesToken}`);
      expect(res.status).toBe(200);
      expect(res.body.map(o => o.id)).toEqual(['org-hq']);
    });

    it('非成员切换到未授权组织返回 403', async () => {
      const res = await request(app)
        .get('/api/crm/customers')
        .set('Authorization', `Bearer ${salesToken}`)
        .set('X-Org-Id', 'org-east');
      expect(res.status).toBe(403);
    });

    it('不存在的组织返回 400', async () => {
      const res = await request(app)
        .get('/api/crm/customers')
        .set('Authorization', `Bearer ${adminToken}`)
        .set('X-Org-Id', 'org-not-exists');
      expect(res.status).toBe(400);
    });

    it('管理员可通过 X-Org-Id 切换到华东分公司', async () => {
      const res = await request(app)
        .get('/api/crm/customers')
        .query({ limit: 100 })
        .set('Authorization', `Bearer ${adminToken}`)
        .set('X-Org-Id', 'org-east');
      expect(res.status).toBe(200);
      expect(res.body.data.length).toBeGreaterThan(0);
      expect(res.body.data.every(c => c.org_id === 'org-east')).toBe(true);
      expect(res.body.data.some(c => c.name.includes('南京紫金'))).toBe(true);
    });

    it('默认视图只返回总部数据，不泄露华东分公司数据', async () => {
      const res = await request(app)
        .get('/api/crm/customers')
        .query({ limit: 100 })
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status).toBe(200);
      expect(res.body.data.every(c => c.org_id === 'org-hq')).toBe(true);
      expect(res.body.data.some(c => c.name.includes('南京紫金'))).toBe(false);
    });
  });

  describe('组织数据隔离与写入', () => {
    it('在华东分公司创建客户只归属华东，总部不可见', async () => {
      const created = await request(app)
        .post('/api/crm/customers')
        .set('Authorization', `Bearer ${adminToken}`)
        .set('X-Org-Id', 'org-east')
        .send({ name: '华东测试客户有限公司', type: 'enterprise', contact_person: '测试' });
      expect(created.status).toBe(200);

      const eastList = await request(app)
        .get('/api/crm/customers')
        .query({ search: '华东测试客户', limit: 100 })
        .set('Authorization', `Bearer ${adminToken}`)
        .set('X-Org-Id', 'org-east');
      expect(eastList.body.data.some(c => c.id === created.body.id)).toBe(true);

      const hqList = await request(app)
        .get('/api/crm/customers')
        .query({ search: '华东测试客户', limit: 100 })
        .set('Authorization', `Bearer ${adminToken}`);
      expect(hqList.body.data.some(c => c.id === created.body.id)).toBe(false);
    });

    it('总部无法更新华东分公司的客户', async () => {
      const created = await request(app)
        .post('/api/crm/customers')
        .set('Authorization', `Bearer ${adminToken}`)
        .set('X-Org-Id', 'org-east')
        .send({ name: '跨组织更新测试客户', type: 'enterprise' });
      expect(created.status).toBe(200);
      const res = await request(app)
        .put(`/api/crm/customers/${created.body.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: '越权修改', type: 'enterprise', credit_level: 'A', status: 'active', annual_value: 1 });
      expect(res.status).toBe(403);
    });

    it('库存统计按组织隔离', async () => {
      const hq = await request(app).get('/api/inventory/stats').set('Authorization', `Bearer ${adminToken}`);
      const east = await request(app).get('/api/inventory/stats').set('Authorization', `Bearer ${adminToken}`).set('X-Org-Id', 'org-east');
      expect(hq.status).toBe(200);
      expect(east.status).toBe(200);
      expect(hq.body.totalProducts).toBeGreaterThan(east.body.totalProducts);
      expect(east.body.totalProducts).toBeGreaterThanOrEqual(2);
    });

    it('项目列表按组织隔离', async () => {
      const east = await request(app).get('/api/projects').set('Authorization', `Bearer ${adminToken}`).set('X-Org-Id', 'org-east');
      expect(east.status).toBe(200);
      expect(east.body.data.every(p => p.org_id === 'org-east')).toBe(true);
      expect(east.body.data.some(p => p.name.includes('华东分公司'))).toBe(true);
    });
  });

  describe('组织维护', () => {
    it('非管理员不能创建组织', async () => {
      const res = await request(app)
        .post('/api/organizations')
        .set('Authorization', `Bearer ${salesToken}`)
        .send({ code: 'SOUTH', name: '华南分公司' });
      expect(res.status).toBe(403);
    });

    it('管理员可创建并更新组织', async () => {
      const created = await request(app)
        .post('/api/organizations')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ code: 'SOUTH', name: '华南分公司', short_name: '华南', base_currency: 'CNY' });
      expect(created.status).toBe(200);
      expect(created.body.id).toBeTruthy();

      const updated = await request(app)
        .put(`/api/organizations/${created.body.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: '华南分公司（更新）', phone: '020-12345678' });
      expect(updated.status).toBe(200);

      const list = await request(app).get('/api/organizations').set('Authorization', `Bearer ${adminToken}`);
      expect(list.body.find(o => o.id === created.body.id).name).toBe('华南分公司（更新）');
    });
  });

  describe('币种与汇率', () => {
    it('币种列表包含本位币与常用外币', async () => {
      const res = await request(app).get('/api/currencies').set('Authorization', `Bearer ${adminToken}`);
      expect(res.status).toBe(200);
      const codes = res.body.map(c => c.code);
      expect(codes).toEqual(expect.arrayContaining(['CNY', 'USD', 'EUR', 'HKD', 'JPY']));
      expect(res.body.find(c => c.code === 'CNY').is_base).toBe(1);
    });

    it('换算接口按汇率折算', async () => {
      const res = await request(app)
        .get('/api/currencies/convert')
        .query({ from: 'USD', to: 'CNY', amount: 100 })
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status).toBe(200);
      expect(res.body.result).toBeCloseTo(720, 2);
      expect(res.body.rate).toBeCloseTo(7.2, 4);
    });

    it('非管理员不能修改汇率', async () => {
      const res = await request(app)
        .put('/api/currencies/USD')
        .set('Authorization', `Bearer ${salesToken}`)
        .send({ rate_to_base: 8 });
      expect(res.status).toBe(403);
    });

    it('管理员可更新汇率且拒绝非法汇率', async () => {
      const bad = await request(app)
        .put('/api/currencies/USD')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ rate_to_base: -1 });
      expect(bad.status).toBe(400);

      const ok = await request(app)
        .put('/api/currencies/USD')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ rate_to_base: 7.25 });
      expect(ok.status).toBe(200);
      const list = await request(app).get('/api/currencies').set('Authorization', `Bearer ${adminToken}`);
      expect(list.body.find(c => c.code === 'USD').rate_to_base).toBeCloseTo(7.25, 4);

      // 恢复默认汇率，避免影响其他用例
      await request(app).put('/api/currencies/USD').set('Authorization', `Bearer ${adminToken}`).send({ rate_to_base: 7.2 });
    });

    it('本位币汇率固定为 1', async () => {
      const res = await request(app)
        .put('/api/currencies/CNY')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ rate_to_base: 2 });
      expect(res.status).toBe(400);
    });
  });

  describe('多币种单据', () => {
    it('创建美元发票时记录币种、汇率与本位币金额', async () => {
      const res = await request(app)
        .post('/api/finance/invoices')
        .set('Authorization', `Bearer ${adminToken}`)
        .set('X-Org-Id', 'org-east')
        .send({ type: 'sales', amount: 1000, tax_rate: 0.13, currency: 'USD', customer_id: eastCustomerId });
      expect(res.status).toBe(200);
      expect(res.body.currency).toBe('USD');
      expect(res.body.exchange_rate).toBeCloseTo(7.2, 4);
      expect(res.body.base_total).toBeCloseTo(1130 * 7.2, 2);

      const row = getDb().prepare('SELECT * FROM invoices WHERE id = ?').get(res.body.id);
      expect(row.org_id).toBe('org-east');
      expect(row.currency).toBe('USD');
      expect(row.base_total).toBeCloseTo(8136, 2);
    });

    it('不支持的币种返回 400', async () => {
      const res = await request(app)
        .post('/api/finance/invoices')
        .set('Authorization', `Bearer ${adminToken}`)
        .set('X-Org-Id', 'org-east')
        .send({ type: 'sales', amount: 100, currency: 'XYZ', customer_id: eastCustomerId });
      expect(res.status).toBe(400);
    });

    it('创建美元销售订单并开票，发票继承订单币种与汇率', async () => {
      const created = await request(app)
        .post('/api/sales/sales-orders')
        .set('Authorization', `Bearer ${adminToken}`)
        .set('X-Org-Id', 'org-east')
        .send({
          customer_id: eastCustomerId,
          currency: 'USD',
          items: [{ product_id: eastProductId, quantity: 2, unit_price: 100 }],
        });
      expect(created.status).toBe(200);
      expect(created.body.currency).toBe('USD');
      expect(created.body.base_total).toBeCloseTo(200 * 7.2, 2);

      const shipped = await request(app)
        .put(`/api/sales/sales-orders/${created.body.id}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .set('X-Org-Id', 'org-east')
        .send({ status: 'shipped' });
      expect(shipped.status).toBe(200);

      const inv = await request(app)
        .post(`/api/sales/sales-orders/${created.body.id}/invoice`)
        .set('Authorization', `Bearer ${adminToken}`)
        .set('X-Org-Id', 'org-east')
        .send({ tax_rate: 0.13 });
      expect(inv.status).toBe(200);
      expect(inv.body.currency).toBe('USD');
      expect(inv.body.base_total).toBeCloseTo(226 * 7.2, 2);
    });

    it('创建美元采购订单记录本位币金额', async () => {
      const res = await request(app)
        .post('/api/inventory/purchase-orders')
        .set('Authorization', `Bearer ${adminToken}`)
        .set('X-Org-Id', 'org-east')
        .send({
          supplier_id: eastSupplierId,
          currency: 'USD',
          items: [{ product_id: eastProductId, quantity: 10, unit_price: 50 }],
        });
      expect(res.status).toBe(200);
      expect(res.body.currency).toBe('USD');
      expect(res.body.base_total).toBeCloseTo(500 * 7.2, 2);
    });

    it('财务统计按本位币汇总且按组织隔离', async () => {
      const east = await request(app).get('/api/finance/stats').set('Authorization', `Bearer ${adminToken}`).set('X-Org-Id', 'org-east');
      expect(east.status).toBe(200);
      expect(east.body.receivables).toBeGreaterThan(8000);

      const hq = await request(app).get('/api/finance/stats').set('Authorization', `Bearer ${adminToken}`);
      expect(hq.status).toBe(200);
      expect(hq.body.receivables).not.toBe(east.body.receivables);
    });
  });

  describe('v1 路径兼容', () => {
    it('/api/v1/organizations 与 /api/v1/currencies 可用', async () => {
      const orgs = await request(app).get('/api/v1/organizations').set('Authorization', `Bearer ${adminToken}`);
      expect(orgs.status).toBe(200);
      expect(orgs.body.length).toBeGreaterThanOrEqual(2);
      const currencies = await request(app).get('/api/v1/currencies').set('Authorization', `Bearer ${adminToken}`);
      expect(currencies.status).toBe(200);
      expect(currencies.body.some(c => c.code === 'USD')).toBe(true);
    });
  });

  describe('BI / 搜索 / 导出 / 导入的组织隔离', () => {
    it('BI 概览按组织隔离且按本位币汇总', async () => {
      const hq = await request(app).get('/api/bi/overview').set('Authorization', `Bearer ${adminToken}`);
      const east = await request(app).get('/api/bi/overview').set('Authorization', `Bearer ${adminToken}`).set('X-Org-Id', 'org-east');
      expect(hq.status).toBe(200);
      expect(east.status).toBe(200);
      expect(east.body.crm.totalCustomers).toBeLessThan(hq.body.crm.totalCustomers);
      expect(east.body.inventory.totalProducts).toBe(2);
      expect(east.body.finance.receivables).toBeGreaterThanOrEqual(81360);
      expect(east.body.finance.receivables).not.toBe(hq.body.finance.receivables);
    });

    it('BI 多维分析与趋势按组织隔离', async () => {
      const eastMulti = await request(app).get('/api/bi/multi-dimension').set('Authorization', `Bearer ${adminToken}`).set('X-Org-Id', 'org-east');
      expect(eastMulti.status).toBe(200);
      expect(eastMulti.body.byRegion.every(r => ['江苏省', '未知'].includes(r.name))).toBe(true);
      expect(eastMulti.body.byRegion.some(r => ['北京市', '广东省', '浙江省'].includes(r.name))).toBe(false);
      expect(eastMulti.body.byIndustry.some(r => r.name === '建筑业')).toBe(false);

      const hqMulti = await request(app).get('/api/bi/multi-dimension').set('Authorization', `Bearer ${adminToken}`);
      expect(hqMulti.body.byIndustry.some(r => r.name === '建筑业')).toBe(true);

      const eastTrend = await request(app).get('/api/bi/trend').set('Authorization', `Bearer ${adminToken}`).set('X-Org-Id', 'org-east');
      const hqTrend = await request(app).get('/api/bi/trend').set('Authorization', `Bearer ${adminToken}`);
      expect(eastTrend.status).toBe(200);
      const eastCustomers = eastTrend.body.customerTrend.reduce((s, r) => s + r.count, 0);
      const hqCustomers = hqTrend.body.customerTrend.reduce((s, r) => s + r.count, 0);
      expect(eastCustomers).toBeLessThan(hqCustomers);
    });

    it('BI 自定义报表与导出按组织隔离', async () => {
      const eastReport = await request(app).get('/api/bi/report/inventory').set('Authorization', `Bearer ${adminToken}`).set('X-Org-Id', 'org-east');
      expect(eastReport.status).toBe(200);
      expect(eastReport.body.main.every(p => p.code.startsWith('PRD-E'))).toBe(true);

      const eastCsv = await request(app).get('/api/bi/export/finance').set('Authorization', `Bearer ${adminToken}`).set('X-Org-Id', 'org-east');
      expect(eastCsv.status).toBe(200);
      expect(eastCsv.text).toContain('南京紫金电子有限公司');
      expect(eastCsv.text).not.toContain('中国建筑第三工程局');

      const hqCsv = await request(app).get('/api/bi/export/finance').set('Authorization', `Bearer ${adminToken}`);
      expect(hqCsv.text).toContain('中国建筑第三工程局');
      expect(hqCsv.text).not.toContain('南京紫金电子有限公司');
    });

    it('全局搜索按组织隔离', async () => {
      const east = await request(app).get('/api/search').query({ q: '南京紫金' }).set('Authorization', `Bearer ${adminToken}`).set('X-Org-Id', 'org-east');
      expect(east.status).toBe(200);
      expect(east.body.groups.some(g => g.type === 'customers')).toBe(true);

      const hq = await request(app).get('/api/search').query({ q: '南京紫金' }).set('Authorization', `Bearer ${adminToken}`);
      expect(hq.body.total).toBe(0);

      const eastProduct = await request(app).get('/api/search').query({ q: '华东定制传感器' }).set('Authorization', `Bearer ${adminToken}`).set('X-Org-Id', 'org-east');
      expect(eastProduct.body.groups.some(g => g.type === 'products')).toBe(true);
      const hqProduct = await request(app).get('/api/search').query({ q: '华东定制传感器' }).set('Authorization', `Bearer ${adminToken}`);
      expect(hqProduct.body.total).toBe(0);
    });

    it('CSV 导出按组织隔离', async () => {
      const east = await request(app).get('/api/export/customers.csv').set('Authorization', `Bearer ${adminToken}`).set('X-Org-Id', 'org-east');
      expect(east.status).toBe(200);
      expect(east.text).toContain('南京紫金电子有限公司');
      expect(east.text).not.toContain('中国建筑第三工程局');

      const hq = await request(app).get('/api/export/customers.csv').set('Authorization', `Bearer ${adminToken}`);
      expect(hq.text).toContain('中国建筑第三工程局');
      expect(hq.text).not.toContain('南京紫金电子有限公司');
    });

    it('批量导入写入当前组织，并按组织去重', async () => {
      const name = '导入隔离测试客户' + Date.now();
      const ws = XLSX.utils.aoa_to_sheet([['客户名称', '客户类型'], [name, 'enterprise']]);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');
      const file = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });

      const analyzeEast = await request(app)
        .post('/api/import/customers/analyze')
        .set('Authorization', `Bearer ${adminToken}`)
        .set('X-Org-Id', 'org-east')
        .attach('file', file, 'customers.xlsx');
      expect(analyzeEast.status).toBe(200);
      expect(analyzeEast.body.rows[0].action).toBe('create');

      const commitEast = await request(app)
        .post('/api/import/customers/commit')
        .set('Authorization', `Bearer ${adminToken}`)
        .set('X-Org-Id', 'org-east')
        .send({ rows: analyzeEast.body.rows });
      expect(commitEast.status).toBe(200);
      expect(commitEast.body.created).toBe(1);

      const row = getDb().prepare('SELECT * FROM customers WHERE name = ?').get(name);
      expect(row.org_id).toBe('org-east');

      const hqList = await request(app).get('/api/crm/customers').query({ search: name, limit: 100 }).set('Authorization', `Bearer ${adminToken}`);
      expect(hqList.body.data.some(c => c.name === name)).toBe(false);

      // 同名客户在总部仍可新建：去重按组织隔离
      const analyzeHq = await request(app)
        .post('/api/import/customers/analyze')
        .set('Authorization', `Bearer ${adminToken}`)
        .attach('file', file, 'customers.xlsx');
      expect(analyzeHq.status).toBe(200);
      expect(analyzeHq.body.rows[0].action).toBe('create');
    });
  });
});
