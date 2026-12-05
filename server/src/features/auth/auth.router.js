const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { v4: uuidv4 } = require('uuid');
const { getDb } = require('../../database/db');
const { JWT_SECRET } = require('../../middleware/auth');
const { buildAuthz } = require('../../../../services/shared/src/middleware/authz');
const { loginValidation } = require('../../middleware/validation');

function createAuthRouter() {
  const express = require('express');
  const router = express.Router();
  const { authenticate } = require('../../middleware/auth');

  // 记录登录日志
  function recordLoginLog(userId, username, status, failReason, req) {
    try {
      const db = getDb();
      db.prepare(`
        INSERT INTO login_logs (id, user_id, username, ip, user_agent, status, fail_reason, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))
      `).run(uuidv4(), userId, username, req.ip || req.connection?.remoteAddress || null,
        req.headers?.['user-agent'] || null, status, failReason);
    } catch (e) { console.error('Login log failed:', e.message); }
  }

  /**
   * 加载用户及其全部角色，聚合授权。
   * 多角色模型：权限/菜单取并集，数据范围取最宽，字段授权取并集。
   */
  function loadUserWithAuthz(db, userId) {
    const user = db.prepare(`
      SELECT u.*, d.name as dept_name
      FROM users u
      LEFT JOIN departments d ON u.department_id = d.id
      WHERE u.id = ?
    `).get(userId);
    if (!user) return null;
    const roles = db.prepare(`
      SELECT r.id, r.name, r.permissions, r.menus, r.data_scope, r.fields
      FROM roles r JOIN user_roles ur ON ur.role_id = r.id
      WHERE ur.user_id = ?
    `).all(userId);
    // 兼容：user_roles 无记录时回退到 users.role_id 单角色
    let effectiveRoles = roles;
    if (effectiveRoles.length === 0 && user.role_id) {
      const fallback = db.prepare('SELECT id, name, permissions, menus, data_scope, fields FROM roles WHERE id = ?').get(user.role_id);
      effectiveRoles = fallback ? [fallback] : [];
    }
    const authz = buildAuthz(effectiveRoles);
    return { user, roles: effectiveRoles, authz };
  }

  function signToken(user, authz) {
    return jwt.sign(
      {
        id: user.id,
        username: user.username,
        role: authz.isSuperAdmin ? '超级管理员' : (user.role_name || ''),
        permissions: JSON.stringify(authz.permissions),
        menus: JSON.stringify(authz.menus),
        data_scope: authz.dataScope,
      },
      JWT_SECRET,
      { expiresIn: '24h' }
    );
  }

  function safeUserPayload(user, roles, authz) {
    const { password_hash, ...safeUser } = user;
    return {
      ...safeUser,
      permissions: JSON.stringify(authz.permissions),
      menus: JSON.stringify(authz.menus),
      data_scope: authz.dataScope,
      role_ids: roles.map(r => r.id),
      role_names: roles.map(r => r.name),
      role_name: roles.map(r => r.name).join('、') || safeUser.role_name || null,
    };
  }

  // 登录
  router.post('/login', loginValidation, (req, res) => {
    try {
      const { username, password } = req.body;

      const db = getDb();
      const base = db.prepare(`
        SELECT u.*, d.name as dept_name
        FROM users u
        LEFT JOIN departments d ON u.department_id = d.id
        WHERE u.username = ? AND u.status = 'active'
      `).get(username);

      if (!base) {
        recordLoginLog(null, username, 'fail', '用户不存在', req);
        return res.status(401).json({ error: '用户名或密码错误' });
      }

      const valid = bcrypt.compareSync(password, base.password_hash);
      if (!valid) {
        recordLoginLog(base.id, username, 'fail', '密码错误', req);
        return res.status(401).json({ error: '用户名或密码错误' });
      }

      recordLoginLog(base.id, username, 'success', null, req);
      db.prepare("UPDATE users SET last_login = datetime('now') WHERE id = ?").run(base.id);

      const loaded = loadUserWithAuthz(db, base.id);
      const token = signToken(loaded.user, loaded.authz);
      res.json({ token, user: safeUserPayload(loaded.user, loaded.roles, loaded.authz) });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  // 获取当前用户信息（含聚合授权）
  router.get('/me', authenticate, (req, res) => {
    const db = getDb();
    const loaded = loadUserWithAuthz(db, req.user.id);
    if (!loaded) return res.status(404).json({ error: '用户不存在' });
    res.json(safeUserPayload(loaded.user, loaded.roles, loaded.authz));
  });

  // 修改密码
  router.post('/change-password', authenticate, (req, res) => {
    try {
      const { oldPassword, newPassword } = req.body;
      if (!oldPassword || !newPassword) return res.status(400).json({ error: '原密码和新密码不能为空' });
      if (newPassword.length < 6) return res.status(400).json({ error: '新密码长度至少6位' });
      const db = getDb();
      const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
      if (!bcrypt.compareSync(oldPassword, user.password_hash)) {
        return res.status(400).json({ error: '原密码不正确' });
      }
      const newHash = bcrypt.hashSync(newPassword, 10);
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(newHash, user.id);
      res.json({ message: '密码修改成功' });
    } catch (e) { res.status(500).json({ error: '密码修改失败: ' + e.message }); }
  });

  // 刷新 Token（滑动过期：在 Token 即将过期时获取新 Token）
  router.post('/refresh', authenticate, (req, res) => {
    try {
      const db = getDb();
      const status = db.prepare('SELECT status FROM users WHERE id = ?').get(req.user.id);
      if (!status || status.status !== 'active') return res.status(401).json({ error: '用户不存在或已禁用' });
      const loaded = loadUserWithAuthz(db, req.user.id);
      const token = signToken(loaded.user, loaded.authz);
      res.json({ token, user: safeUserPayload(loaded.user, loaded.roles, loaded.authz) });
    } catch (e) {
      res.status(500).json({ error: '刷新令牌失败: ' + e.message });
    }
  });

  return router;
}

module.exports = { createAuthRouter };
