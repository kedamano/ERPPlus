process.env.SERVICE_NAME = 'system-service'
require('dotenv').config({ path: require('path').join(__dirname, '../../../.env') })

const express = require('express')
const cors = require('cors')
const bcrypt = require('bcryptjs')
const { v4: uuidv4 } = require('uuid')

const { getDb } = require('../../shared/src/db/db')
const { authenticate, requirePermission } = require('../../shared/src/middleware/auth')
const { paginationValidation, userValidation } = require('../../shared/src/middleware/validation')
const { parsePagination, paginate } = require('../../shared/src/utils/pagination')
const { logger } = require('../../shared/src/utils/logger')
const { bootstrapDatabase } = require('../../shared/src/db/bootstrap')

const app = express()
const PORT = process.env.SYSTEM_PORT || 3002

app.use(cors({ origin: ['http://localhost:5174', 'http://localhost:5173', 'http://localhost:3000'], credentials: true }))
app.use(express.json())
bootstrapDatabase()

app.get('/health', (req, res) => res.json({ status: 'ok', service: 'system-service' }))

// ========== 用户管理 ==========
const usersRouter = express.Router()
usersRouter.use(authenticate)

// 用户列表
usersRouter.get('/', requirePermission('users'), paginationValidation, (req, res) => {
  try {
    const db = getDb()
    const { page = 1, limit = 20, search = '', status = '' } = req.query
    const offset = (page - 1) * limit
    let where = 'WHERE 1=1'
    const params = []
    if (search) { where += ' AND (u.full_name LIKE ? OR u.username LIKE ? OR u.email LIKE ?)'; params.push(`%${search}%`, `%${search}%`, `%${search}%`) }
    if (status) { where += ' AND u.status = ?'; params.push(status) }
    const total = db.prepare(`SELECT COUNT(*) as cnt FROM users u ${where}`).get(...params).cnt
    const users = db.prepare(`SELECT u.id, u.username, u.email, u.full_name, u.phone, u.status, u.last_login, u.created_at,
      r.name as role_name, d.name as dept_name
      FROM users u LEFT JOIN roles r ON u.role_id = r.id LEFT JOIN departments d ON u.department_id = d.id
      ${where} ORDER BY u.created_at DESC LIMIT ? OFFSET ?`).all(...params, Number(limit), offset)
    res.json({ data: users, total, page: Number(page), limit: Number(limit) })
  } catch (e) { res.status(500).json({ error: e.message }) }
})

