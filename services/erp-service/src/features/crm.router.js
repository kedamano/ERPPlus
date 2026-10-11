const express = require('express')
const { v4: uuidv4 } = require('uuid')
const db = require('../../../shared/src/db/db').getDb()
const { authenticate, requirePermission } = require('../../../shared/src/middleware/auth')
const { parsePagination, paginate } = require('../../../shared/src/utils/pagination')

const router = express.Router()
router.use(authenticate)
router.use(requirePermission('crm'))

// 客户列表
router.get('/customers', (req, res) => {
  try {
    const { page, limit, offset } = parsePagination(req.query)
    const { search = '', status = '', type = '' } = req.query
    let where = "WHERE 1=1"
    const params = []
    if (search) { where += " AND (c.name LIKE ? OR c.contact_person LIKE ?)"; params.push(`%${search}%`, `%${search}%`) }
    if (status) { where += " AND c.status = ?"; params.push(status) }
    if (type) { where += " AND c.type = ?"; params.push(type) }
    const total = db.prepare(`SELECT COUNT(*) as cnt FROM customers c ${where}`).get(...params).cnt
    const list = db.prepare(`SELECT c.*, u.full_name as owner_name FROM customers c
      LEFT JOIN users u ON c.owner_id = u.id ${where} ORDER BY c.created_at DESC LIMIT ? OFFSET ?`).all(...params, limit, offset)
    res.json(paginate(list, total, page, limit))
  } catch (e) { res.status(500).json({ error: e.message }) }
})

// 客户详情
router.get('/customers/:id', (req, res) => {
  try {
    const cust = db.prepare(`SELECT c.*, u.full_name as owner_name FROM customers c
      LEFT JOIN users u ON c.owner_id = u.id WHERE c.id = ?`).get(req.params.id)
    if (!cust) return res.status(404).json({ error: '客户不存在' })
    res.json(cust)
  } catch (e) { res.status(500).json({ error: e.message }) }
})

