const express = require('express')
const { v4: uuidv4 } = require('uuid')
const db = require('../../../shared/src/db/db').getDb()
const { authenticate, requirePermission } = require('../../../shared/src/middleware/auth')
const { parsePagination, paginate } = require('../../../shared/src/utils/pagination')
const { logger } = require('../../../shared/src/utils/logger')

const router = express.Router()
router.use(authenticate)
router.use(requirePermission('hr'))

// HR 统计数据（概览卡片）
router.get('/stats', (req, res) => {
  try {
    const now = new Date()
    const thisMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
    const totalEmployees = db.prepare("SELECT COUNT(*) as c FROM employees WHERE status = 'active'").get().c
    const newHires = db.prepare("SELECT COUNT(*) as c FROM employees WHERE substr(hire_date,1,7) = ?").get(thisMonth).c
    const openJobs = db.prepare("SELECT COUNT(*) as c FROM job_postings WHERE status = 'open'").get().c
    const avgSalary = Math.round(db.prepare("SELECT COALESCE(AVG(salary),0) as v FROM employees WHERE status = 'active'").get().v || 0)
    res.json({ totalEmployees, newHires, openJobs, avgSalary })
  } catch (e) { logger.error('HR stats error', { error: e.message }); res.status(500).json({ error: e.message }) }
})

// 员工列表
router.get('/employees', (req, res) => {
  try {
    const { page, limit, offset } = parsePagination(req.query)
    const { search = '', status = '' } = req.query
    let where = "WHERE 1=1"
    const params = []
    if (search) { where += " AND (e.full_name LIKE ? OR e.employee_no LIKE ? OR e.phone LIKE ?)"; params.push(`%${search}%`, `%${search}%`, `%${search}%`) }
    if (status) { where += " AND e.status = ?"; params.push(status) }
    const total = db.prepare(`SELECT COUNT(*) as cnt FROM employees e ${where}`).get(...params).cnt
    const list = db.prepare(`SELECT e.*, d.name as dept_name FROM employees e
      LEFT JOIN departments d ON e.department_id = d.id ${where} ORDER BY e.hire_date DESC LIMIT ? OFFSET ?`).all(...params, limit, offset)
    res.json(paginate(list, total, page, limit))
  } catch (e) { logger.error('HR employees error', { error: e.message }); res.status(500).json({ error: e.message }) }
})

// 员工详情
router.get('/employees/:id', (req, res) => {
  try {
    const emp = db.prepare(`SELECT e.*, d.name as dept_name FROM employees e
      LEFT JOIN departments d ON e.department_id = d.id WHERE e.id = ?`).get(req.params.id)
    if (!emp) return res.status(404).json({ error: '员工不存在' })
    res.json(emp)
  } catch (e) { res.status(500).json({ error: e.message }) }
})

