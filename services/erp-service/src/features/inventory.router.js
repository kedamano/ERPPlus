const express = require('express')
const { v4: uuidv4 } = require('uuid')
const db = require('../../../shared/src/db/db').getDb()
const { authenticate, requirePermission } = require('../../../shared/src/middleware/auth')
const { parsePagination, paginate } = require('../../../shared/src/utils/pagination')

const router = express.Router()
router.use(authenticate)
router.use(requirePermission('inventory'))

// 库存统计数据（概览卡片）
router.get('/stats', (req, res) => {
  try {
    const totalProducts = db.prepare("SELECT COUNT(*) as c FROM products").get().c
    const lowStock = db.prepare("SELECT COUNT(*) as c FROM products WHERE stock_qty <= min_stock AND min_stock > 0").get().c
    const totalValue = Math.round(db.prepare("SELECT COALESCE(SUM(stock_qty * cost_price),0) as v FROM products").get().v || 0)
    const supplierCount = db.prepare("SELECT COUNT(*) as c FROM suppliers").get().c
    // 分类统计
    const categoryStats = db.prepare("SELECT category, COALESCE(SUM(stock_qty),0) as total_qty FROM products WHERE category IS NOT NULL AND category != '' GROUP BY category ORDER BY total_qty DESC").all()
    // 近期出入库
    const recentTx = db.prepare(`SELECT t.*, p.name as product_name FROM inventory_transactions t
      LEFT JOIN products p ON t.product_id = p.id ORDER BY t.created_at DESC LIMIT 8`).all()
    res.json({ totalProducts, lowStock, totalValue, supplierCount, categoryStats, recentTx })
  } catch (e) { res.status(500).json({ error: e.message }) }
})

// 供应商列表
router.get('/suppliers', (req, res) => {
  try {
    const { page, limit, offset } = parsePagination(req.query)
    const { search = '' } = req.query
    const where = search ? 'WHERE name LIKE ? OR contact_person LIKE ?' : ''
    const params = search ? [`%${search}%`, `%${search}%`] : []
    const total = db.prepare(`SELECT COUNT(*) as cnt FROM suppliers ${where}`).get(...params).cnt
    const list = db.prepare(`SELECT * FROM suppliers ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`).all(...params, limit, offset)
    res.json(paginate(list, total, page, limit))
  } catch (e) { res.status(500).json({ error: e.message }) }
})

