/**
 * 自然语言取数（白名单模板）测试
 * 覆盖：各意图命中、结果结构、未命中示例、参数校验、权限裁剪与 v1 兼容
 */
const request = require('supertest');

process.env.JWT_SECRET = 'test-jwt-secret-key-at-least-32-characters-long';

const app = require('../app');

async function login(username) {
  const res = await request(app).post('/api/auth/login').send({ username, password: 'Admin@123' });
  return res.body.token;
}

describe('自然语言取数', () => {
  let adminToken;
  let salesToken;

  beforeAll(async () => {
    adminToken = await login('admin');
    salesToken = await login('chenjun');
  });

  const ask = (question, token = adminToken) => request(app)
    .post('/api/insights/query')
    .set('Authorization', `Bearer ${token}`)
    .send({ question });

  const cases = [
    ['哪些产品需要补货？', 'low_stock'],
    ['逾期应收有多少？主要欠款客户是谁？', 'overdue_receivables'],
    ['现金余额和资金头寸如何？', 'cash_position'],
    ['库存总价值是多少？', 'inventory_value'],
    ['销量最好的产品是什么？', 'product_sales'],
    ['销售漏斗转化情况怎么样？', 'sales_funnel'],
    ['Top 客户有哪些？', 'top_customers'],
    ['客户区域分布如何？', 'customer_region'],
    ['本月销售额和支出情况如何？', 'monthly_sales'],
    ['哪些项目存在延期风险？', 'project_risk'],
    ['各部门有多少人？', 'dept_headcount'],
    ['采购订单各状态数量？', 'purchase_status'],
  ];

  it.each(cases)('问题「%s」应命中意图 %s', async (question, intent) => {
    const res = await ask(question);
    expect(res.status).toBe(200);
    expect(res.body.matched).toBe(true);
    expect(res.body.intent).toBe(intent);
    expect(res.body.title).toBeTruthy();
    expect(res.body.summary).toBeTruthy();
    expect(Array.isArray(res.body.columns)).toBe(true);
    expect(Array.isArray(res.body.rows)).toBe(true);
    expect(res.body.chart).toHaveProperty('type');
    expect(res.body.chart).toHaveProperty('xKey');
    expect(Array.isArray(res.body.chart.series)).toBe(true);
  });

  it('低库存模板应返回补货建议与预计成本', async () => {
    const res = await ask('哪些产品需要补货？');
    expect(res.body.rows.length).toBeGreaterThan(0);
    expect(res.body.rows[0]).toHaveProperty('suggested_qty');
    expect(res.body.rows[0].suggested_qty).toBeGreaterThan(0);
    expect(res.body.rows[0]).toHaveProperty('estimated_cost');
  });

  it('未命中模板时返回示例问题', async () => {
    const res = await ask('今天天气怎么样？');
    expect(res.status).toBe(200);
    expect(res.body.matched).toBe(false);
    expect(Array.isArray(res.body.suggestions)).toBe(true);
    expect(res.body.suggestions.length).toBeGreaterThan(0);
  });

  it('空问题返回 400', async () => {
    const res = await ask('   ');
    expect(res.status).toBe(400);
  });

  it('超长问题返回 400', async () => {
    const res = await ask('库存'.repeat(150));
    expect(res.status).toBe(400);
  });

  it('销售经理查询财务数据应返回 403', async () => {
    const res = await ask('逾期应收有多少？', salesToken);
    expect(res.status).toBe(403);
  });

  it('销售经理可以查询销售漏斗', async () => {
    const res = await ask('销售漏斗转化情况怎么样？', salesToken);
    expect(res.status).toBe(200);
    expect(res.body.matched).toBe(true);
    expect(res.body.intent).toBe('sales_funnel');
  });

  it('普通员工无权查询任何业务数据', async () => {
    const token = await login('zhaoming');
    const res = await ask('哪些产品需要补货？', token);
    expect(res.status).toBe(403);
  });

  it('应该拒绝未认证请求', async () => {
    const res = await request(app).post('/api/insights/query').send({ question: '哪些产品需要补货？' });
    expect(res.status).toBe(401);
  });

  it('应支持 /api/v1 版本化路径', async () => {
    const res = await request(app)
      .post('/api/v1/insights/query')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ question: '哪些产品需要补货？' });
    expect(res.status).toBe(200);
    expect(res.body.matched).toBe(true);
  });
});
