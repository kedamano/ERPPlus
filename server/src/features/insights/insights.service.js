/**
 * AI 经营洞察引擎
 *
 * 不依赖外部大模型即可产出可执行的经营洞察：现金流、应收账龄、库存健康、
 * 销售漏斗、项目交付与组织效能。所有指标均从实时业务表计算，并按调用者的
 * 模块权限与数据范围过滤，避免越权泄露。
 *
 * 输出结构：
 *   { generatedAt, health, summary, insights, forecast, finance, inventory, crm, projects, hr }
 * 其中无权限的模块对应字段为 null。
 */
const { v4: uuidv4 } = require('uuid');
const { scopeFilter } = require('../../utils/scope');

const SEVERITY_RANK = { critical: 0, warning: 1, opportunity: 2, info: 3 };
const SEVERITY_LABEL = { critical: '紧急', warning: '风险', opportunity: '机会', info: '提示' };

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const clamp = (n, min = 0, max = 100) => Math.max(min, Math.min(max, n));

function monthKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

function lastMonths(count, from = new Date()) {
  const keys = [];
  for (let i = count - 1; i >= 0; i--) {
    keys.push(monthKey(new Date(from.getFullYear(), from.getMonth() - i, 1)));
  }
  return keys;
}

function nextMonths(count, from = new Date()) {
  const keys = [];
  for (let i = 1; i <= count; i++) {
    keys.push(monthKey(new Date(from.getFullYear(), from.getMonth() + i, 1)));
  }
  return keys;
}

/** 最小二乘线性回归预测（对负值截断为 0） */
function linearForecast(values, periods = 3) {
  const n = values.length;
  if (n === 0) return Array.from({ length: periods }, () => 0);
  if (n === 1) return Array.from({ length: periods }, () => round2(values[0]));
  const xs = values.map((_, i) => i);
  const meanX = xs.reduce((a, b) => a + b, 0) / n;
  const meanY = values.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    num += (xs[i] - meanX) * (values[i] - meanY);
    den += (xs[i] - meanX) ** 2;
  }
  const slope = den === 0 ? 0 : num / den;
  const intercept = meanY - slope * meanX;
  return Array.from({ length: periods }, (_, k) => round2(Math.max(0, intercept + slope * (n + k))));
}

function pctChange(current, previous) {
  if (!previous) return current > 0 ? 100 : 0;
  return round2(((current - previous) / previous) * 100);
}

