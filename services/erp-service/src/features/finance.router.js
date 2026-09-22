const express = require('express')
const { v4: uuidv4 } = require('uuid')
const db = require('../../../shared/src/db/db').getDb()
const { authenticate, requirePermission } = require('../../../shared/src/middleware/auth')
const { parsePagination, paginate } = require('../../../shared/src/utils/pagination')

const router = express.Router()
router.use(authenticate)
router.use(requirePermission('finance'))

// 会计科目树
router.get('/accounts', (req, res) => {
  try {
    const accounts = db.prepare('SELECT * FROM accounts ORDER BY code').all()
    res.json(accounts)
  } catch (e) { res.status(500).json({ error: e.message }) }
})

// 财务统计数据（概览卡片）
router.get('/stats', (req, res) => {
  try {
    // 银行余额（科目代码 1002 开头）
    const bankRow = db.prepare("SELECT COALESCE(SUM(balance),0) as v FROM accounts WHERE code LIKE '1002%'").get()
    const bankBalance = bankRow?.v || 0
    // 库存现金（科目代码 1001 开头）
    const cashRow = db.prepare("SELECT COALESCE(SUM(balance),0) as v FROM accounts WHERE code LIKE '1001%'").get()
    const cashBalance = cashRow?.v || 0
    // 应收账款（sales 类型发票未付余额）
    const arRow = db.prepare("SELECT COALESCE(SUM(total - paid_amount),0) as v FROM invoices WHERE type='sales' AND status IN ('unpaid','partial')").get()
    const receivables = arRow?.v || 0
    // 逾期应收笔数
    const overdueRow = db.prepare("SELECT COUNT(*) as c FROM invoices WHERE type='sales' AND status IN ('unpaid','partial') AND due_date IS NOT NULL AND due_date < date('now')").get()
    const overdueReceivables = overdueRow?.c || 0
    // 应付账款（purchase 类型发票未付余额）
    const apRow = db.prepare("SELECT COALESCE(SUM(total - paid_amount),0) as v FROM invoices WHERE type='purchase' AND status IN ('unpaid','partial')").get()
    const payables = apRow?.v || 0
    // 应交税费（2221 开头科目余额）
    const taxRow = db.prepare("SELECT COALESCE(SUM(balance),0) as v FROM accounts WHERE code LIKE '2221%'").get()
    const taxPayable = taxRow?.v || 0
    // 总资产近似
    const totalAssets = bankBalance + cashBalance + receivables
    // 月度收支
    const monthlyIncome = []
    const monthlyExpense = []
    for (let i = 5; i >= 0; i--) {
      const d = new Date(); d.setMonth(d.getMonth() - i)
      const m = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
      const income = db.prepare(`SELECT COALESCE(SUM(vi.credit),0) as v FROM voucher_items vi
        JOIN vouchers v ON vi.voucher_id = v.id WHERE substr(v.date,1,7) = ?
        AND vi.account_id IN (SELECT id FROM accounts WHERE code LIKE '6%')`).get(m)?.v || 0
      const expense = db.prepare(`SELECT COALESCE(SUM(vi.debit),0) as v FROM voucher_items vi
        JOIN vouchers v ON vi.voucher_id = v.id WHERE substr(v.date,1,7) = ?
        AND vi.account_id IN (SELECT id FROM accounts WHERE code LIKE '5%')`).get(m)?.v || 0
      monthlyIncome.push({ month: m, total: income })
      monthlyExpense.push({ month: m, total: expense })
    }
    res.json({ bankBalance, cashBalance, receivables, overdueReceivables, payables, taxPayable, totalAssets, monthlyIncome, monthlyExpense })
  } catch (e) { res.status(500).json({ error: e.message }) }
})

