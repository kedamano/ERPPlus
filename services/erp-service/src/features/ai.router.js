const express = require('express')
const db = require('../../../shared/src/db/db').getDb()
const { authenticate, requirePermission } = require('../../../shared/src/middleware/auth')

const router = express.Router()
router.use(authenticate)
router.use(requirePermission('ai'))

// AI 助手状态
router.get('/', (req, res) => {
  res.json({
    status: 'online',
    model: process.env.AI_MODEL || 'mock',
    capabilities: ['数据分析', '报表生成', '智能问答', '业务洞察'],
    message: 'AI 助手就绪',
  })
})

// 调用真实大模型（智谱 GLM-4）。调用失败 / 未配置密钥时由调用方回退到关键字模拟
async function callGlmChat(message, apiKey) {
  if (typeof fetch !== 'function') throw new Error('运行环境不支持 fetch')
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 20000)
  try {
    const resp = await fetch('https://open.bigmodel.cn/api/paas/v4/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model: process.env.AI_MODEL || 'glm-4',
        messages: [{ role: 'user', content: message }],
      }),
      signal: controller.signal,
    })
    if (!resp.ok) throw new Error(`GLM HTTP ${resp.status}`)
    const data = await resp.json()
    return data?.choices?.[0]?.message?.content || '（模型未返回内容）'
  } finally {
    clearTimeout(timer)
  }
}

// AI 对话：配置了 GLM_API_KEY 时调用真实大模型，否则使用关键字模拟
router.post('/chat', async (req, res) => {
  try {
    const { message } = req.body
    if (!message) return res.status(400).json({ error: '消息不能为空' })

    const apiKey = process.env.GLM_API_KEY
    if (apiKey) {
      try {
        const reply = await callGlmChat(message, apiKey)
        return res.json({ reply, model: process.env.AI_MODEL || 'glm-4', timestamp: new Date().toISOString() })
      } catch (glmErr) {
        console.error('GLM 调用失败，回退到模拟回复：', glmErr.message)
        // 失败后继续走下方的模拟逻辑
      }
    }

    // 基于关键字模拟智能回复（回退方案）
    let response = '我正在分析您的请求...'
    const msg = message.toLowerCase()

    if (msg.includes('销售') || msg.includes('业绩')) {
      const totalLeads = db.prepare("SELECT COUNT(*) as cnt FROM sales_leads").get().cnt
      const wonLeads = db.prepare("SELECT COALESCE(SUM(amount), 0) as total FROM sales_leads WHERE stage = 'won'").get().total
      response = `当前共有 ${totalLeads} 条销售线索，已赢得商机总额 ¥${wonLeads.toLocaleString()}。建议重点关注商谈阶段的高金额线索。`
    } else if (msg.includes('库存') || msg.includes('产品')) {
      const lowStock = db.prepare("SELECT COUNT(*) as cnt FROM products WHERE stock_qty <= min_stock").get().cnt
      const totalProducts = db.prepare("SELECT COUNT(*) as cnt FROM products").get().cnt
      response = `产品总数 ${totalProducts}，其中 ${lowStock} 项库存预警。建议及时补货断货产品。`
    } else if (msg.includes('财务') || msg.includes('营收')) {
      const receivable = db.prepare("SELECT COALESCE(SUM(total - paid_amount), 0) as val FROM invoices WHERE status = 'unpaid'").get().val
      response = `当前应收账款 ¥${receivable.toLocaleString()}，建议加强回款管控，降低坏账风险。`
    } else if (msg.includes('项目')) {
      const active = db.prepare("SELECT COUNT(*) as cnt FROM projects WHERE status = 'in_progress'").get().cnt
      const planning = db.prepare("SELECT COUNT(*) as cnt FROM projects WHERE status = 'planning'").get().cnt
      response = `进行中项目 ${active} 个，规划中 ${planning} 个。项目进度健康，建议关注延期风险。`
    } else if (msg.includes('员工') || msg.includes('人事')) {
      const total = db.prepare("SELECT COUNT(*) as cnt FROM employees WHERE status = 'active'").get().cnt
      response = `在职员工 ${total} 人。团队稳定，可关注关键岗位的人才储备。`
    } else {
      response = '我可以帮您分析：销售业绩、库存状况、财务数据、项目进度、人事信息。请告诉我您想了解哪方面？'
    }

    res.json({ reply: response, model: 'mock', timestamp: new Date().toISOString() })
  } catch (e) { res.status(500).json({ error: e.message }) }
})

