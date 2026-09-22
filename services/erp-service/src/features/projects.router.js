const express = require('express')
const { v4: uuidv4 } = require('uuid')
const db = require('../../../shared/src/db/db').getDb()
const { authenticate, requirePermission } = require('../../../shared/src/middleware/auth')
const { parsePagination, paginate } = require('../../../shared/src/utils/pagination')

const router = express.Router()
router.use(authenticate)
router.use(requirePermission('projects'))

// 项目统计数据（概览卡片）
router.get('/stats/overview', (req, res) => {
  try {
    const total = db.prepare("SELECT COUNT(*) as c FROM projects").get().c
    const planning = db.prepare("SELECT COUNT(*) as c FROM projects WHERE status='planning'").get().c
    const inProgress = db.prepare("SELECT COUNT(*) as c FROM projects WHERE status='in_progress'").get().c
    const completed = db.prepare("SELECT COUNT(*) as c FROM projects WHERE status='completed'").get().c
    const totalBudget = db.prepare("SELECT COALESCE(SUM(budget),0) as v FROM projects").get().v || 0
    const totalCost = db.prepare("SELECT COALESCE(SUM(actual_cost),0) as v FROM projects").get().v || 0
    const overdueProjects = db.prepare("SELECT COUNT(*) as c FROM projects WHERE status NOT IN ('completed','on_hold') AND end_date IS NOT NULL AND end_date < date('now')").get().c
    // 任务统计
    const taskStats = db.prepare("SELECT status, COUNT(*) as count FROM tasks GROUP BY status").all()
    res.json({ total, planning, inProgress, completed, totalBudget, totalCost, overdueProjects, taskStats })
  } catch (e) { res.status(500).json({ error: e.message }) }
})

// 项目列表
router.get('/', (req, res) => {
  try {
    const { page, limit, offset } = parsePagination(req.query)
    const { status = '', search = '' } = req.query
    let where = "WHERE 1=1"
    const params = []
    if (status) { where += " AND p.status = ?"; params.push(status) }
    if (search) { where += " AND (p.name LIKE ? OR p.code LIKE ?)"; params.push(`%${search}%`, `%${search}%`) }
    const total = db.prepare(`SELECT COUNT(*) as cnt FROM projects p ${where}`).get(...params).cnt
    const list = db.prepare(`SELECT p.*, c.name as customer_name, u.full_name as manager_name FROM projects p
      LEFT JOIN customers c ON p.customer_id = c.id LEFT JOIN users u ON p.manager_id = u.id
      ${where} ORDER BY p.created_at DESC LIMIT ? OFFSET ?`).all(...params, limit, offset)
    res.json(paginate(list, total, page, limit))
  } catch (e) { res.status(500).json({ error: e.message }) }
})

// 项目详情（含任务）
router.get('/:id', (req, res) => {
  try {
    const proj = db.prepare(`SELECT p.*, c.name as customer_name, u.full_name as manager_name FROM projects p
      LEFT JOIN customers c ON p.customer_id = c.id LEFT JOIN users u ON p.manager_id = u.id WHERE p.id = ?`).get(req.params.id)
    if (!proj) return res.status(404).json({ error: '项目不存在' })
    proj.tasks = db.prepare(`SELECT t.*, u.full_name as assignee_name FROM tasks t
      LEFT JOIN users u ON t.assignee_id = u.id WHERE t.project_id = ? ORDER BY t.created_at`).all(proj.id)
    res.json(proj)
  } catch (e) { res.status(500).json({ error: e.message }) }
})

