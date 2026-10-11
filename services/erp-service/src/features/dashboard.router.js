const express = require('express')
const db = require('../../../shared/src/db/db').getDb()
const { authenticate, requirePermission, parsePermissions } = require('../../../shared/src/middleware/auth')

const router = express.Router()

// 工作台总览
router.get('/', authenticate, requirePermission('dashboard'), (req, res) => {
  try {
    const kpis = {
      bankBalance: db.prepare("SELECT COALESCE(SUM(balance), 0) as val FROM accounts WHERE code LIKE '1002%'").get().val || 0,
      totalEmployees: db.prepare("SELECT COUNT(*) as cnt FROM employees WHERE status = 'active'").get().cnt,
      totalCustomers: db.prepare("SELECT COUNT(*) as cnt FROM customers WHERE status = 'active'").get().cnt,
      activeProjects: db.prepare("SELECT COUNT(*) as cnt FROM projects WHERE status IN ('in_progress', 'planning')").get().cnt,
      totalOrders: db.prepare("SELECT COUNT(*) as cnt FROM purchase_orders").get().cnt,
      lowStockItems: db.prepare("SELECT COUNT(*) as cnt FROM products WHERE stock_qty <= min_stock").get().cnt,
      pendingOrders: db.prepare("SELECT COUNT(*) as cnt FROM purchase_orders WHERE status IN ('draft', 'pending')").get().cnt,
      receivables: db.prepare("SELECT COALESCE(SUM(total - paid_amount), 0) as val FROM invoices WHERE status = 'unpaid'").get().val || 0,
    }

    // 收入趋势近6个月
    const revenueTrend = []
    for (let i = 5; i >= 0; i--) {
      const d = new Date(); d.setMonth(d.getMonth() - i)
      const monthStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
      const income = db.prepare(`SELECT COALESCE(SUM(vi.credit), 0) as val FROM voucher_items vi
        JOIN vouchers v ON vi.voucher_id = v.id WHERE substr(v.date, 1, 7) = ? AND vi.account_id IN (SELECT id FROM accounts WHERE code LIKE '6%')`).get(monthStr)?.val || 0
      const expense = db.prepare(`SELECT COALESCE(SUM(vi.debit), 0) as val FROM voucher_items vi
        JOIN vouchers v ON vi.voucher_id = v.id WHERE substr(v.date, 1, 7) = ? AND vi.account_id IN (SELECT id FROM accounts WHERE code LIKE '5%')`).get(monthStr)?.val || 0
      revenueTrend.push({ month: monthStr, income, expense })
    }

    // 销售漏斗
    const stages = ['lead', 'qualified', 'proposal', 'negotiation', 'won']
    const salesFunnel = stages.map(stage => {
      const row = db.prepare("SELECT COUNT(*) as count, COALESCE(SUM(amount), 0) as amount FROM sales_leads WHERE stage = ?").get(stage)
      return { stage, count: row.count, amount: row.amount }
    })

    // 部门人员分布
    const deptDistribution = db.prepare(`SELECT d.name, COUNT(e.id) as count
      FROM departments d LEFT JOIN employees e ON e.department_id = d.id AND e.status = 'active'
      GROUP BY d.id ORDER BY count DESC`).all()

    // 库存预警
    const stockAlerts = db.prepare(`SELECT code, name, stock_qty, min_stock, unit FROM products
      WHERE stock_qty <= min_stock ORDER BY stock_qty ASC LIMIT 10`).all()

    // 通知
    const notifications = db.prepare(`SELECT * FROM notifications WHERE user_id = ? OR user_id IS NULL
      ORDER BY created_at DESC LIMIT 10`).all(req.user.id)

    // 近期任务
    const recentTasks = db.prepare(`SELECT t.*, p.name as project_name, u.full_name as assignee_name FROM tasks t
      LEFT JOIN projects p ON t.project_id = p.id LEFT JOIN users u ON t.assignee_id = u.id
      ORDER BY t.created_at DESC LIMIT 10`).all()

    // 项目进度
    const projectProgress = db.prepare(`SELECT name, status, progress, end_date FROM projects
      WHERE status IN ('in_progress', 'planning') ORDER BY progress DESC LIMIT 8`).all()

    res.json({ kpis, revenueTrend, salesFunnel, deptDistribution, stockAlerts, notifications, recentTasks, projectProgress })
  } catch (e) { res.status(500).json({ error: e.message }) }
})

// 未读通知数
router.get('/notifications/unread-count', authenticate, (req, res) => {
  try {
    const count = db.prepare("SELECT COUNT(*) as cnt FROM notifications WHERE user_id = ? AND is_read = 0").get(req.user.id).cnt
    res.json({ count })
  } catch (e) { res.status(500).json({ error: e.message }) }
})

// 审计日志（管理员）
router.get('/audit-logs', authenticate, (req, res) => {
  const perms = parsePermissions(req.user.permissions)
  if (!perms.includes('*')) return res.status(403).json({ error: '无权访问' })
  try {
    const page = Number(req.query.page) || 1
    const limit = Number(req.query.limit) || 20
    const offset = (page - 1) * limit
    const total = db.prepare('SELECT COUNT(*) as cnt FROM audit_logs').get().cnt
    const list = db.prepare(`SELECT al.*, u.full_name FROM audit_logs al LEFT JOIN users u ON al.user_id = u.id ORDER BY al.created_at DESC LIMIT ? OFFSET ?`).all(limit, offset)
    res.json({ data: list, total, page, limit })
  } catch (e) { res.status(500).json({ error: e.message }) }
})

// 标记单条通知已读
router.put('/notifications/:id/read', authenticate, (req, res) => {
  try {
    db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ?').run(req.params.id)
    res.json({ message: 'ok' })
  } catch (e) { res.status(500).json({ error: e.message }) }
})

// 全部标记已读
router.put('/notifications/read-all', authenticate, (req, res) => {
  try {
    db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(req.user.id)
    res.json({ message: 'ok' })
  } catch (e) { res.status(500).json({ error: e.message }) }
})

module.exports = router