// 数据洞察
router.get('/insights', (req, res) => {
  try {
    const insights = []
    const lowStock = db.prepare("SELECT name, stock_qty FROM products WHERE stock_qty <= min_stock").all()
    if (lowStock.length > 0) insights.push({ type: 'warning', title: '库存预警', detail: `${lowStock.length} 项产品需要补货` })

    const overdueInvoices = db.prepare("SELECT COUNT(*) as cnt FROM invoices WHERE status = 'unpaid' AND due_date < date('now')").get().cnt
    if (overdueInvoices > 0) insights.push({ type: 'danger', title: '逾期发票', detail: `${overdueInvoices} 张发票已逾期未付款` })

    const activeProjects = db.prepare("SELECT COUNT(*) as cnt FROM projects WHERE status = 'in_progress'").get().cnt
    insights.push({ type: 'info', title: '项目运行', detail: `${activeProjects} 个项目正常推进` })

    res.json(insights)
  } catch (e) { res.status(500).json({ error: e.message }) }
})

// ========== 财务报表生成（下沉自单体 server/src/features/ai/ai.router.js） ==========

function getReportTitle(type, period) {
  const titles = {
    summary: '财务综合概览', balance_sheet: '资产负债表', income_statement: '利润表',
    cash_flow: '现金流量表', receivable_aging: '应收账款账龄分析', payable_aging: '应付账款账龄分析'
  };
  const periodText = { current: '本期', monthly: '本月', quarterly: '本季度', yearly: '本年度' };
  return `${titles[type] || '财务报表'}（${periodText[period] || '本期'}）`;
}

function generateFinanceSummary(db) {
  const cashBalance = db.prepare("SELECT balance FROM accounts WHERE code = '1001'").get()?.balance || 0;
  const bankBalance = db.prepare("SELECT balance FROM accounts WHERE code = '1002'").get()?.balance || 0;
  const receivables = db.prepare("SELECT SUM(total - paid_amount) as amt FROM invoices WHERE type='sales' AND status!='paid'").get()?.amt || 0;
  const payables = db.prepare("SELECT SUM(total - paid_amount) as amt FROM invoices WHERE type='purchase' AND status!='paid'").get()?.amt || 0;
  const overdueReceivables = db.prepare("SELECT COUNT(*) as cnt FROM invoices WHERE type='sales' AND due_date < date('now') AND status != 'paid'").get().cnt;

  const monthlyIncome = db.prepare(`
    SELECT strftime('%Y-%m', created_at) as month, SUM(amount) as total, SUM(tax) as tax, SUM(total) as grand_total
    FROM invoices WHERE type='sales' AND created_at >= date('now', '-6 months')
    GROUP BY strftime('%Y-%m', created_at) ORDER BY month
  `).all();

  const monthlyExpense = db.prepare(`
    SELECT strftime('%Y-%m', created_at) as month, SUM(amount) as total, SUM(tax) as tax, SUM(total) as grand_total
    FROM invoices WHERE type='purchase' AND created_at >= date('now', '-6 months')
    GROUP BY strftime('%Y-%m', created_at) ORDER BY month
  `).all();

  const totalRevenue = monthlyIncome.reduce((s, m) => s + (m.total || 0), 0);
  const totalExpense = monthlyExpense.reduce((s, m) => s + (m.total || 0), 0);
  const netProfit = totalRevenue - totalExpense;

  return {
    report_type: 'summary',
    sections: [
      { title: '资产概况', items: [
        { label: '现金余额', value: cashBalance, type: 'money' },
        { label: '银行存款', value: bankBalance, type: 'money' },
        { label: '应收账款', value: receivables, type: 'money' },
        { label: '总资产', value: cashBalance + bankBalance + receivables, type: 'money' },
      ]},
      { title: '负债概况', items: [
        { label: '应付账款', value: payables, type: 'money' },
        { label: '逾期应收', value: overdueReceivables, type: 'count' },
      ]},
      { title: '损益概况（近6个月）', items: [
        { label: '总收入', value: totalRevenue, type: 'money' },
        { label: '总支出', value: totalExpense, type: 'money' },
        { label: '净利润', value: netProfit, type: 'money', highlight: true },
        { label: '利润率', value: totalRevenue > 0 ? ((netProfit / totalRevenue) * 100).toFixed(1) : 0, type: 'percent' },
      ]},
    ],
    charts: { monthly_trend: monthlyIncome.map((m, i) => ({
      month: m.month, income: m.total, expense: monthlyExpense[i]?.total || 0,
      profit: (m.total || 0) - (monthlyExpense[i]?.total || 0)
    })) }
  };
}

