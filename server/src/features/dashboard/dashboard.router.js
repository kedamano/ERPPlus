const express = require('express');
const { getDb } = require('../../database/db');
const { authenticate, requirePermission } = require('../../middleware/auth');
const { orgContext } = require('../../middleware/org');
const { currentOrgId } = require('../../utils/org');
const { scopeFilter } = require('../../utils/scope');
const { hasModuleAccess } = require('../insights/actions.service');

const router = express.Router();
router.use(authenticate, requirePermission('dashboard'), orgContext);

router.get('/', (req, res) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const can = (module) => hasModuleAccess(req.authz, module);

  const financeScope = scopeFilter(req, { ownerColumns: 'i.created_by', orgColumn: 'i.org_id' });
  const crmScope = scopeFilter(req, { ownerColumns: 'c.owner_id', orgColumn: 'c.org_id' });
  const leadScope = scopeFilter(req, { ownerColumns: 'l.owner_id', orgColumn: 'l.org_id' });
  const hrScope = scopeFilter(req, { deptColumn: 'e.department_id' });
  const projectScope = scopeFilter(req, { ownerColumns: 'p.manager_id', orgColumn: 'p.org_id' });
  const orderScope = scopeFilter(req, { ownerColumns: 'po.created_by', orgColumn: 'po.org_id' });
  const taskScope = scopeFilter(req, { ownerColumns: 't.assignee_id', orgColumn: 'p.org_id' });

  const canFinance = can('finance');
  const canCrm = can('crm');
  const canHr = can('hr');
  const canProjects = can('projects');
  const canInventory = can('inventory');

  const totalRevenue = canFinance
    ? db.prepare(`SELECT SUM(COALESCE(NULLIF(i.base_total,0), i.total)) as total FROM invoices i WHERE i.type='sales'${financeScope.sql}`).get(...financeScope.params)?.total || 0
    : null;
  const receivables = canFinance
    ? db.prepare(`SELECT SUM(COALESCE(NULLIF(i.base_total,0), i.total) - i.paid_amount * COALESCE(i.exchange_rate,1)) as amt FROM invoices i WHERE i.type='sales' AND i.status!='paid'${financeScope.sql}`).get(...financeScope.params)?.amt || 0
    : null;
  const bankBalance = canFinance
    ? db.prepare("SELECT balance FROM accounts WHERE code='1002'").get()?.balance || 0
    : null;

  const totalCustomers = canCrm
    ? db.prepare(`SELECT COUNT(*) as cnt FROM customers c WHERE c.status='active'${crmScope.sql}`).get(...crmScope.params).cnt
    : null;

  const totalEmployees = canHr
    ? db.prepare(`SELECT COUNT(*) as cnt FROM employees e WHERE e.status='active' AND e.org_id = ?${hrScope.sql}`).get(orgId, ...hrScope.params).cnt
    : null;

  const activeProjects = canProjects
    ? db.prepare(`SELECT COUNT(*) as cnt FROM projects p WHERE p.status='in_progress'${projectScope.sql}`).get(...projectScope.params).cnt
    : null;

  const totalOrders = canInventory
    ? db.prepare(`SELECT COUNT(*) as cnt FROM purchase_orders po WHERE 1=1${orderScope.sql}`).get(...orderScope.params).cnt
    : null;
  const pendingOrders = canInventory
    ? db.prepare(`SELECT COUNT(*) as cnt FROM purchase_orders po WHERE (po.status='draft' OR po.status='pending')${orderScope.sql}`).get(...orderScope.params).cnt
    : null;
  const lowStockItems = canInventory
    ? db.prepare("SELECT COUNT(*) as cnt FROM products WHERE stock_qty <= min_stock AND status='active' AND org_id = ?").get(orgId).cnt
    : null;

  const revenueTrend = canFinance
    ? db.prepare(`
        SELECT strftime('%Y-%m', i.created_at) as month,
               SUM(CASE WHEN i.type='sales' THEN COALESCE(NULLIF(i.base_total,0), i.total) ELSE 0 END) as income,
               SUM(CASE WHEN i.type='purchase' THEN COALESCE(NULLIF(i.base_total,0), i.total) ELSE 0 END) as expense
        FROM invoices i WHERE i.created_at >= date('now', '-6 months')${financeScope.sql}
        GROUP BY strftime('%Y-%m', i.created_at) ORDER BY month
      `).all(...financeScope.params)
    : [];

  const salesFunnel = canCrm
    ? db.prepare(`
        SELECT l.stage, COUNT(*) as count, SUM(l.amount) as amount FROM sales_leads l WHERE 1=1${leadScope.sql} GROUP BY l.stage ORDER BY count DESC
      `).all(...leadScope.params)
    : [];

  const deptDistribution = canHr
    ? db.prepare(`
        SELECT d.name, COUNT(e.id) as count FROM departments d
        LEFT JOIN employees e ON d.id = e.department_id AND e.status='active' AND e.org_id = ?
        WHERE 1=1${hrScope.sql}
        GROUP BY d.id ORDER BY count DESC
      `).all(orgId, ...hrScope.params)
    : [];

  const projectProgress = canProjects
    ? db.prepare(`
        SELECT p.name, p.progress, p.status, p.priority, p.end_date,
               COALESCE(SUM(CASE WHEN t.status = 'done' THEN 1 ELSE 0 END), 0) as done_tasks,
               COUNT(t.id) as total_tasks
        FROM projects p
        LEFT JOIN tasks t ON t.project_id = p.id
        WHERE p.status IN ('in_progress', 'planning')${projectScope.sql}
        GROUP BY p.id
        ORDER BY CASE p.priority WHEN 'high' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END, p.progress DESC
        LIMIT 5
      `).all(...projectScope.params)
    : [];

  const stockAlerts = canInventory
    ? db.prepare(`
        SELECT p.code, p.name, p.stock_qty, p.min_stock, p.unit, s.name as supplier_name
        FROM products p LEFT JOIN suppliers s ON p.supplier_id = s.id
        WHERE p.stock_qty <= p.min_stock AND p.status='active' AND p.org_id = ? ORDER BY (p.stock_qty - p.min_stock) LIMIT 8
      `).all(orgId)
    : [];

  const notifications = db.prepare(`
    SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 10
  `).all(req.user.id);

  const recentTasks = canProjects
    ? db.prepare(`
        SELECT t.*, p.name as project_name, u.full_name as assignee_name FROM tasks t
        JOIN projects p ON t.project_id = p.id
        LEFT JOIN users u ON t.assignee_id = u.id
        WHERE t.status != 'done'${taskScope.sql} ORDER BY t.due_date ASC LIMIT 8
      `).all(...taskScope.params)
    : [];

  const customerByProvince = canCrm
    ? db.prepare(`
        SELECT c.province, COUNT(*) as count FROM customers c WHERE c.status='active'${crmScope.sql} GROUP BY c.province ORDER BY count DESC LIMIT 8
      `).all(...crmScope.params)
    : [];

  res.json({
    kpis: { totalRevenue, totalCustomers, totalEmployees, activeProjects, totalOrders, pendingOrders, bankBalance, lowStockItems, receivables },
    revenueTrend, salesFunnel, deptDistribution, projectProgress, stockAlerts, notifications, recentTasks, customerByProvince
  });
});

