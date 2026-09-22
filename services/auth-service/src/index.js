process.env.SERVICE_NAME = 'auth-service'
require('dotenv').config({ path: require('path').join(__dirname, '../../../.env') })

process.env.SERVICE_NAME = 'auth-service'

const express = require('express')
const cors = require('cors')
const bcrypt = require('bcryptjs')
const jwt = require('jsonwebtoken')
const { v4: uuidv4 } = require('uuid')
const { body, validationResult } = require('express-validator')

// 数据库与配置
const { getDb, closeDb } = require('../../shared/src/db/db')
const { JWT_SECRET } = require('../../shared/src/middleware/auth')
const { logger } = require('../../shared/src/utils/logger')
const { bootstrapDatabase } = require('../../shared/src/db/bootstrap')

const app = express()
const PORT = process.env.AUTH_PORT || 3001

// 中间件
app.use(cors({ origin: ['http://localhost:5174', 'http://localhost:5173', 'http://localhost:3000'], credentials: true }))
app.use(express.json())

// 初始化数据库
bootstrapDatabase()

// ========== 认证路由 ==========

const handleValidation = (req, res, next) => {
  const errors = validationResult(req)
  if (!errors.isEmpty()) return res.status(400).json({ error: errors.array()[0].msg })
  next()
}

// 记录登录日志
function recordLoginLog(userId, username, status, failReason, req) {
  try {
    const db = getDb()
    db.prepare(`INSERT INTO login_logs (id, user_id, username, ip, user_agent, status, fail_reason, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))`)
      .run(uuidv4(), userId, username, req.ip || null, req.headers?.['user-agent'] || null, status, failReason)
  } catch (e) { logger.error('Login log error', { error: e.message }) }
}

// 健康检查
app.get('/health', (req, res) => res.json({ status: 'ok', service: 'auth-service', time: new Date().toISOString() }))

// 登录
app.post('/login',
  body('username').trim().notEmpty().withMessage('用户名不能为空'),
  body('password').trim().notEmpty().withMessage('密码不能为空'),
  handleValidation,
  (req, res) => {
    try {
      const { username, password } = req.body
      const db = getDb()
      const user = db.prepare(`SELECT u.*, r.name as role_name, r.permissions, d.name as dept_name
        FROM users u LEFT JOIN roles r ON u.role_id = r.id LEFT JOIN departments d ON u.department_id = d.id
        WHERE u.username = ? AND u.status = 'active'`).get(username)

      if (!user) { recordLoginLog(null, username, 'fail', '用户不存在', req); return res.status(401).json({ error: '用户名或密码错误' }) }

      if (!bcrypt.compareSync(password, user.password_hash)) {
        recordLoginLog(user.id, username, 'fail', '密码错误', req)
        return res.status(401).json({ error: '用户名或密码错误' })
      }

      recordLoginLog(user.id, username, 'success', null, req)
      db.prepare("UPDATE users SET last_login = datetime('now') WHERE id = ?").run(user.id)

      const token = jwt.sign(
        { id: user.id, username: user.username, role: user.role_name, permissions: user.permissions },
        JWT_SECRET, { expiresIn: '24h' }
      )
      const { password_hash, ...safeUser } = user
      res.json({ token, user: safeUser })
    } catch (e) { res.status(500).json({ error: e.message }) }
  }
)

// 获取当前用户信息
app.get('/me', (req, res) => {
  const auth = req.headers.authorization
  if (!auth?.startsWith('Bearer ')) return res.status(401).json({ error: '未提供令牌' })
  try {
    const payload = jwt_verify(auth.slice(7))
    const db = getDb()
    const user = db.prepare(`SELECT u.id, u.username, u.email, u.full_name, u.phone, u.avatar, u.last_login,
      r.name as role_name, r.permissions, d.name as dept_name
      FROM users u LEFT JOIN roles r ON u.role_id = r.id LEFT JOIN departments d ON u.department_id = d.id
      WHERE u.id = ?`).get(payload.id)
    if (!user) return res.status(404).json({ error: '用户不存在' })
    res.json(user)
  } catch (e) { res.status(401).json({ error: '令牌无效' }) }
})

function jwt_verify(token) { return jwt.verify(token, JWT_SECRET) }

function authenticateMiddleware(req, res, next) {
  const auth = req.headers.authorization
  const token = auth?.startsWith('Bearer ') ? auth.slice(7) : null
  if (!token) return res.status(401).json({ error: '未提供认证令牌' })
  try { req.user = jwt.verify(token, JWT_SECRET); next() }
  catch { return res.status(401).json({ error: '令牌无效或已过期' }) }
}

// 修改密码
app.post('/change-password', authenticateMiddleware, (req, res) => {
  try {
    const { oldPassword, newPassword } = req.body
    if (!oldPassword || !newPassword) return res.status(400).json({ error: '原密码和新密码不能为空' })
    if (newPassword.length < 6) return res.status(400).json({ error: '新密码长度至少6位' })
    const db = getDb()
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id)
    if (!bcrypt.compareSync(oldPassword, user.password_hash)) return res.status(400).json({ error: '原密码不正确' })
    const newHash = bcrypt.hashSync(newPassword, 10)
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(newHash, user.id)
    res.json({ message: '密码修改成功' })
  } catch (e) { res.status(500).json({ error: e.message }) }
})

// 刷新 Token（滑动过期）
app.post('/refresh', authenticateMiddleware, (req, res) => {
  try {
    const db = getDb()
    const user = db.prepare(`SELECT u.*, r.name as role_name, r.permissions, d.name as dept_name
      FROM users u LEFT JOIN roles r ON u.role_id = r.id LEFT JOIN departments d ON u.department_id = d.id
      WHERE u.id = ? AND u.status = 'active'`).get(req.user.id)
    if (!user) return res.status(401).json({ error: '用户不存在或已禁用' })
    const token = jwt.sign({ id: user.id, username: user.username, role: user.role_name, permissions: user.permissions }, JWT_SECRET, { expiresIn: '24h' })
    const { password_hash, ...safeUser } = user
    res.json({ token, user: safeUser })
  } catch (e) { res.status(500).json({ error: e.message }) }
})

// 用户目录（下拉选择用）
app.get('/directory', authenticateMiddleware, (req, res) => {
  const db = getDb()
  const users = db.prepare(`SELECT id, username, full_name, department_id, status FROM users WHERE status = 'active' ORDER BY full_name`).all()
  res.json(users)
})

const server = app.listen(PORT, () => {
  logger.info(`Auth Service 启动成功`, { port: PORT })
  console.log(`Auth Service 运行在 http://localhost:${PORT}`)
})

module.exports = app