function generateBalanceSheet(db) {
  const cashBalance = db.prepare("SELECT balance FROM accounts WHERE code = '1001'").get()?.balance || 0;
  const bankBalance = db.prepare("SELECT balance FROM accounts WHERE code = '1002'").get()?.balance || 0;
  const receivables = db.prepare("SELECT SUM(total - paid_amount) as amt FROM invoices WHERE type='sales' AND status!='paid'").get()?.amt || 0;
  const payables = db.prepare("SELECT SUM(total - paid_amount) as amt FROM invoices WHERE type='purchase' AND status!='paid'").get()?.amt || 0;
  const inventoryValue = db.prepare("SELECT SUM(stock_qty * cost_price) as val FROM products WHERE status='active'").get()?.val || 0;

  const accounts = db.prepare('SELECT code, name, balance FROM accounts ORDER BY code').all();
  const assetAccounts = accounts.filter(a => a.code.startsWith('1'));
  const liabilityAccounts = accounts.filter(a => a.code.startsWith('2'));
  const equityAccounts = accounts.filter(a => a.code.startsWith('3'));

  const totalAssets = assetAccounts.reduce((s, a) => s + (a.balance || 0), 0);
  const totalLiabilities = liabilityAccounts.reduce((s, a) => s + (a.balance || 0), 0);
  const totalEquity = equityAccounts.reduce((s, a) => s + (a.balance || 0), 0);

  return {
    report_type: 'balance_sheet',
    sections: [
      { title: '资产', items: [
        ...assetAccounts.map(a => ({ label: `${a.code} ${a.name}`, value: a.balance || 0, type: 'money' })),
        { label: '应收账款', value: receivables, type: 'money' },
        { label: '存货', value: inventoryValue, type: 'money' },
        { label: '资产合计', value: totalAssets + receivables + inventoryValue, type: 'money', highlight: true, bold: true },
      ]},
      { title: '负债', items: [
        ...liabilityAccounts.map(a => ({ label: `${a.code} ${a.name}`, value: a.balance || 0, type: 'money' })),
        { label: '应付账款', value: payables, type: 'money' },
        { label: '负债合计', value: totalLiabilities + payables, type: 'money', highlight: true, bold: true },
      ]},
      { title: '所有者权益', items: [
        ...equityAccounts.map(a => ({ label: `${a.code} ${a.name}`, value: a.balance || 0, type: 'money' })),
        { label: '权益合计', value: totalEquity, type: 'money', highlight: true, bold: true },
      ]},
    ]
  };
}