// 通知标记已读
router.put('/notifications/:id/read', (req, res) => {
  try {
    const db = getDb();
    db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?').run(req.params.id, req.user.id);
    res.json({ message: 'ok' });
  } catch (e) { res.status(500).json({ error: '标记已读失败: ' + e.message }); }
});

// 全部标记已读
router.put('/notifications/read-all', (req, res) => {
  try {
    const db = getDb();
    db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(req.user.id);
    res.json({ message: 'ok' });
  } catch (e) { res.status(500).json({ error: '标记全部已读失败: ' + e.message }); }
});

// 获取未读通知数量（轻量级接口，供 Layout 使用）
router.get('/notifications/unread-count', (req, res) => {
  try {
    const db = getDb();
    const result = db.prepare('SELECT COUNT(*) as cnt FROM notifications WHERE user_id = ? AND is_read = 0').get(req.user.id);
    res.json({ count: result.cnt });
  } catch (e) { res.status(500).json({ error: '获取未读数量失败: ' + e.message }); }
});

// 审计日志查询（仅管理员可访问）
router.get('/audit-logs', (req, res) => {
  try {
    const db = getDb();
    if (!req.authz?.isSuperAdmin) {
      return res.status(403).json({ error: '无权访问审计日志' });
    }
    const { page, limit, offset } = require('../../middleware/pagination').parsePagination(req.query);
    const { module = '', action = '' } = req.query;
    let where = 'WHERE 1=1';
    const params = [];
    if (module) { where += ' AND al.module = ?'; params.push(module); }
    if (action) { where += ' AND al.action LIKE ?'; params.push(`%${action}%`); }

    const total = db.prepare(`SELECT COUNT(*) as cnt FROM audit_logs al ${where}`).get(...params).cnt;
    const logs = db.prepare(`
      SELECT al.*, u.full_name as user_name, u.username
      FROM audit_logs al
      LEFT JOIN users u ON al.user_id = u.id
      ${where}
      ORDER BY al.created_at DESC
      LIMIT ? OFFSET ?
    `).all(...params, limit, offset);
    res.json(require('../../middleware/pagination').paginate(logs, total, page, limit));
  } catch (e) { res.status(500).json({ error: '获取审计日志失败: ' + e.message }); }
});

module.exports = router;
