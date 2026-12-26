/**
 * Webhook 订阅管理
 *
 * 权限：仅超级管理员（订阅可外发业务数据，属高危配置）。
 * 密钥只在创建时返回一次明文，列表与详情不返回 secret。
 */
const crypto = require('crypto');
const express = require('express');
const { v4: uuidv4 } = require('uuid');
const { getDb } = require('../../database/db');
const { authenticate } = require('../../middleware/auth');
const { parsePagination, paginate } = require('../../middleware/pagination');
const { EVENT_TYPES } = require('../../utils/events');
const { validateWebhookUrl } = require('../../utils/webhookUrl');
const { replayDelivery } = require('../../utils/webhookDispatcher');

function createWebhookRouter() {
  const router = express.Router();
  router.use(authenticate);

  const requireSuperAdmin = (req, res, next) => {
    if (!req.authz?.isSuperAdmin) return res.status(403).json({ error: '仅超级管理员可管理 Webhook', code: 10020000004 });
    next();
  };
  router.use(requireSuperAdmin);

  // 可订阅事件清单（前端下拉用）
  router.get('/events', (req, res) => {
    res.json({ events: EVENT_TYPES });
  });

  // 订阅列表（不含 secret）
  router.get('/', (req, res) => {
    const db = getDb();
    const { page, limit, offset } = parsePagination(req.query);
    const total = db.prepare('SELECT COUNT(*) as cnt FROM webhook_subscriptions').get().cnt;
    const rows = db.prepare(`
      SELECT id, url, events, active, description, created_at, updated_at,
             (SELECT COUNT(*) FROM webhook_deliveries d WHERE d.subscription_id = s.id) as delivery_count,
             (SELECT COUNT(*) FROM webhook_deliveries d WHERE d.subscription_id = s.id AND d.status = 'failed') as failed_count
      FROM webhook_subscriptions s ORDER BY created_at DESC LIMIT ? OFFSET ?
    `).all(limit, offset);
    res.json(paginate(rows, total, page, limit));
  });

  // 创建订阅：secret 仅本次返回
  router.post('/', async (req, res) => {
    try {
      const db = getDb();
      const { url, events = [], description = '' } = req.body;
      if (!url || typeof url !== 'string') {
        return res.status(400).json({ error: 'Webhook URL 必须为 http(s) 地址', code: 10010000001 });
      }
      if (!Array.isArray(events) || events.length === 0) {
        return res.status(400).json({ error: '至少订阅一个事件', code: 10010000001 });
      }
      const unknown = events.filter(e => e !== '*' && !EVENT_TYPES.includes(e));
      if (unknown.length) {
        return res.status(400).json({ error: `未知事件类型: ${unknown.join(', ')}`, code: 10010000001 });
      }
      let normalizedUrl;
      try {
        normalizedUrl = await validateWebhookUrl(url);
      } catch (e) {
        return res.status(400).json({ error: e.message, code: 10010000001 });
      }
      const id = uuidv4();
      const secret = 'whsec_' + crypto.randomBytes(24).toString('hex');
      db.prepare(`
        INSERT INTO webhook_subscriptions (id, url, secret, events, active, description, created_by)
        VALUES (?, ?, ?, ?, 1, ?, ?)
      `).run(id, normalizedUrl, secret, JSON.stringify(events), description, req.user?.id || null);
      res.json({ id, secret, message: '订阅创建成功，secret 仅展示一次，请妥善保存' });
    } catch {
      res.status(500).json({ error: '创建订阅失败', code: 10010000005 });
    }
  });

  // 启用/停用
  router.put('/:id', (req, res) => {
    const db = getDb();
    const sub = db.prepare('SELECT id FROM webhook_subscriptions WHERE id = ?').get(req.params.id);
    if (!sub) return res.status(404).json({ error: '订阅不存在', code: 10010000004 });
    const { active, description, events } = req.body;
    if (events !== undefined) {
      if (!Array.isArray(events) || events.length === 0) return res.status(400).json({ error: '至少订阅一个事件', code: 10010000001 });
      const unknown = events.filter(e => e !== '*' && !EVENT_TYPES.includes(e));
      if (unknown.length) return res.status(400).json({ error: `未知事件类型: ${unknown.join(', ')}`, code: 10010000001 });
    }
    db.prepare(`
      UPDATE webhook_subscriptions
      SET active = ?, description = ?, events = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(
      active === undefined ? 1 : (active ? 1 : 0),
      description === undefined ? '' : description,
      events === undefined ? db.prepare('SELECT events FROM webhook_subscriptions WHERE id = ?').get(req.params.id).events : JSON.stringify(events),
      req.params.id
    );
    res.json({ message: '订阅更新成功' });
  });

  // 重新生成密钥
  router.post('/:id/rotate-secret', (req, res) => {
    const db = getDb();
    const sub = db.prepare('SELECT id FROM webhook_subscriptions WHERE id = ?').get(req.params.id);
    if (!sub) return res.status(404).json({ error: '订阅不存在', code: 10010000004 });
    const secret = 'whsec_' + crypto.randomBytes(24).toString('hex');
    db.prepare("UPDATE webhook_subscriptions SET secret = ?, updated_at = datetime('now') WHERE id = ?").run(secret, req.params.id);
    res.json({ secret, message: '密钥已轮换，旧密钥立即失效' });
  });

  router.delete('/:id', (req, res) => {
    const db = getDb();
    db.prepare('DELETE FROM webhook_deliveries WHERE subscription_id = ?').run(req.params.id);
    db.prepare('DELETE FROM webhook_subscriptions WHERE id = ?').run(req.params.id);
    res.json({ message: '订阅删除成功' });
  });

  // 投递记录（支持按状态筛选）
  router.get('/:id/deliveries', (req, res) => {
    const db = getDb();
    const { page, limit, offset } = parsePagination(req.query);
    const { status = '' } = req.query;
    let where = 'WHERE subscription_id = ?';
    const params = [req.params.id];
    if (status) {
      where += ' AND status = ?';
      params.push(status);
    }
    const total = db.prepare(`SELECT COUNT(*) as cnt FROM webhook_deliveries ${where}`).get(...params).cnt;
    const rows = db.prepare(`
      SELECT id, event_type, status, http_status, attempts, response, last_error, next_retry_at, created_at, delivered_at
      FROM webhook_deliveries ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?
    `).all(...params, limit, offset);
    res.json(paginate(rows, total, page, limit));
  });

  // 人工重放投递（失败 / dead_letter 场景）
  router.post('/:id/deliveries/:deliveryId/replay', async (req, res) => {
    try {
      const db = getDb();
      const delivery = db.prepare('SELECT id FROM webhook_deliveries WHERE id = ? AND subscription_id = ?')
        .get(req.params.deliveryId, req.params.id);
      if (!delivery) return res.status(404).json({ error: '投递记录不存在', code: 10010000004 });
      const result = await replayDelivery(req.params.deliveryId);
      res.json({ message: '已重新投递', result });
    } catch {
      res.status(500).json({ error: '重放投递失败', code: 10010000005 });
    }
  });

  return router;
}

module.exports = { createWebhookRouter };