function generateIncomeStatement(db) {
  const monthlyData = db.prepare(`
    SELECT strftime('%Y-%m', created_at) as month,
           SUM(CASE WHEN type='sales' THEN amount ELSE 0 END) as income,
           SUM(CASE WHEN type='sales' THEN tax ELSE 0 END) as income_tax,
           SUM(CASE WHEN type='purchase' THEN amount ELSE 0 END) as expense,
           SUM(CASE WHEN type='purchase' THEN tax ELSE 0 END) as expense_tax
    FROM invoices WHERE created_at >= date('now', '-6 months')
    GROUP BY strftime('%Y-%m', created_at) ORDER BY month
  `).all();

  const totalIncome = monthlyData.reduce((s, m) => s + (m.income || 0), 0);
  const totalIncomeTax = monthlyData.reduce((s, m) => s + (m.income_tax || 0), 0);
  const totalExpense = monthlyData.reduce((s, m) => s + (m.expense || 0), 0);
  const totalExpenseTax = monthlyData.reduce((s, m) => s + (m.expense_tax || 0), 0);

  return {
    report_type: 'income_statement',
    sections: [
      { title: '收入（近6个月）', items: [
        { label: '主营业务收入', value: totalIncome, type: 'money' },
        { label: '税额', value: totalIncomeTax, type: 'money' },
        { label: '收入合计（含税）', value: totalIncome + totalIncomeTax, type: 'money', bold: true },
      ]},
      { title: '成本费用（近6个月）', items: [
        { label: '采购成本', value: totalExpense, type: 'money' },
        { label: '税额', value: totalExpenseTax, type: 'money' },
        { label: '费用合计（含税）', value: totalExpense + totalExpenseTax, type: 'money', bold: true },
      ]},
      { title: '利润', items: [
        { label: '营业利润', value: totalIncome - totalExpense, type: 'money', highlight: true },
        { label: '利润率', value: totalIncome > 0 ? ((totalIncome - totalExpense) / totalIncome * 100).toFixed(1) : 0, type: 'percent' },
      ]},
    ],
    charts: { monthly_profit: monthlyData.map(m => ({
      month: m.month, income: m.income, expense: m.expense, profit: (m.income || 0) - (m.expense || 0)
    })) }
  };
}

function generateCashFlow(db) {
  const monthlyReceivable = db.prepare(`
    SELECT strftime('%Y-%m', created_at) as month, SUM(amount) as total, SUM(paid_amount) as paid
    FROM invoices WHERE type='sales' AND created_at >= date('now', '-6 months')
    GROUP BY strftime('%Y-%m', created_at) ORDER BY month
  `).all();

  const monthlyPayable = db.prepare(`
    SELECT strftime('%Y-%m', created_at) as month, SUM(amount) as total, SUM(paid_amount) as paid
    FROM invoices WHERE type='purchase' AND created_at >= date('now', '-6 months')
    GROUP BY strftime('%Y-%m', created_at) ORDER BY month
  `).all();

  const cashBalance = db.prepare("SELECT balance FROM accounts WHERE code = '1001'").get()?.balance || 0;
  const bankBalance = db.prepare("SELECT balance FROM accounts WHERE code = '1002'").get()?.balance || 0;

  const totalInflow = monthlyReceivable.reduce((s, m) => s + (m.paid || 0), 0);
  const totalOutflow = monthlyPayable.reduce((s, m) => s + (m.paid || 0), 0);

  return {
    report_type: 'cash_flow',
    sections: [
      { title: '期初现金', items: [
        { label: '库存现金', value: cashBalance, type: 'money' },
        { label: '银行存款', value: bankBalance, type: 'money' },
      ]},
      { title: '现金流量（近6个月）', items: [
        { label: '现金流入', value: totalInflow, type: 'money' },
        { label: '现金流出', value: totalOutflow, type: 'money' },
        { label: '净现金流量', value: totalInflow - totalOutflow, type: 'money', highlight: true },
      ]},
    ],
    charts: { cash_flow: monthlyReceivable.map((m, i) => ({
      month: m.month, inflow: m.paid || 0,
      outflow: monthlyPayable[i]?.paid || 0,
      net: (m.paid || 0) - (monthlyPayable[i]?.paid || 0)
    })) }
  };
}

