const express = require('express');
const { getDb } = require('../../database/db');
const { authenticate, requirePermission } = require('../../middleware/auth');
const { orgContext } = require('../../middleware/org');
const { currentOrgId } = require('../../utils/org');
const { scopeFilter } = require('../../utils/scope');
const { hasModuleAccess } = require('../insights/actions.service');
const { canViewField } = require('../../../../services/shared/src/middleware/authz');

const router = express.Router();
router.use(authenticate, requirePermission('dashboard'), orgContext);

// 日期校验下沉到共享模块（单一来源，避免双轨代码漂移）
const { sanitizeDate } = require('../../../../services/shared/src/utils/date');
const cache = require('../../utils/cache');
const { subscribe } = require('../../utils/events');

// 概览为重聚合查询，缓存 15s；按组织分 key，业务写事件发生时按前缀失效
const OVERVIEW_CACHE_PREFIX = 'bi:overview';
for (const evt of ['finance.invoice.created', 'finance.invoice.paid', 'inventory.purchase_order.received', 'finance.voucher.created']) {
  subscribe(evt, () => cache.invalidate(OVERVIEW_CACHE_PREFIX));
}

// ===================== 综合概览 KPI =====================
router.get('/overview', (req, res) => {
  try {
    const orgId = currentOrgId(req);
    const can = (m) => hasModuleAccess(req.authz, m);
    const cacheKey = `${OVERVIEW_CACHE_PREFIX}:${orgId}:${req.user.id}:${req.authz?.dataScope || 'self'}:${(req.authz?.permissions || []).slice().sort().join(',')}`;
    const cached = cache.get(cacheKey);
    if (cached !== undefined) return res.json(cached);
    const db = getDb();

    const hrScope = scopeFilter(req, { deptColumn: 'e.department_id' });
    const customerScope = scopeFilter(req, { ownerColumns: 'c.owner_id', orgColumn: 'c.org_id' });
    const leadScope = scopeFilter(req, { ownerColumns: 'l.owner_id', orgColumn: 'l.org_id' });
    const ticketScope = scopeFilter(req, { ownerColumns: ['s.assignee_id', 's.created_by'], orgColumn: 's.org_id' });
    const orderScope = scopeFilter(req, { ownerColumns: 'po.created_by', orgColumn: 'po.org_id' });
    const invoiceScope = scopeFilter(req, { ownerColumns: 'i.created_by', orgColumn: 'i.org_id' });
    const projectScope = scopeFilter(req, { ownerColumns: 'p.manager_id', orgColumn: 'p.org_id' });

    let hr = null;
    if (can('hr')) {
      const empWhere = `FROM employees e WHERE e.status='active' AND e.org_id = ?${hrScope.sql}`;
      const totalEmployees = db.prepare(`SELECT COUNT(*) as cnt ${empWhere}`).get(orgId, ...hrScope.params).cnt;
      const newEmployeesMonth = db.prepare(`SELECT COUNT(*) as cnt ${empWhere} AND e.hire_date >= date('now', '-30 days')`).get(orgId, ...hrScope.params).cnt;
      const avgSalary = db.prepare(`SELECT AVG(e.salary) as val ${empWhere}`).get(orgId, ...hrScope.params).val || 0;
      const openJobs = db.prepare("SELECT COUNT(*) as cnt FROM job_postings WHERE status='open'").get().cnt;
      const totalCandidates = db.prepare("SELECT COUNT(*) as cnt FROM candidates").get().cnt;
      hr = { totalEmployees, newEmployeesMonth, avgSalary: Math.round(avgSalary), openJobs, totalCandidates };
    }

    let crm = null;
    if (can('crm')) {
      const totalCustomers = db.prepare(`SELECT COUNT(*) as cnt FROM customers c WHERE c.status='active'${customerScope.sql}`).get(...customerScope.params).cnt;
      const wonDealAmount = db.prepare(`SELECT SUM(l.amount) as total FROM sales_leads l WHERE l.stage='won'${leadScope.sql}`).get(...leadScope.params).total || 0;
      const openLeads = db.prepare(`SELECT COUNT(*) as cnt FROM sales_leads l WHERE l.stage NOT IN ('won','lost')${leadScope.sql}`).get(...leadScope.params).cnt;
      const openTickets = db.prepare(`SELECT COUNT(*) as cnt FROM service_requests s WHERE s.status IN ('open','in_progress')${ticketScope.sql}`).get(...ticketScope.params).cnt;
      crm = { totalCustomers, wonDealAmount, openLeads, openTickets };
    }

    let inventory = null;
    if (can('inventory')) {
      const totalProducts = db.prepare("SELECT COUNT(*) as cnt FROM products WHERE status='active' AND org_id = ?").get(orgId).cnt;
      const lowStock = db.prepare("SELECT COUNT(*) as cnt FROM products WHERE stock_qty <= min_stock AND status='active' AND org_id = ?").get(orgId).cnt;
      const inventoryValue = db.prepare("SELECT SUM(stock_qty * cost_price) as val FROM products WHERE status='active' AND org_id = ?").get(orgId).val || 0;
      const pendingOrders = db.prepare(`SELECT COUNT(*) as cnt FROM purchase_orders po WHERE po.status IN ('draft','pending','approved')${orderScope.sql}`).get(...orderScope.params).cnt;
      inventory = { totalProducts, lowStock, inventoryValue: Math.round(inventoryValue), pendingOrders };
    }

    let finance = null;
    if (can('finance')) {
      const bankBalance = db.prepare("SELECT balance FROM accounts WHERE code='1002'").get()?.balance || 0;
      const receivables = db.prepare(`SELECT SUM(COALESCE(NULLIF(i.base_total,0), i.total) - i.paid_amount * COALESCE(i.exchange_rate,1)) as amt FROM invoices i WHERE i.type='sales' AND i.status!='paid'${invoiceScope.sql}`).get(...invoiceScope.params)?.amt || 0;
      const payables = db.prepare(`SELECT SUM(COALESCE(NULLIF(i.base_total,0), i.total) - i.paid_amount * COALESCE(i.exchange_rate,1)) as amt FROM invoices i WHERE i.type='purchase' AND i.status!='paid'${invoiceScope.sql}`).get(...invoiceScope.params)?.amt || 0;
      const monthRevenue = db.prepare(`SELECT SUM(i.amount * COALESCE(i.exchange_rate,1)) as total FROM invoices i WHERE i.type='sales' AND i.created_at >= date('now', '-30 days')${invoiceScope.sql}`).get(...invoiceScope.params).total || 0;
      finance = { bankBalance, receivables, payables, monthRevenue };
    }

    let projects = null;
    if (can('projects')) {
      const activeProjects = db.prepare(`SELECT COUNT(*) as cnt FROM projects p WHERE p.status='in_progress'${projectScope.sql}`).get(...projectScope.params).cnt;
      const overdueTasks = db.prepare(`SELECT COUNT(*) as cnt FROM tasks t JOIN projects p ON p.id = t.project_id WHERE t.status != 'done' AND t.due_date < date('now')${projectScope.sql}`).get(...projectScope.params).cnt;
      const totalTasks = db.prepare(`SELECT COUNT(*) as cnt FROM tasks t JOIN projects p ON p.id = t.project_id WHERE 1=1${projectScope.sql}`).get(...projectScope.params).cnt;
      const doneTasks = db.prepare(`SELECT COUNT(*) as cnt FROM tasks t JOIN projects p ON p.id = t.project_id WHERE t.status='done'${projectScope.sql}`).get(...projectScope.params).cnt;
      projects = { activeProjects, overdueTasks, totalTasks, doneTasks, completionRate: totalTasks ? Math.round(doneTasks / totalTasks * 100) : 0 };
    }

    const payload = { hr, crm, inventory, finance, projects };
    cache.set(cacheKey, payload, 15000);
    res.json(payload);
  } catch (e) {
    console.error('BI overview error:', e);
    res.status(500).json({ error: e.message });
  }
});