// 创建项目
router.post('/', (req, res) => {
  try {
    const d = req.body
    if (!d.name) return res.status(400).json({ error: '项目名称不能为空' })
    const id = uuidv4()
    db.prepare(`INSERT INTO projects (id, name, code, customer_id, manager_id, budget, start_date, end_date, status, priority, progress, description)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(id, d.name, d.code || null, d.customer_id || null, d.manager_id || null, d.budget || 0,
        d.start_date || null, d.end_date || null, d.status || 'planning', d.priority || 'medium', 0, d.description || '')
    res.json({ id, message: '项目创建成功' })
  } catch (e) { res.status(400).json({ error: e.message }) }
})

// 更新项目
router.put('/:id', (req, res) => {
  try {
    const d = req.body
    db.prepare(`UPDATE projects SET name=?, code=?, customer_id=?, manager_id=?, budget=?, start_date=?, end_date=?, status=?, priority=?, progress=?, description=?, updated_at=datetime('now') WHERE id=?`)
      .run(d.name, d.code || null, d.customer_id || null, d.manager_id || null, d.budget || 0,
        d.start_date || null, d.end_date || null, d.status || 'planning', d.priority || 'medium', d.progress || 0, d.description || '', req.params.id)
    res.json({ message: '项目更新成功' })
  } catch (e) { res.status(500).json({ error: e.message }) }
})

// 删除项目
router.delete('/:id', (req, res) => {
  try {
    db.prepare('DELETE FROM tasks WHERE project_id = ?').run(req.params.id)
    db.prepare('DELETE FROM projects WHERE id = ?').run(req.params.id)
    res.json({ message: '项目及任务删除成功' })
  } catch (e) { res.status(500).json({ error: e.message }) }
})

// ========== 任务管理 ==========
// 任务列表
router.get('/tasks', (req, res) => {
  try {
    const { page, limit, offset } = parsePagination(req.query)
    const { project_id, status, assignee_id } = req.query
    let where = "WHERE 1=1"
    const params = []
    if (project_id) { where += " AND t.project_id = ?"; params.push(project_id) }
    if (status) { where += " AND t.status = ?"; params.push(status) }
    if (assignee_id) { where += " AND t.assignee_id = ?"; params.push(assignee_id) }
    const total = db.prepare(`SELECT COUNT(*) as cnt FROM tasks t ${where}`).get(...params).cnt
    const list = db.prepare(`SELECT t.*, p.name as project_name, u.full_name as assignee_name FROM tasks t
      LEFT JOIN projects p ON t.project_id = p.id LEFT JOIN users u ON t.assignee_id = u.id
      ${where} ORDER BY t.created_at DESC LIMIT ? OFFSET ?`).all(...params, limit, offset)
    res.json(paginate(list, total, page, limit))
  } catch (e) { res.status(500).json({ error: e.message }) }
})

// 创建任务
router.post('/tasks', (req, res) => {
  try {
    const d = req.body
    if (!d.project_id || !d.title) return res.status(400).json({ error: '项目和标题不能为空' })
    const id = uuidv4()
    db.prepare(`INSERT INTO tasks (id, project_id, title, description, assignee_id, priority, status, start_date, due_date, progress)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(id, d.project_id, d.title, d.description || '', d.assignee_id || null, d.priority || 'medium', d.status || 'todo', d.start_date || null, d.due_date || null, d.progress || 0)
    res.json({ id, message: '任务创建成功' })
  } catch (e) { res.status(400).json({ error: e.message }) }
})

// 更新任务
router.put('/tasks/:id', (req, res) => {
  try {
    const d = req.body
    db.prepare(`UPDATE tasks SET title=?, description=?, assignee_id=?, priority=?, status=?, start_date=?, due_date=?, progress=?, completed_at=? WHERE id=?`)
      .run(d.title, d.description || '', d.assignee_id || null, d.priority || 'medium', d.status || 'todo',
        d.start_date || null, d.due_date || null, d.progress || 0, d.completed_at || null, req.params.id)
    res.json({ message: '任务更新成功' })
  } catch (e) { res.status(500).json({ error: e.message }) }
})

// 删除任务
router.delete('/tasks/:id', (req, res) => {
  try { db.prepare('DELETE FROM tasks WHERE id = ?').run(req.params.id); res.json({ message: '删除成功' }) }
  catch (e) { res.status(500).json({ error: e.message }) }
})

// 更新任务状态
router.put('/tasks/:id/status', (req, res) => {
  try {
    const { status } = req.body
    const completed_at = status === 'done' ? new Date().toISOString() : null
    const progress = status === 'done' ? 100 : status === 'in_progress' ? 50 : 0
    db.prepare('UPDATE tasks SET status = ?, progress = ?, completed_at = ? WHERE id = ?').run(status, progress, completed_at, req.params.id)
    res.json({ message: '状态更新成功' })
  } catch (e) { res.status(500).json({ error: e.message }) }
})

module.exports = router
