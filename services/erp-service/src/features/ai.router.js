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

// AI 对话（模拟）
router.post('/chat', (req, res) => {
  try {
    const { message } = req.body
    if (!message) return res.status(400).json({ error: '消息不能为空' })

    // 基于关键字模拟智能回复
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

    res.json({ reply: response, timestamp: new Date().toISOString() })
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

module.exports = router