// ===================== 多维分析 =====================
router.get('/multi-dimension', (req, res) => {
  try {
    const db = getDb();
    const orgId = currentOrgId(req);
    const can = (m) => hasModuleAccess(req.authz, m);
    const customerScope = scopeFilter(req, { ownerColumns: 'c.owner_id', orgColumn: 'c.org_id' });
    const leadScope = scopeFilter(req, { ownerColumns: 'l.owner_id', orgColumn: 'l.org_id' });
    const hrScope = scopeFilter(req, { deptColumn: 'e.department_id' });
    const projectScope = scopeFilter(req, { ownerColumns: 'p.manager_id', orgColumn: 'p.org_id' });
    const orderScope = scopeFilter(req, { ownerColumns: 'po.created_by', orgColumn: 'po.org_id' });
    const invoiceScope = scopeFilter(req, { ownerColumns: 'i.created_by', orgColumn: 'i.org_id' });

    const byIndustry = can('crm') ? db.prepare(`
      SELECT COALESCE(NULLIF(c.industry, ''), '其他') as name, COUNT(*) as count, SUM(c.annual_value) as totalValue
      FROM customers c WHERE c.status='active'${customerScope.sql}
      GROUP BY CASE WHEN c.industry IS NULL OR c.industry='' THEN '其他' ELSE c.industry END
      ORDER BY count DESC LIMIT 10
    `).all(...customerScope.params) : null;

    const byRegion = can('crm') ? db.prepare(`
      SELECT COALESCE(c.province, '未知') as name, COUNT(*) as count
      FROM customers c WHERE c.status='active'${customerScope.sql}
      GROUP BY c.province ORDER BY count DESC LIMIT 10
    `).all(...customerScope.params) : null;

    const byProductCategory = can('inventory') ? db.prepare(`
      SELECT category as name,
             COUNT(*) as count,
             SUM(stock_qty) as totalStock,
             SUM(stock_qty * cost_price) as totalCost,
             SUM(stock_qty * sale_price) as totalSaleValue
      FROM products WHERE status='active' AND org_id = ?
      GROUP BY category ORDER BY totalCost DESC LIMIT 10
    `).all(orgId) : null;

    const bySupplierRating = can('inventory') ? db.prepare(`
      SELECT credit_rating as name, COUNT(*) as count
      FROM suppliers WHERE status='active' AND org_id = ?
      GROUP BY credit_rating
    `).all(orgId) : null;

    const byDepartment = can('hr') ? db.prepare(`
      SELECT d.name, COUNT(e.id) as count,
             AVG(e.salary) as avgSalary,
             SUM(e.salary) as totalSalary
      FROM departments d
      LEFT JOIN employees e ON d.id = e.department_id AND e.status='active' AND e.org_id = ?
      WHERE 1=1${hrScope.sql}
      GROUP BY d.id ORDER BY count DESC
    `).all(orgId, ...hrScope.params) : null;

    const byProjectStatus = can('projects') ? db.prepare(`
      SELECT p.status as name, COUNT(*) as count, SUM(p.budget) as totalBudget, SUM(p.actual_cost) as totalCost
      FROM projects p WHERE 1=1${projectScope.sql} GROUP BY p.status
    `).all(...projectScope.params) : null;

    const byTaskPriority = can('projects') ? db.prepare(`
      SELECT t.priority as name, COUNT(*) as count,
             SUM(CASE WHEN t.status='done' THEN 1 ELSE 0 END) as done
      FROM tasks t JOIN projects p ON p.id = t.project_id
      WHERE 1=1${projectScope.sql} GROUP BY t.priority
    `).all(...projectScope.params) : null;

    const byOrderStatus = can('inventory') ? db.prepare(`
      SELECT po.status as name, COUNT(*) as count, SUM(COALESCE(NULLIF(po.base_total,0), po.total_amount)) as totalAmount
      FROM purchase_orders po WHERE 1=1${orderScope.sql} GROUP BY po.status
    `).all(...orderScope.params) : null;

    const byInvoiceStatus = can('finance') ? db.prepare(`
      SELECT i.status as name, COUNT(*) as count, SUM(COALESCE(NULLIF(i.base_total,0), i.total)) as totalAmount
      FROM invoices i WHERE 1=1${invoiceScope.sql} GROUP BY i.status
    `).all(...invoiceScope.params) : null;

    const salesTrend = can('crm') ? db.prepare(`
      SELECT strftime('%Y-%m', l.created_at) as month,
             SUM(CASE WHEN l.stage='won' THEN l.amount ELSE 0 END) as wonAmount,
             COUNT(CASE WHEN l.stage='won' THEN 1 END) as wonCount,
             COUNT(*) as totalCount
      FROM sales_leads l WHERE l.created_at >= date('now', '-12 months')${leadScope.sql}
      GROUP BY strftime('%Y-%m', l.created_at) ORDER BY month
    `).all(...leadScope.params) : null;

    res.json({
      byIndustry, byRegion, byProductCategory, bySupplierRating,
      byDepartment, byProjectStatus, byTaskPriority,
      byOrderStatus, byInvoiceStatus, salesTrend,
    });
  } catch (e) {
    console.error('BI multi-dimension error:', e);
    res.status(500).json({ error: e.message });
  }
});