function buildInsights(db, req) {
  const authz = req.authz || { permissions: [], dataScope: 'self', isSuperAdmin: false };
  const can = (perm) => authz.isSuperAdmin || (authz.permissions || []).some(p => p === '*' || p === perm || p === `${perm}.*`);
  const access = {
    finance: can('finance'),
    inventory: can('inventory'),
    crm: can('crm'),
    projects: can('projects'),
    hr: can('hr'),
  };
  const scope = (options) => scopeFilter(req, options);
  const orgId = req.orgId || 'org-hq';

  const insights = [];
  const push = (item) => {
    insights.push({
      confidence: 0.9,
      impact: 0,
      ...item,
      severityLabel: SEVERITY_LABEL[item.severity] || item.severity,
    });
  };

  const now = new Date();
  const months12 = lastMonths(12, now);
  const forecastMonths = nextMonths(3, now);

  let finance = null;
  let inventory = null;
  let crm = null;
  let projects = null;
  let hr = null;

  // ===================== 财务 =====================
  if (access.finance) {
    const s = scope({ ownerColumns: 'i.created_by', orgColumn: 'i.org_id' });
    const receivables = db.prepare(
      `SELECT COALESCE(SUM(COALESCE(NULLIF(i.base_total,0), i.total) - i.paid_amount * COALESCE(i.exchange_rate,1)), 0) AS amount, COUNT(*) AS count
       FROM invoices i WHERE i.type = 'sales' AND i.status != 'paid'${s.sql}`
    ).get(...s.params);
    const payables = db.prepare(
      `SELECT COALESCE(SUM(COALESCE(NULLIF(i.base_total,0), i.total) - i.paid_amount * COALESCE(i.exchange_rate,1)), 0) AS amount, COUNT(*) AS count
       FROM invoices i WHERE i.type = 'purchase' AND i.status != 'paid'${s.sql}`
    ).get(...s.params);
    const overdue = db.prepare(
      `SELECT COALESCE(SUM(COALESCE(NULLIF(i.base_total,0), i.total) - i.paid_amount * COALESCE(i.exchange_rate,1)), 0) AS amount, COUNT(*) AS count
       FROM invoices i WHERE i.type = 'sales' AND i.status != 'paid'
         AND i.due_date IS NOT NULL AND i.due_date < date('now')${s.sql}`
    ).get(...s.params);

    const agingRows = db.prepare(
      `SELECT CASE
          WHEN i.due_date IS NULL OR i.due_date >= date('now') THEN 'current'
          WHEN CAST(julianday('now') - julianday(i.due_date) AS INTEGER) <= 30 THEN '1_30'
          WHEN CAST(julianday('now') - julianday(i.due_date) AS INTEGER) <= 60 THEN '31_60'
          WHEN CAST(julianday('now') - julianday(i.due_date) AS INTEGER) <= 90 THEN '61_90'
          ELSE '90_plus' END AS bucket,
        COALESCE(SUM(COALESCE(NULLIF(i.base_total,0), i.total) - i.paid_amount * COALESCE(i.exchange_rate,1)), 0) AS amount,
        COUNT(*) AS count
       FROM invoices i WHERE i.type = 'sales' AND i.status != 'paid'${s.sql}
       GROUP BY bucket`
    ).all(...s.params);
    const aging = { current: { amount: 0, count: 0 }, '1_30': { amount: 0, count: 0 }, '31_60': { amount: 0, count: 0 }, '61_90': { amount: 0, count: 0 }, '90_plus': { amount: 0, count: 0 } };
    for (const row of agingRows) {
      if (aging[row.bucket]) aging[row.bucket] = { amount: round2(row.amount), count: row.count };
    }

    const trendRows = db.prepare(
      `SELECT strftime('%Y-%m', i.created_at) AS month,
              COALESCE(SUM(CASE WHEN i.type = 'sales' THEN COALESCE(NULLIF(i.base_total,0), i.total) ELSE 0 END), 0) AS income,
              COALESCE(SUM(CASE WHEN i.type = 'purchase' THEN COALESCE(NULLIF(i.base_total,0), i.total) ELSE 0 END), 0) AS expense
       FROM invoices i
       WHERE i.created_at >= date('now', 'start of month', '-11 months')${s.sql}
       GROUP BY month ORDER BY month`
    ).all(...s.params);
    const trendMap = new Map(trendRows.map(r => [r.month, r]));
    const monthly = months12.map(m => {
      const row = trendMap.get(m);
      const income = round2(row?.income || 0);
      const expense = round2(row?.expense || 0);
      return { month: m, income, expense, net: round2(income - expense) };
    });

    const topDebtors = db.prepare(
      `SELECT c.id, c.name, c.credit_level,
              COALESCE(SUM(COALESCE(NULLIF(i.base_total,0), i.total) - i.paid_amount * COALESCE(i.exchange_rate,1)), 0) AS amount,
              COUNT(*) AS count, MIN(i.due_date) AS oldest_due
       FROM invoices i JOIN customers c ON c.id = i.customer_id
       WHERE i.type = 'sales' AND i.status != 'paid'
         AND i.due_date IS NOT NULL AND i.due_date < date('now')${s.sql}
       GROUP BY c.id ORDER BY amount DESC LIMIT 5`
    ).all(...s.params).map(r => ({ ...r, amount: round2(r.amount) }));

    const accounts = db.prepare("SELECT code, balance FROM accounts WHERE code IN ('1001', '1002')").all();
    const cash = round2(accounts.find(a => a.code === '1001')?.balance || 0);
    const bank = round2(accounts.find(a => a.code === '1002')?.balance || 0);

    const recentIncome = monthly.slice(-6).map(m => m.income);
    const recentExpense = monthly.slice(-6).map(m => m.expense);
    const incomeForecast = linearForecast(recentIncome, 3);
    const expenseForecast = linearForecast(recentExpense, 3);
    const forecast = forecastMonths.map((month, i) => ({
      month,
      income: incomeForecast[i],
      expense: expenseForecast[i],
      net: round2(incomeForecast[i] - expenseForecast[i]),
    }));

    const last3Income = monthly.slice(-3).reduce((a, m) => a + m.income, 0);
    const prev3Income = monthly.slice(-6, -3).reduce((a, m) => a + m.income, 0);
    const incomeChangePct = pctChange(last3Income, prev3Income);

    const last3Expense = monthly.slice(-3).reduce((a, m) => a + m.expense, 0);
    const prev3Expense = monthly.slice(-6, -3).reduce((a, m) => a + m.expense, 0);
    const expenseChangePct = pctChange(last3Expense, prev3Expense);

    const avgMonthlyExpense = recentExpense.filter(v => v > 0).length > 0
      ? recentExpense.reduce((a, b) => a + b, 0) / recentExpense.filter(v => v > 0).length
      : 0;
    const runwayMonths = avgMonthlyExpense > 0 ? round2((cash + bank) / avgMonthlyExpense) : null;

    const totalIncome = monthly.reduce((a, m) => a + m.income, 0);
    const totalExpense = monthly.reduce((a, m) => a + m.expense, 0);
    const netMargin = totalIncome > 0 ? round2(((totalIncome - totalExpense) / totalIncome) * 100) : null;

    finance = {
      cash, bank, cashPosition: round2(cash + bank),
      receivables: round2(receivables.amount), receivablesCount: receivables.count,
      payables: round2(payables.amount), payablesCount: payables.count,
      overdueReceivables: round2(overdue.amount), overdueCount: overdue.count,
      aging, topDebtors, monthly, forecast,
      incomeChangePct, expenseChangePct, runwayMonths, netMargin,
      netPosition: round2(cash + bank + receivables.amount - payables.amount),
    };

    if (overdue.amount > 0) {
      const top = topDebtors[0];
      const oldestDays = top?.oldest_due
        ? Math.max(0, Math.floor((Date.now() - new Date(top.oldest_due).getTime()) / 86400000))
        : 0;
      push({
        id: 'finance-overdue-receivables',
        severity: overdue.amount >= 100000 || overdue.count >= 3 ? 'critical' : 'warning',
        category: 'finance',
        module: 'finance',
        title: `应收账款逾期 ¥${overdue.amount.toLocaleString()}，涉及 ${overdue.count} 张发票`,
        summary: top
          ? `主要欠款方为「${top.name}」（¥${top.amount.toLocaleString()}），最长逾期约 ${oldestDays} 天。`
          : `共有 ${overdue.count} 张应收发票已过到期日。`,
        metric: { label: '逾期应收', value: round2(overdue.amount), unit: '¥' },
        recommendation: top
          ? `优先催收「${top.name}」等客户；对逾期超过 60 天的客户建议暂停赊销并启动信用复核。`
          : '尽快联系欠款客户确认回款计划，避免账龄继续恶化。',
        action: { label: '查看应收账款', path: '/finance?tab=sales' },
        impact: round2(overdue.amount),
        confidence: 0.95,
      });
    }

    if (aging['90_plus'].amount > 0) {
      push({
        id: 'finance-long-aging',
        severity: aging['90_plus'].amount >= 50000 ? 'critical' : 'warning',
        category: 'finance',
        module: 'finance',
        title: `90 天以上长账龄应收 ¥${aging['90_plus'].amount.toLocaleString()}`,
        summary: `共 ${aging['90_plus'].count} 张发票账龄超过 90 天，回收难度显著上升。`,
        metric: { label: '90 天以上应收', value: aging['90_plus'].amount, unit: '¥' },
        recommendation: '建议逐笔核实欠款原因，必要时通过法务或第三方催收介入，并计提坏账准备。',
        action: { label: '查看账龄明细', path: '/finance?tab=sales' },
        impact: aging['90_plus'].amount,
        confidence: 0.92,
      });
    }

    if (runwayMonths !== null && runwayMonths < 6) {
      push({
        id: 'finance-cash-runway',
        severity: runwayMonths < 3 ? 'critical' : 'warning',
        category: 'finance',
        module: 'finance',
        title: `现金储备仅可支撑 ${runwayMonths.toFixed(1)} 个月`,
        summary: `当前现金及银行存款合计 ¥${(cash + bank).toLocaleString()}，近 6 个月月均支出约 ¥${Math.round(avgMonthlyExpense).toLocaleString()}。`,
        metric: { label: '现金可支撑月数', value: runwayMonths, unit: '月' },
        recommendation: '加速应收账款回收、延后非必要资本开支，将现金储备提升至 6 个月安全线以上。',
        action: { label: '查看财务概览', path: '/finance?tab=dashboard' },
        impact: round2(avgMonthlyExpense * Math.max(0, 6 - runwayMonths)),
        confidence: 0.85,
      });
    }

    if (prev3Income > 0 && incomeChangePct <= -15) {
      push({
        id: 'finance-revenue-drop',
        severity: incomeChangePct <= -30 ? 'critical' : 'warning',
        category: 'finance',
        module: 'finance',
        title: `近 3 个月收入环比下降 ${Math.abs(incomeChangePct)}%`,
        summary: `近 3 个月开票收入 ¥${last3Income.toLocaleString()}，上一周期为 ¥${prev3Income.toLocaleString()}。`,
        metric: { label: '收入环比', value: incomeChangePct, unit: '%' },
        recommendation: '复盘大额订单与客户流失原因，结合销售漏斗瓶颈制定回款与签约冲刺计划。',
        action: { label: '查看商业智能', path: '/analytics' },
        impact: round2(Math.max(0, prev3Income - last3Income)),
        confidence: 0.88,
      });
    } else if (prev3Income > 0 && incomeChangePct >= 15) {
      push({
        id: 'finance-revenue-growth',
        severity: 'opportunity',
        category: 'finance',
        module: 'finance',
        title: `近 3 个月收入环比增长 ${incomeChangePct}%`,
        summary: `近 3 个月开票收入 ¥${last3Income.toLocaleString()}，高于上一周期的 ¥${prev3Income.toLocaleString()}。`,
        metric: { label: '收入环比', value: incomeChangePct, unit: '%' },
        recommendation: '趁势加大高毛利产品备货与重点客户复购跟进，锁定增长窗口。',
        action: { label: '查看商业智能', path: '/analytics' },
        impact: round2(Math.max(0, last3Income - prev3Income)),
        confidence: 0.85,
      });
    }

    if (prev3Expense > 0 && expenseChangePct >= 30) {
      push({
        id: 'finance-expense-spike',
        severity: 'warning',
        category: 'finance',
        module: 'finance',
        title: `近 3 个月支出环比上升 ${expenseChangePct}%`,
        summary: `近 3 个月采购/费用支出 ¥${last3Expense.toLocaleString()}，上一周期为 ¥${prev3Expense.toLocaleString()}。`,
        metric: { label: '支出环比', value: expenseChangePct, unit: '%' },
        recommendation: '核查大额采购与费用报销明细，确认是否存在重复采购或提前备货。',
        action: { label: '查看应付账款', path: '/finance?tab=purchase' },
        impact: round2(Math.max(0, last3Expense - prev3Expense)),
        confidence: 0.82,
      });
    }

    if (forecast[0] && recentIncome.some(v => v > 0) && forecast[0].income < recentIncome[recentIncome.length - 1] * 0.9) {
      push({
        id: 'finance-forecast-dip',
        severity: 'warning',
        category: 'finance',
        module: 'finance',
        title: `模型预测下月收入回落至 ¥${forecast[0].income.toLocaleString()}`,
        summary: `基于近 6 个月开票收入的线性回归预测，下月收入较本月可能下降。`,
        metric: { label: '下月预测收入', value: forecast[0].income, unit: '¥' },
        recommendation: '提前确认在手订单的开票节奏，并推动商谈阶段线索尽快签约。',
        action: { label: '查看销售订单', path: '/sales' },
        impact: round2(Math.max(0, recentIncome[recentIncome.length - 1] - forecast[0].income)),
        confidence: 0.7,
      });
    }
  }

  // ===================== 库存 =====================
  if (access.inventory) {
    const stats = db.prepare(
      `SELECT COUNT(*) AS total,
              COALESCE(SUM(CASE WHEN stock_qty <= 0 THEN 1 ELSE 0 END), 0) AS out_of_stock,
              COALESCE(SUM(CASE WHEN stock_qty > 0 AND stock_qty <= min_stock THEN 1 ELSE 0 END), 0) AS low_stock,
              COALESCE(SUM(CASE WHEN stock_qty > max_stock THEN 1 ELSE 0 END), 0) AS overstock,
              COALESCE(SUM(stock_qty * cost_price), 0) AS total_value
       FROM products WHERE status = 'active' AND org_id = ?`
    ).get(orgId);

    const reorderRows = db.prepare(
      `SELECT p.id, p.code, p.name, p.unit, p.stock_qty, p.min_stock, p.max_stock, p.cost_price, p.sale_price,
              s.name AS supplier_name
       FROM products p LEFT JOIN suppliers s ON s.id = p.supplier_id
       WHERE p.status = 'active' AND p.stock_qty <= p.min_stock AND p.org_id = ?
       ORDER BY (p.stock_qty - p.min_stock) ASC LIMIT 10`
    ).all(orgId);
    const reorder = reorderRows.map(p => {
      const target = Math.max(p.min_stock * 2, p.min_stock + 1);
      const cap = p.max_stock > 0 ? Math.min(target, p.max_stock) : target;
      const suggestedQty = Math.max(1, Math.ceil(cap - p.stock_qty));
      return {
        ...p,
        suggested_qty: suggestedQty,
        estimated_cost: round2(suggestedQty * (p.cost_price || 0)),
      };
    });

    const overstockRows = db.prepare(
      `SELECT id, code, name, unit, stock_qty, max_stock, cost_price,
              ROUND((stock_qty - max_stock) * cost_price, 2) AS tied_capital
       FROM products WHERE status = 'active' AND stock_qty > max_stock AND org_id = ?
       ORDER BY tied_capital DESC LIMIT 5`
    ).all(orgId);

    const stalePo = db.prepare(
      `SELECT po.id, po.order_no, po.status, po.total_amount, po.created_at, s.name AS supplier_name
       FROM purchase_orders po LEFT JOIN suppliers s ON s.id = po.supplier_id
       WHERE po.status IN ('draft', 'pending', 'approved') AND po.created_at < datetime('now', '-7 days') AND po.org_id = ?
       ORDER BY po.created_at ASC LIMIT 5`
    ).all(orgId);

    const tiedCapital = round2(overstockRows.reduce((a, r) => a + (r.tied_capital || 0), 0));
    const reorderCost = round2(reorder.reduce((a, r) => a + r.estimated_cost, 0));

    inventory = {
      totalProducts: stats.total,
      outOfStock: stats.out_of_stock,
      lowStock: stats.low_stock,
      overstock: stats.overstock,
      totalValue: round2(stats.total_value),
      reorder,
      overstockItems: overstockRows,
      stalePurchaseOrders: stalePo,
      tiedCapital,
      reorderCost,
    };

    if (stats.out_of_stock > 0) {
      const names = reorder.filter(r => r.stock_qty <= 0).slice(0, 3).map(r => r.name).join('、');
      push({
        id: 'inventory-out-of-stock',
        severity: 'critical',
        category: 'inventory',
        module: 'inventory',
        title: `${stats.out_of_stock} 个产品已断货`,
        summary: names ? `断货产品包括：${names}。` : '存在库存为 0 的在售产品，可能影响订单履约。',
        metric: { label: '断货产品', value: stats.out_of_stock, unit: '个' },
        recommendation: '立即向供应商补货，并检查在途采购订单的到货时间；必要时暂停相关产品销售。',
        action: { label: '查看库存预警', path: '/inventory?tab=products' },
        impact: reorderCost,
        confidence: 0.98,
      });
    }

    if (stats.low_stock > 0) {
      push({
        id: 'inventory-low-stock',
        severity: 'warning',
        category: 'inventory',
        module: 'inventory',
        title: `${stats.low_stock} 个产品低于安全库存`,
        summary: `建议补货 ${reorder.length} 个 SKU，预计采购成本约 ¥${reorderCost.toLocaleString()}。`,
        metric: { label: '低库存产品', value: stats.low_stock, unit: '个' },
        recommendation: '按建议补货量生成采购计划，优先处理库存最接近断货的 SKU。',
        action: { label: '查看产品库存', path: '/inventory?tab=products' },
        impact: reorderCost,
        confidence: 0.93,
      });
    }

    if (stats.overstock > 0) {
      push({
        id: 'inventory-overstock',
        severity: 'opportunity',
        category: 'inventory',
        module: 'inventory',
        title: `${stats.overstock} 个产品库存积压，占用资金 ¥${tiedCapital.toLocaleString()}`,
        summary: '库存超过最高库存上限，存在跌价与资金占用风险。',
        metric: { label: '积压占用资金', value: tiedCapital, unit: '¥' },
        recommendation: '通过促销、组合销售或调拨消化积压库存，并下调后续采购计划。',
        action: { label: '查看产品库存', path: '/inventory?tab=products' },
        impact: tiedCapital,
        confidence: 0.86,
      });
    }

    if (stalePo.length > 0) {
      const amount = round2(stalePo.reduce((a, r) => a + (r.total_amount || 0), 0));
      push({
        id: 'inventory-stale-po',
        severity: 'warning',
        category: 'inventory',
        module: 'inventory',
        title: `${stalePo.length} 张采购订单超过 7 天未推进`,
        summary: `涉及金额 ¥${amount.toLocaleString()}，最早一张为 ${stalePo[0].order_no}。`,
        metric: { label: '滞留采购金额', value: amount, unit: '¥' },
        recommendation: '确认审批与收货进度，避免因采购延迟导致缺货或重复下单。',
        action: { label: '查看采购订单', path: '/inventory?tab=orders' },
        impact: amount,
        confidence: 0.8,
      });
    }
  }

  // ===================== CRM / 销售 =====================
  if (access.crm) {
    const leadScope = scope({ ownerColumns: 'l.owner_id', orgColumn: 'l.org_id' });
    const funnelRows = db.prepare(
      `SELECT l.stage, COUNT(*) AS count, COALESCE(SUM(l.amount), 0) AS amount
       FROM sales_leads l WHERE 1 = 1${leadScope.sql} GROUP BY l.stage`
    ).all(...leadScope.params);
    const funnelMap = new Map(funnelRows.map(r => [r.stage, r]));
    const stages = ['lead', 'qualified', 'proposal', 'negotiation', 'won'].map(stage => ({
      stage,
      count: funnelMap.get(stage)?.count || 0,
      amount: round2(funnelMap.get(stage)?.amount || 0),
    }));
    const totalLeads = funnelRows.reduce((a, r) => a + r.count, 0);
    const wonCount = funnelMap.get('won')?.count || 0;
    const lostCount = funnelMap.get('lost')?.count || 0;
    const conversionRate = totalLeads > 0 ? round2((wonCount / totalLeads) * 100) : 0;

    let bottleneck = null;
    for (let i = 0; i < stages.length - 1; i++) {
      const from = stages[i];
      const to = stages[i + 1];
      if (from.count > 0) {
        const rate = round2((to.count / from.count) * 100);
        if (!bottleneck || rate < bottleneck.rate) {
          bottleneck = { from: from.stage, to: to.stage, rate };
        }
      }
    }

    const orderScope = scope({ ownerColumns: 'so.created_by', orgColumn: 'so.org_id' });
    const staleOrders = db.prepare(
      `SELECT so.id, so.order_no, so.status, so.total_amount, so.created_at, c.name AS customer_name
       FROM sales_orders so LEFT JOIN customers c ON c.id = so.customer_id
       WHERE so.status IN ('draft', 'confirmed') AND so.created_at < datetime('now', '-7 days')${orderScope.sql}
       ORDER BY so.created_at ASC LIMIT 5`
    ).all(...orderScope.params);

    const customerScope = scope({ ownerColumns: 'c.owner_id' });
    const creditRisk = db.prepare(
      `SELECT c.id, c.name, c.credit_level, COALESCE(SUM(i.total - i.paid_amount), 0) AS amount
       FROM customers c
       JOIN invoices i ON i.customer_id = c.id AND i.type = 'sales' AND i.status != 'paid'
       WHERE c.credit_level IN ('C', 'D')${customerScope.sql}
       GROUP BY c.id HAVING amount > 0 ORDER BY amount DESC LIMIT 5`
    ).all(...customerScope.params).map(r => ({ ...r, amount: round2(r.amount) }));

    const topCustomers = db.prepare(
      `SELECT c.id, c.name, c.annual_value, c.credit_level
       FROM customers c WHERE c.status = 'active'${customerScope.sql}
       ORDER BY c.annual_value DESC LIMIT 5`
    ).all(...customerScope.params);
    const annualTotal = db.prepare(
      `SELECT COALESCE(SUM(c.annual_value), 0) AS total FROM customers c WHERE c.status = 'active'${customerScope.sql}`
    ).get(...customerScope.params).total;
    const concentration = annualTotal > 0 && topCustomers[0]
      ? round2((topCustomers[0].annual_value / annualTotal) * 100)
      : 0;

    crm = {
      totalLeads, wonCount, lostCount, conversionRate, stages, bottleneck,
      staleOrders, creditRisk, topCustomers, concentration,
    };

    if (totalLeads > 0) {
      const stageLabel = { lead: '线索', qualified: '意向', proposal: '方案', negotiation: '商谈', won: '赢单' };
      push({
        id: 'crm-funnel',
        severity: conversionRate < 15 && totalLeads >= 5 ? 'warning' : 'info',
        category: 'crm',
        module: 'crm',
        title: `销售线索转化率 ${conversionRate}%，赢单 ${wonCount} / ${totalLeads}`,
        summary: bottleneck
          ? `转化瓶颈位于「${stageLabel[bottleneck.from] || bottleneck.from} → ${stageLabel[bottleneck.to] || bottleneck.to}」，通过率 ${bottleneck.rate}%。`
          : '当前线索分布较为均衡，暂未识别出明显瓶颈。',
        metric: { label: '线索转化率', value: conversionRate, unit: '%' },
        recommendation: bottleneck
          ? `针对「${stageLabel[bottleneck.from] || bottleneck.from}」阶段加强方案评审与客户跟进，提升向下一阶段的推进率。`
          : '保持现有跟进节奏，持续补充高质量线索。',
        action: { label: '查看销售线索', path: '/crm?tab=leads' },
        impact: round2(stages.reduce((a, s) => a + s.amount, 0) * 0.05),
        confidence: 0.78,
      });
    }

    if (staleOrders.length > 0) {
      const amount = round2(staleOrders.reduce((a, r) => a + (r.total_amount || 0), 0));
      push({
        id: 'crm-stale-orders',
        severity: 'warning',
        category: 'crm',
        module: 'crm',
        title: `${staleOrders.length} 张销售订单超过 7 天未推进`,
        summary: `涉及金额 ¥${amount.toLocaleString()}，最早一张为 ${staleOrders[0].order_no}。`,
        metric: { label: '滞留订单金额', value: amount, unit: '¥' },
        recommendation: '确认订单确认/发货节点，及时处理缺货或客户确认问题，避免收入确认延迟。',
        action: { label: '查看销售订单', path: '/sales' },
        impact: amount,
        confidence: 0.85,
      });
    }

    if (creditRisk.length > 0) {
      const amount = round2(creditRisk.reduce((a, r) => a + r.amount, 0));
      push({
        id: 'crm-credit-risk',
        severity: 'warning',
        category: 'crm',
        module: 'crm',
        title: `${creditRisk.length} 家低信用客户仍有未回款 ¥${amount.toLocaleString()}`,
        summary: `涉及客户：${creditRisk.map(c => c.name).join('、')}。`,
        metric: { label: '低信用客户欠款', value: amount, unit: '¥' },
        recommendation: '对 C/D 级信用客户收紧账期与赊销额度，要求预付款或担保后再发货。',
        action: { label: '查看客户档案', path: '/crm?tab=customers' },
        impact: amount,
        confidence: 0.84,
      });
    }

    if (concentration > 40) {
      push({
        id: 'crm-concentration',
        severity: 'info',
        category: 'crm',
        module: 'crm',
        title: `第一大客户贡献占比 ${concentration}%`,
        summary: `「${topCustomers[0].name}」年度价值 ¥${topCustomers[0].annual_value.toLocaleString()}，客户集中度偏高。`,
        metric: { label: '第一大客户占比', value: concentration, unit: '%' },
        recommendation: '加快新客户开发与行业多元化，降低单一客户流失对收入的冲击。',
        action: { label: '查看客户档案', path: '/crm?tab=customers' },
        impact: round2(topCustomers[0].annual_value * 0.2),
        confidence: 0.75,
      });
    }
  }

  // ===================== 项目 =====================
  if (access.projects) {
    const projectScope = scope({ ownerColumns: 'p.manager_id', orgColumn: 'p.org_id' });
    const activeRows = db.prepare(
      `SELECT p.id, p.name, p.progress, p.status, p.start_date, p.end_date, p.budget, p.actual_cost
       FROM projects p WHERE p.status IN ('planning', 'in_progress')${projectScope.sql}`
    ).all(...projectScope.params);

    const today = new Date();
    const atRisk = [];
    for (const p of activeRows) {
      const reasons = [];
      if (p.end_date) {
        const end = new Date(p.end_date);
        const daysLeft = Math.ceil((end.getTime() - today.getTime()) / 86400000);
        if (daysLeft < 0) reasons.push(`已逾期 ${Math.abs(daysLeft)} 天`);
        else if (daysLeft <= 30 && p.progress < 80) reasons.push(`剩余 ${daysLeft} 天但进度仅 ${p.progress}%`);
        if (p.start_date && p.end_date) {
          const start = new Date(p.start_date);
          const total = end.getTime() - start.getTime();
          if (total > 0) {
            const elapsed = Math.min(1, Math.max(0, (today.getTime() - start.getTime()) / total));
            const expected = Math.round(elapsed * 100);
            if (expected - p.progress >= 20) reasons.push(`进度落后计划约 ${expected - p.progress} 个百分点`);
          }
        }
      }
      if (p.budget > 0 && p.actual_cost > p.budget * 0.9 && p.progress < 80) {
        reasons.push(`成本已消耗 ${Math.round((p.actual_cost / p.budget) * 100)}%`);
      }
      if (reasons.length > 0) atRisk.push({ ...p, reasons });
    }

    const taskScope = scope({ ownerColumns: 't.assignee_id' });
    const overdueTasks = db.prepare(
      `SELECT COUNT(*) AS count FROM tasks t JOIN projects p ON p.id = t.project_id
       WHERE t.status != 'done' AND t.due_date IS NOT NULL AND t.due_date < date('now') AND p.org_id = ?${taskScope.sql}`
    ).get(orgId, ...taskScope.params).count;

    const budgetTotal = round2(activeRows.reduce((a, p) => a + (p.budget || 0), 0));
    const costTotal = round2(activeRows.reduce((a, p) => a + (p.actual_cost || 0), 0));

    projects = {
      activeCount: activeRows.length,
      atRisk: atRisk.slice(0, 5),
      atRiskCount: atRisk.length,
      overdueTasks,
      budgetTotal,
      costTotal,
      budgetUsage: budgetTotal > 0 ? round2((costTotal / budgetTotal) * 100) : 0,
    };

    if (atRisk.length > 0) {
      push({
        id: 'projects-at-risk',
        severity: atRisk.length >= 2 ? 'critical' : 'warning',
        category: 'projects',
        module: 'projects',
        title: `${atRisk.length} 个项目存在延期或成本超支风险`,
        summary: atRisk.slice(0, 3).map(p => `「${p.name}」：${p.reasons[0]}`).join('；') + '。',
        metric: { label: '风险项目', value: atRisk.length, unit: '个' },
        recommendation: '逐个复核里程碑与资源投入，必要时调整排期或追加预算审批。',
        action: { label: '查看项目列表', path: '/projects' },
        impact: round2(atRisk.reduce((a, p) => a + (p.budget || 0), 0) * 0.1),
        confidence: 0.86,
      });
    }

    if (overdueTasks > 0) {
      push({
        id: 'projects-overdue-tasks',
        severity: 'warning',
        category: 'projects',
        module: 'projects',
        title: `${overdueTasks} 个项目任务已逾期`,
        summary: '未完成任务已超过计划截止日期，可能影响项目整体交付。',
        metric: { label: '逾期任务', value: overdueTasks, unit: '个' },
        recommendation: '在项目看板中重新指派或调整截止日期，明确责任人与完成时间。',
        action: { label: '查看项目任务', path: '/projects' },
        impact: round2(overdueTasks * 5000),
        confidence: 0.9,
      });
    }
  }

  // ===================== 人力资源 =====================
  if (access.hr) {
    const empScope = scope({ deptColumn: 'e.department_id' });
    const totalEmployees = db.prepare(
      `SELECT COUNT(*) AS count FROM employees e WHERE e.status = 'active'${empScope.sql}`
    ).get(...empScope.params).count;
    const newHires = db.prepare(
      `SELECT COUNT(*) AS count FROM employees e
       WHERE e.status = 'active' AND e.hire_date >= date('now', 'start of month')${empScope.sql}`
    ).get(...empScope.params).count;
    const openJobs = db.prepare("SELECT COUNT(*) AS count, COALESCE(SUM(headcount), 0) AS headcount FROM job_postings WHERE status = 'open'").get();
    const candidates = db.prepare("SELECT COUNT(*) AS count FROM candidates WHERE stage NOT IN ('rejected', 'hired')").get().count;

    hr = { totalEmployees, newHires, openJobs: openJobs.count, openHeadcount: openJobs.headcount, activeCandidates: candidates };

    if (openJobs.count > 0) {
      push({
        id: 'hr-open-jobs',
        severity: 'info',
        category: 'hr',
        module: 'hr',
        title: `${openJobs.count} 个职位正在招聘，计划招聘 ${openJobs.headcount} 人`,
        summary: `当前有 ${candidates} 名候选人处于流程中。`,
        metric: { label: '在招职位', value: openJobs.count, unit: '个' },
        recommendation: '关注候选人转化与面试周期，避免关键岗位空缺影响业务交付。',
        action: { label: '查看招聘管理', path: '/hr?tab=jobs' },
        impact: 0,
        confidence: 0.8,
      });
    }
  }

  // ===================== 健康度评分 =====================
  const dimensions = [];
  const addDimension = (key, label, weight, score, detail) => {
    if (score === null || score === undefined || Number.isNaN(score)) return;
    dimensions.push({ key, label, weight, score: Math.round(clamp(score)), detail });
  };

  if (finance) {
    const overdueRatio = finance.receivables > 0 ? finance.overdueReceivables / finance.receivables : 0;
    let cashScore = 80;
    if (finance.runwayMonths !== null) {
      if (finance.runwayMonths >= 6) cashScore = 100;
      else if (finance.runwayMonths >= 3) cashScore = 60 + ((finance.runwayMonths - 3) / 3) * 40;
      else cashScore = (finance.runwayMonths / 3) * 60;
    }
    cashScore -= overdueRatio * 25;
    addDimension('cashflow', '现金流', 25, cashScore, finance.runwayMonths !== null ? `现金可支撑 ${finance.runwayMonths.toFixed(1)} 个月` : '现金数据不足');

    const longAgingRatio = finance.receivables > 0 ? finance.aging['90_plus'].amount / finance.receivables : 0;
    const receivableScore = 100 - overdueRatio * 70 - longAgingRatio * 30;
    addDimension('receivables', '应收健康', 20, receivableScore, finance.overdueReceivables > 0 ? `逾期 ¥${finance.overdueReceivables.toLocaleString()}` : '无逾期应收');

    if (finance.netMargin !== null) {
      let marginScore;
      if (finance.netMargin >= 20) marginScore = 100;
      else if (finance.netMargin >= 10) marginScore = 70 + ((finance.netMargin - 10) / 10) * 30;
      else if (finance.netMargin >= 0) marginScore = 40 + (finance.netMargin / 10) * 30;
      else marginScore = 20;
      addDimension('profit', '盈利质量', 15, marginScore, `近 12 个月净利率 ${finance.netMargin}%`);
    }
  }

  if (inventory && inventory.totalProducts > 0) {
    const unhealthy = inventory.lowStock + inventory.outOfStock;
    const healthyRatio = (inventory.totalProducts - unhealthy) / inventory.totalProducts;
    const overstockRatio = inventory.overstock / inventory.totalProducts;
    addDimension('inventory', '库存健康', 20, healthyRatio * 100 - overstockRatio * 15, `${inventory.outOfStock} 个断货 / ${inventory.lowStock} 个低库存`);
  }

  if (crm) {
    const trendScore = clamp(60 + (finance ? finance.incomeChangePct * 0.8 : 0), 0, 100);
    const conversionScore = crm.totalLeads > 0 ? clamp(crm.conversionRate * 2.5, 0, 100) : 60;
    addDimension('sales', '销售动能', 20, trendScore * 0.6 + conversionScore * 0.4, `线索转化率 ${crm.conversionRate}%`);
  }

  if (projects) {
    const projectScore = projects.activeCount > 0
      ? 100 - (projects.atRiskCount / projects.activeCount) * 100
      : 100;
    addDimension('projects', '项目交付', 15, projectScore, `${projects.atRiskCount} 个风险项目 / ${projects.activeCount} 个进行中`);
  }

  const totalWeight = dimensions.reduce((a, d) => a + d.weight, 0);
  const healthScore = totalWeight > 0
    ? Math.round(dimensions.reduce((a, d) => a + d.score * d.weight, 0) / totalWeight)
    : 0;
  const grade = healthScore >= 85 ? '优秀' : healthScore >= 70 ? '良好' : healthScore >= 55 ? '关注' : '风险';
  const health = { score: healthScore, grade, dimensions };

  // ===================== 排序与摘要 =====================
  insights.sort((a, b) => {
    const rank = (SEVERITY_RANK[a.severity] ?? 9) - (SEVERITY_RANK[b.severity] ?? 9);
    if (rank !== 0) return rank;
    return (b.impact || 0) - (a.impact || 0);
  });

  const counts = insights.reduce((acc, item) => {
    acc[item.severity] = (acc[item.severity] || 0) + 1;
    return acc;
  }, {});

  const headline = insights.length > 0
    ? `经营健康度 ${healthScore} 分（${grade}），识别 ${counts.critical || 0} 项紧急事项、${counts.warning || 0} 项风险提醒、${counts.opportunity || 0} 项增长机会`
    : `经营健康度 ${healthScore} 分（${grade}），当前未发现明显经营风险`;

  const summary = {
    headline,
    counts: { critical: counts.critical || 0, warning: counts.warning || 0, opportunity: counts.opportunity || 0, info: counts.info || 0 },
    bullets: insights.slice(0, 4).map(i => i.title),
  };

  return {
    generatedAt: new Date().toISOString(),
    health,
    summary,
    insights,
    forecast: finance ? finance.forecast : null,
    finance,
    inventory,
    crm,
    projects,
    hr,
    access,
  };
}