function generateReceivableAging(db) {
  const invoices = db.prepare(`
    SELECT i.*, c.name as customer_name, c.credit_level,
           CAST(julianday('now') - julianday(i.due_date) AS INTEGER) as overdue_days
    FROM invoices i
    LEFT JOIN customers c ON i.customer_id = c.id
    WHERE i.type='sales' AND i.status != 'paid'
    ORDER BY overdue_days DESC
  `).all();

  const aging = {
    current: invoices.filter(i => i.overdue_days <= 0),
    days_1_30: invoices.filter(i => i.overdue_days > 0 && i.overdue_days <= 30),
    days_31_60: invoices.filter(i => i.overdue_days > 30 && i.overdue_days <= 60),
    days_61_90: invoices.filter(i => i.overdue_days > 60 && i.overdue_days <= 90),
    over_90: invoices.filter(i => i.overdue_days > 90),
  };

  const total = invoices.reduce((s, i) => s + (i.total - (i.paid_amount || 0)), 0);

  return {
    report_type: 'receivable_aging',
    total_outstanding: total,
    summary: [
      { label: '未到期', value: aging.current.reduce((s, i) => s + (i.total - (i.paid_amount || 0)), 0), count: aging.current.length, type: 'money' },
      { label: '1-30天', value: aging.days_1_30.reduce((s, i) => s + (i.total - (i.paid_amount || 0)), 0), count: aging.days_1_30.length, type: 'money' },
      { label: '31-60天', value: aging.days_31_60.reduce((s, i) => s + (i.total - (i.paid_amount || 0)), 0), count: aging.days_31_60.length, type: 'money' },
      { label: '61-90天', value: aging.days_61_90.reduce((s, i) => s + (i.total - (i.paid_amount || 0)), 0), count: aging.days_61_90.length, type: 'money' },
      { label: '90天以上', value: aging.over_90.reduce((s, i) => s + (i.total - (i.paid_amount || 0)), 0), count: aging.over_90.length, type: 'money', highlight: true },
    ],
    details: invoices.map(i => ({
      invoice_no: i.invoice_no, customer: i.customer_name, credit_level: i.credit_level,
      total: i.total, paid: i.paid_amount || 0,
      outstanding: i.total - (i.paid_amount || 0), due_date: i.due_date,
      overdue_days: Math.max(0, i.overdue_days || 0)
    }))
  };
}

function generatePayableAging(db) {
  const invoices = db.prepare(`
    SELECT i.*, s.name as supplier_name,
           CAST(julianday(i.due_date) - julianday('now') AS INTEGER) as remaining_days
    FROM invoices i
    LEFT JOIN suppliers s ON i.supplier_id = s.id
    WHERE i.type='purchase' AND i.status != 'paid'
    ORDER BY remaining_days ASC
  `).all();

  const aging = {
    current: invoices.filter(i => i.remaining_days > 0),
    days_1_30: invoices.filter(i => i.remaining_days <= 0 && i.remaining_days > -30),
    days_31_60: invoices.filter(i => i.remaining_days <= -30 && i.remaining_days > -60),
    days_61_90: invoices.filter(i => i.remaining_days <= -60 && i.remaining_days > -90),
    over_90: invoices.filter(i => i.remaining_days <= -90),
  };

  const total = invoices.reduce((s, i) => s + (i.total - (i.paid_amount || 0)), 0);

  return {
    report_type: 'payable_aging',
    total_outstanding: total,
    summary: [
      { label: '未到期', value: aging.current.reduce((s, i) => s + (i.total - (i.paid_amount || 0)), 0), count: aging.current.length, type: 'money' },
      { label: '逾期1-30天', value: aging.days_1_30.reduce((s, i) => s + (i.total - (i.paid_amount || 0)), 0), count: aging.days_1_30.length, type: 'money' },
      { label: '逾期31-60天', value: aging.days_31_60.reduce((s, i) => s + (i.total - (i.paid_amount || 0)), 0), count: aging.days_31_60.length, type: 'money' },
      { label: '逾期61-90天', value: aging.days_61_90.reduce((s, i) => s + (i.total - (i.paid_amount || 0)), 0), count: aging.days_61_90.length, type: 'money' },
      { label: '逾期90天以上', value: aging.over_90.reduce((s, i) => s + (i.total - (i.paid_amount || 0)), 0), count: aging.over_90.length, type: 'money', highlight: true },
    ],
    details: invoices.map(i => ({
      invoice_no: i.invoice_no, supplier: i.supplier_name, total: i.total,
      paid: i.paid_amount || 0, outstanding: i.total - (i.paid_amount || 0),
      due_date: i.due_date, remaining_days: Math.max(0, i.remaining_days || 0)
    }))
  };
}