// ===================== 趋势分析 =====================
router.get('/trend', (req, res) => {
  try {
    const db = getDb();
    const orgId = currentOrgId(req);
    const can = (m) => hasModuleAccess(req.authz, m);
    const { period = '6m' } = req.query;
    const months = period === '12m' ? 12 : period === '3m' ? 3 : 6;

    const invoiceScope = scopeFilter(req, { ownerColumns: 'i.created_by', orgColumn: 'i.org_id' });
    const customerScope = scopeFilter(req, { ownerColumns: 'c.owner_id', orgColumn: 'c.org_id' });
    const leadScope = scopeFilter(req, { ownerColumns: 'l.owner_id', orgColumn: 'l.org_id' });
    const ticketScope = scopeFilter(req, { ownerColumns: ['s.assignee_id', 's.created_by'], orgColumn: 's.org_id' });
    const projectScope = scopeFilter(req, { ownerColumns: 'p.manager_id', orgColumn: 'p.org_id' });

    const financeTrend = can('finance') ? db.prepare(`
      SELECT strftime('%Y-%m', i.created_at) as month,
             SUM(CASE WHEN i.type='sales' THEN i.amount * COALESCE(i.exchange_rate,1) ELSE 0 END) as income,
             SUM(CASE WHEN i.type='purchase' THEN i.amount * COALESCE(i.exchange_rate,1) ELSE 0 END) as expense
      FROM invoices i WHERE i.created_at >= date('now', '-${months} months')${invoiceScope.sql}
      GROUP BY strftime('%Y-%m', i.created_at) ORDER BY month
    `).all(...invoiceScope.params) : null;

    const arApTrend = can('finance') ? db.prepare(`
      SELECT strftime('%Y-%m', i.created_at) as month,
             SUM(CASE WHEN i.type='sales' THEN COALESCE(NULLIF(i.base_total,0), i.total) ELSE 0 END) as arTotal,
             SUM(CASE WHEN i.type='sales' THEN i.paid_amount * COALESCE(i.exchange_rate,1) ELSE 0 END) as arPaid,
             SUM(CASE WHEN i.type='purchase' THEN COALESCE(NULLIF(i.base_total,0), i.total) ELSE 0 END) as apTotal,
             SUM(CASE WHEN i.type='purchase' THEN i.paid_amount * COALESCE(i.exchange_rate,1) ELSE 0 END) as apPaid
      FROM invoices i WHERE i.created_at >= date('now', '-${months} months')${invoiceScope.sql}
      GROUP BY strftime('%Y-%m', i.created_at) ORDER BY month
    `).all(...invoiceScope.params) : null;

    const customerTrend = can('crm') ? db.prepare(`
      SELECT strftime('%Y-%m', c.created_at) as month, COUNT(*) as count
      FROM customers c WHERE c.created_at >= date('now', '-${months} months')${customerScope.sql}
      GROUP BY strftime('%Y-%m', c.created_at) ORDER BY month
    `).all(...customerScope.params) : null;

    const leadTrend = can('crm') ? db.prepare(`
      SELECT strftime('%Y-%m', l.created_at) as month, COUNT(*) as count, SUM(l.amount) as amount
      FROM sales_leads l WHERE l.created_at >= date('now', '-${months} months')${leadScope.sql}
      GROUP BY strftime('%Y-%m', l.created_at) ORDER BY month
    `).all(...leadScope.params) : null;

    const inventoryTrend = can('inventory') ? db.prepare(`
      SELECT strftime('%Y-%m', it.created_at) as month,
             SUM(CASE WHEN it.type='in' THEN it.quantity ELSE 0 END) as inbound,
             SUM(CASE WHEN it.type='out' THEN it.quantity ELSE 0 END) as outbound
      FROM inventory_transactions it JOIN products p ON p.id = it.product_id
      WHERE p.org_id = ? AND it.created_at >= date('now', '-${months} months')
      GROUP BY strftime('%Y-%m', it.created_at) ORDER BY month
    `).all(orgId) : null;

    const taskTrend = can('projects') ? db.prepare(`
      SELECT strftime('%Y-%m', t.completed_at) as month, COUNT(*) as count
      FROM tasks t JOIN projects p ON p.id = t.project_id
      WHERE t.completed_at IS NOT NULL AND t.completed_at >= date('now', '-${months} months')${projectScope.sql}
      GROUP BY strftime('%Y-%m', t.completed_at) ORDER BY month
    `).all(...projectScope.params) : null;

    const ticketTrend = can('crm') ? db.prepare(`
      SELECT strftime('%Y-%m', s.created_at) as month,
             COUNT(*) as total,
             SUM(CASE WHEN s.status='resolved' OR s.status='closed' THEN 1 ELSE 0 END) as resolved
      FROM service_requests s WHERE s.created_at >= date('now', '-${months} months')${ticketScope.sql}
      GROUP BY strftime('%Y-%m', s.created_at) ORDER BY month
    `).all(...ticketScope.params) : null;

    res.json({
      financeTrend, arApTrend, customerTrend, leadTrend,
      inventoryTrend, taskTrend, ticketTrend,
    });
  } catch (e) {
    console.error('BI trend error:', e);
    res.status(500).json({ error: e.message });
  }
});

