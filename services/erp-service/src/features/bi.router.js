const express = require('express')
const db = require('../../../shared/src/db/db').getDb()
const { authenticate, requirePermission } = require('../../../shared/src/middleware/auth')
const router = express.Router()
router.use(authenticate)
router.use(requirePermission('dashboard'))

// 日期校验下沉到共享模块（单一来源，避免双轨代码漂移）
const { sanitizeDate } = require('../../../shared/src/utils/date')

/* ===================================================================
 * 辅助：按 period 参数生成月份列表
 * ================================================================= */
function getMonths(period) {
  const map = { '3m': 3, '6m': 6, '12m': 12 }
  return map[period] || 6
}

function monthLabel(offset) {
  const d = new Date(); d.setMonth(d.getMonth() - offset)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

/* ===================================================================
 * GET /bi/overview  — 跨模块 KPI 卡片数据
 * ================================================================= */
router.get('/overview', (req, res) => {
  try {
    const now = new Date()
    const thisMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`

    // ---- HR ----
    const emp = db.prepare("SELECT COUNT(*) as c FROM employees WHERE status = 'active'").get()
    const newEmp = db.prepare("SELECT COUNT(*) as c FROM employees WHERE substr(hire_date,1,7) = ?").get(thisMonth)
    const avgSal = db.prepare("SELECT COALESCE(AVG(salary),0) as v FROM employees WHERE status = 'active'").get()
    const openJobs = db.prepare("SELECT COUNT(*) as c FROM job_postings WHERE status = 'open'").get()
    const cand = db.prepare("SELECT COUNT(*) as c FROM candidates").get()

    // ---- CRM ----
    const cust = db.prepare("SELECT COUNT(*) as c FROM customers").get()
    const won = db.prepare("SELECT COUNT(*) as cnt, COALESCE(SUM(amount),0) as val FROM sales_leads WHERE stage = 'won'").get()
    const openLeads = db.prepare("SELECT COUNT(*) as c FROM sales_leads WHERE stage NOT IN ('won','lost')").get()
    const openTickets = db.prepare("SELECT COUNT(*) as c FROM service_requests WHERE status IN ('open','in_progress')").get()

    // ---- Inventory ----
    const prod = db.prepare("SELECT COUNT(*) as c FROM products").get()
    const low = db.prepare("SELECT COUNT(*) as c FROM products WHERE stock_qty <= min_stock").get()
    const invVal = db.prepare("SELECT COALESCE(SUM(stock_qty * cost_price),0) as v FROM products").get()
    const pendPO = db.prepare("SELECT COUNT(*) as c FROM purchase_orders WHERE status IN ('pending','approved')").get()

    // ---- Finance ----
    const bankBal = db.prepare("SELECT COALESCE(SUM(balance),0) as v FROM accounts WHERE code LIKE '1%'").get()
    const ar = db.prepare("SELECT COALESCE(SUM(total - paid_amount),0) as v FROM invoices WHERE type = 'sales' AND status IN ('unpaid','partial')").get()
    const apInv = db.prepare("SELECT COALESCE(SUM(total - paid_amount),0) as v FROM invoices WHERE type = 'purchase' AND status IN ('unpaid','partial')").get()
    const monthRev = db.prepare(`SELECT COALESCE(SUM(vi.credit),0) as v FROM voucher_items vi
      JOIN vouchers v ON vi.voucher_id = v.id
      WHERE substr(v.date,1,7) = ? AND vi.account_id IN (SELECT id FROM accounts WHERE code LIKE '6%')`).get(thisMonth)

    // ---- Projects ----
    const activeProj = db.prepare("SELECT COUNT(*) as c FROM projects WHERE status IN ('planning','in_progress')").get()
    const totalT = db.prepare("SELECT COUNT(*) as c FROM tasks").get()
    const doneT = db.prepare("SELECT COUNT(*) as c FROM tasks WHERE status = 'completed'").get()
    const overdueT = db.prepare("SELECT COUNT(*) as c FROM tasks WHERE status != 'completed' AND due_date IS NOT NULL AND due_date < date('now')").get()
    const compRate = totalT.c > 0 ? Math.round(doneT.c / totalT.c * 100) : 0

    res.json({
      hr: {
        totalEmployees: emp.c,
        newEmployeesMonth: newEmp.c,
        avgSalary: Math.round(avgSal.v || 0),
        openJobs: openJobs.c,
        totalCandidates: cand.c,
      },
      crm: {
        totalCustomers: cust.c,
        wonDealAmount: won.val || 0,
        openLeads: openLeads.c,
        openTickets: openTickets.c,
      },
      inventory: {
        totalProducts: prod.c,
        lowStock: low.c,
        inventoryValue: invVal.v || 0,
        pendingOrders: pendPO.c,
      },
      finance: {
        bankBalance: bankBal.v || 0,
        receivables: ar.v || 0,
        payables: apInv.v || 0,
        monthRevenue: monthRev.v || 0,
      },
      projects: {
        activeProjects: activeProj.c,
        overdueTasks: overdueT.c,
        totalTasks: totalT.c,
        doneTasks: doneT.c,
        completionRate: compRate,
      },
    })
  } catch (e) { res.status(500).json({ error: e.message }) }
})

/* ===================================================================
 * GET /bi/multi-dimension  — 多维分析（所有图表数据）
 * ================================================================= */
router.get('/multi-dimension', (req, res) => {
  try {
    const months = 12

    // 客户行业分布
    const byIndustry = db.prepare("SELECT industry as name, COUNT(*) as count FROM customers WHERE industry IS NOT NULL AND industry != '' GROUP BY industry ORDER BY count DESC").all()

    // 客户地区分布（按省份）
    const byRegion = db.prepare("SELECT province as name, COUNT(*) as count FROM customers WHERE province IS NOT NULL AND province != '' GROUP BY province ORDER BY count DESC").all()

    // 部门人员与薪资
    const byDepartment = db.prepare(`SELECT d.name, COUNT(e.id) as count, COALESCE(AVG(e.salary),0) as avgSalary
      FROM departments d LEFT JOIN employees e ON e.department_id = d.id AND e.status = 'active'
      GROUP BY d.id ORDER BY count DESC`).all()

    // 产品分类库存
    const byProductCategory = db.prepare("SELECT category as name, COALESCE(SUM(stock_qty),0) as totalStock, COALESCE(SUM(stock_qty*cost_price),0) as totalCost FROM products WHERE category IS NOT NULL AND category != '' GROUP BY category ORDER BY totalCost DESC").all()

    // 项目状态
    const byProjectStatus = db.prepare("SELECT status as name, COUNT(*) as count FROM projects GROUP BY status ORDER BY count DESC").all()

    // 任务优先级
    const byTaskPriority = db.prepare("SELECT priority as name, COUNT(*) as count, SUM(CASE WHEN status='completed' THEN 1 ELSE 0 END) as done FROM tasks GROUP BY priority ORDER BY count DESC").all()

    // 采购订单状态
    const byOrderStatus = db.prepare("SELECT status as name, COUNT(*) as count FROM purchase_orders GROUP BY status").all()

    // 发票状态
    const byInvoiceStatus = db.prepare("SELECT status as name, COUNT(*) as count FROM invoices GROUP BY status").all()

    // 供应商 — 按信用评级
    const bySupplierRating = db.prepare("SELECT COALESCE(credit_rating, '未评级') as name, COUNT(*) as count FROM suppliers GROUP BY credit_rating ORDER BY count DESC").all()

    // 销售月度趋势（近12个月）
    const salesTrend = []
    for (let i = months - 1; i >= 0; i--) {
      const m = monthLabel(i)
      const row = db.prepare("SELECT COUNT(*) as totalCount, COALESCE(SUM(CASE WHEN stage='won' THEN amount ELSE 0 END),0) as wonAmount FROM sales_leads WHERE substr(created_at,1,7) = ?").get(m)
      salesTrend.push({ month: m, wonAmount: row.wonAmount || 0, totalCount: row.totalCount || 0 })
    }

    res.json({ byIndustry, byRegion, byDepartment, byProductCategory, byProjectStatus, byTaskPriority, byOrderStatus, byInvoiceStatus, bySupplierRating, salesTrend })
  } catch (e) { res.status(500).json({ error: e.message }) }
})

/* ===================================================================
 * GET /bi/trend?period=6m  — 趋势分析
 * ================================================================= */
router.get('/trend', (req, res) => {
  try {
    const months = getMonths(req.query.period)

    // ---- 收支趋势 ----
    const financeTrend = []
    for (let i = months - 1; i >= 0; i--) {
      const m = monthLabel(i)
      const income = db.prepare(`SELECT COALESCE(SUM(vi.credit),0) as v FROM voucher_items vi
        JOIN vouchers v ON vi.voucher_id = v.id
        WHERE substr(v.date,1,7) = ? AND vi.account_id IN (SELECT id FROM accounts WHERE code LIKE '6%')`).get(m)?.v || 0
      const expense = db.prepare(`SELECT COALESCE(SUM(vi.debit),0) as v FROM voucher_items vi
        JOIN vouchers v ON vi.voucher_id = v.id
        WHERE substr(v.date,1,7) = ? AND vi.account_id IN (SELECT id FROM accounts WHERE code LIKE '5%')`).get(m)?.v || 0
      financeTrend.push({ month: m, income, expense })
    }

    // ---- 应收应付趋势 ----
    const arApTrend = []
    for (let i = months - 1; i >= 0; i--) {
      const m = monthLabel(i)
      const arTotal = db.prepare("SELECT COALESCE(SUM(total),0) as v FROM invoices WHERE type='sales' AND substr(created_at,1,7) = ?").get(m)?.v || 0
      const arPaid = db.prepare("SELECT COALESCE(SUM(paid_amount),0) as v FROM invoices WHERE type='sales' AND substr(created_at,1,7) = ?").get(m)?.v || 0
      const apTotal = db.prepare("SELECT COALESCE(SUM(total),0) as v FROM invoices WHERE type='purchase' AND substr(created_at,1,7) = ?").get(m)?.v || 0
      const apPaid = db.prepare("SELECT COALESCE(SUM(paid_amount),0) as v FROM invoices WHERE type='purchase' AND substr(created_at,1,7) = ?").get(m)?.v || 0
      arApTrend.push({ month: m, arTotal, arPaid, apTotal, apPaid })
    }

    // ---- 新增客户趋势 ----
    const customerTrend = []
    for (let i = months - 1; i >= 0; i--) {
      const m = monthLabel(i)
      const c = db.prepare("SELECT COUNT(*) as count FROM customers WHERE substr(created_at,1,7) = ?").get(m)?.count || 0
      customerTrend.push({ month: m, count: c })
    }

    // ---- 销售线索趋势 ----
    const leadTrend = []
    for (let i = months - 1; i >= 0; i--) {
      const m = monthLabel(i)
      const row = db.prepare("SELECT COUNT(*) as count, COALESCE(SUM(amount),0) as amount FROM sales_leads WHERE substr(created_at,1,7) = ?").get(m)
      leadTrend.push({ month: m, count: row.count || 0, amount: row.amount || 0 })
    }

    // ---- 出入库趋势 ----
    const inventoryTrend = []
    for (let i = months - 1; i >= 0; i--) {
      const m = monthLabel(i)
      const inbound = db.prepare("SELECT COALESCE(SUM(quantity),0) as v FROM inventory_transactions WHERE type='in' AND substr(created_at,1,7) = ?").get(m)?.v || 0
      const outbound = db.prepare("SELECT COALESCE(SUM(quantity),0) as v FROM inventory_transactions WHERE type='out' AND substr(created_at,1,7) = ?").get(m)?.v || 0
      inventoryTrend.push({ month: m, inbound, outbound })
    }

    // ---- 工单趋势 ----
    const ticketTrend = []
    for (let i = months - 1; i >= 0; i--) {
      const m = monthLabel(i)
      const total = db.prepare("SELECT COUNT(*) as c FROM service_requests WHERE substr(created_at,1,7) = ?").get(m)?.count || 0
      const resolved = db.prepare("SELECT COUNT(*) as c FROM service_requests WHERE status='resolved' AND substr(created_at,1,7) = ?").get(m)?.count || 0
      ticketTrend.push({ month: m, total, resolved })
    }

    // ---- 任务完成趋势 ----
    const taskTrend = []
    for (let i = months - 1; i >= 0; i--) {
      const m = monthLabel(i)
      const c = db.prepare("SELECT COUNT(*) as count FROM tasks WHERE status='completed' AND substr(completed_at,1,7) = ?").get(m)?.count || 0
      taskTrend.push({ month: m, count: c })
    }

    res.json({ financeTrend, arApTrend, customerTrend, leadTrend, inventoryTrend, ticketTrend, taskTrend })
  } catch (e) { res.status(500).json({ error: e.message }) }
})

/* ===================================================================
 * GET /bi/forecast  — 智能预测（基于历史数据简单线性外推）
 * ================================================================= */
router.get('/forecast', (req, res) => {
  try {
    const months = 6

    // ---- 历史收支 ----
    const incomeHistory = []
    const expenseHistory = []
    for (let i = months - 1; i >= 0; i--) {
      const m = monthLabel(i)
      const income = db.prepare(`SELECT COALESCE(SUM(vi.credit),0) as v FROM voucher_items vi
        JOIN vouchers v ON vi.voucher_id = v.id
        WHERE substr(v.date,1,7) = ? AND vi.account_id IN (SELECT id FROM accounts WHERE code LIKE '6%')`).get(m)?.v || 0
      const expense = db.prepare(`SELECT COALESCE(SUM(vi.debit),0) as v FROM voucher_items vi
        JOIN vouchers v ON vi.voucher_id = v.id
        WHERE substr(v.date,1,7) = ? AND vi.account_id IN (SELECT id FROM accounts WHERE code LIKE '5%')`).get(m)?.v || 0
      incomeHistory.push({ month: m, total: income })
      expenseHistory.push({ month: m, total: expense })
    }

    // 简单平均（实际项目中可用线性回归）
    const avgIncome = incomeHistory.reduce((s, d) => s + d.total, 0) / Math.max(incomeHistory.length, 1)
    const avgExpense = expenseHistory.reduce((s, d) => s + d.total, 0) / Math.max(expenseHistory.length, 1)

    // ---- 赢单率 ----
    const totalLeads = db.prepare("SELECT COUNT(*) as c FROM sales_leads").get().c || 0
    const wonLeads = db.prepare("SELECT COUNT(*) as c FROM sales_leads WHERE stage='won'").get().c || 0
    const winRate = totalLeads > 0 ? Math.round(wonLeads / totalLeads * 100) : 0

    // 管道价值
    const pipelineValue = db.prepare("SELECT COALESCE(SUM(amount),0) as v FROM sales_leads WHERE stage NOT IN ('won','lost')").get().v || 0

    // 预测新增客户（近3月平均）
    let newCustTotal = 0
    for (let i = 2; i >= 0; i--) {
      newCustTotal += db.prepare("SELECT COUNT(*) as c FROM customers WHERE substr(created_at,1,7) = ?").get(monthLabel(i))?.count || 0
    }
    const forecastCustomers = Math.round(newCustTotal / 3)

    // ---- 库存消耗预警 ----
    const consumption = db.prepare(`
      SELECT p.id, p.name, p.category, p.stock_qty, p.min_stock, p.unit,
        COALESCE((SELECT ABS(SUM(quantity)) FROM inventory_transactions WHERE product_id = p.id AND type='out' AND substr(created_at,1,7) = ?), 0) as outThisMonth
      FROM products p WHERE p.stock_qty > 0
    `).all(monthLabel(0))

    const consumptionForecast = consumption.map(p => {
      const dailyConsumption = Math.round((p.outThisMonth || 0) / 30 * 10) / 10
      const daysRemaining = dailyConsumption > 0 ? Math.round(p.stock_qty / dailyConsumption) : 999
      return { ...p, dailyConsumption, daysRemaining }
    }).sort((a, b) => a.daysRemaining - b.daysRemaining).slice(0, 10)

    // ---- 逾期应收 ----
    const overdueInvoices = db.prepare(`
      SELECT i.invoice_no, c.name as customer_name, i.total, i.paid_amount, (i.total - i.paid_amount) as remaining, i.due_date,
        CAST(julianday('now') - julianday(i.due_date) AS INTEGER) as overdueDays
      FROM invoices i LEFT JOIN customers c ON i.customer_id = c.id
      WHERE i.type='sales' AND i.status IN ('unpaid','partial') AND i.due_date IS NOT NULL AND i.due_date < date('now')
      ORDER BY overdueDays DESC LIMIT 10
    `).all()

    res.json({
      incomeHistory,
      expenseHistory,
      forecastIncome: Math.round(avgIncome),
      forecastExpense: Math.round(avgExpense),
      winRate,
      pipelineValue,
      forecastCustomers,
      consumption: consumptionForecast,
      overdueInvoices,
    })
  } catch (e) { res.status(500).json({ error: e.message }) }
})

/* ===================================================================
 * GET /bi/report/:type  — 报表中心
 * ================================================================= */
router.get('/report/:type', (req, res) => {
  try {
    const { type } = req.params
    const { start_date, end_date, group_by } = req.query
    const sd = sanitizeDate(start_date)
    const ed = sanitizeDate(end_date)
    if ((start_date && sd === undefined) || (end_date && ed === undefined)) {
      return res.status(400).json({ error: '日期格式无效，必须为 YYYY-MM-DD' })
    }
    const hasDate = sd || ed
    const dateFilter = hasDate ? (() => {
      const conds = []
      if (sd) conds.push(`strftime('%s', created_at||'T00:00:00') >= strftime('%s','${sd}T00:00:00')`)
      if (ed) conds.push(`strftime('%s', created_at||'T23:59:59') <= strftime('%s','${ed}T23:59:59')`)
      return 'WHERE ' + conds.join(' AND ')
    })() : ''

    if (type === 'sales') {
      // 销售报表
      let groupCol = 'stage'
      if (group_by === 'customer') groupCol = 'customer_name'
      const main = db.prepare(`SELECT ${groupCol} as groupKey, COUNT(*) as count, COALESCE(SUM(amount),0) as totalAmount, COALESCE(AVG(amount),0) as avgAmount FROM sales_leads ${dateFilter} GROUP BY ${groupCol} ORDER BY totalAmount DESC`).all()
      const summaryRow = db.prepare(`SELECT COUNT(*) as totalCount, COALESCE(SUM(amount),0) as totalAmount, COALESCE(AVG(amount),0) as avgAmount, COALESCE(SUM(CASE WHEN stage='won' THEN amount ELSE 0 END),0) as wonAmount, COALESCE(SUM(CASE WHEN stage='lost' THEN amount ELSE 0 END),0) as lostAmount FROM sales_leads ${dateFilter}`).get()
      res.json({ summary: summaryRow, main })
      return
    }

    if (type === 'finance') {
      const main = db.prepare(`SELECT v.type as groupKey, COUNT(*) as count, COALESCE(SUM(vi.credit),0) as totalAmount, COALESCE(SUM(vi.debit),0) as totalPaid FROM vouchers v LEFT JOIN voucher_items vi ON vi.voucher_id = v.id ${dateFilter.replace('created_at', 'v.date')} GROUP BY v.type`).all()
      const sumRow = db.prepare(`SELECT COUNT(*) as totalCount, COALESCE(SUM(vi.credit + vi.debit),0) as totalAmount FROM vouchers v LEFT JOIN voucher_items vi ON vi.voucher_id = v.id ${dateFilter.replace('created_at', 'v.date')}`).get()
      const taxRow = db.prepare(`SELECT COALESCE(SUM(vi.credit),0) as totalTax FROM voucher_items vi JOIN vouchers v ON vi.voucher_id = v.id WHERE vi.account_id IN (SELECT id FROM accounts WHERE code LIKE '2221%')`).get()
      res.json({ summary: { ...sumRow, totalTax: taxRow?.totalTax || 0 }, main })
      return
    }

    if (type === 'inventory') {
      const summary = db.prepare("SELECT COUNT(*) as totalProducts, COALESCE(SUM(stock_qty * cost_price),0) as totalCostValue, COALESCE(SUM(stock_qty * sale_price),0) as totalSaleValue, SUM(CASE WHEN stock_qty <= min_stock AND min_stock > 0 THEN 1 ELSE 0 END) as lowStockCount, SUM(CASE WHEN stock_qty = 0 THEN 1 ELSE 0 END) as outOfStockCount FROM products").get()
      const avgRow = db.prepare("SELECT COALESCE(AVG((sale_price - cost_price) / NULLIF(cost_price,0) * 100),0) as avgMargin FROM products WHERE cost_price > 0").get()
      summary.avgMargin = Math.round(avgRow.avgMargin * 10) / 10
      const transactions = db.prepare(`SELECT t.*, p.name as product_name, u.full_name as operator_name FROM inventory_transactions t
        LEFT JOIN products p ON t.product_id = p.id LEFT JOIN users u ON t.operator_id = u.id
        ${dateFilter ? dateFilter.replace('created_at', 't.created_at') : ''}
        ORDER BY t.created_at DESC LIMIT 100`).all()
      res.json({ summary, transactions })
      return
    }

    if (type === 'hr') {
      const summary = db.prepare("SELECT COUNT(*) as totalEmployees, COALESCE(AVG(salary),0) as avgSalary, COALESCE(MAX(salary),0) as maxSalary, COALESCE(MIN(salary),0) as minSalary, COALESCE(SUM(salary),0) as totalSalaryCost FROM employees WHERE status='active'").get()
      const deptStats = db.prepare(`SELECT d.name as department, COUNT(e.id) as count, COALESCE(AVG(e.salary),0) as avgSalary, COALESCE(SUM(e.salary),0) as totalSalary
        FROM departments d LEFT JOIN employees e ON e.department_id = d.id AND e.status = 'active' GROUP BY d.id ORDER BY count DESC`).all()
      const employees = db.prepare(`SELECT e.*, d.name as department_name FROM employees e LEFT JOIN departments d ON e.department_id = d.id ${dateFilter ? dateFilter.replace('created_at', 'e.created_at') : ''} ORDER BY e.created_at DESC`).all()
      res.json({ summary, deptStats, employees })
      return
    }

    if (type === 'projects') {
      const summary = db.prepare("SELECT COUNT(*) as totalProjects, COALESCE(SUM(budget),0) as totalBudget, COALESCE(SUM(actual_cost),0) as totalCost, COALESCE(AVG(progress),0) as avgProgress, SUM(CASE WHEN status IN ('planning','in_progress') THEN 1 ELSE 0 END) as activeCount, SUM(CASE WHEN status='completed' THEN 1 ELSE 0 END) as completedCount FROM projects").get()
      const projects = db.prepare(`SELECT p.*, c.name as customer_name, u.full_name as manager_name,
        (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id) as totalTasks,
        (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id AND t.status='completed') as doneTasks
        FROM projects p LEFT JOIN customers c ON p.customer_id = c.id LEFT JOIN users u ON p.manager_id = u.id
        ${dateFilter ? dateFilter.replace('created_at', 'p.created_at') : ''}
        ORDER BY p.created_at DESC`).all()
      res.json({ summary, projects })
      return
    }

    res.status(400).json({ error: '未知报表类型' })
  } catch (e) { res.status(500).json({ error: e.message }) }
})

/* ===================================================================
 * 保留的旧端点（兼容 Dashboard 等）
 * ================================================================= */
router.get('/revenue-trend', (req, res) => {
  try {
    const months = Number(req.query.months) || 6
    const trend = []
    for (let i = months - 1; i >= 0; i--) {
      const m = monthLabel(i)
      const income = db.prepare(`SELECT COALESCE(SUM(vi.credit),0) as v FROM voucher_items vi
        JOIN vouchers v ON vi.voucher_id = v.id WHERE substr(v.date,1,7) = ? AND vi.account_id IN (SELECT id FROM accounts WHERE code LIKE '6%')`).get(m)?.v || 0
      const expense = db.prepare(`SELECT COALESCE(SUM(vi.debit),0) as v FROM voucher_items vi
        JOIN vouchers v ON vi.voucher_id = v.id WHERE substr(v.date,1,7) = ? AND vi.account_id IN (SELECT id FROM accounts WHERE code LIKE '5%')`).get(m)?.v || 0
      trend.push({ month: m, income, expense })
    }
    res.json(trend)
  } catch (e) { res.status(500).json({ error: e.message }) }
})

router.get('/sales-funnel', (req, res) => {
  try {
    const stages = ['lead', 'qualified', 'proposal', 'negotiation', 'won']
    const funnel = stages.map(stage => {
      const row = db.prepare("SELECT COUNT(*) as count, COALESCE(SUM(amount),0) as amount FROM sales_leads WHERE stage = ?").get(stage)
      return { stage, count: row.count, amount: row.amount }
    })
    res.json(funnel)
  } catch (e) { res.status(500).json({ error: e.message }) }
})

router.get('/dept-distribution', (req, res) => {
  try {
    const dist = db.prepare(`SELECT d.name, COUNT(e.id) as count FROM departments d
      LEFT JOIN employees e ON e.department_id = d.id AND e.status = 'active'
      GROUP BY d.id ORDER BY count DESC`).all()
    res.json(dist)
  } catch (e) { res.status(500).json({ error: e.message }) }
})

router.get('/product-sales', (req, res) => {
  try {
    const top = db.prepare(`SELECT p.name, SUM(poi.quantity) as total_qty, SUM(poi.amount) as total_amount
      FROM purchase_order_items poi JOIN products p ON poi.product_id = p.id
      JOIN purchase_orders po ON poi.order_id = po.id WHERE po.status != 'cancelled'
      GROUP BY p.id ORDER BY total_qty DESC LIMIT 10`).all()
    res.json(top)
  } catch (e) { res.status(500).json({ error: e.message }) }
})

module.exports = router
