/**
 * 种子数据 — 所有微服务共享
 */
const bcrypt = require('bcryptjs')
const { v4: uuidv4 } = require('uuid')
const { getDb } = require('./db')

function seedDatabase() {
  const db = getDb()
  const existing = db.prepare('SELECT COUNT(*) as cnt FROM users').get()
  if (existing.cnt > 0) return

  console.log('插入种子数据...')

  const roles = [
    { id: uuidv4(), name: '超级管理员', description: '系统最高权限，可访问所有模块', permissions: JSON.stringify(['*']) },
    { id: uuidv4(), name: '财务经理', description: '财务模块全权限 + 仪表盘', permissions: JSON.stringify(['dashboard', 'finance', 'inventory', 'ai', 'self']) },
    { id: uuidv4(), name: '人事经理', description: '人力资源模块全权限 + 仪表盘', permissions: JSON.stringify(['dashboard', 'hr', 'ai', 'self']) },
    { id: uuidv4(), name: '销售经理', description: '客户关系模块全权限 + 仪表盘', permissions: JSON.stringify(['dashboard', 'crm', 'projects', 'ai', 'self']) },
    { id: uuidv4(), name: '普通员工', description: '仅仪表盘和个人信息', permissions: JSON.stringify(['dashboard', 'ai', 'self']) },
  ]
  const insertRole = db.prepare('INSERT INTO roles (id, name, description, permissions) VALUES (?, ?, ?, ?)')
  for (const r of roles) insertRole.run(r.id, r.name, r.description, r.permissions)

  const deptIds = { zb: uuidv4(), hr: uuidv4(), cw: uuidv4(), xs: uuidv4(), it: uuidv4(), sc: uuidv4() }
  const insertDept = db.prepare('INSERT INTO departments (id, name, description) VALUES (?, ?, ?)')
  insertDept.run(deptIds.zb, '总经办', '公司总经理办公室')
  insertDept.run(deptIds.hr, '人力资源部', '负责招聘、培训、绩效管理')
  insertDept.run(deptIds.cw, '财务部', '负责财务核算、预算管理')
  insertDept.run(deptIds.xs, '销售部', '负责市场开拓和客户维护')
  insertDept.run(deptIds.it, '信息技术部', '负责IT系统维护和开发')
  insertDept.run(deptIds.sc, '生产部', '负责产品生产和质量管理')

  const hash = bcrypt.hashSync('Admin@123', 10)
  const insertUser = db.prepare('INSERT INTO users (id, username, email, password_hash, full_name, phone, role_id, department_id, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
  const adminId = uuidv4()
  insertUser.run(adminId, 'admin', 'admin@erp.com', hash, '系统管理员', '13800000001', roles[0].id, deptIds.zb, 'active')
  insertUser.run(uuidv4(), 'zhangwei', 'zhangwei@erp.com', hash, '张伟', '13800000002', roles[0].id, deptIds.zb, 'active')
  insertUser.run(uuidv4(), 'lihua', 'lihua@erp.com', hash, '李华', '13800000003', roles[2].id, deptIds.hr, 'active')
  insertUser.run(uuidv4(), 'wangfang', 'wangfang@erp.com', hash, '王芳', '13800000004', roles[1].id, deptIds.cw, 'active')
  insertUser.run(uuidv4(), 'zhaolei', 'zhaolei@erp.com', hash, '赵磊', '13800000005', roles[3].id, deptIds.xs, 'active')

  const insertConfig = db.prepare('INSERT INTO system_configs (id, config_key, config_value, config_type, description, is_public) VALUES (?, ?, ?, ?, ?, ?)')
  insertConfig.run(uuidv4(), 'system.name', 'ERPPlus', 'text', '系统名称', 1)
  insertConfig.run(uuidv4(), 'system.version', '2.0.0', 'text', '系统版本', 1)
  insertConfig.run(uuidv4(), 'system.copyright', 'Copyright 2026 ERPPlus', 'text', '版权信息', 1)
  insertConfig.run(uuidv4(), 'pagination.page_size', '20', 'number', '默认分页大小', 0)
  insertConfig.run(uuidv4(), 'security.max_login_attempts', '10', 'number', '最大登录尝试次数', 0)

  const insertAnn = db.prepare('INSERT INTO announcements (id, title, content, type, priority, status, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)')
  insertAnn.run(uuidv4(), 'ERPPlus 2.0 全新上线', '微服务架构全新升级，性能大幅提升，欢迎使用！', 'notice', 'high', 'published', adminId)
  insertAnn.run(uuidv4(), '系统维护通知', '本周日凌晨 2:00-4:00 进行系统维护，请提前保存数据。', 'maintenance', 'normal', 'published', adminId)

  console.log('种子数据插入完成')
}

module.exports = { seedDatabase }
