const express = require('express');
const { getDb } = require('../../database/db');
const { authenticate, requirePermission } = require('../../middleware/auth');
const { SENSITIVE_FIELDS, DATA_SCOPES } = require('../../../../services/shared/src/middleware/authz');
const { invalidateDeptCache } = require('../../utils/scope');
const { v4: uuidv4 } = require('uuid');
const bcrypt = require('bcryptjs');
const { paginationValidation, userValidation } = require('../../middleware/validation');
const { auditLog } = require('../../middleware/audit');

const router = express.Router();
router.use(authenticate);

function parseRolePermissions(role) {
  if (!role) return [];
  try {
    const parsed = typeof role.permissions === 'string' ? JSON.parse(role.permissions) : role.permissions;
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function isSuperRole(role) {
  return parseRolePermissions(role).includes('*');
}

function getSuperAdminUserIds(db) {
  const rows = db.prepare(`
    SELECT DISTINCT u.id FROM users u
    JOIN roles r ON r.id = u.role_id
    WHERE r.permissions LIKE '%"*"%'
    UNION
    SELECT DISTINCT ur.user_id as id FROM user_roles ur
    JOIN roles r ON r.id = ur.role_id
    WHERE r.permissions LIKE '%"*"%'
  `).all();
  return rows.map(r => r.id);
}

function isSuperAdminUser(db, userId) {
  return getSuperAdminUserIds(db).includes(userId);
}

function requestedRoleIds(role_id, role_ids) {
  if (Array.isArray(role_ids)) return role_ids.filter(Boolean);
  if (role_id) return [role_id];
  return [];
}

function rolesIncludeSuper(db, roleIds) {
  if (!roleIds.length) return false;
  const placeholders = roleIds.map(() => '?').join(',');
  const roles = db.prepare(`SELECT permissions FROM roles WHERE id IN (${placeholders})`).all(...roleIds);
  return roles.some(isSuperRole);
}

router.get('/directory', (req, res) => {
  const db = getDb();
  const users = db.prepare(`
    SELECT id, username, full_name, department_id, status
    FROM users WHERE status = 'active' ORDER BY full_name
  `).all();
  res.json(users);
});

// 敏感字段注册表：前端角色管理界面据此渲染字段授权矩阵
router.get('/authz/fields', (req, res) => {
  res.json({
    entities: Object.entries(SENSITIVE_FIELDS).map(([entity, fields]) => ({ entity, fields })),
    dataScopes: DATA_SCOPES,
  });
});

// 获取用户列表（含每个用户的角色 ID 集合）
router.get('/', requirePermission('users'), paginationValidation, (req, res) => {
  const db = getDb();
  const { page = 1, limit = 20, search = '', status = '', department_id = '' } = req.query;
  const offset = (page - 1) * limit;
  let where = 'WHERE 1=1';
  const params = [];
  if (search) { where += ' AND (u.full_name LIKE ? OR u.username LIKE ? OR u.email LIKE ?)'; params.push(`%${search}%`, `%${search}%`, `%${search}%`); }
  if (status) { where += ' AND u.status = ?'; params.push(status); }
  if (department_id) {
    // 部门筛选含下级部门：按 parent_id 广度优先展开，服务端过滤 + 分页（不再拉全量用户到前端过滤）
    const allDepts = db.prepare('SELECT id, parent_id FROM departments').all();
    const childrenByParent = new Map();
    for (const d of allDepts) {
      if (!childrenByParent.has(d.parent_id)) childrenByParent.set(d.parent_id, []);
      childrenByParent.get(d.parent_id).push(d.id);
    }
    const deptIds = [];
    const queue = [department_id];
    const seen = new Set();
    while (queue.length > 0) {
      const id = queue.shift();
      if (seen.has(id)) continue;
      seen.add(id);
      deptIds.push(id);
      for (const child of childrenByParent.get(id) || []) queue.push(child);
    }
    where += ` AND u.department_id IN (${deptIds.map(() => '?').join(',')})`;
    params.push(...deptIds);
  }

  const total = db.prepare(`SELECT COUNT(*) as cnt FROM users u ${where}`).get(...params).cnt;
  const users = db.prepare(`
    SELECT u.id, u.username, u.email, u.full_name, u.phone, u.status, u.last_login, u.created_at, u.department_id,
           r.name as role_name, d.name as dept_name
    FROM users u
    LEFT JOIN roles r ON u.role_id = r.id
    LEFT JOIN departments d ON u.department_id = d.id
    ${where} ORDER BY u.created_at DESC LIMIT ? OFFSET ?
  `).all(...params, Number(limit), offset);

  // 附加多角色 ID 与名称
  const roleStmt = db.prepare(`
    SELECT r.id, r.name FROM roles r JOIN user_roles ur ON ur.role_id = r.id WHERE ur.user_id = ?
  `);
  for (const u of users) {
    const roles = roleStmt.all(u.id);
    u.role_ids = roles.map(r => r.id);
    u.role_names = roles.map(r => r.name);
  }

  res.json({ data: users, total, page: Number(page), limit: Number(limit) });
});

// 创建用户
router.post('/', requirePermission('users'), auditLog('users', 'create_user'), userValidation.create, (req, res) => {
  const db = getDb();
  const { username, email, full_name, phone, password = 'Admin@123', role_id, department_id, role_ids } = req.body;
  const ids = requestedRoleIds(role_id, role_ids);
  if (rolesIncludeSuper(db, ids) && !req.authz?.isSuperAdmin) {
    return res.status(403).json({ error: '仅超级管理员可分配超级管理员角色' });
  }
  const id = uuidv4();
  const hash = bcrypt.hashSync(password, 10);
  const tx = db.transaction(() => {
    db.prepare(`
      INSERT INTO users (id, username, email, full_name, phone, password_hash, role_id, department_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, username, email, full_name, phone, hash, role_id || ids[0] || null, department_id || null);
    const ins = db.prepare('INSERT OR IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)');
    for (const rid of ids) ins.run(id, rid);
  });
  try {
    tx();
    res.json({ id, message: '用户创建成功' });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// 更新用户
router.put('/:id', requirePermission('users'), auditLog('users', 'update_user'), userValidation.update, (req, res) => {
  const db = getDb();
  const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: '用户不存在' });
  const { full_name, phone, email, role_id, department_id, status, role_ids } = req.body;
  const targetIsSuper = isSuperAdminUser(db, existing.id);
  if (targetIsSuper && !req.authz?.isSuperAdmin) {
    return res.status(403).json({ error: '仅超级管理员可修改超级管理员用户' });
  }
  const hasRoleUpdate = role_ids !== undefined || role_id !== undefined;
  let nextRoleIds = null;
  if (hasRoleUpdate) {
    nextRoleIds = Array.isArray(role_ids) ? role_ids.filter(Boolean) : (role_id ? [role_id] : []);
    if (rolesIncludeSuper(db, nextRoleIds) && !req.authz?.isSuperAdmin) {
      return res.status(403).json({ error: '仅超级管理员可分配超级管理员角色' });
    }
    if (targetIsSuper && !rolesIncludeSuper(db, nextRoleIds) && getSuperAdminUserIds(db).length <= 1) {
      return res.status(400).json({ error: '系统必须保留至少一个超级管理员用户' });
    }
  }
  const nextRoleId = role_id !== undefined ? (role_id || null) : (nextRoleIds ? (nextRoleIds[0] || null) : existing.role_id);
  const tx = db.transaction(() => {
    db.prepare(`
      UPDATE users SET full_name=?, phone=?, email=?, role_id=?, department_id=?, status=?, updated_at=datetime('now')
      WHERE id=?
    `).run(
      full_name !== undefined ? full_name : existing.full_name,
      phone !== undefined ? phone : existing.phone,
      email !== undefined ? email : existing.email,
      nextRoleId,
      department_id !== undefined ? department_id : existing.department_id,
      status !== undefined ? status : existing.status,
      existing.id
    );
    if (nextRoleIds) {
      db.prepare('DELETE FROM user_roles WHERE user_id = ?').run(existing.id);
      const ins = db.prepare('INSERT OR IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)');
      for (const rid of nextRoleIds) ins.run(existing.id, rid);
    }
  });
  tx();
  res.json({ message: '更新成功' });
});

// 设置用户角色（多角色，整体覆盖）
router.put('/:id/roles', requirePermission('users'), auditLog('users', 'assign_roles'), (req, res) => {
  const db = getDb();
  const { role_ids } = req.body;
  if (!Array.isArray(role_ids)) return res.status(400).json({ error: 'role_ids 必须是数组' });
  const userId = req.params.id;
  const user = db.prepare('SELECT id FROM users WHERE id = ?').get(userId);
  if (!user) return res.status(404).json({ error: '用户不存在' });
  const targetIsSuper = isSuperAdminUser(db, userId);
  if (targetIsSuper && !req.authz?.isSuperAdmin) {
    return res.status(403).json({ error: '仅超级管理员可修改超级管理员用户角色' });
  }
  if (rolesIncludeSuper(db, role_ids) && !req.authz?.isSuperAdmin) {
    return res.status(403).json({ error: '仅超级管理员可分配超级管理员角色' });
  }
  if (targetIsSuper && !rolesIncludeSuper(db, role_ids) && getSuperAdminUserIds(db).length <= 1) {
    return res.status(400).json({ error: '系统必须保留至少一个超级管理员用户' });
  }
  for (const rid of role_ids) {
    if (!db.prepare('SELECT id FROM roles WHERE id = ?').get(rid)) {
      return res.status(400).json({ error: `角色不存在: ${rid}` });
    }
  }
  const tx = db.transaction(() => {
    db.prepare('DELETE FROM user_roles WHERE user_id = ?').run(userId);
    const ins = db.prepare('INSERT OR IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)');
    for (const rid of role_ids) ins.run(userId, rid);
    // 主角色同步为第一个，保持旧字段兼容
    db.prepare("UPDATE users SET role_id = ?, updated_at = datetime('now') WHERE id = ?").run(role_ids[0] || null, userId);
  });
  tx();
  res.json({ message: '角色分配成功', role_ids });
});

// 查询用户角色
router.get('/:id/roles', requirePermission('users'), (req, res) => {
  const db = getDb();
  const roles = db.prepare(`
    SELECT r.* FROM roles r JOIN user_roles ur ON ur.role_id = r.id WHERE ur.user_id = ?
  `).all(req.params.id);
  res.json(roles);
});

// 获取角色列表（含授权配置与使用人数）
router.get('/roles/list', requirePermission('users'), (req, res) => {
  const db = getDb();
  const roles = db.prepare(`
    SELECT r.*, (SELECT COUNT(*) FROM user_roles ur WHERE ur.role_id = r.id) as user_count
    FROM roles r ORDER BY r.created_at
  `).all();
  res.json(roles);
});

// 创建角色
router.post('/roles', requirePermission('users'), auditLog('users', 'create_role'), (req, res) => {
  const db = getDb();
  const { name, description, permissions = [], menus = [], data_scope = 'self', fields = {} } = req.body;
  if (!name || !String(name).trim()) return res.status(400).json({ error: '角色名称不能为空' });
  if (!Array.isArray(permissions) || !Array.isArray(menus)) return res.status(400).json({ error: '权限与菜单必须为数组' });
  if (permissions.includes('*') && !req.authz?.isSuperAdmin) {
    return res.status(403).json({ error: '仅超级管理员可创建超级管理员角色' });
  }
  if (!DATA_SCOPES.includes(data_scope)) return res.status(400).json({ error: '数据范围取值不合法' });
  if (db.prepare('SELECT id FROM roles WHERE name = ?').get(name)) {
    return res.status(400).json({ error: '角色名称已存在' });
  }
  const id = uuidv4();
  try {
    db.prepare(`
      INSERT INTO roles (id, name, description, permissions, menus, data_scope, fields)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(id, String(name).trim(), description || '', JSON.stringify(permissions), JSON.stringify(menus), data_scope, JSON.stringify(fields));
    res.json({ id, message: '角色创建成功' });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// 更新角色授权配置
router.put('/roles/:id', requirePermission('users'), auditLog('users', 'update_role'), (req, res) => {
  const db = getDb();
  const role = db.prepare('SELECT * FROM roles WHERE id = ?').get(req.params.id);
  if (!role) return res.status(404).json({ error: '角色不存在' });
  if (isSuperRole(role) && !req.authz?.isSuperAdmin) {
    return res.status(403).json({ error: '仅超级管理员可修改超级管理员角色' });
  }
  const d = req.body;
  const dataScope = d.data_scope !== undefined ? d.data_scope : role.data_scope;
  if (!DATA_SCOPES.includes(dataScope)) return res.status(400).json({ error: '数据范围取值不合法' });

  // 保护：不允许移除最后一个超级管理员角色的 * 权限
  const newPerms = d.permissions !== undefined ? d.permissions : parseRolePermissions(role);
  if (!Array.isArray(newPerms)) return res.status(400).json({ error: '权限必须为数组' });
  const isSuper = newPerms.includes('*');
  if (isSuper && !req.authz?.isSuperAdmin) {
    return res.status(403).json({ error: '仅超级管理员可授予超级管理员权限' });
  }
  if (isSuperRole(role) && !isSuper) {
    const superCount = db.prepare('SELECT permissions FROM roles').all().filter(isSuperRole).length;
    if (superCount <= 1) return res.status(400).json({ error: '系统必须保留至少一个超级管理员角色' });
  }

  db.prepare(`
    UPDATE roles SET name=?, description=?, permissions=?, menus=?, data_scope=?, fields=? WHERE id=?
  `).run(
    d.name !== undefined ? String(d.name).trim() : role.name,
    d.description !== undefined ? d.description : role.description,
    JSON.stringify(newPerms),
    JSON.stringify(d.menus !== undefined ? d.menus : JSON.parse(role.menus || '[]')),
    dataScope,
    JSON.stringify(d.fields !== undefined ? d.fields : JSON.parse(role.fields || '{}')),
    role.id
  );
  res.json({ message: '角色更新成功' });
});

// 删除角色
router.delete('/roles/:id', requirePermission('users'), auditLog('users', 'delete_role'), (req, res) => {
  const db = getDb();
  const role = db.prepare('SELECT * FROM roles WHERE id = ?').get(req.params.id);
  if (!role) return res.status(404).json({ error: '角色不存在' });
  if (isSuperRole(role) && !req.authz?.isSuperAdmin) {
    return res.status(403).json({ error: '仅超级管理员可删除超级管理员角色' });
  }
  if (isSuperRole(role)) {
    return res.status(400).json({ error: '超级管理员角色不可删除' });
  }
  const used = db.prepare('SELECT COUNT(*) as cnt FROM user_roles WHERE role_id = ?').get(req.params.id).cnt;
  if (used > 0) return res.status(400).json({ error: `该角色仍有 ${used} 个用户在使用，请先调整用户角色` });
  db.prepare('DELETE FROM roles WHERE id = ?').run(req.params.id);
  res.json({ message: '角色删除成功' });
});

// 获取部门列表
router.get('/departments/list', (req, res) => {
  const db = getDb();
  const depts = db.prepare(`
    SELECT d.*, u.full_name as manager_name,
           (SELECT COUNT(*) FROM users WHERE department_id = d.id AND status='active') as member_count
    FROM departments d
    LEFT JOIN users u ON d.manager_id = u.id
  `).all();
  res.json(depts);
});

// 部门创建/删除后失效数据范围缓存
router.post('/departments', requirePermission('users'), auditLog('users', 'create_department'), (req, res) => {
  const db = getDb();
  const { name, parent_id, description } = req.body;
  if (!name || !String(name).trim()) return res.status(400).json({ error: '部门名称不能为空' });
  const id = uuidv4();
  db.prepare('INSERT INTO departments (id, name, parent_id, description) VALUES (?, ?, ?, ?)')
    .run(id, String(name).trim(), parent_id || null, description || '');
  invalidateDeptCache();
  res.json({ id, message: '部门创建成功' });
});

router.delete('/departments/:id', requirePermission('users'), auditLog('users', 'delete_department'), (req, res) => {
  const db = getDb();
  const members = db.prepare('SELECT COUNT(*) as cnt FROM users WHERE department_id = ?').get(req.params.id).cnt;
  if (members > 0) return res.status(400).json({ error: `该部门仍有 ${members} 个用户，无法删除` });
  const children = db.prepare('SELECT COUNT(*) as cnt FROM departments WHERE parent_id = ?').get(req.params.id).cnt;
  if (children > 0) return res.status(400).json({ error: '该部门存在下级部门，无法删除' });
  db.prepare('DELETE FROM departments WHERE id = ?').run(req.params.id);
  invalidateDeptCache();
  res.json({ message: '部门删除成功' });
});

module.exports = router;
