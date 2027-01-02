/**
 * 财务云 10 大模块集成测试
 * 覆盖：总账 / 固定资产 / 财务报表 / 共享中心 / 数字员工 /
 *       存货核算 / 费用核算 / 应付 / 应收 / 出纳
 */
const request = require('supertest');

process.env.JWT_SECRET = 'test-jwt-secret-key-at-least-32-characters-long';

const app = require('../app');
const { getDb } = require('../database/db');

const login = async (username) => {
  const res = await request(app).post('/api/auth/login').send({ username, password: 'Admin@123' });
  return res.body.token;
};

const auth = (token, orgId) => {
  const headers = { Authorization: `Bearer ${token}` };
  if (orgId) headers['X-Org-Id'] = orgId;
  return headers;
};

describe('财务云 10 大模块', () => {
  let adminToken;
  let financeToken;
  let salesToken;
  let db;

  beforeAll(async () => {
    db = getDb();
    adminToken = await login('admin');
    financeToken = await login('wangfang');
    salesToken = await login('chenjun');
  });

  describe('权限与版本化路径', () => {
    it('未认证访问财务云接口返回 401', async () => {
      const res = await request(app).get('/api/finance/gl/summary');
      expect(res.status).toBe(401);
    });

    it('无财务权限的用户访问财务云接口返回 403', async () => {
      const res = await request(app).get('/api/finance/gl/summary').set(auth(salesToken));
      expect(res.status).toBe(403);
    });

    it('财务人员可访问财务云接口', async () => {
      const res = await request(app).get('/api/finance/gl/summary').set(auth(financeToken));
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('current_period');
    });

    it('v1 版本化路径与无版本别名一致可用', async () => {
      const res = await request(app).get('/api/v1/finance/gl/summary').set(auth(adminToken));
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('periods_open');
    });
  });

  describe('01 总账', () => {
    it('返回会计期间与凭证模板', async () => {
      const periods = await request(app).get('/api/finance/gl/periods').set(auth(adminToken));
      expect(periods.status).toBe(200);
      expect(periods.body.length).toBeGreaterThanOrEqual(3);
      const templates = await request(app).get('/api/finance/gl/templates').set(auth(adminToken));
      expect(templates.status).toBe(200);
      expect(templates.body.length).toBeGreaterThanOrEqual(2);
      expect(Array.isArray(templates.body[0].entries)).toBe(true);
    });

    it('凭证模板支持创建、更新与删除', async () => {
      const create = await request(app).post('/api/finance/gl/templates').set(auth(adminToken)).send({
        name: '测试模板', type: 'general', entries: [{ account_code: '1002', debit: 100, credit: 0 }],
      });
      expect(create.status).toBe(200);
      const update = await request(app).put(`/api/finance/gl/templates/${create.body.id}`).set(auth(adminToken)).send({ name: '测试模板2' });
      expect(update.status).toBe(200);
      const del = await request(app).delete(`/api/finance/gl/templates/${create.body.id}`).set(auth(adminToken));
      expect(del.status).toBe(200);
    });

    it('期间结账与反结账', async () => {
      const close = await request(app).post('/api/finance/gl/periods/2098-01/close').set(auth(adminToken));
      expect(close.status).toBe(200);
      expect(close.body.status).toBe('closed');
      const again = await request(app).post('/api/finance/gl/periods/2098-01/close').set(auth(adminToken));
      expect(again.status).toBe(400);
      const reopen = await request(app).post('/api/finance/gl/periods/2098-01/reopen').set(auth(adminToken));
      expect(reopen.status).toBe(200);
      expect(reopen.body.status).toBe('open');
    });

    it('试算平衡表借贷平衡', async () => {
      const res = await request(app).get('/api/finance/gl/trial-balance').set(auth(adminToken));
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('rows');
      expect(res.body.total_debit).toBe(res.body.total_credit);
      expect(res.body.balanced).toBe(true);
    });

    it('凭证列表与过账', async () => {
      const accounts = await request(app).get('/api/finance/accounts').set(auth(adminToken));
      const accountId = accounts.body[0].id;
      const created = await request(app).post('/api/finance/vouchers').set(auth(adminToken)).send({
        date: new Date().toISOString().slice(0, 10),
        description: '财务云测试凭证',
        items: [
          { account_id: accountId, debit: 500, credit: 0 },
          { account_id: accountId, debit: 0, credit: 500 },
        ],
      });
      expect(created.status).toBe(200);
      const post = await request(app).post(`/api/finance/gl/vouchers/${created.body.id}/post`).set(auth(adminToken));
      expect(post.status).toBe(200);
      expect(post.body.status).toBe('posted');
      const list = await request(app).get('/api/finance/gl/vouchers').set(auth(adminToken));
      expect(list.status).toBe(200);
      expect(list.body).toHaveProperty('data');
    });

    it('总账汇总返回期间与凭证统计', async () => {
      const res = await request(app).get('/api/finance/gl/summary').set(auth(adminToken));
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('vouchers_total');
      expect(res.body).toHaveProperty('templates_count');
    });
  });

  describe('02 固定资产', () => {
    let assetId;
    let categoryId;

    it('返回资产分类与资产卡片列表', async () => {
      const cats = await request(app).get('/api/finance/assets/categories').set(auth(adminToken));
      expect(cats.status).toBe(200);
      expect(cats.body.length).toBeGreaterThanOrEqual(5);
      categoryId = cats.body[0].id;
      const assets = await request(app).get('/api/finance/assets/assets').set(auth(adminToken));
      expect(assets.status).toBe(200);
      expect(assets.body.total).toBeGreaterThanOrEqual(6);
    });

    it('创建资产卡片并计算净值', async () => {
      const res = await request(app).post('/api/finance/assets/assets').set(auth(adminToken)).send({
        name: '测试服务器', category_id: categoryId, original_value: 36000, useful_life_months: 36, residual_rate: 0.05,
      });
      expect(res.status).toBe(200);
      expect(res.body.net_value).toBe(36000);
      assetId = res.body.id;
    });

    it('资产调拨与处置', async () => {
      const transfer = await request(app).post(`/api/finance/assets/assets/${assetId}/transfer`).set(auth(adminToken)).send({ reason: '测试调拨' });
      expect(transfer.status).toBe(200);
      const dispose = await request(app).post(`/api/finance/assets/assets/${assetId}/dispose`).set(auth(adminToken)).send({ reason: '测试处置' });
      expect(dispose.status).toBe(200);
      const detail = await request(app).get(`/api/finance/assets/assets/${assetId}`).set(auth(adminToken));
      expect(detail.status).toBe(200);
      expect(detail.body.status).toBe('disposed');
      expect(detail.body.changes.length).toBeGreaterThanOrEqual(2);
    });

    it('计提折旧生成折旧记录且不重复计提', async () => {
      const first = await request(app).post('/api/finance/assets/depreciate').set(auth(adminToken)).send({ period: '2097-01' });
      expect(first.status).toBe(200);
      expect(first.body.count).toBeGreaterThan(0);
      expect(first.body.total_amount).toBeGreaterThan(0);
      const second = await request(app).post('/api/finance/assets/depreciate').set(auth(adminToken)).send({ period: '2097-01' });
      expect(second.status).toBe(200);
      expect(second.body.count).toBe(0);
    });

    it('资产汇总与折旧列表', async () => {
      const summary = await request(app).get('/api/finance/assets/summary').set(auth(adminToken));
      expect(summary.status).toBe(200);
      expect(summary.body.original_value).toBeGreaterThan(0);
      expect(Array.isArray(summary.body.by_category)).toBe(true);
      const deps = await request(app).get('/api/finance/assets/depreciations?period=2097-01').set(auth(adminToken));
      expect(deps.status).toBe(200);
      expect(deps.body.total).toBeGreaterThan(0);
    });
  });

  describe('03 财务报表', () => {
    it('资产负债表平衡', async () => {
      const res = await request(app).get('/api/finance/reports/balance-sheet').set(auth(adminToken));
      expect(res.status).toBe(200);
      expect(res.body.balanced).toBe(true);
      expect(res.body.total_assets).toBe(res.body.total_liabilities_equity);
    });

    it('利润表与现金流量表', async () => {
      const income = await request(app).get('/api/finance/reports/income-statement').set(auth(adminToken));
      expect(income.status).toBe(200);
      expect(income.body.net_profit).toBe(Math.round((income.body.total_revenue - income.body.total_expense) * 100) / 100);
      const cash = await request(app).get('/api/finance/reports/cash-flow').set(auth(adminToken));
      expect(cash.status).toBe(200);
      expect(cash.body).toHaveProperty('net_flow');
      expect(cash.body).toHaveProperty('cash_balance');
    });

    it('自定义报表模板与计算', async () => {
      const templates = await request(app).get('/api/finance/reports/templates').set(auth(adminToken));
      expect(templates.status).toBe(200);
      expect(templates.body.length).toBeGreaterThanOrEqual(4);
      const custom = await request(app).get('/api/finance/reports/custom/EXPENSE-ANALYSIS').set(auth(adminToken));
      expect(custom.status).toBe(200);
      expect(custom.body.lines.length).toBe(3);
      const create = await request(app).post('/api/finance/reports/templates').set(auth(adminToken)).send({
        code: 'TEST-RPT-' + Date.now(), name: '测试报表', formula: [{ label: '货币资金', account_codes: ['1001', '1002'], sign: 1 }],
      });
      expect(create.status).toBe(200);
      const del = await request(app).delete(`/api/finance/reports/templates/${create.body.id}`).set(auth(adminToken));
      expect(del.status).toBe(200);
    });

    it('报表汇总', async () => {
      const res = await request(app).get('/api/finance/reports/summary').set(auth(adminToken));
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('total_assets');
      expect(res.body).toHaveProperty('net_profit');
    });

    it('报表支持按币种折算展示（USD 汇率 7.2），未知币种返回 400', async () => {
      const base = await request(app).get('/api/finance/reports/balance-sheet').set(auth(adminToken));
      expect(base.status).toBe(200);
      const usd = await request(app).get('/api/finance/reports/balance-sheet?currency=USD').set(auth(adminToken));
      expect(usd.status).toBe(200);
      expect(usd.body.currency).toBe('USD');
      expect(Math.abs(usd.body.total_assets - base.body.total_assets / 7.2)).toBeLessThan(1);
      const summary = await request(app).get('/api/finance/reports/summary?currency=USD').set(auth(adminToken));
      expect(summary.status).toBe(200);
      expect(summary.body.currency).toBe('USD');
      expect(summary.body.total_assets).toBe(usd.body.total_assets);
      const custom = await request(app).get('/api/finance/reports/custom/EXPENSE-ANALYSIS?currency=USD').set(auth(adminToken));
      expect(custom.status).toBe(200);
      expect(custom.body.currency).toBe('USD');
      const bad = await request(app).get('/api/finance/reports/summary?currency=XXX').set(auth(adminToken));
      expect(bad.status).toBe(400);
    });
  });

  describe('04 共享任务中心 & 共享运营管理', () => {
    let taskId;

    it('22 项共享运营能力清单', async () => {
      const res = await request(app).get('/api/finance/shared-center/capabilities').set(auth(adminToken));
      expect(res.status).toBe(200);
      expect(res.body.total).toBe(22);
      expect(res.body.items.length).toBe(22);
    });

    it('任务列表与创建', async () => {
      const list = await request(app).get('/api/finance/shared-center/tasks').set(auth(adminToken));
      expect(list.status).toBe(200);
      expect(list.body.total).toBeGreaterThanOrEqual(8);
      const create = await request(app).post('/api/finance/shared-center/tasks').set(auth(adminToken)).send({
        title: '测试共享任务', type: 'invoice_review', priority: 'high', amount: 1000, source_module: 'finance',
      });
      expect(create.status).toBe(200);
      taskId = create.body.id;
    });

    it('任务认领、分配、审批、完成全流程', async () => {
      const claim = await request(app).post(`/api/finance/shared-center/tasks/${taskId}/claim`).set(auth(financeToken));
      expect(claim.status).toBe(200);
      expect(claim.body.task.status).toBe('claimed');
      const assign = await request(app).post(`/api/finance/shared-center/tasks/${taskId}/assign`).set(auth(adminToken)).send({ reviewer_id: db.prepare("SELECT id FROM users WHERE username='admin'").get().id });
      expect(assign.status).toBe(200);
      const approve = await request(app).post(`/api/finance/shared-center/tasks/${taskId}/approve`).set(auth(adminToken)).send({ comment: '通过' });
      expect(approve.status).toBe(200);
      expect(approve.body.task.status).toBe('approved');
      const complete = await request(app).post(`/api/finance/shared-center/tasks/${taskId}/complete`).set(auth(adminToken));
      expect(complete.status).toBe(200);
      expect(complete.body.task.status).toBe('completed');
    });

    it('任务退回、转派、优先级与备注', async () => {
      const create = await request(app).post('/api/finance/shared-center/tasks').set(auth(adminToken)).send({ title: '测试退回任务', assignee_id: db.prepare("SELECT id FROM users WHERE username='wangfang'").get().id });
      const id = create.body.id;
      const priority = await request(app).post(`/api/finance/shared-center/tasks/${id}/priority`).set(auth(adminToken)).send({ priority: 'low' });
      expect(priority.status).toBe(200);
      expect(priority.body.task.priority).toBe('low');
      const notes = await request(app).post(`/api/finance/shared-center/tasks/${id}/notes`).set(auth(adminToken)).send({ notes: '补充说明' });
      expect(notes.status).toBe(200);
      const transfer = await request(app).post(`/api/finance/shared-center/tasks/${id}/transfer`).set(auth(adminToken)).send({ assignee_id: db.prepare("SELECT id FROM users WHERE username='admin'").get().id });
      expect(transfer.status).toBe(200);
      const reject = await request(app).post(`/api/finance/shared-center/tasks/${id}/reject`).set(auth(adminToken)).send({ comment: '资料不全' });
      expect(reject.status).toBe(200);
      expect(reject.body.task.status).toBe('rejected');
      const detail = await request(app).get(`/api/finance/shared-center/tasks/${id}`).set(auth(adminToken));
      expect(detail.status).toBe(200);
      expect(detail.body.logs.length).toBeGreaterThanOrEqual(5);
    });

    it('批量处理任务', async () => {
      const c1 = await request(app).post('/api/finance/shared-center/tasks').set(auth(adminToken)).send({ title: '批量任务1' });
      const c2 = await request(app).post('/api/finance/shared-center/tasks').set(auth(adminToken)).send({ title: '批量任务2' });
      const res = await request(app).post('/api/finance/shared-center/tasks/batch').set(auth(adminToken)).send({ ids: [c1.body.id, c2.body.id], action: 'claim' });
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(2);
    });

    it('超时预警、工作量与运营统计', async () => {
      const overdue = await request(app).get('/api/finance/shared-center/overdue').set(auth(adminToken));
      expect(overdue.status).toBe(200);
      expect(Array.isArray(overdue.body.data)).toBe(true);
      const workload = await request(app).get('/api/finance/shared-center/workload').set(auth(adminToken));
      expect(workload.status).toBe(200);
      const stats = await request(app).get('/api/finance/shared-center/stats').set(auth(adminToken));
      expect(stats.status).toBe(200);
      expect(stats.body.capabilities_count).toBe(22);
      expect(stats.body).toHaveProperty('sla_compliance_rate');
      expect(stats.body).toHaveProperty('quality_avg_score');
    });

    it('服务目录、知识库、质量抽检、路由规则 CRUD', async () => {
      const svc = await request(app).post('/api/finance/shared-center/catalog').set(auth(adminToken)).send({ code: 'SVC-TEST-' + Date.now(), name: '测试服务', sla_hours: 12 });
      expect(svc.status).toBe(200);
      const svcList = await request(app).get('/api/finance/shared-center/catalog').set(auth(adminToken));
      expect(svcList.body.some(s => s.id === svc.body.id)).toBe(true);
      const svcDel = await request(app).delete(`/api/finance/shared-center/catalog/${svc.body.id}`).set(auth(adminToken));
      expect(svcDel.status).toBe(200);

      const kb = await request(app).post('/api/finance/shared-center/knowledge').set(auth(adminToken)).send({ title: '测试知识', content: '内容', tags: ['测试'] });
      expect(kb.status).toBe(200);
      const kbList = await request(app).get('/api/finance/shared-center/knowledge').set(auth(adminToken));
      expect(kbList.body.some(k => k.id === kb.body.id)).toBe(true);
      const kbDel = await request(app).delete(`/api/finance/shared-center/knowledge/${kb.body.id}`).set(auth(adminToken));
      expect(kbDel.status).toBe(200);

      const tasks = await request(app).get('/api/finance/shared-center/tasks').set(auth(adminToken));
      const qc = await request(app).post('/api/finance/shared-center/quality-checks').set(auth(adminToken)).send({ task_id: tasks.body.data[0].id, score: 95 });
      expect(qc.status).toBe(200);
      const qcList = await request(app).get('/api/finance/shared-center/quality-checks').set(auth(adminToken));
      expect(qcList.body.total).toBeGreaterThanOrEqual(3);

      const rule = await request(app).post('/api/finance/shared-center/routing-rules').set(auth(adminToken)).send({ name: '测试规则', condition: { type: 'invoice_review' }, target_role: '财务经理' });
      expect(rule.status).toBe(200);
      const ruleUpdate = await request(app).put(`/api/finance/shared-center/routing-rules/${rule.body.id}`).set(auth(adminToken)).send({ enabled: false });
      expect(ruleUpdate.status).toBe(200);
      const ruleDel = await request(app).delete(`/api/finance/shared-center/routing-rules/${rule.body.id}`).set(auth(adminToken));
      expect(ruleDel.status).toBe(200);
    });
  });

  describe('05 数字员工管理平台', () => {
    let empId;

    it('数字员工列表与统计', async () => {
      const list = await request(app).get('/api/finance/digital-employees').set(auth(adminToken));
      expect(list.status).toBe(200);
      expect(list.body.length).toBeGreaterThanOrEqual(4);
      expect(Array.isArray(list.body[0].skills)).toBe(true);
      const stats = await request(app).get('/api/finance/digital-employees/stats').set(auth(adminToken));
      expect(stats.status).toBe(200);
      expect(stats.body.total).toBeGreaterThanOrEqual(4);
      expect(stats.body).toHaveProperty('avg_success_rate');
    });

    it('创建数字员工并执行任务', async () => {
      const create = await request(app).post('/api/finance/digital-employees').set(auth(adminToken)).send({
        name: '测试数字员工', type: 'ai_agent', role: '测试会计', skills: ['测试'], status: 'online',
      });
      expect(create.status).toBe(200);
      empId = create.body.id;
      const run = await request(app).post(`/api/finance/digital-employees/${empId}/run`).set(auth(adminToken)).send({ title: '执行测试任务', type: 'test', input: { count: 3 } });
      expect(run.status).toBe(200);
      expect(run.body.status).toBe('success');
      expect(run.body.output.handled).toBe(3);
      const fail = await request(app).post(`/api/finance/digital-employees/${empId}/run`).set(auth(adminToken)).send({ title: '失败任务', input: { fail: true } });
      expect(fail.status).toBe(200);
      expect(fail.body.status).toBe('failed');
    });

    it('数字员工详情、状态切换与日志', async () => {
      const detail = await request(app).get(`/api/finance/digital-employees/${empId}`).set(auth(adminToken));
      expect(detail.status).toBe(200);
      expect(detail.body.tasks.length).toBeGreaterThanOrEqual(2);
      expect(detail.body.logs.length).toBeGreaterThanOrEqual(2);
      const status = await request(app).post(`/api/finance/digital-employees/${empId}/status`).set(auth(adminToken)).send({ status: 'offline' });
      expect(status.status).toBe(200);
      const runOffline = await request(app).post(`/api/finance/digital-employees/${empId}/run`).set(auth(adminToken)).send({ title: '离线任务' });
      expect(runOffline.status).toBe(400);
      const tasks = await request(app).get('/api/finance/digital-employees/tasks').set(auth(adminToken));
      expect(tasks.status).toBe(200);
      const logs = await request(app).get('/api/finance/digital-employees/logs').set(auth(adminToken));
      expect(logs.status).toBe(200);
      const del = await request(app).delete(`/api/finance/digital-employees/${empId}`).set(auth(adminToken));
      expect(del.status).toBe(200);
    });
  });

  describe('06 存货核算', () => {
    let productId;
    let adjustmentId;

    it('存货成本记录与计算', async () => {
      const products = await request(app).get('/api/inventory/products').set(auth(adminToken));
      productId = (products.body.data || products.body)[0].id;
      const calc = await request(app).post('/api/finance/inventory-accounting/records/calculate').set(auth(adminToken)).send({ period: '2096-01' });
      expect(calc.status).toBe(200);
      expect(calc.body.count).toBeGreaterThan(0);
      expect(calc.body.total_closing_cost).toBeGreaterThan(0);
      const records = await request(app).get('/api/finance/inventory-accounting/records?period=2096-01').set(auth(adminToken));
      expect(records.status).toBe(200);
      expect(records.body.total).toBeGreaterThan(0);
    });

    it('手工保存成本记录计算移动平均', async () => {
      const res = await request(app).post('/api/finance/inventory-accounting/records').set(auth(adminToken)).send({
        product_id: productId, period: '2096-02', opening_qty: 10, opening_cost: 1000, in_qty: 10, in_cost: 1200, out_qty: 5,
      });
      expect(res.status).toBe(200);
      expect(res.body.unit_cost).toBe(110);
      expect(res.body.out_cost).toBe(550);
      expect(res.body.closing_qty).toBe(15);
      expect(res.body.closing_cost).toBe(1650);
    });

    it('成本调整单创建、审批与驳回', async () => {
      const create = await request(app).post('/api/finance/inventory-accounting/adjustments').set(auth(adminToken)).send({
        product_id: productId, period: '2096-01', type: 'impairment', amount: 100, reason: '测试跌价',
      });
      expect(create.status).toBe(200);
      adjustmentId = create.body.id;
      const approve = await request(app).post(`/api/finance/inventory-accounting/adjustments/${adjustmentId}/approve`).set(auth(adminToken));
      expect(approve.status).toBe(200);
      const create2 = await request(app).post('/api/finance/inventory-accounting/adjustments').set(auth(adminToken)).send({
        product_id: productId, period: '2096-01', type: 'adjust', amount: 50, reason: '测试调整',
      });
      const reject = await request(app).post(`/api/finance/inventory-accounting/adjustments/${create2.body.id}/reject`).set(auth(adminToken));
      expect(reject.status).toBe(200);
    });

    it('存货估值与汇总', async () => {
      const valuation = await request(app).get('/api/finance/inventory-accounting/valuation?period=2096-01').set(auth(adminToken));
      expect(valuation.status).toBe(200);
      expect(valuation.body.total_closing_cost).toBeGreaterThan(0);
      const summary = await request(app).get('/api/finance/inventory-accounting/summary?period=2096-01').set(auth(adminToken));
      expect(summary.status).toBe(200);
      expect(summary.body.records_count).toBeGreaterThan(0);
    });
  });

  describe('07 费用核算', () => {
    let claimId;
    let departmentId;
    let cashAccountId;

    it('报销单列表、预算与汇总', async () => {
      const list = await request(app).get('/api/finance/expenses/claims').set(auth(adminToken));
      expect(list.status).toBe(200);
      expect(list.body.total).toBeGreaterThanOrEqual(5);
      const budgets = await request(app).get('/api/finance/expenses/budgets').set(auth(adminToken));
      expect(budgets.status).toBe(200);
      expect(budgets.body.length).toBeGreaterThanOrEqual(4);
      const summary = await request(app).get('/api/finance/expenses/summary').set(auth(adminToken));
      expect(summary.status).toBe(200);
      expect(summary.body).toHaveProperty('budget_usage_rate');
    });

    it('预算列表支持按部门 / 类别 / 期间在服务端过滤', async () => {
      const all = await request(app).get('/api/finance/expenses/budgets').set(auth(adminToken));
      const sample = all.body.find(b => b.department_id && b.category && b.period);
      expect(sample).toBeTruthy();
      const filtered = await request(app)
        .get('/api/finance/expenses/budgets')
        .query({ department_id: sample.department_id, category: sample.category, period: sample.period })
        .set(auth(adminToken));
      expect(filtered.status).toBe(200);
      expect(filtered.body.some(b => b.id === sample.id)).toBe(true);
      for (const b of filtered.body) {
        expect(b.department_id).toBe(sample.department_id);
        expect(b.category).toBe(sample.category);
        expect(b.period).toBe(sample.period);
      }
    });

    it('创建报销单（含明细与美元折算）', async () => {
      const depts = await request(app).get('/api/users/departments/list').set(auth(adminToken));
      const deptList = depts.body.data || depts.body;
      departmentId = deptList[0].id;
      const res = await request(app).post('/api/finance/expenses/claims').set(auth(adminToken)).send({
        title: '测试美元报销', category: 'travel', department_id: departmentId, currency: 'USD', amount: 100,
        items: [{ category: 'travel', description: '机票', amount: 100, invoice_no: 'INV-TEST' }],
      });
      expect(res.status).toBe(200);
      expect(res.body.currency).toBe('USD');
      expect(res.body.exchange_rate).toBe(7.2);
      expect(res.body.base_amount).toBe(720);
      claimId = res.body.id;
    });

    it('提交、审批、付款并生成出纳流水', async () => {
      const submit = await request(app).post(`/api/finance/expenses/claims/${claimId}/submit`).set(auth(adminToken));
      expect(submit.status).toBe(200);
      const approve = await request(app).post(`/api/finance/expenses/claims/${claimId}/approve`).set(auth(adminToken));
      expect(approve.status).toBe(200);
      const accounts = await request(app).get('/api/finance/cash/accounts').set(auth(adminToken));
      cashAccountId = accounts.body.find(a => a.type === 'bank').id;
      const before = accounts.body.find(a => a.id === cashAccountId).balance;
      const pay = await request(app).post(`/api/finance/expenses/claims/${claimId}/pay`).set(auth(adminToken)).send({ payment_method: 'bank', account_id: cashAccountId });
      expect(pay.status).toBe(200);
      expect(pay.body.status).toBe('paid');
      expect(pay.body.cash_transaction_id).toBeTruthy();
      const after = await request(app).get('/api/finance/cash/accounts').set(auth(adminToken));
      expect(after.body.find(a => a.id === cashAccountId).balance).toBe(Math.round((before - 720) * 100) / 100);
    });

    it('报销单退回与预算创建', async () => {
      const create = await request(app).post('/api/finance/expenses/claims').set(auth(adminToken)).send({
        title: '测试退回报销', category: 'office', department_id: departmentId, amount: 200, status: 'submitted',
      });
      expect(create.status).toBe(200);
      const reject = await request(app).post(`/api/finance/expenses/claims/${create.body.id}/reject`).set(auth(adminToken));
      expect(reject.status).toBe(200);
      const budget = await request(app).post('/api/finance/expenses/budgets').set(auth(adminToken)).send({
        department_id: departmentId, category: 'test_' + Date.now(), period: '2096-03', budget_amount: 5000,
      });
      expect(budget.status).toBe(200);
      const allocations = await request(app).get('/api/finance/expenses/allocations').set(auth(adminToken));
      expect(allocations.status).toBe(200);
    });
  });

  describe('08 应付管理', () => {
    let supplierId;
    let docId;

    it('应付单据列表与汇总', async () => {
      const list = await request(app).get('/api/finance/ap/documents').set(auth(adminToken));
      expect(list.status).toBe(200);
      expect(list.body.total).toBeGreaterThanOrEqual(5);
      expect(list.body.data[0]).toHaveProperty('remaining');
      const summary = await request(app).get('/api/finance/ap/summary').set(auth(adminToken));
      expect(summary.status).toBe(200);
      expect(summary.body).toHaveProperty('aging');
      expect(summary.body.payable_amount).toBeGreaterThan(0);
    });

    it('创建美元应付单据并折算本位币', async () => {
      const suppliers = await request(app).get('/api/inventory/suppliers').set(auth(adminToken));
      const list = suppliers.body.data || suppliers.body;
      supplierId = list[0].id;
      const res = await request(app).post('/api/finance/ap/documents').set(auth(adminToken)).send({
        supplier_id: supplierId, amount: 1000, tax_rate: 0.13, currency: 'USD', due_date: '2099-12-31',
      });
      expect(res.status).toBe(200);
      expect(res.body.total).toBe(1130);
      expect(res.body.base_total).toBe(8136);
      docId = res.body.id;
    });

    it('付款核销更新单据状态', async () => {
      const pay = await request(app).post('/api/finance/ap/payments').set(auth(adminToken)).send({
        supplier_id: supplierId, amount: 500, currency: 'USD', allocations: [{ document_id: docId, amount: 500 }],
      });
      expect(pay.status).toBe(200);
      expect(pay.body.allocations.length).toBe(1);
      const detail = await request(app).get(`/api/finance/ap/documents/${docId}`).set(auth(adminToken));
      expect(detail.status).toBe(200);
      expect(detail.body.paid_amount).toBe(500);
      expect(detail.body.status).toBe('partial');
      const over = await request(app).post('/api/finance/ap/payments').set(auth(adminToken)).send({
        supplier_id: supplierId, amount: 99999, allocations: [{ document_id: docId, amount: 99999 }],
      });
      expect(over.status).toBe(200);
      const detail2 = await request(app).get(`/api/finance/ap/documents/${docId}`).set(auth(adminToken));
      expect(detail2.body.status).toBe('paid');
    });

    it('应付对账创建与确认', async () => {
      const rec = await request(app).post('/api/finance/ap/reconciliations').set(auth(adminToken)).send({
        supplier_id: supplierId, period: '2096-04', statement_amount: 1000,
      });
      expect(rec.status).toBe(200);
      expect(rec.body).toHaveProperty('difference');
      const confirm = await request(app).post(`/api/finance/ap/reconciliations/${rec.body.id}/confirm`).set(auth(adminToken));
      expect(confirm.status).toBe(200);
      const list = await request(app).get('/api/finance/ap/reconciliations').set(auth(adminToken));
      expect(list.status).toBe(200);
    });
  });

  describe('09 应收管理', () => {
    let customerId;
    let docId;

    it('应收单据、账龄与汇总', async () => {
      const list = await request(app).get('/api/finance/ar/documents').set(auth(adminToken));
      expect(list.status).toBe(200);
      expect(list.body.total).toBeGreaterThanOrEqual(5);
      const aging = await request(app).get('/api/finance/ar/aging').set(auth(adminToken));
      expect(aging.status).toBe(200);
      expect(aging.body.buckets).toHaveProperty('d90_plus');
      const summary = await request(app).get('/api/finance/ar/summary').set(auth(adminToken));
      expect(summary.status).toBe(200);
      expect(summary.body.receivable_amount).toBeGreaterThan(0);
    });

    it('应收单据筛选（关键词 / 账龄 / 最低未收金额）由服务端过滤', async () => {
      const all = await request(app).get('/api/finance/ar/documents?limit=100').set(auth(adminToken));
      expect(all.status).toBe(200);
      const target = all.body.data.find(d => d.due_date && d.remaining > 0);
      expect(target).toBeTruthy();
      const kw = await request(app).get('/api/finance/ar/documents').query({ keyword: target.doc_no, limit: 100 }).set(auth(adminToken));
      expect(kw.status).toBe(200);
      expect(kw.body.data.some(d => d.id === target.id)).toBe(true);
      const today = new Date().toISOString().slice(0, 10);
      const diffDays = Math.floor((Date.parse(today) - Date.parse(target.due_date)) / 86400000);
      const bucket = diffDays <= 0 ? 'current' : diffDays <= 30 ? 'd1_30' : diffDays <= 60 ? 'd31_60' : diffDays <= 90 ? 'd61_90' : 'd90_plus';
      const aging = await request(app).get('/api/finance/ar/documents').query({ aging: bucket, limit: 100 }).set(auth(adminToken));
      expect(aging.status).toBe(200);
      expect(aging.body.data.some(d => d.id === target.id)).toBe(true);
      for (const d of aging.body.data) {
        const days = d.due_date ? Math.floor((Date.parse(today) - Date.parse(d.due_date)) / 86400000) : null;
        const key = (days === null || days <= 0) ? 'current' : days <= 30 ? 'd1_30' : days <= 60 ? 'd31_60' : days <= 90 ? 'd61_90' : 'd90_plus';
        expect(key).toBe(bucket);
      }
      const minRes = await request(app).get('/api/finance/ar/documents').query({ min_remaining: target.remaining, limit: 100 }).set(auth(adminToken));
      expect(minRes.status).toBe(200);
      expect(minRes.body.data.some(d => d.id === target.id)).toBe(true);
      for (const d of minRes.body.data) expect(d.remaining).toBeGreaterThanOrEqual(target.remaining);
    });

    it('创建美元应收单据并收款核销', async () => {
      const customers = await request(app).get('/api/crm/customers').set(auth(adminToken));
      const list = customers.body.data || customers.body;
      customerId = list[0].id;
      const res = await request(app).post('/api/finance/ar/documents').set(auth(adminToken)).send({
        customer_id: customerId, amount: 1000, tax_rate: 0.13, currency: 'USD', due_date: '2099-12-31',
      });
      expect(res.status).toBe(200);
      expect(res.body.total).toBe(1130);
      expect(res.body.base_total).toBe(8136);
      docId = res.body.id;
      const receipt = await request(app).post('/api/finance/ar/receipts').set(auth(adminToken)).send({
        customer_id: customerId, amount: 500, currency: 'USD', allocations: [{ document_id: docId, amount: 500 }],
      });
      expect(receipt.status).toBe(200);
      expect(receipt.body.allocations.length).toBe(1);
      const detail = await request(app).get(`/api/finance/ar/documents/${docId}`).set(auth(adminToken));
      expect(detail.body.received_amount).toBe(500);
      expect(detail.body.status).toBe('partial');
    });

    it('催收记录、核销与对账', async () => {
      const action = await request(app).post('/api/finance/ar/collections').set(auth(adminToken)).send({
        document_id: docId, action_type: 'call', result: '承诺付款', promised_amount: 630,
      });
      expect(action.status).toBe(200);
      const writeOff = await request(app).post('/api/finance/ar/write-offs').set(auth(adminToken)).send({
        document_id: docId, amount: 630, reason: '测试核销',
      });
      expect(writeOff.status).toBe(200);
      const detail = await request(app).get(`/api/finance/ar/documents/${docId}`).set(auth(adminToken));
      expect(detail.body.status).toBe('written_off');
      const rec = await request(app).post('/api/finance/ar/reconciliations').set(auth(adminToken)).send({
        customer_id: customerId, period: '2096-05', statement_amount: 2000,
      });
      expect(rec.status).toBe(200);
      const confirm = await request(app).post(`/api/finance/ar/reconciliations/${rec.body.id}/confirm`).set(auth(adminToken));
      expect(confirm.status).toBe(200);
      const collections = await request(app).get('/api/finance/ar/collections').set(auth(adminToken));
      expect(collections.status).toBe(200);
      const writeOffs = await request(app).get('/api/finance/ar/write-offs').set(auth(adminToken));
      expect(writeOffs.status).toBe(200);
    });
  });

  describe('10 出纳', () => {
    let accountId;

    it('账户列表与汇总', async () => {
      const accounts = await request(app).get('/api/finance/cash/accounts').set(auth(adminToken));
      expect(accounts.status).toBe(200);
      expect(accounts.body.length).toBeGreaterThanOrEqual(3);
      accountId = accounts.body.find(a => a.type === 'bank').id;
      const summary = await request(app).get('/api/finance/cash/summary').set(auth(adminToken));
      expect(summary.status).toBe(200);
      expect(summary.body.total_balance).toBeGreaterThan(0);
    });

    it('登记收款与付款并更新账户余额', async () => {
      const before = (await request(app).get('/api/finance/cash/accounts').set(auth(adminToken))).body.find(a => a.id === accountId).balance;
      const receipt = await request(app).post('/api/finance/cash/transactions').set(auth(adminToken)).send({
        account_id: accountId, type: 'receipt', amount: 1000, counterparty: '测试客户', notes: '测试收款',
      });
      expect(receipt.status).toBe(200);
      const afterReceipt = (await request(app).get('/api/finance/cash/accounts').set(auth(adminToken))).body.find(a => a.id === accountId).balance;
      expect(afterReceipt).toBe(Math.round((before + 1000) * 100) / 100);
      const payment = await request(app).post('/api/finance/cash/transactions').set(auth(adminToken)).send({
        account_id: accountId, type: 'payment', amount: 400, counterparty: '测试供应商', notes: '测试付款',
      });
      expect(payment.status).toBe(200);
      const afterPayment = (await request(app).get('/api/finance/cash/accounts').set(auth(adminToken))).body.find(a => a.id === accountId).balance;
      expect(afterPayment).toBe(Math.round((afterReceipt - 400) * 100) / 100);
      const insufficient = await request(app).post('/api/finance/cash/transactions').set(auth(adminToken)).send({
        account_id: accountId, type: 'payment', amount: 999999999,
      });
      expect(insufficient.status).toBe(400);
      const list = await request(app).get('/api/finance/cash/transactions').set(auth(adminToken));
      expect(list.status).toBe(200);
      expect(list.body.total).toBeGreaterThanOrEqual(6);
    });

    it('银行对账与票据管理', async () => {
      const rec = await request(app).post('/api/finance/cash/reconciliations').set(auth(adminToken)).send({
        account_id: accountId, period: '2096-06', bank_statement_balance: 123456,
      });
      expect(rec.status).toBe(200);
      expect(rec.body).toHaveProperty('difference');
      const confirm = await request(app).post(`/api/finance/cash/reconciliations/${rec.body.id}/confirm`).set(auth(adminToken));
      expect(confirm.status).toBe(200);
      const note = await request(app).post('/api/finance/cash/notes').set(auth(adminToken)).send({
        type: 'receipt', account_id: accountId, amount: 5000, drawer: '测试出票人', payee: '测试收款人',
      });
      expect(note.status).toBe(200);
      const status = await request(app).post(`/api/finance/cash/notes/${note.body.id}/status`).set(auth(adminToken)).send({ status: 'settled' });
      expect(status.status).toBe(200);
      const notes = await request(app).get('/api/finance/cash/notes').set(auth(adminToken));
      expect(notes.status).toBe(200);
      expect(notes.body.total).toBeGreaterThanOrEqual(3);
      const recs = await request(app).get('/api/finance/cash/reconciliations').set(auth(adminToken));
      expect(recs.status).toBe(200);
    });
  });

  describe('多组织隔离', () => {
    it('华东分公司只看到本组织财务云数据', async () => {
      const tasks = await request(app).get('/api/finance/shared-center/tasks').set(auth(adminToken, 'org-east'));
      expect(tasks.status).toBe(200);
      expect(tasks.body.data.every(t => t.org_id === 'org-east')).toBe(true);
      const emps = await request(app).get('/api/finance/digital-employees').set(auth(adminToken, 'org-east'));
      expect(emps.body.every(e => e.org_id === 'org-east')).toBe(true);
      const apDocs = await request(app).get('/api/finance/ap/documents').set(auth(adminToken, 'org-east'));
      expect(apDocs.body.data.every(d => d.org_id === 'org-east')).toBe(true);
      const arDocs = await request(app).get('/api/finance/ar/documents').set(auth(adminToken, 'org-east'));
      expect(arDocs.body.data.every(d => d.org_id === 'org-east')).toBe(true);
      const accounts = await request(app).get('/api/finance/cash/accounts').set(auth(adminToken, 'org-east'));
      expect(accounts.body.every(a => a.org_id === 'org-east')).toBe(true);
      const assets = await request(app).get('/api/finance/assets/assets').set(auth(adminToken, 'org-east'));
      expect(assets.body.data.every(a => a.org_id === 'org-east')).toBe(true);
    });

    it('华东分公司创建的数据不会出现在总部视图', async () => {
      const create = await request(app).post('/api/finance/shared-center/tasks').set(auth(adminToken, 'org-east')).send({ title: '华东专属任务' });
      expect(create.status).toBe(200);
      const hq = await request(app).get('/api/finance/shared-center/tasks?keyword=华东专属任务').set(auth(adminToken));
      expect(hq.body.total).toBe(0);
      const east = await request(app).get('/api/finance/shared-center/tasks?keyword=华东专属任务').set(auth(adminToken, 'org-east'));
      expect(east.body.total).toBe(1);
    });

    it('华东分公司报表与汇总按组织口径计算', async () => {
      const summary = await request(app).get('/api/finance/cash/summary').set(auth(adminToken, 'org-east'));
      expect(summary.status).toBe(200);
      expect(summary.body.accounts_count).toBe(1);
      const apSummary = await request(app).get('/api/finance/ap/summary').set(auth(adminToken, 'org-east'));
      expect(apSummary.body.documents_count).toBe(1);
      const arSummary = await request(app).get('/api/finance/ar/summary').set(auth(adminToken, 'org-east'));
      expect(arSummary.body.documents_count).toBe(1);
    });
  });
});
