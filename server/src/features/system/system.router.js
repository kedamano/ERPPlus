/**
 * 系统管理模块
 * 包含：通知公告管理、系统配置（字典）、操作日志查看
 */
const { v4: uuidv4 } = require('uuid');
const { getDb } = require('../../database/db');
const { paginate, parsePagination } = require('../../middleware/pagination');
const cache = require('../../utils/cache');

const CONFIGS_CACHE_KEY = 'system:configs';

function createSystemRouter() {
  const express = require('express');
  const router = express.Router();

  // ========== 通知公告 ==========

  // 公告列表（所有人可查看已发布的）
  router.get('/announcements', (req, res) => {
    try {
      const db = getDb();
      const { page, limit, offset } = parsePagination(req.query);
      const isAdmin = req.user?.permissions?.includes('*');
      const where = isAdmin ? 'WHERE 1=1' : "WHERE status = 'published' AND (publish_at IS NULL OR publish_at <= datetime('now'))";
      const total = db.prepare(`SELECT COUNT(*) as cnt FROM announcements ${where}`).get().cnt;
      const list = db.prepare(`
        SELECT a.*, u.full_name as creator_name FROM announcements a
        LEFT JOIN users u ON a.created_by = u.id
        ${where} ORDER BY a.priority DESC, a.created_at DESC LIMIT ? OFFSET ?
      `).all(limit, offset);
      res.json(paginate(list, total, page, limit));
    } catch (e) { res.status(500).json({ error: '获取公告列表失败: ' + e.message }); }
  });

  // 公告详情
  router.get('/announcements/:id', (req, res) => {
    try {
      const db = getDb();
      const item = db.prepare('SELECT a.*, u.full_name as creator_name FROM announcements a LEFT JOIN users u ON a.created_by = u.id WHERE a.id = ?').get(req.params.id);
      if (!item) return res.status(404).json({ error: '公告不存在' });
      res.json(item);
    } catch (e) { res.status(500).json({ error: '获取公告失败: ' + e.message }); }
  });

  // 创建公告（仅管理员）
  router.post('/announcements', (req, res) => {
    try {
      const db = getDb();
      if (!req.user?.permissions?.includes('*')) return res.status(403).json({ error: '无权操作' });
      const d = req.body;
      if (!d.title) return res.status(400).json({ error: '标题不能为空' });
      const id = uuidv4();
      db.prepare(`
        INSERT INTO announcements (id, title, content, type, priority, status, publish_at, expire_at, created_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(id, d.title, d.content || '', d.type || 'notice', d.priority || 'normal',
        d.status || 'published', d.publish_at || null, d.expire_at || null, req.user.id);
      res.json({ id, message: '公告发布成功' });
    } catch (e) { res.status(500).json({ error: '创建公告失败: ' + e.message }); }
  });

  // 更新公告（仅管理员）
  router.put('/announcements/:id', (req, res) => {
    try {
      const db = getDb();
      if (!req.user?.permissions?.includes('*')) return res.status(403).json({ error: '无权操作' });
      const d = req.body;
      db.prepare(`
        UPDATE announcements SET title=?, content=?, type=?, priority=?, status=?, publish_at=?, expire_at=?, updated_at=datetime('now') WHERE id=?
      `).run(d.title, d.content || '', d.type || 'notice', d.priority || 'normal',
        d.status || 'draft', d.publish_at || null, d.expire_at || null, req.params.id);
      res.json({ message: '公告更新成功' });
    } catch (e) { res.status(500).json({ error: '更新公告失败: ' + e.message }); }
  });

  // 删除公告（仅管理员）
  router.delete('/announcements/:id', (req, res) => {
    try {
      const db = getDb();
      if (!req.user?.permissions?.includes('*')) return res.status(403).json({ error: '无权操作' });
      db.prepare('DELETE FROM announcements WHERE id = ?').run(req.params.id);
      res.json({ message: '公告删除成功' });
    } catch (e) { res.status(500).json({ error: '删除公告失败: ' + e.message }); }
  });

  // ========== 系统配置（字典管理） ==========

  // 配置列表（公开的任何人可查看，非公开的仅管理员）；按可见性分键缓存 30s
  router.get('/configs', (req, res) => {
    try {
      const db = getDb();
      const isAdmin = req.user?.permissions?.includes('*');
      const cacheKey = `${CONFIGS_CACHE_KEY}:${isAdmin ? 'all' : 'public'}`;
      const list = cache.withCache(cacheKey, () => {
        const where = isAdmin ? 'WHERE 1=1' : 'WHERE is_public = 1';
        return db.prepare(`SELECT * FROM system_configs ${where} ORDER BY config_key`).all();
      }, 30000);
      res.json(list);
    } catch (e) { res.status(500).json({ error: '获取配置失败: ' + e.message }); }
  });

  // 获取单个配置
  router.get('/configs/:key', (req, res) => {
    try {
      const db = getDb();
      const item = db.prepare('SELECT * FROM system_configs WHERE config_key = ?').get(req.params.key);
      if (!item) return res.status(404).json({ error: '配置不存在' });
      res.json(item);
    } catch (e) { res.status(500).json({ error: '获取配置失败: ' + e.message }); }
  });

  // 创建/更新配置（仅管理员）
  router.post('/configs', (req, res) => {
    try {
      const db = getDb();
      if (!req.user?.permissions?.includes('*')) return res.status(403).json({ error: '无权操作' });
      const d = req.body;
      if (!d.config_key) return res.status(400).json({ error: '配置键不能为空' });
      const existing = db.prepare('SELECT id FROM system_configs WHERE config_key = ?').get(d.config_key);
      if (existing) {
        db.prepare(`UPDATE system_configs SET config_value=?, config_type=?, description=?, is_public=?, updated_at=datetime('now') WHERE config_key=?`)
          .run(d.config_value || '', d.config_type || 'text', d.description || '', d.is_public ? 1 : 0, d.config_key);
        cache.invalidate(CONFIGS_CACHE_KEY);
        res.json({ message: '配置更新成功' });
      } else {
        const id = uuidv4();
        db.prepare(`
          INSERT INTO system_configs (id, config_key, config_value, config_type, description, is_public)
          VALUES (?, ?, ?, ?, ?, ?)
        `).run(id, d.config_key, d.config_value || '', d.config_type || 'text', d.description || '', d.is_public ? 1 : 0);
        cache.invalidate(CONFIGS_CACHE_KEY);
        res.json({ id, message: '配置创建成功' });
      }
    } catch (e) { res.status(500).json({ error: '保存配置失败: ' + e.message }); }
  });

  // 删除配置（仅管理员）
  router.delete('/configs/:key', (req, res) => {
    try {
      const db = getDb();
      if (!req.user?.permissions?.includes('*')) return res.status(403).json({ error: '无权操作' });
      db.prepare('DELETE FROM system_configs WHERE config_key = ?').run(req.params.key);
      cache.invalidate(CONFIGS_CACHE_KEY);
      res.json({ message: '配置删除成功' });
    } catch (e) { res.status(500).json({ error: '删除配置失败: ' + e.message }); }
  });

  // ========== 操作日志（管理员查看） ==========

  // API 请求日志
  router.get('/logs/api', (req, res) => {
    try {
      const db = getDb();
      if (!req.user?.permissions?.includes('*')) return res.status(403).json({ error: '无权访问' });
      const { page, limit, offset } = parsePagination(req.query);
      const { path = '', status = '' } = req.query;
      let where = 'WHERE 1=1';
      const params = [];
      if (path) { where += ' AND al.path LIKE ?'; params.push(`%${path}%`); }
      if (status) { where += ' AND al.status_code LIKE ?'; params.push(`%${status}%`); }
      const total = db.prepare(`SELECT COUNT(*) as cnt FROM api_logs al ${where}`).get(...params).cnt;
      const list = db.prepare(`
        SELECT al.*, u.full_name as user_name, u.username
        FROM api_logs al LEFT JOIN users u ON al.user_id = u.id
        ${where} ORDER BY al.created_at DESC LIMIT ? OFFSET ?
      `).all(...params, limit, offset);
      res.json(paginate(list, total, page, limit));
    } catch (e) { res.status(500).json({ error: '获取API日志失败: ' + e.message }); }
  });

  // 登录日志
  router.get('/logs/login', (req, res) => {
    try {
      const db = getDb();
      if (!req.user?.permissions?.includes('*')) return res.status(403).json({ error: '无权访问' });
      const { page, limit, offset } = parsePagination(req.query);
      const { username = '', status = '' } = req.query;
      let where = 'WHERE 1=1';
      const params = [];
      if (username) { where += ' AND ll.username LIKE ?'; params.push(`%${username}%`); }
      if (status) { where += ' AND ll.status = ?'; params.push(status); }
      const total = db.prepare(`SELECT COUNT(*) as cnt FROM login_logs ll ${where}`).get(...params).cnt;
      const list = db.prepare(`
        SELECT ll.*, u.full_name as user_name
        FROM login_logs ll LEFT JOIN users u ON ll.user_id = u.id
        ${where} ORDER BY ll.created_at DESC LIMIT ? OFFSET ?
      `).all(...params, limit, offset);
      res.json(paginate(list, total, page, limit));
    } catch (e) { res.status(500).json({ error: '获取登录日志失败: ' + e.message }); }
  });

  // 审计日志（操作日志）
  router.get('/logs/audit', (req, res) => {
    try {
      const db = getDb();
      if (!req.user?.permissions?.includes('*')) return res.status(403).json({ error: '无权访问' });
      const { page, limit, offset } = parsePagination(req.query);
      const { module = '', action = '' } = req.query;
      let where = 'WHERE 1=1';
      const params = [];
      if (module) { where += ' AND al.module = ?'; params.push(module); }
      if (action) { where += ' AND al.action LIKE ?'; params.push(`%${action}%`); }
      const total = db.prepare(`SELECT COUNT(*) as cnt FROM audit_logs al ${where}`).get(...params).cnt;
      const list = db.prepare(`
        SELECT al.*, u.full_name as user_name, u.username
        FROM audit_logs al LEFT JOIN users u ON al.user_id = u.id
        ${where} ORDER BY al.created_at DESC LIMIT ? OFFSET ?
      `).all(...params, limit, offset);
      res.json(paginate(list, total, page, limit));
    } catch (e) { res.status(500).json({ error: '获取审计日志失败: ' + e.message }); }
  });

  // 日志统计摘要
  router.get('/logs/summary', (req, res) => {
    try {
      const db = getDb();
      if (!req.user?.permissions?.includes('*')) return res.status(403).json({ error: '无权访问' });
      const today = db.prepare("SELECT COUNT(*) as cnt FROM api_logs WHERE date(created_at) = date('now')").get().cnt;
      const errors = db.prepare("SELECT COUNT(*) as cnt FROM api_logs WHERE status_code >= 400 AND date(created_at) = date('now')").get().cnt;
      const logins = db.prepare("SELECT COUNT(*) as cnt FROM login_logs WHERE date(created_at) = date('now') AND status = 'success'").get().cnt;
      const loginFails = db.prepare("SELECT COUNT(*) as cnt FROM login_logs WHERE date(created_at) = date('now') AND status = 'fail'").get().cnt;
      res.json({ today, errors, logins, loginFails });
    } catch (e) { res.status(500).json({ error: '获取日志摘要失败: ' + e.message }); }
  });

  return router;
}

module.exports = { createSystemRouter };
