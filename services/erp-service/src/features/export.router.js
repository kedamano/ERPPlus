const express = require('express')
const db = require('../../../shared/src/db/db').getDb()
const { authenticate, requirePermission } = require('../../../shared/src/middleware/auth')
const { sendCsv } = require('../../../shared/src/utils/csvExport')

const router = express.Router()
router.use(authenticate)

// 客户导出
router.get('/customers.csv', requirePermission('crm'), (req, res) => {
  const rows = db.prepare('SELECT * FROM customers ORDER BY created_at DESC').all()
  sendCsv(res, 'customers.csv', rows, [
    { key: 'name', label: '客户名称' },
    { key: 'type', label: '类型' },
    { key: 'contact_person', label: '联系人' },
    { key: 'contact_phone', label: '电话' },
    { key: 'city', label: '城市' },
    { key: 'credit_level', label: '信用等级' },
    { key: 'annual_value', label: '年交易额' },
    { key: 'created_at', label: '创建时间' },
  ])
})

// 销售线索导出
router.get('/sales_leads.csv', requirePermission('crm'), (req, res) => {
  const rows = db.prepare('SELECT * FROM sales_leads ORDER BY created_at DESC').all()
  sendCsv(res, 'sales_leads.csv', rows, [
    { key: 'title', label: '标题' },
    { key: 'customer_name', label: '客户' },
    { key: 'amount', label: '金额' },
    { key: 'stage', label: '阶段' },
    { key: 'probability', label: '概率' },
    { key: 'expected_close', label: '预计成交' },
    { key: 'created_at', label: '创建时间' },
  ])
})

// 产品导出
router.get('/products.csv', requirePermission('inventory'), (req, res) => {
  const rows = db.prepare('SELECT * FROM products ORDER BY code').all()
  sendCsv(res, 'products.csv', rows, [
    { key: 'code', label: '产品编码' },
    { key: 'name', label: '产品名称' },
    { key: 'category', label: '分类' },
    { key: 'unit', label: '单位' },
    { key: 'cost_price', label: '成本价' },
    { key: 'sale_price', label: '销售价' },
    { key: 'stock_qty', label: '库存' },
    { key: 'min_stock', label: '最低库存' },
    { key: 'status', label: '状态' },
  ])
})

// 供应商导出
router.get('/suppliers.csv', requirePermission('inventory'), (req, res) => {
  const rows = db.prepare('SELECT * FROM suppliers ORDER BY created_at DESC').all()
  sendCsv(res, 'suppliers.csv', rows, [
    { key: 'name', label: '供应商名称' },
    { key: 'contact_person', label: '联系人' },
    { key: 'contact_phone', label: '电话' },
    { key: 'category', label: '分类' },
    { key: 'credit_rating', label: '信用等级' },
    { key: 'status', label: '状态' },
  ])
})

// 凭证导出
router.get('/vouchers.csv', requirePermission('finance'), (req, res) => {
  const rows = db.prepare(`SELECT v.*, json_group_array(json_object('account', a.name, 'debit', vi.debit, 'credit', vi.credit)) as items
    FROM vouchers v JOIN voucher_items vi ON v.id = vi.voucher_id JOIN accounts a ON vi.account_id = a.id
    GROUP BY v.id ORDER BY v.date DESC`).all()
  sendCsv(res, 'vouchers.csv', rows, [
    { key: 'voucher_no', label: '凭证号' },
    { key: 'date', label: '日期' },
    { key: 'type', label: '类型' },
    { key: 'description', label: '摘要' },
    { key: 'total_debit', label: '借方金额' },
    { key: 'total_credit', label: '贷方金额' },
    { key: 'status', label: '状态' },
  ])
})

// 发票导出
router.get('/invoices.csv', requirePermission('finance'), (req, res) => {
  const rows = db.prepare('SELECT * FROM invoices ORDER BY created_at DESC').all()
  sendCsv(res, 'invoices.csv', rows, [
    { key: 'invoice_no', label: '发票号' },
    { key: 'type', label: '类型' },
    { key: 'customer_id', label: '客户' },
    { key: 'amount', label: '金额' },
    { key: 'tax', label: '税额' },
    { key: 'total', label: '合计' },
    { key: 'due_date', label: '到期日' },
    { key: 'status', label: '状态' },
  ])
})

// 员工导出
router.get('/employees.csv', requirePermission('hr'), (req, res) => {
  const rows = db.prepare(`SELECT e.*, d.name as dept_name FROM employees e LEFT JOIN departments d ON e.department_id = d.id ORDER BY e.employee_no`).all()
  sendCsv(res, 'employees.csv', rows, [
    { key: 'employee_no', label: '工号' },
    { key: 'full_name', label: '姓名' },
    { key: 'dept_name', label: '部门' },
    { key: 'position', label: '职位' },
    { key: 'phone', label: '电话' },
    { key: 'hire_date', label: '入职日期' },
    { key: 'status', label: '状态' },
  ])
})

// 项目导出
router.get('/projects.csv', requirePermission('projects'), (req, res) => {
  const rows = db.prepare('SELECT * FROM projects ORDER BY created_at DESC').all()
  sendCsv(res, 'projects.csv', rows, [
    { key: 'name', label: '项目名称' },
    { key: 'code', label: '项目编码' },
    { key: 'budget', label: '预算' },
    { key: 'progress', label: '进度' },
    { key: 'status', label: '状态' },
    { key: 'start_date', label: '开始日期' },
    { key: 'end_date', label: '结束日期' },
  ])
})

// 任务导出
router.get('/tasks.csv', requirePermission('projects'), (req, res) => {
  const rows = db.prepare(`SELECT t.*, p.name as project_name, u.full_name as assignee_name FROM tasks t
    LEFT JOIN projects p ON t.project_id = p.id LEFT JOIN users u ON t.assignee_id = u.id ORDER BY t.created_at DESC`).all()
  sendCsv(res, 'tasks.csv', rows, [
    { key: 'title', label: '任务' },
    { key: 'project_name', label: '所属项目' },
    { key: 'assignee_name', label: '负责人' },
    { key: 'priority', label: '优先级' },
    { key: 'status', label: '状态' },
    { key: 'due_date', label: '截止日期' },
  ])
})

module.exports = router