// ===================== 预测分析 =====================
router.get('/forecast', (req, res) => {
  try {
    const db = getDb();
    const orgId = currentOrgId(req);
    const can = (m) => hasModuleAccess(req.authz, m);

    function linearForecast(data, key) {
      if (!data || data.length < 2) return null;
      const vals = data.map(d => d[key] || 0);
      const n = vals.length;
      const xs = vals.map((_, i) => i);
      const sumX = xs.reduce((a, b) => a + b, 0);
      const sumY = vals.reduce((a, b) => a + b, 0);
      const sumXY = xs.reduce((a, x, i) => a + x * vals[i], 0);
      const sumX2 = xs.reduce((a, x) => a + x * x, 0);
      const slope = (n * sumXY - sumX * sumY) / (n * sumX2 - sumX * sumX);
      const intercept = (sumY - slope * sumX) / n;
      return Math.round(slope * n + intercept);
    }

    const invoiceScope = scopeFilter(req, { ownerColumns: 'i.created_by', orgColumn: 'i.org_id' });
    const customerScope = scopeFilter(req, { ownerColumns: 'c.owner_id', orgColumn: 'c.org_id' });
    const leadScope = scopeFilter(req, { ownerColumns: 'l.owner_id', orgColumn: 'l.org_id' });

    let incomeData = null;
    let expenseData = null;
    let forecastIncome = null;
    let forecastExpense = null;
    let overdueInvoices = null;
    if (can('finance')) {
      incomeData = db.prepare(`
        SELECT strftime('%Y-%m', i.created_at) as month, SUM(i.amount * COALESCE(i.exchange_rate,1)) as total
        FROM invoices i WHERE i.type='sales' AND i.created_at >= date('now', '-6 months')${invoiceScope.sql}
        GROUP BY strftime('%Y-%m', i.created_at) ORDER BY month
      `).all(...invoiceScope.params);
      expenseData = db.prepare(`
        SELECT strftime('%Y-%m', i.created_at) as month, SUM(i.amount * COALESCE(i.exchange_rate,1)) as total
        FROM invoices i WHERE i.type='purchase' AND i.created_at >= date('now', '-6 months')${invoiceScope.sql}
        GROUP BY strftime('%Y-%m', i.created_at) ORDER BY month
      `).all(...invoiceScope.params);
      forecastIncome = linearForecast(incomeData, 'total');
      forecastExpense = linearForecast(expenseData, 'total');
      overdueInvoices = db.prepare(`
        SELECT i.invoice_no, c.name as customer_name, i.total, i.paid_amount,
               (COALESCE(NULLIF(i.base_total,0), i.total) - i.paid_amount * COALESCE(i.exchange_rate,1)) as remaining,
               i.due_date,
               JULIANDAY(date('now')) - JULIANDAY(i.due_date) as overdueDays
        FROM invoices i
        LEFT JOIN customers c ON i.customer_id = c.id
        WHERE i.type='sales' AND i.status != 'paid' AND i.due_date < date('now')${invoiceScope.sql}
        ORDER BY overdueDays DESC LIMIT 10
      `).all(...invoiceScope.params);
    }

    let forecastCustomers = null;
    let forecastLeadValue = null;
    let winRate = null;
    let pipelineValue = null;
    if (can('crm')) {
      const customerData = db.prepare(`
        SELECT strftime('%Y-%m', c.created_at) as month, COUNT(*) as total
        FROM customers c WHERE c.created_at >= date('now', '-6 months')${customerScope.sql}
        GROUP BY strftime('%Y-%m', c.created_at) ORDER BY month
      `).all(...customerScope.params);
      const leadData = db.prepare(`
        SELECT strftime('%Y-%m', l.created_at) as month, SUM(l.amount) as total
        FROM sales_leads l WHERE l.created_at >= date('now', '-6 months')${leadScope.sql}
        GROUP BY strftime('%Y-%m', l.created_at) ORDER BY month
      `).all(...leadScope.params);
      forecastCustomers = linearForecast(customerData, 'total');
      forecastLeadValue = linearForecast(leadData, 'total');
      const leadStages = db.prepare(`
        SELECT l.stage, COUNT(*) as count, SUM(l.amount) as amount FROM sales_leads l WHERE 1=1${leadScope.sql} GROUP BY l.stage
      `).all(...leadScope.params);
      const totalLeads = leadStages.reduce((s, l) => s + l.count, 0);
      const wonLeads = leadStages.find(l => l.stage === 'won')?.count || 0;
      winRate = totalLeads > 0 ? Math.round(wonLeads / totalLeads * 100) : 0;
      pipelineValue = leadStages.filter(l => !['won', 'lost'].includes(l.stage))
        .reduce((s, l) => s + (l.amount || 0), 0);
    }

    let consumption = null;
    if (can('inventory')) {
      consumption = db.prepare(`
        SELECT p.id, p.name, p.category, p.stock_qty, p.min_stock, p.unit,
               SUM(CASE WHEN it.type='out' THEN it.quantity ELSE 0 END) as outQty,
               COUNT(CASE WHEN it.type='out' THEN 1 END) as outDays
        FROM products p
        LEFT JOIN inventory_transactions it ON p.id = it.product_id AND it.created_at >= date('now', '-30 days')
        WHERE p.status='active' AND p.org_id = ?
        GROUP BY p.id
        HAVING outQty > 0
        ORDER BY p.stock_qty ASC LIMIT 10
      `).all(orgId).map(item => ({
        ...item,
        dailyConsumption: Math.round(item.outQty / 30 * 10) / 10,
        daysRemaining: item.outQty > 0 ? Math.round(item.stock_qty / (item.outQty / 30)) : 999,
      }));
    }

    res.json({
      forecastIncome, forecastExpense, forecastCustomers, forecastLeadValue,
      consumption, winRate, pipelineValue,
      overdueInvoices,
      incomeHistory: incomeData,
      expenseHistory: expenseData,
    });
  } catch (e) {
    console.error('BI forecast error:', e);
    res.status(500).json({ error: e.message });
  }
});