// 创建用户
usersRouter.post('/', requirePermission('users'), userValidation.create, (req, res) => {
  try {
    const db = getDb()
    const { username, email, full_name, phone, password = 'Admin@123', role_id, department_id } = req.body
    const hash = bcrypt.hashSync(password, 10)
    db.prepare(`INSERT INTO users (id, username, email, full_name, phone, password_hash, role_id, department_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(uuidv4(), username, email, full_name, phone, hash, role_id, department_id)
    res.json({ message: '用户创建成功' })
  } catch (e) { res.status(400).json({ error: e.message }) }
})

// 更新用户
usersRouter.put('/:id', requirePermission('users'), userValidation.update, (req, res) => {
  try {
    const db = getDb()
    const { full_name, phone, email, role_id, department_id, status } = req.body
    db.prepare(`UPDATE users SET full_name=?, phone=?, email=?, role_id=?, department_id=?, status=?, updated_at=datetime('now') WHERE id=?`)
      .run(full_name, phone, email, role_id, department_id, status, req.params.id)
    res.json({ message: '更新成功' })
  } catch (e) { res.status(500).json({ error: e.message }) }
})

// 获取角色列表
usersRouter.get('/roles/list', requirePermission('users'), (req, res) => {
  const db = getDb()
  res.json(db.prepare('SELECT * FROM roles ORDER BY created_at').all())
})

// 获取部门列表
usersRouter.get('/departments/list', (req, res) => {
  const db = getDb()
  const depts = db.prepare(`SELECT d.*, u.full_name as manager_name,
    (SELECT COUNT(*) FROM users WHERE department_id = d.id AND status='active') as member_count
    FROM departments d LEFT JOIN users u ON d.manager_id = u.id`).all()
  res.json(depts)
})

app.use('/users', usersRouter)

// ========== 系统配置、公告、日志 ==========
const systemRouter = express.Router()
systemRouter.use(authenticate)

// 公告列表
systemRouter.get('/announcements', (req, res) => {
  try {
    const db = getDb()
    const { page, limit, offset } = parsePagination(req.query)
    const isAdmin = req.user?.permissions?.includes('*')
    const where = isAdmin ? 'WHERE 1=1' : "WHERE status = 'published'"
    const total = db.prepare(`SELECT COUNT(*) as cnt FROM announcements ${where}`).get().cnt
    const list = db.prepare(`SELECT a.*, u.full_name as creator_name FROM announcements a
      LEFT JOIN users u ON a.created_by = u.id ${where} ORDER BY a.priority DESC, a.created_at DESC LIMIT ? OFFSET ?`).all(limit, offset)
    res.json(paginate(list, total, page, limit))
  } catch (e) { res.status(500).json({ error: e.message }) }
})

// 创建公告
systemRouter.post('/announcements', (req, res) => {
  if (!req.user?.permissions?.includes('*')) return res.status(403).json({ error: '无权操作' })
  try {
    const db = getDb()
    const d = req.body
    if (!d.title) return res.status(400).json({ error: '标题不能为空' })
    const id = uuidv4()
    db.prepare(`INSERT INTO announcements (id, title, content, type, priority, status, publish_at, expire_at, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(id, d.title, d.content || '', d.type || 'notice', d.priority || 'normal',
        d.status || 'published', d.publish_at || null, d.expire_at || null, req.user.id)
    res.json({ id, message: '公告发布成功' })
  } catch (e) { res.status(500).json({ error: e.message }) }
})

// 更新公告
systemRouter.put('/announcements/:id', (req, res) => {
  if (!req.user?.permissions?.includes('*')) return res.status(403).json({ error: '无权操作' })
  try {
    const db = getDb()
    const d = req.body
    db.prepare(`UPDATE announcements SET title=?, content=?, type=?, priority=?, status=?, publish_at=?, expire_at=?, updated_at=datetime('now') WHERE id=?`)
      .run(d.title, d.content || '', d.type || 'notice', d.priority || 'normal', d.status || 'draft', d.publish_at || null, d.expire_at || null, req.params.id)
    res.json({ message: '公告更新成功' })
  } catch (e) { res.status(500).json({ error: e.message }) }
})

// 删除公告
systemRouter.delete('/announcements/:id', (req, res) => {
  if (!req.user?.permissions?.includes('*')) return res.status(403).json({ error: '无权操作' })
  try {
    const db = getDb()
    db.prepare('DELETE FROM announcements WHERE id = ?').run(req.params.id)
    res.json({ message: '公告删除成功' })
  } catch (e) { res.status(500).json({ error: e.message }) }
})

// 系统配置列表
systemRouter.get('/configs', (req, res) => {
  try {
    const db = getDb()
    const isAdmin = req.user?.permissions?.includes('*')
    const where = isAdmin ? 'WHERE 1=1' : 'WHERE is_public = 1'
    res.json(db.prepare(`SELECT * FROM system_configs ${where} ORDER BY config_key`).all())
  } catch (e) { res.status(500).json({ error: e.message }) }
})

// 创建/更新配置
systemRouter.post('/configs', (req, res) => {
  if (!req.user?.permissions?.includes('*')) return res.status(403).json({ error: '无权操作' })
  try {
    const db = getDb()
    const d = req.body
    if (!d.config_key) return res.status(400).json({ error: '配置键不能为空' })
    const existing = db.prepare('SELECT id FROM system_configs WHERE config_key = ?').get(d.config_key)
    if (existing) {
      db.prepare(`UPDATE system_configs SET config_value=?, config_type=?, description=?, is_public=?, updated_at=datetime('now') WHERE config_key=?`)
        .run(d.config_value || '', d.config_type || 'text', d.description || '', d.is_public ? 1 : 0, d.config_key)
      res.json({ message: '配置更新成功' })
    } else {
      db.prepare(`INSERT INTO system_configs (id, config_key, config_value, config_type, description, is_public) VALUES (?, ?, ?, ?, ?, ?)`)
        .run(uuidv4(), d.config_key, d.config_value || '', d.config_type || 'text', d.description || '', d.is_public ? 1 : 0)
      res.json({ message: '配置创建成功' })
    }
  } catch (e) { res.status(500).json({ error: e.message }) }
})

// 删除配置
systemRouter.delete('/configs/:key', (req, res) => {
  if (!req.user?.permissions?.includes('*')) return res.status(403).json({ error: '无权操作' })
  try {
    const db = getDb()
    db.prepare('DELETE FROM system_configs WHERE config_key = ?').run(req.params.key)
    res.json({ message: '配置删除成功' })
  } catch (e) { res.status(500).json({ error: e.message }) }
})

// API日志
systemRouter.get('/logs/api', (req, res) => {
  if (!req.user?.permissions?.includes('*')) return res.status(403).json({ error: '无权访问' })
  try {
    const db = getDb()
    const { page, limit, offset } = parsePagination(req.query)
    const total = db.prepare('SELECT COUNT(*) as cnt FROM api_logs').get().cnt
    const list = db.prepare(`SELECT al.*, u.full_name as user_name FROM api_logs al LEFT JOIN users u ON al.user_id = u.id
      ORDER BY al.created_at DESC LIMIT ? OFFSET ?`).all(limit, offset)
    res.json(paginate(list, total, page, limit))
  } catch (e) { res.status(500).json({ error: e.message }) }
})

// 登录日志
systemRouter.get('/logs/login', (req, res) => {
  if (!req.user?.permissions?.includes('*')) return res.status(403).json({ error: '无权访问' })
  try {
    const db = getDb()
    const { page, limit, offset } = parsePagination(req.query)
    const total = db.prepare('SELECT COUNT(*) as cnt FROM login_logs').get().cnt
    const list = db.prepare(`SELECT ll.*, u.full_name FROM login_logs ll LEFT JOIN users u ON ll.user_id = u.id
      ORDER BY ll.created_at DESC LIMIT ? OFFSET ?`).all(limit, offset)
    res.json(paginate(list, total, page, limit))
  } catch (e) { res.status(500).json({ error: e.message }) }
})

// 审计日志
systemRouter.get('/logs/audit', (req, res) => {
  if (!req.user?.permissions?.includes('*')) return res.status(403).json({ error: '无权访问' })
  try {
    const db = getDb()
    const { page, limit, offset } = parsePagination(req.query)
    const total = db.prepare('SELECT COUNT(*) as cnt FROM audit_logs').get().cnt
    const list = db.prepare(`SELECT al.*, u.full_name FROM audit_logs al LEFT JOIN users u ON al.user_id = u.id
      ORDER BY al.created_at DESC LIMIT ? OFFSET ?`).all(limit, offset)
    res.json(paginate(list, total, page, limit))
  } catch (e) { res.status(500).json({ error: e.message }) }
})

// 获取单个配置
systemRouter.get('/configs/:key', (req, res) => {
  try {
    const db = getDb()
    const item = db.prepare('SELECT * FROM system_configs WHERE config_key = ?').get(req.params.key)
    if (!item) return res.status(404).json({ error: '配置不存在' })
    res.json(item)
  } catch (e) { res.status(500).json({ error: e.message }) }
})

// 日志统计摘要
systemRouter.get('/logs/summary', (req, res) => {
  if (!req.user?.permissions?.includes('*')) return res.status(403).json({ error: '无权访问' })
  try {
    const db = getDb()
    const today = db.prepare("SELECT COUNT(*) as cnt FROM api_logs WHERE date(created_at) = date('now')").get().cnt
    const errors = db.prepare("SELECT COUNT(*) as cnt FROM api_logs WHERE status_code >= 400 AND date(created_at) = date('now')").get().cnt
    const logins = db.prepare("SELECT COUNT(*) as cnt FROM login_logs WHERE date(created_at) = date('now') AND status = 'success'").get().cnt
    const loginFails = db.prepare("SELECT COUNT(*) as cnt FROM login_logs WHERE date(created_at) = date('now') AND status = 'fail'").get().cnt
    res.json({ today, errors, logins, loginFails })
  } catch (e) { res.status(500).json({ error: e.message }) }
})

app.use('/system', systemRouter)

const server = app.listen(PORT, () => {
  logger.info(`System Service 启动成功`, { port: PORT })
  console.log(`System Service 运行在 http://localhost:${PORT}`)
})

module.exports = app