/** 规则版经营简报（未配置大模型时的兜底，也作为 AI 简报的输入） */
function buildRuleBrief(result) {
  const { health, summary, insights } = result;
  const lines = [];
  lines.push(`## 经营简报 · ${new Date().toLocaleDateString('zh-CN')}`);
  lines.push('');
  lines.push(`**综合健康度：${health.score} 分（${health.grade}）**`);
  if (health.dimensions.length > 0) {
    lines.push('');
    lines.push(health.dimensions.map(d => `- ${d.label}：${d.score} 分（${d.detail}）`).join('\n'));
  }
  lines.push('');
  if (insights.length === 0) {
    lines.push('当前各项经营指标平稳，未发现需要立即处理的异常。');
  } else {
    lines.push('### 需要关注');
    insights.slice(0, 6).forEach((item, i) => {
      lines.push(`${i + 1}. **${item.title}** — ${item.summary}`);
    });
    lines.push('');
    lines.push('### 建议行动');
    insights.slice(0, 4).forEach(item => {
      lines.push(`- ${item.recommendation}`);
    });
  }
  lines.push('');
  lines.push(`> ${summary.headline}`);
  return lines.join('\n');
}

function localDateStr(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function safeParse(value, fallback) {
  try {
    const parsed = typeof value === 'string' ? JSON.parse(value) : value;
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

/** 保存/更新当日洞察快照（按用户隔离，避免不同权限用户互相覆盖） */
function saveSnapshot(db, result, userId) {
  if (!userId || !result?.health) return null;
  const date = localDateStr();
  const dimensions = (result.health.dimensions || []).map(d => ({ key: d.key, label: d.label, score: d.score }));
  const counts = result.summary?.counts || {};
  const insightIds = (result.insights || []).map(i => i.id);
  db.prepare(`
    INSERT INTO insight_snapshots (id, user_id, snapshot_date, health_score, grade, dimensions, counts, insight_ids)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id, snapshot_date) DO UPDATE SET
      health_score = excluded.health_score,
      grade = excluded.grade,
      dimensions = excluded.dimensions,
      counts = excluded.counts,
      insight_ids = excluded.insight_ids,
      created_at = datetime('now')
  `).run(
    uuidv4(), userId, date, result.health.score ?? 0, result.health.grade || '',
    JSON.stringify(dimensions), JSON.stringify(counts), JSON.stringify(insightIds)
  );
  return date;
}

/** 读取健康度历史与趋势（对比 7 天前，计算风险关闭率与维度变化） */
function getHistory(db, userId, days = 30) {
  if (!userId) return { snapshots: [], trend: null };
  const safeDays = Math.min(Math.max(parseInt(days, 10) || 30, 1), 180);
  // 使用本地日期计算截止日，避免 SQLite date('now') 的 UTC 时区在跨日时段多算一天
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - safeDays);
  const cutoffStr = localDateStr(cutoff);
  const rows = db.prepare(`
    SELECT snapshot_date, health_score, grade, dimensions, counts, insight_ids
    FROM insight_snapshots
    WHERE user_id = ? AND snapshot_date >= ?
    ORDER BY snapshot_date ASC
  `).all(userId, cutoffStr);

  const snapshots = rows.map(r => ({
    date: r.snapshot_date,
    score: r.health_score,
    grade: r.grade,
    dimensions: safeParse(r.dimensions, []),
    counts: safeParse(r.counts, {}),
    insightIds: safeParse(r.insight_ids, []),
  }));
  if (snapshots.length === 0) return { snapshots: [], trend: null };

  const latest = snapshots[snapshots.length - 1];
  const target = new Date(`${latest.date}T00:00:00`);
  target.setDate(target.getDate() - 7);
  const targetStr = localDateStr(target);
  let baseline = snapshots.find(s => s.date >= targetStr) || snapshots[0];
  if (baseline.date === latest.date && snapshots.length > 1) baseline = snapshots[snapshots.length - 2];

  const prevIds = new Set(baseline.insightIds || []);
  const currIds = new Set(latest.insightIds || []);
  const resolvedIds = [...prevIds].filter(id => !currIds.has(id));
  const newIds = [...currIds].filter(id => !prevIds.has(id));
  const resolutionRate = prevIds.size > 0 ? round2((resolvedIds.length / prevIds.size) * 100) : null;
  const prevDims = new Map((baseline.dimensions || []).map(d => [d.key, d]));
  const dimensionChanges = (latest.dimensions || []).map(d => ({
    key: d.key,
    label: d.label,
    score: d.score,
    change: prevDims.has(d.key) ? d.score - prevDims.get(d.key).score : null,
  }));

  return {
    snapshots,
    trend: {
      comparedWith: baseline.date,
      scoreChange: latest.score - baseline.score,
      resolvedCount: resolvedIds.length,
      resolvedIds,
      newCount: newIds.length,
      newIds,
      resolutionRate,
      dimensionChanges,
    },
  };
}

module.exports = {
  buildInsights,
  buildRuleBrief,
  linearForecast,
  saveSnapshot,
  getHistory,
  SEVERITY_LABEL,
};
