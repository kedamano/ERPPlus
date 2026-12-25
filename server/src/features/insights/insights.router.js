const express = require('express');
const { v4: uuidv4 } = require('uuid');
const { authenticate, requirePermission } = require('../../middleware/auth');
const { orgContext } = require('../../middleware/org');
const { getDb } = require('../../database/db');
const { buildInsights, buildRuleBrief, saveSnapshot, getHistory } = require('./insights.service');
const {
  createReplenishOrders,
  createAction,
  listActions,
  approveAction,
  rejectAction,
  hasModuleAccess,
} = require('./actions.service');
const { runQuery } = require('./query.service');
const { getSubscription, saveSubscription, sendDigest, syncAlerts } = require('./subscriptions.service');
const { logAudit } = require('../../middleware/audit');
const { publish } = require('../../utils/events');
const { idempotency } = require('../../../../services/shared/src/middleware/idempotency');

const GLM_API_URL = 'https://open.bigmodel.cn/api/paas/v4/chat/completions';

function sendError(res, e, fallback = '服务异常') {
  if (e && e.status && e.code) {
    return res.status(e.status).json({ error: e.message, code: e.code });
  }
  return res.status(500).json({ error: `${fallback}: ${e?.message || '未知错误'}` });
}

function createInsightsRouter() {
  const router = express.Router();
  router.use(authenticate, requirePermission('dashboard'), orgContext);

  /** GET /api/insights — 经营洞察总览（按权限与数据范围裁剪），并记录当日快照 */
  router.get('/', (req, res) => {
    try {
      const db = getDb();
      const result = buildInsights(db, req);
      saveSnapshot(db, result, req.user?.id);
      result.history = getHistory(db, req.user?.id, 30);
      syncAlerts(db, {
        userId: req.user?.id,
        insights: result.insights,
        headline: result.summary?.headline,
        health: result.health,
      });
      res.json(result);
    } catch (e) {
      sendError(res, e, '生成经营洞察失败');
    }
  });

  /** GET /api/insights/history — 健康度历史与趋势（按用户隔离） */
  router.get('/history', (req, res) => {
    try {
      const db = getDb();
      res.json(getHistory(db, req.user?.id, req.query.days));
    } catch (e) {
      sendError(res, e, '获取洞察历史失败');
    }
  });

  /** GET /api/insights/subscription — 当前用户的洞察订阅设置 */
  router.get('/subscription', (req, res) => {
    try {
      const db = getDb();
      res.json({ subscription: getSubscription(db, req.user?.id) });
    } catch (e) {
      sendError(res, e, '获取洞察订阅失败');
    }
  });

  /** PUT /api/insights/subscription — 保存洞察订阅设置（开关 / 最低级别 / 推送渠道） */
  router.put('/subscription', (req, res) => {
    try {
      const db = getDb();
      const subscription = saveSubscription(db, req.user?.id, req.body || {});
      logAudit(req.user?.id, 'update_insight_subscription', 'insights', req.user?.id, {
        enabled: subscription.enabled,
        min_severity: subscription.min_severity,
        channels: subscription.channels,
      }, req.ip);
      res.json({ subscription });
    } catch (e) {
      sendError(res, e, '保存洞察订阅失败');
    }
  });

  /** POST /api/insights/subscription/digest — 立即推送当前洞察摘要（站内通知 + Webhook 事件） */
  router.post('/subscription/digest', (req, res) => {
    try {
      const db = getDb();
      const result = buildInsights(db, req);
      saveSnapshot(db, result, req.user?.id);
      const digest = sendDigest(db, {
        userId: req.user?.id,
        insights: result.insights,
        headline: result.summary?.headline,
        health: result.health,
        actorId: req.user?.id,
        trigger: 'manual',
      });
      if (digest.sent > 0) {
        logAudit(req.user?.id, 'send_insight_digest', 'insights', req.user?.id, {
          matched: digest.matched,
          channels: digest.channels,
        }, req.ip);
      }
      res.json(digest);
    } catch (e) {
      sendError(res, e, '推送洞察摘要失败');
    }
  });

  /** POST /api/insights/brief — 生成经营简报（配置 GLM 时由大模型润色，否则使用规则版） */
  router.post('/brief', async (req, res) => {
    try {
      const db = getDb();
      const result = buildInsights(db, req);
      saveSnapshot(db, result, req.user?.id);
      const ruleBrief = buildRuleBrief(result);
      const apiKey = process.env.GLM_API_KEY || '';

      if (!apiKey) {
        return res.json({
          brief: ruleBrief,
          source: 'rules',
          generatedAt: new Date().toISOString(),
          health: result.health,
        });
      }

      const focus = typeof req.body?.focus === 'string' ? req.body.focus.slice(0, 200) : '';
      const context = {
        health: result.health,
        summary: result.summary,
        insights: result.insights.slice(0, 10).map(i => ({
          severity: i.severity,
          title: i.title,
          summary: i.summary,
          recommendation: i.recommendation,
          impact: i.impact,
        })),
        forecast: result.forecast,
      };

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 20000);
      try {
        const response = await fetch(GLM_API_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
          body: JSON.stringify({
            model: process.env.GLM_MODEL || 'glm-4-flash',
            messages: [
              {
                role: 'system',
                content: '你是资深企业经营分析师（CFO 视角）。请基于给定的实时经营洞察数据，用中文输出一份简洁、可执行的经营简报：先给结论与健康度，再列出 3-5 条最关键的发现与建议行动。使用 Markdown，金额使用 ¥ 与千分位，不要编造数据之外的信息。',
              },
              {
                role: 'user',
                content: `请生成经营简报。${focus ? `重点关注：${focus}。` : ''}\n\n实时洞察数据：\n${JSON.stringify(context)}`,
              },
            ],
            stream: false,
            temperature: 0.4,
            max_tokens: 1200,
          }),
          signal: controller.signal,
        });
        if (!response.ok) throw new Error(`GLM ${response.status}`);
        const data = await response.json();
        const content = data?.choices?.[0]?.message?.content?.trim();
        if (!content) throw new Error('empty response');
        return res.json({
          brief: content,
          source: 'ai',
          generatedAt: new Date().toISOString(),
          health: result.health,
        });
      } catch (aiError) {
        return res.json({
          brief: ruleBrief,
          source: 'rules',
          fallbackReason: aiError.message,
          generatedAt: new Date().toISOString(),
          health: result.health,
        });
      } finally {
        clearTimeout(timer);
      }
    } catch (e) {
      sendError(res, e, '生成经营简报失败');
    }
  });

  /**
   * POST /api/insights/replenish — 根据低库存洞察一键生成采购草稿（直接执行）
   * 按供应商分组，每个供应商生成一张 draft 采购单；无供应商的产品跳过并返回原因。
   */
  const idem = idempotency({ getDb });
  router.post('/replenish', idem, (req, res) => {
    try {
      if (!hasModuleAccess(req.authz, 'inventory')) {
        return res.status(403).json({ error: '无权执行补货操作', code: 10010000203 });
      }
      const db = getDb();
      const requestedIds = Array.isArray(req.body?.productIds)
        ? req.body.productIds.filter(id => typeof id === 'string').slice(0, 200)
        : null;
      const result = createReplenishOrders(db, { productIds: requestedIds, userId: req.user?.id });

      if (result.created.length > 0) {
        const actionId = uuidv4();
        db.prepare(
          `INSERT INTO ai_actions (id, type, module, title, summary, payload, status, requested_by, decided_by, decided_at, result)
           VALUES (?, 'replenish', 'inventory', '生成补货采购草稿', ?, ?, 'executed', ?, ?, datetime('now'), ?)`
        ).run(
          actionId, `直接执行：${result.message}`, JSON.stringify({ productIds: requestedIds }),
          req.user?.id || null, req.user?.id || null, JSON.stringify(result)
        );
        publish('ai.action.executed', { actionId, type: 'replenish', module: 'inventory', result }, { actorId: req.user?.id });
        logAudit(req.user?.id, 'ai_replenish', 'inventory', actionId, {
          order_nos: result.created.map(o => o.order_no),
          product_count: result.created.reduce((a, o) => a + o.items.length, 0),
          total_amount: result.totalAmount,
        }, req.ip);
      }

      res.json(result);
    } catch (e) {
      sendError(res, e, '生成补货采购草稿失败');
    }
  });

  // ===================== AI 行动中心 =====================

  /** GET /api/insights/actions — 行动列表（按模块权限过滤） */
  router.get('/actions', (req, res) => {
    try {
      const db = getDb();
      const actions = listActions(db, req, { status: req.query.status, limit: req.query.limit });
      res.json({ actions });
    } catch (e) {
      sendError(res, e, '获取 AI 行动失败');
    }
  });

  /** POST /api/insights/actions — 创建待审批行动提案 */
  router.post('/actions', (req, res) => {
    try {
      const db = getDb();
      const action = createAction(db, req, { type: req.body?.type, payload: req.body?.payload });
      res.status(201).json({ action });
    } catch (e) {
      sendError(res, e, '创建 AI 行动失败');
    }
  });

  /** POST /api/insights/actions/:id/approve — 批准并执行 */
  router.post('/actions/:id/approve', idem, (req, res) => {
    try {
      const db = getDb();
      const result = approveAction(db, req, req.params.id);
      res.json(result);
    } catch (e) {
      sendError(res, e, '审批 AI 行动失败');
    }
  });

  /** POST /api/insights/actions/:id/reject — 拒绝行动 */
  router.post('/actions/:id/reject', (req, res) => {
    try {
      const db = getDb();
      const action = rejectAction(db, req, req.params.id, req.body?.note);
      res.json({ action });
    } catch (e) {
      sendError(res, e, '拒绝 AI 行动失败');
    }
  });

  // ===================== 自然语言取数 =====================

  /** POST /api/insights/query — 白名单模板自然语言取数 */
  router.post('/query', (req, res) => {
    try {
      const db = getDb();
      const result = runQuery(db, req, req.body?.question);
      res.json(result);
    } catch (e) {
      sendError(res, e, '自然语言取数失败');
    }
  });

  return router;
}

module.exports = { createInsightsRouter };