// 财务报表路由（post 体: { report_type, period }）
router.post('/finance-report', (req, res) => {
  try {
    const { report_type = 'summary', period = 'current' } = req.body;
    let report;
    switch (report_type) {
      case 'summary': report = generateFinanceSummary(db); break;
      case 'balance_sheet': report = generateBalanceSheet(db); break;
      case 'income_statement': report = generateIncomeStatement(db); break;
      case 'cash_flow': report = generateCashFlow(db); break;
      case 'receivable_aging': report = generateReceivableAging(db); break;
      case 'payable_aging': report = generatePayableAging(db); break;
      default: return res.status(400).json({ error: `未知报表类型: ${report_type}` });
    }
    report.title = getReportTitle(report_type, period);
    report.generated_at = new Date().toISOString();
    report.period = period;
    res.json(report);
  } catch (err) {
    console.error('Finance report error:', err);
    res.status(500).json({ error: err.message });
  }
});

// 流式 SSE 问答（对齐 server 的流式能力；新增端点，不破坏现有 /chat JSON 调用）
const GLM_API_URL = 'https://open.bigmodel.cn/api/paas/v4/chat/completions'
router.post('/chat/stream', async (req, res) => {
  try {
    const apiKey = process.env.GLM_API_KEY
    if (!apiKey) return res.status(500).json({ error: 'AI服务未配置API密钥，请联系管理员设置 GLM_API_KEY 环境变量' })
    const { messages, model = 'glm-4-flash' } = req.body
    if (!messages || !Array.isArray(messages) || !messages.length) return res.status(400).json({ error: '消息不能为空' })

    res.setHeader('Content-Type', 'text/event-stream')
    res.setHeader('Cache-Control', 'no-cache')
    res.setHeader('Connection', 'keep-alive')
    res.setHeader('X-Accel-Buffering', 'no')

    const response = await fetch(GLM_API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model,
        messages: messages.map(m => ({ role: m.role, content: m.content })),
        stream: true, temperature: 0.7, top_p: 0.9, max_tokens: 4096
      })
    })

    if (!response.ok) {
      const errText = await response.text()
      if (response.status === 429) {
        res.write(`data: ${JSON.stringify({ error: 'rate_limit', message: '请求过于频繁，请稍后再试。建议切换到免费模型（GLM-4-Flash）以避免限流。' })}\n\n`)
      } else {
        res.write(`data: ${JSON.stringify({ error: `AI服务错误: ${response.status}`, message: errText })}\n\n`)
      }
      res.end(); return
    }

    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    const pump = async () => {
      try {
        while (true) {
          const { done, value } = await reader.read()
          if (done) { res.write('data: [DONE]\n\n'); res.end(); break }
          res.write(decoder.decode(value, { stream: true }))
        }
      } catch (err) {
        console.error('Stream error:', err)
        res.write(`data: ${JSON.stringify({ error: '流传输中断' })}\n\n`)
        res.end()
      }
    }
    pump()
  } catch (err) {
    console.error('Chat stream error:', err)
    if (!res.headersSent) res.status(500).json({ error: err.message })
  }
})

