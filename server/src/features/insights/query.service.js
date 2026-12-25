/**
 * 自然语言取数（白名单模板）
 *
 * 不依赖大模型：把常见经营问题映射到预定义、参数化的查询模板，
 * 每个模板绑定模块权限与数据范围，返回可直接渲染的表格与图表数据。
 * 未命中模板时返回示例问题，避免自由生成 SQL 带来的注入与越权风险。
 */
const { scopeFilter } = require('../../utils/scope');

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

function hasModuleAccess(authz, module) {
  if (!authz) return false;
  if (authz.isSuperAdmin) return true;
  return (authz.permissions || []).some(p => p === '*' || p === module || p === `${module}.*`);
}

function httpError(status, message, code) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  return err;
}

function addDays(dateStr, days) {
  const d = new Date(`${dateStr}T00:00:00`);
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const SUGGESTIONS = [
  '哪些产品需要补货？',
  '逾期应收有多少？主要欠款客户是谁？',
  '本月销售额和支出情况如何？',
  '销售漏斗转化情况怎么样？',
  'Top 客户有哪些？',
  '哪些项目存在延期风险？',
  '各部门有多少人？',
  '库存总价值是多少？',
  '采购订单各状态数量？',
  '销量最好的产品是什么？',
];

const INTENTS = [
  {
    id: 'low_stock',
    module: 'inventory',
    title: '低库存与补货建议',
    match: /(低库存|安全库存|缺货|断货|补货|库存不足|库存预警)/,
    run(db) {
      const rows = db.prepare(
        `SELECT p.code, p.name, p.stock_qty, p.min_stock, p.max_stock, p.unit, p.cost_price, s.name AS supplier_name
         FROM products p LEFT JOIN suppliers s ON s.id = p.supplier_id
         WHERE p.status = 'active' AND p.stock_qty <= p.min_stock
         ORDER BY (p.stock_qty - p.min_stock) ASC LIMIT 20`
      ).all();
      const mapped = rows.map(r => {
        const target = Math.max(r.min_stock * 2, r.min_stock + 1);
        const cap = r.max_stock > 0 ? Math.min(target, r.max_stock) : target;
        const suggested = Math.max(1, Math.ceil(cap - r.stock_qty));
        return { ...r, suggested_qty: suggested, estimated_cost: round2(suggested * (r.cost_price || 0)) };
      });
      const totalCost = round2(mapped.reduce((a, r) => a + r.estimated_cost, 0));
      return {
        summary: mapped.length > 0
          ? `共 ${mapped.length} 个产品低于安全库存，建议补货 ${mapped.reduce((a, r) => a + r.suggested_qty, 0)} 件，预计采购成本 ¥${totalCost.toLocaleString()}。`
          : '当前没有低于安全库存的产品。',
        columns: [
          { key: 'name', label: '产品' },
          { key: 'code', label: '编码' },
          { key: 'stock_qty', label: '当前库存' },
          { key: 'min_stock', label: '安全库存' },
          { key: 'suggested_qty', label: '建议补货' },
          { key: 'estimated_cost', label: '预计成本', type: 'money' },
        ],
        rows: mapped,
        chart: { type: 'bar', xKey: 'name', series: [{ key: 'stock_qty', label: '当前库存' }, { key: 'min_stock', label: '安全库存' }] },
      };
    },
  },
  {
    id: 'overdue_receivables',
    module: 'finance',
    title: '逾期应收与欠款客户',
    match: /(逾期|催收|欠款|回款|应收)/,
    run(db, req) {
      const s = scopeFilter(req, { ownerColumns: 'i.created_by', orgColumn: 'i.org_id' });
      const totals = db.prepare(
        `SELECT COALESCE(SUM(i.total - i.paid_amount), 0) AS amount, COUNT(*) AS count
         FROM invoices i WHERE i.type = 'sales' AND i.status != 'paid'
           AND i.due_date IS NOT NULL AND i.due_date < date('now')${s.sql}`
      ).get(...s.params);
      const rows = db.prepare(
        `SELECT c.name, COALESCE(SUM(i.total - i.paid_amount), 0) AS amount, COUNT(*) AS count, MIN(i.due_date) AS oldest_due
         FROM invoices i JOIN customers c ON c.id = i.customer_id
         WHERE i.type = 'sales' AND i.status != 'paid'
           AND i.due_date IS NOT NULL AND i.due_date < date('now')${s.sql}
         GROUP BY c.id ORDER BY amount DESC LIMIT 10`
      ).all(...s.params).map(r => ({ ...r, amount: round2(r.amount) }));
      return {
        summary: totals.count > 0
          ? `逾期应收 ¥${round2(totals.amount).toLocaleString()}，涉及 ${totals.count} 张发票、${rows.length} 家客户；欠款最多的是「${rows[0].name}」（¥${rows[0].amount.toLocaleString()}）。`
          : '当前没有逾期应收发票。',
        columns: [
          { key: 'name', label: '客户' },
          { key: 'amount', label: '未回款金额', type: 'money' },
          { key: 'count', label: '发票数' },
          { key: 'oldest_due', label: '最早到期日' },
        ],
        rows,
        chart: { type: 'bar', xKey: 'name', series: [{ key: 'amount', label: '未回款金额' }] },
      };
    },
  },
  {
    id: 'cash_position',
    module: 'finance',
    title: '现金与资金头寸',
    match: /(现金|银行存款|资金|余额|头寸)/,
    run(db, req) {
      const accounts = db.prepare("SELECT code, name, balance FROM accounts WHERE code IN ('1001', '1002') ORDER BY code").all();
      const s = scopeFilter(req, { ownerColumns: 'i.created_by', orgColumn: 'i.org_id' });
      const receivables = db.prepare(
        `SELECT COALESCE(SUM(i.total - i.paid_amount), 0) AS amount FROM invoices i WHERE i.type = 'sales' AND i.status != 'paid'${s.sql}`
      ).get(...s.params).amount;
      const payables = db.prepare(
        `SELECT COALESCE(SUM(i.total - i.paid_amount), 0) AS amount FROM invoices i WHERE i.type = 'purchase' AND i.status != 'paid'${s.sql}`
      ).get(...s.params).amount;
      const cash = round2(accounts.find(a => a.code === '1001')?.balance || 0);
      const bank = round2(accounts.find(a => a.code === '1002')?.balance || 0);
      const rows = accounts.map(a => ({ name: a.name, balance: round2(a.balance) }));
      return {
        summary: `库存现金 ¥${cash.toLocaleString()}，银行存款 ¥${bank.toLocaleString()}，应收 ¥${round2(receivables).toLocaleString()}，应付 ¥${round2(payables).toLocaleString()}，净头寸 ¥${round2(cash + bank + receivables - payables).toLocaleString()}。`,
        columns: [{ key: 'name', label: '科目' }, { key: 'balance', label: '余额', type: 'money' }],
        rows,
        chart: { type: 'bar', xKey: 'name', series: [{ key: 'balance', label: '余额' }] },
      };
    },
  },
  {
    id: 'inventory_value',
    module: 'inventory',
    title: '库存价值与分类',
    match: /(库存价值|库存金额|库存总|库存成本|积压|库存分布)/,
    run(db) {
      const rows = db.prepare(
        `SELECT COALESCE(category, '未分类') AS category, COUNT(*) AS count,
                COALESCE(SUM(stock_qty), 0) AS qty, COALESCE(SUM(stock_qty * cost_price), 0) AS value
         FROM products WHERE status = 'active' GROUP BY category ORDER BY value DESC`
      ).all().map(r => ({ ...r, value: round2(r.value) }));
      const total = round2(rows.reduce((a, r) => a + r.value, 0));
      return {
        summary: `库存总价值 ¥${total.toLocaleString()}，共 ${rows.reduce((a, r) => a + r.count, 0)} 个 SKU；${rows[0] ? `「${rows[0].category}」占比最高（¥${rows[0].value.toLocaleString()}）。` : ''}`,
        columns: [
          { key: 'category', label: '分类' },
          { key: 'count', label: '产品数' },
          { key: 'qty', label: '库存数量' },
          { key: 'value', label: '库存价值', type: 'money' },
        ],
        rows,
        chart: { type: 'bar', xKey: 'category', series: [{ key: 'value', label: '库存价值' }] },
      };
    },
  },
  {
    id: 'product_sales',
    module: 'crm',
    title: '产品销量排行',
    match: /(销量|畅销|卖得最好|产品销售|热销)/,
    run(db, req) {
      const s = scopeFilter(req, { ownerColumns: 'so.created_by', orgColumn: 'so.org_id' });
      const rows = db.prepare(
        `SELECT p.name, p.code, COALESCE(SUM(soi.quantity), 0) AS qty, COALESCE(SUM(soi.amount), 0) AS amount
         FROM sales_order_items soi
         JOIN sales_orders so ON so.id = soi.order_id
         JOIN products p ON p.id = soi.product_id
         WHERE so.status IN ('shipped', 'closed')${s.sql}
         GROUP BY p.id ORDER BY qty DESC LIMIT 10`
      ).all(...s.params).map(r => ({ ...r, amount: round2(r.amount) }));
      return {
        summary: rows.length > 0
          ? `按已发货/已关闭销售订单统计，销量第一的是「${rows[0].name}」（${rows[0].qty} 件，¥${rows[0].amount.toLocaleString()}）。`
          : '暂无已发货或已关闭的销售订单数据。',
        columns: [
          { key: 'name', label: '产品' },
          { key: 'code', label: '编码' },
          { key: 'qty', label: '销量' },
          { key: 'amount', label: '销售额', type: 'money' },
        ],
        rows,
        chart: { type: 'bar', xKey: 'name', series: [{ key: 'qty', label: '销量' }] },
      };
    },
  },
  {
    id: 'sales_funnel',
    module: 'crm',
    title: '销售漏斗与线索转化',
    match: /(漏斗|线索|转化|商机|赢单)/,
    run(db, req) {
      const s = scopeFilter(req, { ownerColumns: 'l.owner_id', orgColumn: 'l.org_id' });
      const raw = db.prepare(
        `SELECT l.stage, COUNT(*) AS count, COALESCE(SUM(l.amount), 0) AS amount
         FROM sales_leads l WHERE 1 = 1${s.sql} GROUP BY l.stage`
      ).all(...s.params);
      const map = new Map(raw.map(r => [r.stage, r]));
      const labels = { lead: '线索', qualified: '意向', proposal: '方案', negotiation: '商谈', won: '赢单', lost: '失单' };
      const rows = ['lead', 'qualified', 'proposal', 'negotiation', 'won', 'lost']
        .map(stage => ({ stage: labels[stage], count: map.get(stage)?.count || 0, amount: round2(map.get(stage)?.amount || 0) }))
        .filter(r => r.count > 0);
      const total = raw.reduce((a, r) => a + r.count, 0);
      const won = map.get('won')?.count || 0;
      const rate = total > 0 ? round2((won / total) * 100) : 0;
      return {
        summary: `线索共 ${total} 条，赢单 ${won} 条，整体转化率 ${rate}%。`,
        columns: [
          { key: 'stage', label: '阶段' },
          { key: 'count', label: '数量' },
          { key: 'amount', label: '金额', type: 'money' },
        ],
        rows,
        chart: { type: 'bar', xKey: 'stage', series: [{ key: 'count', label: '数量' }] },
      };
    },
  },
  {
    id: 'top_customers',
    module: 'crm',
    title: 'Top 客户',
    match: /(top\s*客户|大客户|客户排名|客户贡献|重点客户|客户.*排行)/i,
    run(db, req) {
      const s = scopeFilter(req, { ownerColumns: 'c.owner_id', orgColumn: 'c.org_id' });
      const rows = db.prepare(
        `SELECT c.name, c.industry, c.credit_level, c.annual_value
         FROM customers c WHERE c.status = 'active'${s.sql}
         ORDER BY c.annual_value DESC LIMIT 10`
      ).all(...s.params).map(r => ({ ...r, annual_value: round2(r.annual_value) }));
      return {
        summary: rows.length > 0
          ? `年度价值最高的客户是「${rows[0].name}」（¥${rows[0].annual_value.toLocaleString()}），前 ${rows.length} 名合计 ¥${round2(rows.reduce((a, r) => a + r.annual_value, 0)).toLocaleString()}。`
          : '暂无客户数据。',
        columns: [
          { key: 'name', label: '客户' },
          { key: 'industry', label: '行业' },
          { key: 'credit_level', label: '信用等级' },
          { key: 'annual_value', label: '年度价值', type: 'money' },
        ],
        rows,
        chart: { type: 'bar', xKey: 'name', series: [{ key: 'annual_value', label: '年度价值' }] },
      };
    },
  },
  {
    id: 'customer_region',
    module: 'crm',
    title: '客户区域分布',
    match: /(区域|地区|省份|城市|地域)/,
    run(db, req) {
      const s = scopeFilter(req, { ownerColumns: 'c.owner_id', orgColumn: 'c.org_id' });
      const rows = db.prepare(
        `SELECT COALESCE(c.province, '未知') AS province, COUNT(*) AS count, COALESCE(SUM(c.annual_value), 0) AS annual_value
         FROM customers c WHERE c.status = 'active'${s.sql}
         GROUP BY c.province ORDER BY count DESC`
      ).all(...s.params).map(r => ({ ...r, annual_value: round2(r.annual_value) }));
      return {
        summary: rows.length > 0
          ? `客户覆盖 ${rows.length} 个省份，${rows[0].province} 最多（${rows[0].count} 家）。`
          : '暂无客户区域数据。',
        columns: [
          { key: 'province', label: '省份' },
          { key: 'count', label: '客户数' },
          { key: 'annual_value', label: '年度价值', type: 'money' },
        ],
        rows,
        chart: { type: 'bar', xKey: 'province', series: [{ key: 'count', label: '客户数' }] },
      };
    },
  },
  {
    id: 'monthly_sales',
    module: 'finance',
    title: '近 6 个月收支',
    match: /(销售额|销售收入|收入|营收|开票|利润|收支|本月销售|销售趋势|销售情况)/,
    run(db, req) {
      const s = scopeFilter(req, { ownerColumns: 'i.created_by', orgColumn: 'i.org_id' });
      const rows = db.prepare(
        `SELECT strftime('%Y-%m', i.created_at) AS month,
                COALESCE(SUM(CASE WHEN i.type = 'sales' THEN i.total ELSE 0 END), 0) AS income,
                COALESCE(SUM(CASE WHEN i.type = 'purchase' THEN i.total ELSE 0 END), 0) AS expense
         FROM invoices i
         WHERE i.created_at >= date('now', 'start of month', '-5 months')${s.sql}
         GROUP BY month ORDER BY month`
      ).all(...s.params).map(r => ({ ...r, income: round2(r.income), expense: round2(r.expense) }));
      const income = round2(rows.reduce((a, r) => a + r.income, 0));
      const expense = round2(rows.reduce((a, r) => a + r.expense, 0));
      return {
        summary: `近 6 个月累计开票收入 ¥${income.toLocaleString()}，支出 ¥${expense.toLocaleString()}，净额 ¥${round2(income - expense).toLocaleString()}。`,
        columns: [
          { key: 'month', label: '月份' },
          { key: 'income', label: '收入', type: 'money' },
          { key: 'expense', label: '支出', type: 'money' },
        ],
        rows,
        chart: { type: 'line', xKey: 'month', series: [{ key: 'income', label: '收入' }, { key: 'expense', label: '支出' }] },
      };
    },
  },
  {
    id: 'project_risk',
    module: 'projects',
    title: '项目进度与延期风险',
    match: /(项目|延期|进度|里程碑)/,
    run(db, req) {
      const s = scopeFilter(req, { ownerColumns: 'p.manager_id', orgColumn: 'p.org_id' });
      const rows = db.prepare(
        `SELECT p.name, p.status, p.progress, p.end_date, p.budget, p.actual_cost
         FROM projects p WHERE p.status IN ('planning', 'in_progress')${s.sql}
         ORDER BY p.end_date ASC LIMIT 20`
      ).all(...s.params);
      const today = new Date().toISOString().slice(0, 10);
      const nearDate = addDays(today, 30);
      const mapped = rows.map(p => ({
        ...p,
        risk: p.end_date && p.end_date < today ? '已逾期' : (p.end_date && p.end_date <= nearDate && p.progress < 80 ? '临期' : '正常'),
      }));
      const overdue = mapped.filter(p => p.risk === '已逾期').length;
      const near = mapped.filter(p => p.risk === '临期').length;
      return {
        summary: `进行中/规划中项目 ${rows.length} 个，其中已逾期 ${overdue} 个、30 天内临期 ${near} 个。`,
        columns: [
          { key: 'name', label: '项目' },
          { key: 'status', label: '状态' },
          { key: 'progress', label: '进度' },
          { key: 'end_date', label: '截止日' },
          { key: 'risk', label: '风险' },
        ],
        rows: mapped,
        chart: { type: 'bar', xKey: 'name', series: [{ key: 'progress', label: '进度' }] },
      };
    },
  },
  {
    id: 'dept_headcount',
    module: 'hr',
    title: '部门人数分布',
    match: /(员工|人数|部门|编制|人力|招聘)/,
    run(db, req) {
      const s = scopeFilter(req, { deptColumn: 'e.department_id' });
      const rows = db.prepare(
        `SELECT COALESCE(d.name, '未分配') AS department, COUNT(*) AS count
         FROM employees e LEFT JOIN departments d ON d.id = e.department_id
         WHERE e.status = 'active'${s.sql}
         GROUP BY e.department_id ORDER BY count DESC`
      ).all(...s.params);
      const total = rows.reduce((a, r) => a + r.count, 0);
      return {
        summary: `在职员工 ${total} 人，${rows[0] ? `「${rows[0].department}」人数最多（${rows[0].count} 人）。` : ''}`,
        columns: [{ key: 'department', label: '部门' }, { key: 'count', label: '人数' }],
        rows,
        chart: { type: 'bar', xKey: 'department', series: [{ key: 'count', label: '人数' }] },
      };
    },
  },
  {
    id: 'purchase_status',
    module: 'inventory',
    title: '采购订单状态分布',
    match: /(采购|供应商|采购单)/,
    run(db) {
      const raw = db.prepare(
        `SELECT status, COUNT(*) AS count, COALESCE(SUM(total_amount), 0) AS amount
         FROM purchase_orders GROUP BY status ORDER BY count DESC`
      ).all();
      const labels = { draft: '草稿', pending: '待审批', approved: '已审批', received: '已收货', cancelled: '已取消' };
      const rows = raw.map(r => ({ status: labels[r.status] || r.status, count: r.count, amount: round2(r.amount) }));
      const total = rows.reduce((a, r) => a + r.count, 0);
      const amount = round2(rows.reduce((a, r) => a + r.amount, 0));
      return {
        summary: `采购订单共 ${total} 张，总金额 ¥${amount.toLocaleString()}。`,
        columns: [
          { key: 'status', label: '状态' },
          { key: 'count', label: '数量' },
          { key: 'amount', label: '金额', type: 'money' },
        ],
        rows,
        chart: { type: 'bar', xKey: 'status', series: [{ key: 'count', label: '数量' }] },
      };
    },
  },
];

function runQuery(db, req, question) {
  const q = String(question || '').trim();
  if (!q) throw httpError(400, '请输入要查询的问题', 10010000001);
  if (q.length > 200) throw httpError(400, '问题过长，请控制在 200 字以内', 10010000001);
  const intent = INTENTS.find(item => item.match.test(q));
  if (!intent) {
    return { matched: false, question: q, suggestions: SUGGESTIONS };
  }
  if (!hasModuleAccess(req.authz, intent.module)) {
    throw httpError(403, `无权查询「${intent.title}」相关数据`, 10010000203);
  }
  const data = intent.run(db, req);
  return {
    matched: true,
    intent: intent.id,
    module: intent.module,
    title: intent.title,
    question: q,
    ...data,
  };
}

module.exports = { runQuery, INTENTS, SUGGESTIONS };
