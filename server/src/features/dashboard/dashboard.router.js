const express = require('express');
const { getDb } = require('../../database/db');
const { authenticate, requirePermission } = require('../../middleware/auth');
const { orgContext } = require('../../middleware/org');
const { currentOrgId } = require('../../utils/org');

const router = express.Router();
router.use(authenticate, requirePermission('dashboard'), orgContext);

router.get('/', (req, res) => {
  const db = getDb();
  const orgId = currentOrgId(req);

  // 核心KPI（金额按本位币 base_total 汇总，兼容多币种）
  const totalRevenue = db.prepare("SELECT SUM(COALESCE(NULLIF(base_total,0), total)) as total FROM invoices WHERE type='sales' AND org_id = ?").get(orgId)?.total || 0;
  const totalCustomers = db.prepare("SELECT COUNT(*) as cnt FROM customers WHERE status='active' AND org_id = ?").get(orgId).cnt;
  const totalEmployees = db.prepare("SELECT COUNT(*) as cnt FROM employees WHERE status='active'").get().cnt;
  const activeProjects = db.prepare("SELECT COUNT(*) as cnt FROM projects WHERE status='in_progress' AND org_id = ?").get(orgId).cnt;
  const totalOrders = db.prepare("SELECT COUNT(*) as cnt FROM purchase_orders WHERE org_id = ?").get(orgId).cnt;
  const pendingOrders = db.prepare("SELECT COUNT(*) as cnt FROM purchase_orders WHERE (status='draft' OR status='pending') AND org_id = ?").get(orgId).cnt;
  const bankBalance = db.prepare("SELECT balance FROM accounts WHERE code='1002'").get()?.balance || 0;
  const lowStockItems = db.prepare("SELECT COUNT(*) as cnt FROM products WHERE stock_qty <= min_stock AND status='active' AND org_id = ?").get(orgId).cnt;

  // 月度收入趋势（近6个月）
  const revenueTrend = db.prepare(`
    SELECT strftime('%Y-%m', created_at) as month,
           SUM(CASE WHEN type='sales' THEN COALESCE(NULLIF(base_total,0), total) ELSE 0 END) as income,
           SUM(CASE WHEN type='purchase' THEN COALESCE(NULLIF(base_total,0), total) ELSE 0 END) as expense
    FROM invoices WHERE org_id = ? AND created_at >= date('now', '-6 months')
    GROUP BY strftime('%Y-%m', created_at) ORDER BY month
  `).all(orgId);

  // 销售漏斗
  const salesFunnel = db.prepare(`
    SELECT stage, COUNT(*) as count, SUM(amount) as amount FROM sales_leads WHERE org_id = ? GROUP BY stage ORDER BY count DESC
  `).all(orgId);

  // 部门人员分布
  const deptDistribution = db.prepare(`
    SELECT d.name, COUNT(e.id) as count FROM departments d
    LEFT JOIN employees e ON d.id = e.department_id AND e.status='active'
    GROUP BY d.id ORDER BY count DESC
  `).all();

  // 项目进度（用 LEFT JOIN + GROUP BY 替代 N+1 子查询）
  const projectProgress = db.prepare(`
    SELECT p.name, p.progress, p.status, p.priority, p.end_date,
           COALESCE(SUM(CASE WHEN t.status = 'done' THEN 1 ELSE 0 END), 0) as done_tasks,
           COUNT(t.id) as total_tasks
    FROM projects p
    LEFT JOIN tasks t ON t.project_id = p.id
    WHERE p.status IN ('in_progress', 'planning') AND p.org_id = ?
    GROUP BY p.id
    ORDER BY CASE p.priority WHEN 'high' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END, p.progress DESC
    LIMIT 5
  `).all(orgId);

  // 库存预警
  const stockAlerts = db.prepare(`
    SELECT p.code, p.name, p.stock_qty, p.min_stock, p.unit, s.name as supplier_name
    FROM products p LEFT JOIN suppliers s ON p.supplier_id = s.id
    WHERE p.stock_qty <= p.min_stock AND p.status='active' AND p.org_id = ? ORDER BY (p.stock_qty - p.min_stock) LIMIT 8
  `).all(orgId);

  // 最新通知
  const notifications = db.prepare(`
    SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 10
  `).all(req.user.id);

  // 近期任务
  const recentTasks = db.prepare(`
    SELECT t.*, p.name as project_name, u.full_name as assignee_name FROM tasks t
    JOIN projects p ON t.project_id = p.id
    LEFT JOIN users u ON t.assignee_id = u.id
    WHERE t.status != 'done' AND p.org_id = ? ORDER BY t.due_date ASC LIMIT 8
  `).all(orgId);

  // 客户分布（按地区）
  const customerByProvince = db.prepare(`
    SELECT province, COUNT(*) as count FROM customers WHERE status='active' AND org_id = ? GROUP BY province ORDER BY count DESC LIMIT 8
  `).all(orgId);

  res.json({
    kpis: { totalRevenue, totalCustomers, totalEmployees, activeProjects, totalOrders, pendingOrders, bankBalance, lowStockItems,
      receivables: db.prepare("SELECT SUM(COALESCE(NULLIF(base_total,0), total) - paid_amount * COALESCE(exchange_rate,1)) as amt FROM invoices WHERE type='sales' AND status!='paid' AND org_id = ?").get(orgId)?.amt || 0 },
    revenueTrend, salesFunnel, deptDistribution, projectProgress, stockAlerts, notifications, recentTasks, customerByProvince
  });
});

// 通知标记已读
router.put('/notifications/:id/read', (req, res) => {
  try {
    const db = getDb();
    db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ?').run(req.params.id);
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
    // 仅超级管理员可查看审计日志
    if (!req.user?.permissions?.includes('*')) {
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