// 自然语言转 SQL（NL2SQL）—— server 无此能力，此处为微服务新建以满足需求
const TABLE_SCHEMA_HINT = `
数据库为 SQLite。主要表：
invoices(type TEXT, status TEXT, total REAL, paid_amount REAL, due_date TEXT, customer_id TEXT, supplier_id TEXT),
accounts(code TEXT, name TEXT, balance REAL, type TEXT),
customers(name TEXT, industry TEXT, credit_level TEXT, annual_value REAL, status TEXT),
sales_leads(title TEXT, amount REAL, stage TEXT, probability INTEGER, expected_close TEXT),
products(code TEXT, name TEXT, stock_qty REAL, min_stock REAL, cost_price REAL, sale_price REAL),
purchase_orders(status TEXT, total_amount REAL),
projects(name TEXT, status TEXT, progress INTEGER, budget REAL),
employees(full_name TEXT, position TEXT, status TEXT),
tasks(title TEXT, status TEXT, progress INTEGER)
仅生成只读 SELECT 语句，不要生成任何修改语句。
`
router.post('/nl2sql', async (req, res) => {
  try {
    const apiKey = process.env.GLM_API_KEY
    if (!apiKey) return res.status(500).json({ error: 'AI服务未配置API密钥' })
    const { question } = req.body
    if (!question) return res.status(400).json({ error: '问题不能为空' })

    const prompt = `你是一个 SQL 生成助手。根据以下数据库结构，把用户问题转换为一条 SQLite 查询语句。\n${TABLE_SCHEMA_HINT}\n用户问题：${question}\n只返回 SQL 语句本身，不要解释，不要 markdown 代码块标记。`
    const resp = await fetch(GLM_API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({ model: process.env.AI_MODEL || 'glm-4', messages: [{ role: 'user', content: prompt }], temperature: 0.1, max_tokens: 512 })
    })
    if (!resp.ok) return res.status(502).json({ error: `GLM HTTP ${resp.status}` })
    const data = await resp.json()
    let sql = data?.choices?.[0]?.message?.content?.trim() || ''
    sql = sql.replace(/^```sql/i, '').replace(/^```/i, '').replace(/```$/i, '').trim()
    if (!/^select\s/i.test(sql)) return res.status(400).json({ error: '仅支持只读查询', sql })
    let rows = []
    try { rows = db.prepare(sql).all().slice(0, 100) } catch (e) { return res.status(400).json({ error: 'SQL执行失败: ' + e.message, sql }) }
    res.json({ sql, rows })
  } catch (e) { res.status(500).json({ error: e.message }) }
})

// 多模态视觉问答（Vision）—— 对齐 server 能力；不引入 multer，前端直接传 data: URI 或远程 URL
const path = require('path')
const fs = require('fs')
router.post('/chat/vision', async (req, res) => {
  try {
    const apiKey = process.env.GLM_API_KEY
    if (!apiKey) return res.status(500).json({ error: 'AI服务未配置API密钥' })
    const { messages, model = 'glm-4v-flash' } = req.body
    if (!messages || !Array.isArray(messages)) return res.status(400).json({ error: '消息格式不正确' })

    res.setHeader('Content-Type', 'text/event-stream')
    res.setHeader('Cache-Control', 'no-cache')
    res.setHeader('Connection', 'keep-alive')
    res.setHeader('X-Accel-Buffering', 'no')

    const processedMessages = await Promise.all(messages.map(async m => {
      if (m.role === 'user' && Array.isArray(m.content)) {
        const newContent = await Promise.all(m.content.map(async item => {
          if (item.type === 'image_url') {
            let url = typeof item.image_url === 'string' ? item.image_url : (item.image_url?.url || '')
            if (url.startsWith('data:')) return { type: 'image_url', image_url: { url } }
            if (url.includes('localhost') || url.includes('127.0.0.1')) {
              try {
                const filePath = url.replace(/^https?:\/\/[^/]+/, '')
                const fullPath = path.join(__dirname, '..', filePath)
                if (fs.existsSync(fullPath)) {
                  const ext = path.extname(fullPath).toLowerCase()
                  const mimeMap = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif', '.webp': 'image/webp' }
                  const mime = mimeMap[ext] || 'image/png'
                  url = `data:${mime};base64,${fs.readFileSync(fullPath).toString('base64')}`
                }
              } catch (e) { console.error('[Vision] localhost URL 转换失败:', e.message) }
            }
            return { type: 'image_url', image_url: { url } }
          }
          return item
        }))
        return { role: m.role, content: newContent }
      }
      return { role: m.role, content: typeof m.content === 'string' ? m.content : JSON.stringify(m.content) }
    }))

    const response = await fetch(GLM_API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({ model, messages: processedMessages, stream: true, temperature: 0.7, top_p: 0.9, max_tokens: 1024 })
    })
    if (!response.ok) {
      const errText = await response.text()
      res.write(`data: ${JSON.stringify({ error: `AI服务错误: ${response.status}`, message: errText })}\n\n`)
      res.end(); return
    }
    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    const pump = async () => {
      try {
        while (true) {
          const { done, value } = await reader.read()
          if (done) { res.write('data: [DONE]\n\n'); res.end(); break }
          res.write(decoder.decode(value, { stream: true }))
        }
      } catch (err) { console.error('Vision stream error:', err); res.write(`data: ${JSON.stringify({ error: '流传输中断' })}\n\n`); res.end() }
    }
    pump()
  } catch (err) {
    console.error('Vision error:', err)
    if (!res.headersSent) res.status(500).json({ error: err.message })
  }
})

module.exports = router