// 创建科目
router.post('/accounts', (req, res) => {
  try {
    const d = req.body
    if (!d.code || !d.name || !d.type) return res.status(400).json({ error: '编码、名称、类型不能为空' })
    if (db.prepare('SELECT id FROM accounts WHERE code = ?').get(d.code)) return res.status(400).json({ error: '编码已存在' })
    const id = uuidv4()
    db.prepare('INSERT INTO accounts (id, code, name, type, parent_id, balance, description) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(id, d.code, d.name, d.type, d.parent_id || null, d.balance || 0, d.description || '')
    res.json({ id, message: '科目创建成功' })
  } catch (e) { res.status(400).json({ error: e.message }) }
})

// 更新科目
router.put('/accounts/:id', (req, res) => {
  const d = req.body
  try {
    db.prepare('UPDATE accounts SET code=?, name=?, type=?, parent_id=?, balance=?, description=? WHERE id=?')
      .run(d.code, d.name, d.type, d.parent_id || null, d.balance || 0, d.description || '', req.params.id)
    res.json({ message: '更新成功' })
  } catch (e) { res.status(500).json({ error: e.message }) }
})

// 删除科目
router.delete('/accounts/:id', (req, res) => {
  try { db.prepare('DELETE FROM accounts WHERE id = ?').run(req.params.id); res.json({ message: '删除成功' }) }
  catch (e) { res.status(500).json({ error: e.message }) }
})

// 凭证列表
router.get('/vouchers', (req, res) => {
  try {
    const { page, limit, offset } = parsePagination(req.query)
    const total = db.prepare('SELECT COUNT(*) as cnt FROM vouchers').get().cnt
    const vouchers = db.prepare(`SELECT v.*, u.full_name as creator_name FROM vouchers v
      LEFT JOIN users u ON v.created_by = u.id ORDER BY v.date DESC LIMIT ? OFFSET ?`).all(limit, offset)
    if (vouchers.length > 0) {
      for (const v of vouchers) {
        v.items = db.prepare(`SELECT vi.*, a.code as account_code, a.name as account_name FROM voucher_items vi
          LEFT JOIN accounts a ON vi.account_id = a.id WHERE vi.voucher_id = ?`).all(v.id)
      }
    }
    res.json(paginate(vouchers, total, page, limit))
  } catch (e) { res.status(500).json({ error: e.message }) }
})

// 凭证详情
router.get('/vouchers/:id', (req, res) => {
  try {
    const v = db.prepare(`SELECT v.*, u.full_name as creator_name FROM vouchers v LEFT JOIN users u ON v.created_by = u.id WHERE v.id = ?`).get(req.params.id)
    if (!v) return res.status(404).json({ error: '凭证不存在' })
    v.items = db.prepare(`SELECT vi.*, a.code as account_code, a.name as account_name FROM voucher_items vi
      LEFT JOIN accounts a ON vi.account_id = a.id WHERE vi.voucher_id = ?`).all(v.id)
    res.json(v)
  } catch (e) { res.status(500).json({ error: e.message }) }
})

// 创建凭证
router.post('/vouchers', (req, res) => {
  try {
    const d = req.body
    if (!d.date) return res.status(400).json({ error: '日期不能为空' })
    if (!d.items || d.items.length < 2) return res.status(400).json({ error: '至少需要两条分录' })
    const totalDebit = d.items.reduce((s, i) => s + Number(i.debit || 0), 0)
    const totalCredit = d.items.reduce((s, i) => s + Number(i.credit || 0), 0)
    if (Math.abs(totalDebit - totalCredit) > 0.01) return res.status(400).json({ error: '借贷方金额不平衡' })

    const year = new Date(d.date).getFullYear()
    const seq = db.prepare("SELECT COUNT(*) as cnt FROM vouchers WHERE voucher_no LIKE 'V' || ? || '%'").get(year).cnt + 1
    const voucherNo = `V${year}${String(seq).padStart(5, '0')}`
    const id = uuidv4()

    db.prepare(`INSERT INTO vouchers (id, voucher_no, date, type, description, total_debit, total_credit, status, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(id, voucherNo, d.date, d.type || 'general', d.description || '', totalDebit, totalCredit, d.status || 'draft', req.user.id)

    const insertItem = db.prepare('INSERT INTO voucher_items (id, voucher_id, account_id, description, debit, credit) VALUES (?, ?, ?, ?, ?, ?)')
    for (const item of d.items) insertItem.run(uuidv4(), id, item.account_id, item.description || '', Number(item.debit || 0), Number(item.credit || 0))

    res.json({ id, voucher_no: voucherNo, message: '凭证创建成功' })
  } catch (e) { res.status(400).json({ error: e.message }) }
})

// 更新凭证
router.put('/vouchers/:id', (req, res) => {
  try {
    const d = req.body
    const totalDebit = (d.items || []).reduce((s, i) => s + Number(i.debit || 0), 0)
    const totalCredit = (d.items || []).reduce((s, i) => s + Number(i.credit || 0), 0)
    if (Math.abs(totalDebit - totalCredit) > 0.01) return res.status(400).json({ error: '借贷方金额不平衡' })
    db.prepare('UPDATE vouchers SET date=?, type=?, description=?, total_debit=?, total_credit=?, status=? WHERE id=?')
      .run(d.date, d.type || 'general', d.description || '', totalDebit, totalCredit, d.status || 'draft', req.params.id)
    db.prepare('DELETE FROM voucher_items WHERE voucher_id = ?').run(req.params.id)
    if (d.items?.length) {
      const insertItem = db.prepare('INSERT INTO voucher_items (id, voucher_id, account_id, description, debit, credit) VALUES (?, ?, ?, ?, ?, ?)')
      for (const item of d.items) insertItem.run(uuidv4(), req.params.id, item.account_id, item.description || '', Number(item.debit || 0), Number(item.credit || 0))
    }
    res.json({ message: '凭证更新成功' })
  } catch (e) { res.status(500).json({ error: e.message }) }
})

// 发票列表
router.get('/invoices', (req, res) => {
  try {
    const { page, limit, offset } = parsePagination(req.query)
    const { status = '', type = '' } = req.query
    let where = "WHERE 1=1"
    const params = []
    if (status) { where += " AND i.status = ?"; params.push(status) }
    if (type) { where += " AND i.type = ?"; params.push(type) }
    const total = db.prepare(`SELECT COUNT(*) as cnt FROM invoices i ${where}`).get(...params).cnt
    const list = db.prepare(`SELECT i.*, c.name as customer_name FROM invoices i
      LEFT JOIN customers c ON i.customer_id = c.id ${where} ORDER BY i.created_at DESC LIMIT ? OFFSET ?`).all(...params, limit, offset)
    res.json(paginate(list, total, page, limit))
  } catch (e) { res.status(500).json({ error: e.message }) }
})

// 发票详情
router.get('/invoices/:id', (req, res) => {
  try {
    const inv = db.prepare(`SELECT i.*, c.name as customer_name FROM invoices i LEFT JOIN customers c ON i.customer_id = c.id WHERE i.id = ?`).get(req.params.id)
    if (!inv) return res.status(404).json({ error: '发票不存在' })
    res.json(inv)
  } catch (e) { res.status(500).json({ error: e.message }) }
})

// 创建发票
router.post('/invoices', (req, res) => {
  try {
    const d = req.body
    if (!d.type || !d.total) return res.status(400).json({ error: '类型和金额不能为空' })
    const year = new Date().getFullYear()
    const seq = db.prepare("SELECT COUNT(*) as cnt FROM invoices WHERE invoice_no LIKE 'INV' || ? || '%'").get(year).cnt + 1
    const invNo = `INV${year}${String(seq).padStart(5, '0')}`
    const id = uuidv4()
    db.prepare(`INSERT INTO invoices (id, invoice_no, type, customer_id, supplier_id, amount, tax, total, due_date, status, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(id, invNo, d.type, d.customer_id || null, d.supplier_id || null, d.amount || 0, d.tax || 0,
        d.total, d.due_date || null, d.status || 'unpaid', d.notes || '')
    res.json({ id, invoice_no: invNo, message: '发票创建成功' })
  } catch (e) { res.status(400).json({ error: e.message }) }
})

// 更新发票
router.put('/invoices/:id', (req, res) => {
  try {
    const d = req.body
    db.prepare(`UPDATE invoices SET type=?, customer_id=?, supplier_id=?, amount=?, tax=?, total=?, due_date=?, status=?, paid_amount=?, notes=?, updated_at=datetime('now') WHERE id=?`)
      .run(d.type, d.customer_id || null, d.supplier_id || null, d.amount || 0, d.tax || 0, d.total,
        d.due_date || null, d.status || 'unpaid', d.paid_amount || 0, d.notes || '', req.params.id)
    res.json({ message: '发票更新成功' })
  } catch (e) { res.status(500).json({ error: e.message }) }
})

module.exports = router