// ===================== 自定义报表 =====================
router.get('/report/:type', (req, res) => {
  try {
    const db = getDb();
    const orgId = currentOrgId(req);
    const { type } = req.params;
    const { start_date, end_date, group_by } = req.query;

    const reportModule = { sales: 'crm', finance: 'finance', inventory: 'inventory', hr: 'hr', projects: 'projects' }[type];
    if (!reportModule) return res.status(400).json({ error: '不支持的报表类型: ' + type });
    if (!hasModuleAccess(req.authz, reportModule)) {
      return res.status(403).json({ error: '无权查看该报表' });
    }

    const sd = sanitizeDate(start_date);
    const ed = sanitizeDate(end_date);
    if ((start_date && sd === undefined) || (end_date && ed === undefined)) {
      return res.status(400).json({ error: '日期格式无效，必须为 YYYY-MM-DD' });
    }
    const range = (alias) => sd && ed
      ? `AND ${alias}.created_at >= '${sd}' AND ${alias}.created_at <= '${ed} 23:59:59'`
      : `AND ${alias}.created_at >= date('now', '-30 days')`;

    const leadScope = scopeFilter(req, { ownerColumns: 'l.owner_id', orgColumn: 'l.org_id' });
    const invoiceScope = scopeFilter(req, { ownerColumns: 'i.created_by', orgColumn: 'i.org_id' });
    const projectScope = scopeFilter(req, { ownerColumns: 'p.manager_id', orgColumn: 'p.org_id' });
    const hrScope = scopeFilter(req, { deptColumn: 'e.department_id' });
    const canSalary = canViewField(req.authz, 'employees', 'salary');

    let data = {};

    switch (type) {
      case 'sales': {
        data.main = db.prepare(`
          SELECT
            CASE WHEN ? = 'customer' THEN COALESCE(l.customer_name, '未关联')
                 WHEN ? = 'stage' THEN l.stage
                 ELSE strftime('%Y-%m', l.created_at) END as groupKey,
            COUNT(*) as count, SUM(l.amount) as totalAmount, AVG(l.amount) as avgAmount
          FROM sales_leads l WHERE 1=1 ${range('l')}${leadScope.sql}
          GROUP BY groupKey ORDER BY totalAmount DESC LIMIT 50
        `).all(group_by, group_by, ...leadScope.params);
        data.summary = db.prepare(`
          SELECT COUNT(*) as totalCount, SUM(l.amount) as totalAmount,
                 SUM(CASE WHEN l.stage='won' THEN l.amount ELSE 0 END) as wonAmount,
                 SUM(CASE WHEN l.stage='lost' THEN l.amount ELSE 0 END) as lostAmount
          FROM sales_leads l WHERE 1=1 ${range('l')}${leadScope.sql}
        `).all(...leadScope.params)[0];
        break;
      }

      case 'finance': {
        data.main = db.prepare(`
          SELECT
            CASE WHEN ? = 'type' THEN CASE WHEN i.type='sales' THEN '应收' ELSE '应付' END
                 ELSE strftime('%Y-%m', i.created_at) END as groupKey,
            COUNT(*) as count,
            SUM(i.amount * COALESCE(i.exchange_rate,1)) as totalAmount,
            SUM(i.tax * COALESCE(i.exchange_rate,1)) as totalTax,
            SUM(COALESCE(NULLIF(i.base_total,0), i.total)) as totalWithTax,
            SUM(i.paid_amount * COALESCE(i.exchange_rate,1)) as totalPaid
          FROM invoices i WHERE 1=1 ${range('i')}${invoiceScope.sql}
          GROUP BY groupKey ORDER BY totalAmount DESC LIMIT 50
        `).all(group_by, ...invoiceScope.params);
        data.summary = db.prepare(`
          SELECT COUNT(*) as totalCount,
                 SUM(CASE WHEN i.type='sales' THEN i.amount * COALESCE(i.exchange_rate,1) ELSE 0 END) as totalIncome,
                 SUM(CASE WHEN i.type='purchase' THEN i.amount * COALESCE(i.exchange_rate,1) ELSE 0 END) as totalExpense,
                 SUM(i.tax * COALESCE(i.exchange_rate,1)) as totalTax,
                 SUM(i.paid_amount * COALESCE(i.exchange_rate,1)) as totalPaid,
                 SUM(COALESCE(NULLIF(i.base_total,0), i.total) - i.paid_amount * COALESCE(i.exchange_rate,1)) as outstanding
          FROM invoices i WHERE 1=1 ${range('i')}${invoiceScope.sql}
        `).all(...invoiceScope.params)[0];
        break;
      }

      case 'inventory': {
        data.main = db.prepare(`
          SELECT p.code, p.name, p.category, p.unit, p.stock_qty, p.cost_price, p.sale_price,
                 p.min_stock, p.max_stock, s.name as supplier_name,
                 (p.stock_qty * p.cost_price) as totalCost,
                 CASE WHEN p.stock_qty <= 0 THEN '断货'
                      WHEN p.stock_qty <= p.min_stock THEN '低库存'
                      WHEN p.stock_qty >= p.max_stock THEN '超库存'
                      ELSE '正常' END as stockStatus
          FROM products p LEFT JOIN suppliers s ON p.supplier_id = s.id
          WHERE p.status='active' AND p.org_id = ? ORDER BY totalCost DESC LIMIT 100
        `).all(orgId);
        data.summary = db.prepare(`
          SELECT COUNT(*) as totalProducts,
                 SUM(stock_qty * cost_price) as totalCostValue,
                 SUM(stock_qty * sale_price) as totalSaleValue,
                 SUM(CASE WHEN stock_qty <= min_stock THEN 1 ELSE 0 END) as lowStockCount,
                 SUM(CASE WHEN stock_qty <= 0 THEN 1 ELSE 0 END) as outOfStockCount,
                 AVG(sale_price - cost_price) as avgMargin
          FROM products WHERE status='active' AND org_id = ?
        `).all(orgId)[0];
        data.transactions = db.prepare(`
          SELECT it.*, p.name as product_name, u.full_name as operator_name
          FROM inventory_transactions it
          JOIN products p ON it.product_id = p.id
          LEFT JOIN users u ON it.operator_id = u.id
          WHERE p.org_id = ? AND it.created_at >= ${sd && ed ? `'${sd}'` : "date('now', '-30 days')"}
            ${ed ? `AND it.created_at <= '${ed} 23:59:59'` : ''}
          ORDER BY it.created_at DESC LIMIT 100
        `).all(orgId);
        break;
      }

      case 'hr': {
        data.employees = db.prepare(`
          SELECT e.*, d.name as department_name
          FROM employees e LEFT JOIN departments d ON e.department_id = d.id
          WHERE e.status='active' AND e.org_id = ?${hrScope.sql} ORDER BY e.hire_date DESC
        `).all(orgId, ...hrScope.params);
        if (!canSalary) {
          data.employees = data.employees.map(e => ({ ...e, salary: null }));
        }
        data.summary = db.prepare(`
          SELECT COUNT(*) as totalEmployees,
                 AVG(e.salary) as avgSalary, MAX(e.salary) as maxSalary, MIN(e.salary) as minSalary,
                 SUM(e.salary) as totalSalaryCost
          FROM employees e WHERE e.status='active' AND e.org_id = ?${hrScope.sql}
        `).all(orgId, ...hrScope.params)[0];
        if (!canSalary && data.summary) {
          data.summary.avgSalary = null;
          data.summary.maxSalary = null;
          data.summary.minSalary = null;
          data.summary.totalSalaryCost = null;
        }
        data.deptStats = db.prepare(`
          SELECT d.name as department, COUNT(e.id) as count,
                 AVG(e.salary) as avgSalary, SUM(e.salary) as totalSalary
          FROM departments d
          LEFT JOIN employees e ON d.id = e.department_id AND e.status='active' AND e.org_id = ?
          WHERE 1=1${hrScope.sql}
          GROUP BY d.id ORDER BY count DESC
        `).all(orgId, ...hrScope.params);
        if (!canSalary) {
          data.deptStats = data.deptStats.map(d => ({ ...d, avgSalary: null, totalSalary: null }));
        }
        data.hireTrend = db.prepare(`
          SELECT strftime('%Y-%m', e.hire_date) as month, COUNT(*) as count
          FROM employees e WHERE e.status='active' AND e.org_id = ?${hrScope.sql}
          GROUP BY strftime('%Y-%m', e.hire_date) ORDER BY month DESC LIMIT 12
        `).all(orgId, ...hrScope.params);
        break;
      }

      case 'projects': {
        data.projects = db.prepare(`
          SELECT p.*, c.name as customer_name, u.full_name as manager_name,
                 (SELECT COUNT(*) FROM tasks WHERE project_id = p.id) as totalTasks,
                 (SELECT COUNT(*) FROM tasks WHERE project_id = p.id AND status='done') as doneTasks
          FROM projects p
          LEFT JOIN customers c ON p.customer_id = c.id
          LEFT JOIN users u ON p.manager_id = u.id
          WHERE 1=1${projectScope.sql}
          ORDER BY p.progress DESC
        `).all(...projectScope.params);
        data.summary = db.prepare(`
          SELECT COUNT(*) as totalProjects,
                 SUM(p.budget) as totalBudget, SUM(p.actual_cost) as totalCost,
                 AVG(p.progress) as avgProgress,
                 SUM(CASE WHEN p.status='in_progress' THEN 1 ELSE 0 END) as activeCount,
                 SUM(CASE WHEN p.status='completed' THEN 1 ELSE 0 END) as completedCount
          FROM projects p WHERE 1=1${projectScope.sql}
        `).all(...projectScope.params)[0];
        break;
      }

      default:
        return res.status(400).json({ error: '不支持的报表类型: ' + type });
    }

    res.json(data);
  } catch (e) {
    console.error('BI report error:', e);
    res.status(500).json({ error: e.message });
  }
});