// 创建员工
router.post('/employees', (req, res) => {
  try {
    const d = req.body
    if (!d.full_name || !d.employee_no) return res.status(400).json({ error: '姓名和工号不能为空' })
    const id = uuidv4()
    db.prepare(`INSERT INTO employees (id, employee_no, full_name, gender, birth_date, id_card, phone, email, department_id, position, hire_date, contract_type, salary, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(id, d.employee_no, d.full_name, d.gender || null, d.birth_date || null, d.id_card || null, d.phone || null, d.email || null,
        d.department_id || null, d.position || null, d.hire_date || new Date().toISOString().slice(0, 10), d.contract_type || 'fulltime',
        d.salary || 0, d.status || 'active')
    res.json({ id, message: '员工创建成功' })
  } catch (e) { res.status(400).json({ error: e.message }) }
})

// 更新员工
router.put('/employees/:id', (req, res) => {
  try {
    const d = req.body
    db.prepare(`UPDATE employees SET full_name=?, gender=?, birth_date=?, id_card=?, phone=?, email=?, department_id=?, position=?, hire_date=?, contract_type=?, salary=?, status=?, updated_at=datetime('now') WHERE id=?`)
      .run(d.full_name, d.gender || null, d.birth_date || null, d.id_card || null, d.phone || null, d.email || null,
        d.department_id || null, d.position || null, d.hire_date || null, d.contract_type || 'fulltime',
        d.salary || 0, d.status || 'active', req.params.id)
    res.json({ message: '员工更新成功' })
  } catch (e) { res.status(500).json({ error: e.message }) }
})

// 删除员工
router.delete('/employees/:id', (req, res) => {
  try { db.prepare('DELETE FROM employees WHERE id = ?').run(req.params.id); res.json({ message: '删除成功' }) }
  catch (e) { res.status(500).json({ error: e.message }) }
})

// 招聘信息
router.get('/recruitment', (req, res) => {
  try {
    const { page, limit, offset } = parsePagination(req.query)
    const total = db.prepare('SELECT COUNT(*) as cnt FROM job_postings').get().cnt
    const list = db.prepare(`SELECT jp.*, d.name as dept_name FROM job_postings jp
      LEFT JOIN departments d ON jp.department_id = d.id ORDER BY jp.created_at DESC LIMIT ? OFFSET ?`).all(limit, offset)
    res.json(paginate(list, total, page, limit))
  } catch (e) { res.status(500).json({ error: e.message }) }
})

// 创建招聘信息
router.post('/recruitment', (req, res) => {
  try {
    const d = req.body
    if (!d.title) return res.status(400).json({ error: '标题不能为空' })
    const id = uuidv4()
    db.prepare(`INSERT INTO job_postings (id, title, department_id, headcount, salary_min, salary_max, requirements, description, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(id, d.title, d.department_id || null, d.headcount || 1, d.salary_min || null, d.salary_max || null,
        d.requirements || '', d.description || '', d.status || 'open')
    res.json({ id, message: '招聘创建成功' })
  } catch (e) { res.status(400).json({ error: e.message }) }
})

// 候选人列表
router.get('/candidates', (req, res) => {
  try {
    const { page, limit, offset } = parsePagination(req.query)
    const total = db.prepare('SELECT COUNT(*) as cnt FROM candidates').get().cnt
    const list = db.prepare(`SELECT c.*, jp.title as job_title FROM candidates c
      LEFT JOIN job_postings jp ON c.job_id = jp.id ORDER BY c.created_at DESC LIMIT ? OFFSET ?`).all(limit, offset)
    res.json(paginate(list, total, page, limit))
  } catch (e) { res.status(500).json({ error: e.message }) }
})

// 创建候选人
router.post('/candidates', (req, res) => {
  try {
    const d = req.body
    if (!d.name) return res.status(400).json({ error: '姓名不能为空' })
    const id = uuidv4()
    db.prepare(`INSERT INTO candidates (id, name, email, phone, resume, job_id, stage, score, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(id, d.name, d.email || null, d.phone || null, d.resume || '', d.job_id || null, d.stage || 'applied', d.score || null, d.notes || '')
    res.json({ id, message: '候选人创建成功' })
  } catch (e) { res.status(400).json({ error: e.message }) }
})

// 绩效考核
router.get('/performance', (req, res) => {
  try {
    const { page, limit, offset } = parsePagination(req.query)
    const total = db.prepare('SELECT COUNT(*) as cnt FROM performance_reviews').get().cnt
    const list = db.prepare(`SELECT pr.*, e.full_name as employee_name, u.full_name as reviewer_name
      FROM performance_reviews pr LEFT JOIN employees e ON pr.employee_id = e.id LEFT JOIN users u ON pr.reviewer_id = u.id
      ORDER BY pr.created_at DESC LIMIT ? OFFSET ?`).all(limit, offset)
    res.json(paginate(list, total, page, limit))
  } catch (e) { res.status(500).json({ error: e.message }) }
})

// 创建绩效考核
router.post('/performance', (req, res) => {
  try {
    const d = req.body
    if (!d.employee_id || !d.period) return res.status(400).json({ error: '员工和考核周期不能为空' })
    const id = uuidv4()
    db.prepare(`INSERT INTO performance_reviews (id, employee_id, reviewer_id, period, score, grade, work_quality, work_efficiency, team_cooperation, innovation, attendance, comments, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(id, d.employee_id, d.reviewer_id || null, d.period, d.score || null, d.grade || null,
        d.work_quality || null, d.work_efficiency || null, d.team_cooperation || null, d.innovation || null,
        d.attendance || null, d.comments || '', d.status || 'draft')
    res.json({ id, message: '考核记录创建成功' })
  } catch (e) { res.status(400).json({ error: e.message }) }
})

// 培训管理
router.get('/trainings', (req, res) => {
  try {
    const { page, limit, offset } = parsePagination(req.query)
    const total = db.prepare('SELECT COUNT(*) as cnt FROM trainings').get().cnt
    const list = db.prepare('SELECT * FROM trainings ORDER BY start_date DESC LIMIT ? OFFSET ?').all(limit, offset)
    res.json(paginate(list, total, page, limit))
  } catch (e) { res.status(500).json({ error: e.message }) }
})

// 创建培训
router.post('/trainings', (req, res) => {
  try {
    const d = req.body
    if (!d.title) return res.status(400).json({ error: '标题不能为空' })
    const id = uuidv4()
    db.prepare(`INSERT INTO trainings (id, title, type, trainer, start_date, end_date, location, max_participants, actual_participants, cost, status, description)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(id, d.title, d.type || null, d.trainer || null, d.start_date || null, d.end_date || null,
        d.location || null, d.max_participants || null, d.actual_participants || 0, d.cost || 0, d.status || 'planned', d.description || '')
    res.json({ id, message: '培训创建成功' })
  } catch (e) { res.status(400).json({ error: e.message }) }
})

module.exports = router