// 创建供应商
router.post('/suppliers', (req, res) => {
  try {
    const d = req.body
    if (!d.name) return res.status(400).json({ error: '名称不能为空' })
    const id = uuidv4()
    db.prepare(`INSERT INTO suppliers (id, name, contact_person, contact_phone, contact_email, address, category, credit_rating, payment_terms, status, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(id, d.name, d.contact_person || null, d.contact_phone || null, d.contact_email || null,
        d.address || null, d.category || null, d.credit_rating || 'B', d.payment_terms || 'net30', d.status || 'active', d.notes || '')
    res.json({ id, message: '供应商创建成功' })
  } catch (e) { res.status(400).json({ error: e.message }) }
})

// 更新供应商
router.put('/suppliers/:id', (req, res) => {
  try {
    const d = req.body
    db.prepare(`UPDATE suppliers SET name=?, contact_person=?, contact_phone=?, contact_email=?, address=?, category=?, credit_rating=?, payment_terms=?, status=?, notes=?, updated_at=datetime('now') WHERE id=?`)
      .run(d.name, d.contact_person || null, d.contact_phone || null, d.contact_email || null,
        d.address || null, d.category || null, d.credit_rating || 'B', d.payment_terms || 'net30', d.status || 'active', d.notes || '', req.params.id)
    res.json({ message: '更新成功' })
  } catch (e) { res.status(500).json({ error: e.message }) }
})

// 删除供应商
router.delete('/suppliers/:id', (req, res) => {
  try { db.prepare('DELETE FROM suppliers WHERE id = ?').run(req.params.id); res.json({ message: '删除成功' }) }
  catch (e) { res.status(500).json({ error: e.message }) }
})

// 产品列表
router.get('/products', (req, res) => {
  try {
    const { page, limit, offset } = parsePagination(req.query)
    const { search = '', category = '', low_stock } = req.query
    let where = "WHERE 1=1"
    const params = []
    if (search) { where += " AND (p.name LIKE ? OR p.code LIKE ?)"; params.push(`%${search}%`, `%${search}%`) }
    if (category) { where += " AND p.category = ?"; params.push(category) }
    if (low_stock === '1') { where += " AND p.stock_qty <= p.min_stock" }
    const total = db.prepare(`SELECT COUNT(*) as cnt FROM products p ${where}`).get(...params).cnt
    const list = db.prepare(`SELECT p.*, s.name as supplier_name FROM products p
      LEFT JOIN suppliers s ON p.supplier_id = s.id ${where} ORDER BY p.created_at DESC LIMIT ? OFFSET ?`).all(...params, limit, offset)
    res.json(paginate(list, total, page, limit))
  } catch (e) { res.status(500).json({ error: e.message }) }
})

// 产品详情
router.get('/products/:id', (req, res) => {
  try {
    const prod = db.prepare(`SELECT p.*, s.name as supplier_name FROM products p LEFT JOIN suppliers s ON p.supplier_id = s.id WHERE p.id = ?`).get(req.params.id)
    if (!prod) return res.status(404).json({ error: '产品不存在' })
    res.json(prod)
  } catch (e) { res.status(500).json({ error: e.message }) }
})

// 创建产品
router.post('/products', (req, res) => {
  try {
    const d = req.body
    if (!d.code || !d.name) return res.status(400).json({ error: '产品编码和名称不能为空' })
    if (db.prepare('SELECT id FROM products WHERE code = ?').get(d.code)) return res.status(400).json({ error: '产品编码已存在' })
    const id = uuidv4()
    db.prepare(`INSERT INTO products (id, code, name, category, unit, cost_price, sale_price, stock_qty, min_stock, max_stock, supplier_id, description, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(id, d.code, d.name, d.category || null, d.unit || '件', d.cost_price || 0, d.sale_price || 0,
        d.stock_qty || 0, d.min_stock || 10, d.max_stock || 1000, d.supplier_id || null, d.description || '', d.status || 'active')
    res.json({ id, message: '产品创建成功' })
  } catch (e) { res.status(400).json({ error: e.message }) }
})

// 更新产品
router.put('/products/:id', (req, res) => {
  try {
    const d = req.body
    db.prepare(`UPDATE products SET code=?, name=?, category=?, unit=?, cost_price=?, sale_price=?, stock_qty=?, min_stock=?, max_stock=?, supplier_id=?, description=?, status=?, updated_at=datetime('now') WHERE id=?`)
      .run(d.code, d.name, d.category || null, d.unit || '件', d.cost_price || 0, d.sale_price || 0,
        d.stock_qty || 0, d.min_stock || 10, d.max_stock || 1000, d.supplier_id || null, d.description || '', d.status || 'active', req.params.id)
    res.json({ message: '产品更新成功' })
  } catch (e) { res.status(500).json({ error: e.message }) }
})

// 删除产品
router.delete('/products/:id', (req, res) => {
  try { db.prepare('DELETE FROM products WHERE id = ?').run(req.params.id); res.json({ message: '删除成功' }) }
  catch (e) { res.status(500).json({ error: e.message }) }
})

// 采购订单列表
router.get('/purchase-orders', (req, res) => {
  try {
    const { page, limit, offset } = parsePagination(req.query)
    const total = db.prepare('SELECT COUNT(*) as cnt FROM purchase_orders').get().cnt
    const list = db.prepare(`SELECT po.*, s.name as supplier_name,
      (SELECT json_group_array(json_object('id', poi.id, 'product_id', poi.product_id, 'product_name', p.name, 'quantity', poi.quantity, 'unit_price', poi.unit_price, 'amount', poi.amount))
       FROM purchase_order_items poi LEFT JOIN products p ON poi.product_id = p.id WHERE poi.order_id = po.id) as items
      FROM purchase_orders po LEFT JOIN suppliers s ON po.supplier_id = s.id ORDER BY po.order_date DESC LIMIT ? OFFSET ?`).all(limit, offset)
    list.forEach(row => { try { row.items = JSON.parse(row.items || '[]') } catch { row.items = [] } })
    res.json(paginate(list, total, page, limit))
  } catch (e) { res.status(500).json({ error: e.message }) }
})

// 创建采购订单
router.post('/purchase-orders', (req, res) => {
  try {
    const d = req.body
    if (!d.supplier_id) return res.status(400).json({ error: '供应商不能为空' })
    const year = new Date().getFullYear()
    const seq = db.prepare("SELECT COUNT(*) as cnt FROM purchase_orders WHERE order_no LIKE 'PO' || ? || '%'").get(year).cnt + 1
    const orderNo = `PO${year}${String(seq).padStart(5, '0')}`
    const id = uuidv4()
    const totalAmount = (d.items || []).reduce((s, i) => s + (Number(i.quantity) * Number(i.unit_price)), 0)
    db.prepare(`INSERT INTO purchase_orders (id, order_no, supplier_id, total_amount, status, order_date, expected_date, created_by, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(id, orderNo, d.supplier_id, totalAmount, d.status || 'draft',
        d.order_date || new Date().toISOString().slice(0, 10), d.expected_date || null, req.user.id, d.notes || '')
    if (d.items?.length) {
      const insertItem = db.prepare('INSERT INTO purchase_order_items (id, order_id, product_id, quantity, unit_price, amount) VALUES (?, ?, ?, ?, ?, ?)')
      for (const item of d.items) insertItem.run(uuidv4(), id, item.product_id, item.quantity, item.unit_price, Number(item.quantity) * Number(item.unit_price))
    }
    res.json({ id, order_no: orderNo, message: '采购订单创建成功' })
  } catch (e) { res.status(400).json({ error: e.message }) }
})

// 库存流水
router.get('/transactions', (req, res) => {
  try {
    const { page, limit, offset } = parsePagination(req.query)
    const total = db.prepare('SELECT COUNT(*) as cnt FROM inventory_transactions').get().cnt
    const list = db.prepare(`SELECT it.*, p.name as product_name, u.full_name as operator_name
      FROM inventory_transactions it LEFT JOIN products p ON it.product_id = p.id LEFT JOIN users u ON it.operator_id = u.id
      ORDER BY it.created_at DESC LIMIT ? OFFSET ?`).all(limit, offset)
    res.json(paginate(list, total, page, limit))
  } catch (e) { res.status(500).json({ error: e.message }) }
})

module.exports = router