// ===================== 报表导出 =====================
router.get('/export/:type', (req, res) => {
  try {
    const db = getDb();
    const orgId = currentOrgId(req);
    const { type } = req.params;

    const exportModule = { sales: 'crm', finance: 'finance', inventory: 'inventory', hr: 'hr', employees: 'hr', projects: 'projects' }[type];
    if (!exportModule) return res.status(400).json({ error: '不支持的导出类型' });
    if (!hasModuleAccess(req.authz, exportModule)) {
      return res.status(403).json({ error: '无权导出该报表' });
    }

    let csvContent = '';
    let filename = '';

    switch (type) {
      case 'sales': {
        const scope = scopeFilter(req, { ownerColumns: 'sl.owner_id', orgColumn: 'sl.org_id' });
        const rows = db.prepare(`
          SELECT sl.title as '线索标题', COALESCE(c.name, sl.customer_name) as '客户',
                 sl.amount as '金额', CASE sl.stage WHEN 'lead' THEN '线索' WHEN 'qualified' THEN '意向客户' WHEN 'proposal' THEN '方案制定' WHEN 'negotiation' THEN '商务谈判' WHEN 'won' THEN '赢单' WHEN 'lost' THEN '失单' ELSE sl.stage END as '阶段', sl.probability as '赢单率%',
                 sl.expected_close as '预计成交', u.full_name as '负责人', sl.created_at as '创建时间'
          FROM sales_leads sl
          LEFT JOIN customers c ON sl.customer_id = c.id
          LEFT JOIN users u ON sl.owner_id = u.id
          WHERE 1=1${scope.sql}
          ORDER BY sl.created_at DESC
        `).all(...scope.params);
        if (!rows.length) return res.json({ message: '暂无数据' });
        const headers = Object.keys(rows[0]);
        csvContent = '\uFEFF' + headers.join(',') + '\n' + rows.map(r => headers.map(h => `"${(r[h] || '').toString().replace(/"/g, '""')}"`).join(',')).join('\n');
        filename = `销售报表_${new Date().toISOString().slice(0,10)}.csv`;
        break;
      }

      case 'finance': {
        const scope = scopeFilter(req, { ownerColumns: 'i.created_by', orgColumn: 'i.org_id' });
        const rows = db.prepare(`
          SELECT i.invoice_no as '发票号',
                 CASE WHEN i.type='sales' THEN '应收' ELSE '应付' END as '类型',
                 COALESCE(c.name, s.name, '') as '对方单位',
                 i.amount as '金额', i.tax as '税额', i.total as '含税合计',
                 i.paid_amount as '已付金额', i.due_date as '到期日',
                 CASE i.status WHEN 'paid' THEN '已付清' WHEN 'partial' THEN '部分付' ELSE '未付款' END as '状态',
                 i.created_at as '创建时间'
          FROM invoices i
          LEFT JOIN customers c ON i.customer_id = c.id
          LEFT JOIN suppliers s ON i.supplier_id = s.id
          WHERE 1=1${scope.sql}
          ORDER BY i.created_at DESC
        `).all(...scope.params);
        if (!rows.length) return res.json({ message: '暂无数据' });
        const headers = Object.keys(rows[0]);
        csvContent = '\uFEFF' + headers.join(',') + '\n' + rows.map(r => headers.map(h => `"${(r[h] || '').toString().replace(/"/g, '""')}"`).join(',')).join('\n');
        filename = `财务报表_${new Date().toISOString().slice(0,10)}.csv`;
        break;
      }

      case 'inventory': {
        const rows = db.prepare(`
          SELECT p.code as '产品编码', p.name as '产品名称', p.category as '分类', p.unit as '单位',
                 p.stock_qty as '当前库存', p.cost_price as '成本价', p.sale_price as '销售价',
                 (p.stock_qty * p.cost_price) as '库存总值',
                 p.min_stock as '最低库存', COALESCE(s.name, '') as '供应商'
          FROM products p LEFT JOIN suppliers s ON p.supplier_id = s.id
          WHERE p.status='active' AND p.org_id = ? ORDER BY p.code
        `).all(orgId);
        if (!rows.length) return res.json({ message: '暂无数据' });
        const headers = Object.keys(rows[0]);
        csvContent = '\uFEFF' + headers.join(',') + '\n' + rows.map(r => headers.map(h => `"${(r[h] || '').toString().replace(/"/g, '""')}"`).join(',')).join('\n');
        filename = `库存报表_${new Date().toISOString().slice(0,10)}.csv`;
        break;
      }

      case 'hr':
      case 'employees': {
        const scope = scopeFilter(req, { deptColumn: 'e.department_id' });
        const canSalary = canViewField(req.authz, 'employees', 'salary');
        const rows = db.prepare(`
          SELECT e.employee_no as '工号', e.full_name as '姓名', e.gender as '性别',
                 d.name as '部门', e.position as '职位',
                 e.hire_date as '入职日期', e.salary as '薪资', e.phone as '电话', e.email as '邮箱',
                 CASE e.status WHEN 'active' THEN '在职' WHEN 'inactive' THEN '离职' ELSE e.status END as '状态'
          FROM employees e LEFT JOIN departments d ON e.department_id = d.id
          WHERE e.org_id = ?${scope.sql}
          ORDER BY e.employee_no
        `).all(orgId, ...scope.params);
        if (!rows.length) return res.json({ message: '暂无数据' });
        if (!canSalary) rows.forEach(r => { r['薪资'] = null; });
        const headers = Object.keys(rows[0]);
        csvContent = '\uFEFF' + headers.join(',') + '\n' + rows.map(r => headers.map(h => `"${(r[h] || '').toString().replace(/"/g, '""')}"`).join(',')).join('\n');
        filename = `员工报表_${new Date().toISOString().slice(0,10)}.csv`;
        break;
      }

      case 'projects': {
        const scope = scopeFilter(req, { ownerColumns: 'p.manager_id', orgColumn: 'p.org_id' });
        const rows = db.prepare(`
          SELECT p.name as '项目名称', p.code as '项目编号',
           COALESCE(c.name, '') as '客户', u.full_name as '项目经理',
           p.budget as '预算', p.actual_cost as '实际成本', p.progress as '进度%',
           p.start_date as '开始日期', p.end_date as '截止日期',
           CASE p.status WHEN 'planning' THEN '规划中' WHEN 'in_progress' THEN '进行中'
                WHEN 'completed' THEN '已完成' WHEN 'on_hold' THEN '暂停' ELSE p.status END as '状态'
          FROM projects p
          LEFT JOIN customers c ON p.customer_id = c.id
          LEFT JOIN users u ON p.manager_id = u.id
          WHERE 1=1${scope.sql}
          ORDER BY p.created_at DESC
        `).all(...scope.params);
        if (!rows.length) return res.json({ message: '暂无数据' });
        const headers = Object.keys(rows[0]);
        csvContent = '\uFEFF' + headers.join(',') + '\n' + rows.map(r => headers.map(h => `"${(r[h] || '').toString().replace(/"/g, '""')}"`).join(',')).join('\n');
        filename = `项目报表_${new Date().toISOString().slice(0,10)}.csv`;
        break;
      }

      default:
        return res.status(400).json({ error: '不支持的导出类型' });
    }

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(filename)}"`);
    res.send(csvContent);
  } catch (e) {
    console.error('BI export error:', e);
    res.status(500).json({ error: e.message });
  }
});

module.exports = router;