// 创建客户
router.post('/customers', (req, res) => {
  try {
    const d = req.body
    if (!d.name) return res.status(400).json({ error: '客户名称不能为空' })
    const id = uuidv4()
    db.prepare(`INSERT INTO customers (id, name, type, industry, contact_person, contact_phone, contact_email, address, city, province, credit_level, tags, source, owner_id, status, annual_value, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(id, d.name, d.type || 'enterprise', d.industry || null, d.contact_person || null, d.contact_phone || null,
        d.contact_email || null, d.address || null, d.city || null, d.province || null, d.credit_level || 'A',
        JSON.stringify(d.tags || []), d.source || null, req.user.id, d.status || 'active', d.annual_value || 0, d.notes || '')
    res.json({ id, message: '客户创建成功' })
  } catch (e) { res.status(400).json({ error: e.message }) }
})

// 更新客户
router.put('/customers/:id', (req, res) => {
  try {
    const d = req.body
    db.prepare(`UPDATE customers SET name=?, type=?, industry=?, contact_person=?, contact_phone=?, contact_email=?, address=?, city=?, province=?, credit_level=?, tags=?, source=?, owner_id=?, status=?, annual_value=?, notes=?, updated_at=datetime('now') WHERE id=?`)
      .run(d.name, d.type || 'enterprise', d.industry || null, d.contact_person || null, d.contact_phone || null,
        d.contact_email || null, d.address || null, d.city || null, d.province || null, d.credit_level || 'A',
        JSON.stringify(d.tags || []), d.source || null, d.owner_id || req.user.id, d.status || 'active',
        d.annual_value || 0, d.notes || '', req.params.id)
    res.json({ message: '客户更新成功' })
  } catch (e) { res.status(500).json({ error: e.message }) }
})

// 删除客户
router.delete('/customers/:id', (req, res) => {
  try { db.prepare('DELETE FROM customers WHERE id = ?').run(req.params.id); res.json({ message: '客户删除成功' }) }
  catch (e) { res.status(500).json({ error: e.message }) }
})

// 销售线索列表
router.get('/sales-leads', (req, res) => {
  try {
    const { page, limit, offset } = parsePagination(req.query)
    const { stage = '' } = req.query
    let where = "WHERE 1=1"
    const params = []
    if (stage) { where += " AND sl.stage = ?"; params.push(stage) }
    const total = db.prepare(`SELECT COUNT(*) as cnt FROM sales_leads sl ${where}`).get(...params).cnt
    const list = db.prepare(`SELECT sl.*, c.name as customer_name, u.full_name as owner_name FROM sales_leads sl
      LEFT JOIN customers c ON sl.customer_id = c.id LEFT JOIN users u ON sl.owner_id = u.id
      ${where} ORDER BY sl.created_at DESC LIMIT ? OFFSET ?`).all(...params, limit, offset)
    res.json(paginate(list, total, page, limit))
  } catch (e) { res.status(500).json({ error: e.message }) }
})

// 创建销售线索
router.post('/sales-leads', (req, res) => {
  try {
    const d = req.body
    if (!d.title) return res.status(400).json({ error: '标题不能为空' })
    const id = uuidv4()
    db.prepare(`INSERT INTO sales_leads (id, title, customer_id, customer_name, contact, amount, stage, probability, expected_close, owner_id, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(id, d.title, d.customer_id || null, d.customer_name || null, d.contact || null, d.amount || 0,
        d.stage || 'lead', d.probability || 20, d.expected_close || null, req.user.id, d.notes || '')
    res.json({ id, message: '销售线索创建成功' })
  } catch (e) { res.status(400).json({ error: e.message }) }
})

// 更新销售线索
router.put('/sales-leads/:id', (req, res) => {
  try {
    const d = req.body
    db.prepare(`UPDATE sales_leads SET title=?, customer_id=?, customer_name=?, contact=?, amount=?, stage=?, probability=?, expected_close=?, owner_id=?, notes=?, updated_at=datetime('now') WHERE id=?`)
      .run(d.title, d.customer_id || null, d.customer_name || null, d.contact || null, d.amount || 0,
        d.stage || 'lead', d.probability || 20, d.expected_close || null, d.owner_id || req.user.id, d.notes || '', req.params.id)
    res.json({ message: '销售线索更新成功' })
  } catch (e) { res.status(500).json({ error: e.message }) }
})

// 删除销售线索
router.delete('/sales-leads/:id', (req, res) => {
  try { db.prepare('DELETE FROM sales_leads WHERE id = ?').run(req.params.id); res.json({ message: '删除成功' }) }
  catch (e) { res.status(500).json({ error: e.message }) }
})

// 服务工单列表
router.get('/service-requests', (req, res) => {
  try {
    const { page, limit, offset } = parsePagination(req.query)
    const { status = '' } = req.query
    let where = "WHERE 1=1"
    const params = []
    if (status) { where += " AND sr.status = ?"; params.push(status) }
    const total = db.prepare(`SELECT COUNT(*) as cnt FROM service_requests sr ${where}`).get(...params).cnt
    const list = db.prepare(`SELECT sr.*, c.name as customer_name, assignee.full_name as assignee_name, creator.full_name as creator_name
      FROM service_requests sr LEFT JOIN customers c ON sr.customer_id = c.id
      LEFT JOIN users assignee ON sr.assignee_id = assignee.id LEFT JOIN users creator ON sr.created_by = creator.id
      ${where} ORDER BY sr.created_at DESC LIMIT ? OFFSET ?`).all(...params, limit, offset)
    res.json(paginate(list, total, page, limit))
  } catch (e) { res.status(500).json({ error: e.message }) }
})

// 创建服务工单
router.post('/service-requests', (req, res) => {
  try {
    const d = req.body
    if (!d.title) return res.status(400).json({ error: '标题不能为空' })
    const id = uuidv4()
    db.prepare(`INSERT INTO service_requests (id, title, customer_id, type, priority, status, description, assignee_id, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(id, d.title, d.customer_id || null, d.type || 'support', d.priority || 'medium', d.status || 'open',
        d.description || '', d.assignee_id || null, req.user.id)
    res.json({ id, message: '工单创建成功' })
  } catch (e) { res.status(400).json({ error: e.message }) }
})

// 更新服务工单
router.put('/service-requests/:id', (req, res) => {
  try {
    const d = req.body
    db.prepare(`UPDATE service_requests SET title=?, customer_id=?, type=?, priority=?, status=?, description=?, assignee_id=?, resolved_at=?, updated_at=datetime('now') WHERE id=?`)
      .run(d.title, d.customer_id || null, d.type || 'support', d.priority || 'medium', d.status || 'open',
        d.description || '', d.assignee_id || null, d.resolved_at || null, req.params.id)
    res.json({ message: '工单更新成功' })
  } catch (e) { res.status(500).json({ error: e.message }) }
})

// CRM统计
router.get('/stats', (req, res) => {
  try {
    const totalCustomers = db.prepare("SELECT COUNT(*) as cnt FROM customers WHERE status='active'").get().cnt;
    const totalLeadValue = db.prepare("SELECT SUM(amount) as total FROM sales_leads WHERE stage NOT IN ('lost')").get().total || 0;
    const wonDeals = db.prepare("SELECT COUNT(*) as cnt, SUM(amount) as total FROM sales_leads WHERE stage='won'").get();
    const openService = db.prepare("SELECT COUNT(*) as cnt FROM service_requests WHERE status='open'").get().cnt;
    const stageStats = db.prepare(`SELECT stage, COUNT(*) as count, SUM(amount) as amount FROM sales_leads GROUP BY stage`).all();
    const topCustomers = db.prepare(`SELECT name, annual_value, credit_level FROM customers ORDER BY annual_value DESC LIMIT 5`).all();
    const monthlyLeads = db.prepare(`
      SELECT strftime('%m', created_at) as month, COUNT(*) as count, SUM(amount) as amount
      FROM sales_leads WHERE created_at >= date('now', '-6 months')
      GROUP BY strftime('%Y-%m', created_at) ORDER BY month
    `).all();
    res.json({ totalCustomers, totalLeadValue, wonDeals, openService, stageStats, topCustomers, monthlyLeads });
  } catch (e) { res.status(500).json({ error: '获取CRM统计失败: ' + e.message }); }
});

module.exports = router
