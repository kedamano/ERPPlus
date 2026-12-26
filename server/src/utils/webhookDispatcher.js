/**
 * Webhook 分发器 —— 事件总线的订阅者
 *
 * 生产可靠性设计：
 *  - 投递记录先落库（outbox），再异步投递；进程崩溃后由重试 worker 继续处理
 *  - 失败按指数退避重试（默认最多 3 次），超过上限进入 dead_letter，可人工 replay
 *  - 投递前校验 URL，生产环境禁止内网/本机/云元数据地址，并禁止跟随重定向
 *  - 以订阅密钥对 JSON payload 做 HMAC-SHA256 签名
 *
 * 接收方验签示例：
 *   const sig = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
 *   assert.strictEqual(sig, req.headers['x-erpplus-signature']);
 */
const crypto = require('crypto');
const { v4: uuidv4 } = require('uuid');
const { getDb } = require('../database/db');
const { subscribe } = require('./events');
const { validateWebhookUrl } = require('./webhookUrl');
const { incCounter } = require('../middleware/metrics');

const MAX_ATTEMPTS = Number(process.env.WEBHOOK_MAX_ATTEMPTS) || 3;
const RETRY_BASE_MS = Number(process.env.WEBHOOK_RETRY_BASE_MS) || 1000;
const RETRY_INTERVAL_MS = Number(process.env.WEBHOOK_RETRY_INTERVAL_MS) || 5000;
const DELIVERY_TIMEOUT_MS = Number(process.env.WEBHOOK_TIMEOUT_MS) || 10000;
const LEASE_MS = 30000;
const inFlight = new Set();

function signPayload(secret, body) {
  return crypto.createHmac('sha256', secret).update(body).digest('hex');
}

function backoffMs(attempt) {
  return RETRY_BASE_MS * Math.pow(2, Math.max(0, attempt - 1));
}

function markDeadLetter(db, deliveryId, reason) {
  db.prepare(`
    UPDATE webhook_deliveries
    SET status = 'dead_letter', last_error = ?, next_retry_at = NULL
    WHERE id = ?
  `).run(String(reason).slice(0, 500), deliveryId);
  incCounter('erp_webhook_deliveries_total', { status: 'dead_letter' });
}

async function deliverOnce(subscription, event, deliveryId, body, attempt) {
  const db = getDb();
  let httpStatus = null;
  let responseText;
  let ok = false;
  try {
    await validateWebhookUrl(subscription.url);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), DELIVERY_TIMEOUT_MS);
    try {
      const res = await fetch(subscription.url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'ERPPlus-Webhook/1.0',
          'X-ERPPlus-Signature': signPayload(subscription.secret, body),
          'X-ERPPlus-Event': event.type,
          'X-ERPPlus-Delivery': deliveryId,
        },
        body,
        redirect: 'error',
        signal: controller.signal,
      });
      httpStatus = res.status;
      responseText = (await res.text()).slice(0, 500);
      ok = res.ok;
    } finally {
      clearTimeout(timer);
    }
  } catch (e) {
    responseText = String(e.message).slice(0, 500);
  }

  const finalFailure = !ok && attempt >= MAX_ATTEMPTS;
  const status = ok ? 'delivered' : (finalFailure ? 'dead_letter' : 'failed');
  const nextRetryAt = ok || finalFailure ? null : new Date(Date.now() + backoffMs(attempt)).toISOString();
  const errorText = ok ? null : (httpStatus ? `HTTP ${httpStatus}: ${responseText || ''}` : (responseText || 'request failed'));
  db.prepare(`
    UPDATE webhook_deliveries
    SET status = ?, http_status = ?, attempts = ?, response = ?, delivered_at = ?,
        next_retry_at = ?, last_error = ?
    WHERE id = ?
  `).run(
    status,
    httpStatus,
    attempt,
    responseText,
    ok ? new Date().toISOString() : null,
    nextRetryAt,
    errorText,
    deliveryId
  );
  incCounter('erp_webhook_deliveries_total', { status });
  return { delivered: ok, status, httpStatus, attempt };
}

