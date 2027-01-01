/**
 * 系统管理模块
 * 包含：通知公告管理、系统配置（字典）、操作日志查看
 */
const { v4: uuidv4 } = require('uuid');
const { getDb } = require('../../database/db');
const { paginate, parsePagination } = require('../../middleware/pagination');
const { optionalAuth } = require('../../middleware/auth');
const cache = require('../../utils/cache');
const { logger } = require('../../utils/logger');
const { AppError, COMMON, AUTH, SYSTEM } = require('../../../../services/shared/src/errors');
const path = require('path');
const { getDatabasePath } = require('../../database/db');
const { createBackup, listBackups, restoreBackup, verifyBackup } = require('../../utils/backup');

const CONFIGS_CACHE_KEY = 'system:configs';

function createSystemRouter() {
  const express = require('express');
  const router = express.Router();

  // 该模块同时有"无需登录即可读的公开接口"（公告列表、公开配置）和
  // "仅超级管理员可写的接口"，所以挂 optionalAuth：带令牌就解析出 req.authz，
  // 不带令牌也放行，由各接口自己按授权判定。
  // 注意不能像其他模块那样挂 authenticate —— 那会让公开接口全部 401。
  router.use(optionalAuth);

  // 仅超级管理员：配置与日志都属高危/敏感操作
  const requireSuperAdmin = (req, res, next) => {
    if (!req.authz?.isSuperAdmin) {
      return res.status(AUTH.PERMISSION_DENIED.status).json(AUTH.PERMISSION_DENIED.toJSON());
    }
    next();
  };

  /** 统一错误出口：业务错误按错误码返回，其余记日志并隐藏内部信息 */
  function fail(res, e, context) {
    if (e instanceof AppError) return res.status(e.status).json(e.toJSON());
    logger.error(`${context} 失败`, { error: e?.message });
    return res.status(COMMON.SERVER_ERROR.status).json(COMMON.SERVER_ERROR.toJSON());
  }

  // ========== 通知公告 ==========

  // 公告列表（所有人可查看已发布的；管理员可见全部）
  router.get('/announcements', (req, res) => {
    try {
      const db = getDb();
      const { page, limit, offset } = parsePagination(req.query);
      const isAdmin = req.authz?.isSuperAdmin;
      // 表头已 LEFT JOIN users，status 必须限定 a.：users 表同样有 status 列，
      // 不限定会被 SQLite 判为歧义列直接报错
      const where = isAdmin ? 'WHERE 1=1' : "WHERE a.status = 'published' AND (a.publish_at IS NULL OR a.publish_at <= datetime('now'))";
      const total = db.prepare(`SELECT COUNT(*) as cnt FROM announcements a ${where}`).get().cnt;
      const list = db.prepare(`
        SELECT a.*, u.full_name as creator_name FROM announcements a
        LEFT JOIN users u ON a.created_by = u.id
        ${where} ORDER BY a.priority DESC, a.created_at DESC LIMIT ? OFFSET ?
      `).all(limit, offset);
      res.json(paginate(list, total, page, limit));
    } catch (e) { fail(res, e, '获取公告列表'); }
  });

  // 公告详情（仅已发布对所有人可见，未发布的仅管理员）
  router.get('/announcements/:id', (req, res) => {
    try {
      const db = getDb();
      const item = db.prepare('SELECT a.*, u.full_name as creator_name FROM announcements a LEFT JOIN users u ON a.created_by = u.id WHERE a.id = ?').get(req.params.id);
      if (!item) {
        return res.status(SYSTEM.ANNOUNCEMENT_NOT_EXISTS.status).json(SYSTEM.ANNOUNCEMENT_NOT_EXISTS.toJSON());
      }
      if (item.status !== 'published' && !req.authz?.isSuperAdmin) {
        return res.status(SYSTEM.ANNOUNCEMENT_NOT_EXISTS.status).json(SYSTEM.ANNOUNCEMENT_NOT_EXISTS.toJSON());
      }
      res.json(item);
    } catch (e) { fail(res, e, '获取公告'); }
  });

  // 创建公告（仅管理员）
  router.post('/announcements', requireSuperAdmin, (req, res) => {
    try {
      const db = getDb();
      const d = req.body;
      if (!d.title) {
        return res.status(COMMON.INVALID_PARAM.status).json(COMMON.INVALID_PARAM.toJSON());
      }
      const id = uuidv4();
      db.prepare(`
        INSERT INTO announcements (id, title, content, type, priority, status, publish_at, expire_at, created_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(id, d.title, d.content || '', d.type || 'notice', d.priority || 'normal',
        d.status || 'published', d.publish_at || null, d.expire_at || null, req.user?.id);
      res.json({ id, message: '公告发布成功' });
    } catch (e) { fail(res, e, '创建公告'); }
  });

  // 更新公告（仅管理员）
  router.put('/announcements/:id', requireSuperAdmin, (req, res) => {
    try {
      const db = getDb();
      const d = req.body;
      db.prepare(`
        UPDATE announcements SET title=?, content=?, type=?, priority=?, status=?, publish_at=?, expire_at=?, updated_at=datetime('now') WHERE id=?
      `).run(d.title, d.content || '', d.type || 'notice', d.priority || 'normal',
        d.status || 'draft', d.publish_at || null, d.expire_at || null, req.params.id);
      res.json({ message: '公告更新成功' });
    } catch (e) { fail(res, e, '更新公告'); }
  });

  // 删除公告（仅管理员）
  router.delete('/announcements/:id', requireSuperAdmin, (req, res) => {
    try {
      const db = getDb();
      db.prepare('DELETE FROM announcements WHERE id = ?').run(req.params.id);
      res.json({ message: '公告删除成功' });
    } catch (e) { fail(res, e, '删除公告'); }
  });

  // ========== 系统配置（字典管理） ==========

  // 配置列表（公开的任何人可查看，非公开的仅管理员）；按可见性分键缓存 30s
  router.get('/configs', (req, res) => {
    try {
      const db = getDb();
      const isAdmin = req.authz?.isSuperAdmin;
      const cacheKey = `${CONFIGS_CACHE_KEY}:${isAdmin ? 'all' : 'public'}`;
      const list = cache.withCache(cacheKey, () => {
        const where = isAdmin ? 'WHERE 1=1' : 'WHERE is_public = 1';
        return db.prepare(`SELECT * FROM system_configs ${where} ORDER BY config_key`).all();
      }, 30000);
      res.json(list);
    } catch (e) { fail(res, e, '获取配置'); }
  });

  // 获取单个配置：非公开配置对非管理员不可见，避免绕过列表接口直接读敏感值
  router.get('/configs/:key', (req, res) => {
    try {
      const db = getDb();
      const item = db.prepare('SELECT * FROM system_configs WHERE config_key = ?').get(req.params.key);
      if (!item) {
        return res.status(COMMON.NOT_FOUND.status).json(COMMON.NOT_FOUND.toJSON());
      }
      if (!item.is_public && !req.authz?.isSuperAdmin) {
        return res.status(AUTH.PERMISSION_DENIED.status).json(AUTH.PERMISSION_DENIED.toJSON());
      }
      res.json(item);
    } catch (e) { fail(res, e, '获取配置'); }
  });

  // 创建/更新配置（仅管理员）
  router.post('/configs', requireSuperAdmin, (req, res) => {
    try {
      const db = getDb();
      const d = req.body;
      if (!d.config_key) {
        return res.status(COMMON.INVALID_PARAM.status).json(COMMON.INVALID_PARAM.toJSON());
      }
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
    } catch (e) { fail(res, e, '保存配置'); }
  });

  // 删除配置（仅管理员）
  router.delete('/configs/:key', requireSuperAdmin, (req, res) => {
    try {
      const db = getDb();
      db.prepare('DELETE FROM system_configs WHERE config_key = ?').run(req.params.key);
      cache.invalidate(CONFIGS_CACHE_KEY);
      res.json({ message: '配置删除成功' });
    } catch (e) { fail(res, e, '删除配置'); }
  });

  // ========== 操作日志（管理员查看） ==========
  router.use('/logs', requireSuperAdmin);

  // API 请求日志
  router.get('/logs/api', (req, res) => {
    try {
      const db = getDb();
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
    } catch (e) { fail(res, e, '获取API日志'); }
  });

  // 登录日志
  router.get('/logs/login', (req, res) => {
    try {
      const db = getDb();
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
    } catch (e) { fail(res, e, '获取登录日志'); }
  });

  // 审计日志（操作日志）
  router.get('/logs/audit', (req, res) => {
    try {
      const db = getDb();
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
    } catch (e) { fail(res, e, '获取审计日志'); }
  });

  // 日志统计摘要
  router.get('/logs/summary', (req, res) => {
    try {
      const db = getDb();
      const today = db.prepare("SELECT COUNT(*) as cnt FROM api_logs WHERE date(created_at) = date('now')").get().cnt;
      const errors = db.prepare("SELECT COUNT(*) as cnt FROM api_logs WHERE status_code >= 400 AND date(created_at) = date('now')").get().cnt;
      const logins = db.prepare("SELECT COUNT(*) as cnt FROM login_logs WHERE date(created_at) = date('now') AND status = 'success'").get().cnt;
      const loginFails = db.prepare("SELECT COUNT(*) as cnt FROM login_logs WHERE date(created_at) = date('now') AND status = 'fail'").get().cnt;
      res.json({ today, errors, logins, loginFails });
    } catch (e) { fail(res, e, '获取日志摘要'); }
  });

  // ========== 数据备份与恢复 ==========

  const backupDir = () => path.join(path.dirname(getDatabasePath()), 'backups');

  router.get('/backups', requireSuperAdmin, (req, res) => {
    try {
      const rows = listBackups(backupDir()).map(item => ({
        name: item.name,
        size: item.size,
        mtime: new Date(item.mtimeMs).toISOString(),
      }));
      res.json({ data: rows, total: rows.length });
    } catch (e) { fail(res, e, '获取备份列表'); }
  });

  router.post('/backups', requireSuperAdmin, async (req, res) => {
    try {
      const result = await createBackup({ backupDir: backupDir(), keep: Number(req.body?.keep) || 14 });
      res.json({
        name: path.basename(result.file),
        size: result.size,
        verification: result.verification,
        pruned: result.pruned,
        message: '数据库备份成功',
      });
    } catch (e) { fail(res, e, '创建数据库备份'); }
  });

  router.post('/backups/verify', requireSuperAdmin, (req, res) => {
    try {
      const name = path.basename(String(req.body?.name || ''));
      if (!name) return res.status(400).json({ error: '必须指定备份文件名' });
      const result = verifyBackup(path.join(backupDir(), name));
      res.json(result);
    } catch (e) { fail(res, e, '校验数据库备份'); }
  });

  router.post('/backups/restore', requireSuperAdmin, async (req, res) => {
    try {
      const name = path.basename(String(req.body?.name || ''));
      if (!name) return res.status(400).json({ error: '必须指定备份文件名' });
      const result = await restoreBackup({ file: path.join(backupDir(), name), backupDir: backupDir() });
      res.json({
        restored: path.basename(result.restored),
        safety_backup: result.safetyBackup ? path.basename(result.safetyBackup) : null,
        message: '数据库已恢复，请重启服务使连接生效',
      });
    } catch (e) { fail(res, e, '恢复数据库备份'); }
  });

  return router;
}

module.exports = { createSystemRouter };