async function processDelivery(deliveryId) {
  if (inFlight.has(deliveryId)) return null;
  inFlight.add(deliveryId);
  try {
    const db = getDb();
    const delivery = db.prepare('SELECT * FROM webhook_deliveries WHERE id = ?').get(deliveryId);
    if (!delivery) return null;
    if (delivery.status === 'delivered') return { delivered: true, status: 'delivered' };

    const subscription = db.prepare('SELECT * FROM webhook_subscriptions WHERE id = ?').get(delivery.subscription_id);
    if (!subscription) {
      markDeadLetter(db, deliveryId, 'subscription not found');
      return { delivered: false, status: 'dead_letter' };
    }
    if (!subscription.active) {
      markDeadLetter(db, deliveryId, 'subscription inactive');
      return { delivered: false, status: 'dead_letter' };
    }

    const attempt = (delivery.attempts || 0) + 1;
    return await deliverOnce(subscription, { type: delivery.event_type }, delivery.id, delivery.payload, attempt);
  } finally {
    inFlight.delete(deliveryId);
  }
}

async function dispatch(event) {
  let db;
  try {
    db = getDb();
  } catch {
    return;
  }
  const subs = db.prepare('SELECT * FROM webhook_subscriptions WHERE active = 1').all();
  const tasks = [];
  for (const sub of subs) {
    let wanted;
    try { wanted = JSON.parse(sub.events || '[]'); } catch { wanted = []; }
    const matches = wanted.includes('*') || wanted.includes(event.type);
    if (!matches) continue;

    const deliveryId = uuidv4();
    const body = JSON.stringify(event);
    const leaseUntil = new Date(Date.now() + LEASE_MS).toISOString();
    db.prepare(`
      INSERT INTO webhook_deliveries (id, subscription_id, event_type, payload, status, attempts, next_retry_at)
      VALUES (?, ?, ?, ?, 'pending', 0, ?)
    `).run(deliveryId, sub.id, event.type, body, leaseUntil);
    tasks.push(processDelivery(deliveryId));
  }
  await Promise.allSettled(tasks);
}

async function retryDueDeliveries(now = new Date()) {
  const db = getDb();
  const due = db.prepare(`
    SELECT id FROM webhook_deliveries
    WHERE status IN ('pending', 'failed')
      AND attempts < ?
      AND (next_retry_at IS NULL OR next_retry_at <= ?)
    ORDER BY created_at
    LIMIT 50
  `).all(MAX_ATTEMPTS, now.toISOString());
  const results = await Promise.allSettled(due.map(item => processDelivery(item.id)));
  return {
    processed: due.length,
    delivered: results.filter(r => r.status === 'fulfilled' && r.value?.delivered).length,
    failed: results.filter(r => r.status === 'rejected' || (r.status === 'fulfilled' && r.value && !r.value.delivered)).length,
  };
}

async function replayDelivery(deliveryId) {
  const db = getDb();
  const delivery = db.prepare('SELECT id FROM webhook_deliveries WHERE id = ?').get(deliveryId);
  if (!delivery) return null;
  db.prepare(`
    UPDATE webhook_deliveries
    SET status = 'pending', attempts = 0, http_status = NULL, response = NULL,
        delivered_at = NULL, next_retry_at = ?, last_error = NULL
    WHERE id = ?
  `).run(new Date().toISOString(), deliveryId);
  return processDelivery(deliveryId);
}

let unsubscribe = null;
let retryTimer = null;

/** 启动分发器（app 引导时调用一次） */
function startWebhookDispatcher() {
  if (unsubscribe) return unsubscribe;
  unsubscribe = subscribe('*', (event) => {
    // 投递失败只记日志，不影响业务
    dispatch(event).catch(e => {
      console.error('[webhook] dispatch error:', e.message);
    });
  });
  if (RETRY_INTERVAL_MS > 0) {
    retryTimer = setInterval(() => {
      retryDueDeliveries().catch(e => {
        console.error('[webhook] retry worker error:', e.message);
      });
    }, RETRY_INTERVAL_MS);
    if (retryTimer.unref) retryTimer.unref();
  }
  return unsubscribe;
}

function stopWebhookDispatcher() {
  if (unsubscribe) {
    unsubscribe();
    unsubscribe = null;
  }
  if (retryTimer) {
    clearInterval(retryTimer);
    retryTimer = null;
  }
}

module.exports = {
  startWebhookDispatcher,
  stopWebhookDispatcher,
  signPayload,
  dispatch,
  processDelivery,
  retryDueDeliveries,
  replayDelivery,
  MAX_ATTEMPTS,
};
