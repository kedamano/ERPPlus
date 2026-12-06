/**
 * Webhook 分发器 —— 事件总线的订阅者
 *
 * 订阅 '*' 通配事件，对每个匹配且启用的订阅：
 *   1. 以订阅密钥对 JSON payload 做 HMAC-SHA256 签名
 *   2. POST 到目标 URL，携带 X-ERPPlus-Signature / X-ERPPlus-Event / X-ERPPlus-Delivery 头
 *   3. 记录投递结果到 webhook_deliveries；失败按退避重试（最多 2 次）
 *
 * 接收方验签示例：
 *   const sig = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
 *   assert.strictEqual(sig, req.headers['x-erpplus-signature']);
 */
const crypto = require('crypto');
const { v4: uuidv4 } = require('uuid');
const { getDb } = require('../database/db');
const { subscribe } = require('./events');

const MAX_ATTEMPTS = 3;
const RETRY_DELAY_MS = 1000;

function signPayload(secret, body) {
  return crypto.createHmac('sha256', secret).update(body).digest('hex');
}

async function deliverOnce(subscription, event, deliveryId, body, attempt) {
  const db = getDb();
  const signature = signPayload(subscription.secret, body);
  let httpStatus = null;
  let responseText;
  let ok = false;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    const res = await fetch(subscription.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'ERPPlus-Webhook/1.0',
        'X-ERPPlus-Signature': signature,
        'X-ERPPlus-Event': event.type,
        'X-ERPPlus-Delivery': deliveryId,
      },
      body,
      signal: controller.signal,
    });
    clearTimeout(timer);
    httpStatus = res.status;
    responseText = (await res.text()).slice(0, 500);
    ok = res.ok;
  } catch (e) {
    responseText = String(e.message).slice(0, 500);
  }

  const delivered = ok;
  db.prepare(`
    UPDATE webhook_deliveries
    SET status = ?, http_status = ?, attempts = ?, response = ?, delivered_at = ?
    WHERE id = ?
  `).run(
    delivered ? 'delivered' : 'failed',
    httpStatus,
    attempt,
    responseText,
    delivered ? new Date().toISOString() : null,
    deliveryId
  );
  return delivered;
}

async function dispatch(event) {
  let db;
  try {
    db = getDb();
  } catch {
    return;
  }
  const subs = db.prepare('SELECT * FROM webhook_subscriptions WHERE active = 1').all();
  for (const sub of subs) {
    let wanted;
    try { wanted = JSON.parse(sub.events || '[]'); } catch { wanted = []; }
    const matches = wanted.includes('*') || wanted.includes(event.type);
    if (!matches) continue;

    const deliveryId = uuidv4();
    const body = JSON.stringify(event);
    db.prepare(`
      INSERT INTO webhook_deliveries (id, subscription_id, event_type, payload, status, attempts)
      VALUES (?, ?, ?, ?, 'pending', 0)
    `).run(deliveryId, sub.id, event.type, body);

    let delivered = false;
    for (let attempt = 1; attempt <= MAX_ATTEMPTS && !delivered; attempt++) {
      if (attempt > 1) await new Promise(r => setTimeout(r, RETRY_DELAY_MS * (attempt - 1)));
      delivered = await deliverOnce(sub, event, deliveryId, body, attempt);
    }
  }
}

let unsubscribe = null;

/** 启动分发器（app 引导时调用一次） */
function startWebhookDispatcher() {
  if (unsubscribe) return unsubscribe;
  unsubscribe = subscribe('*', (event) => {
    // 投递失败只记日志，不影响业务
    dispatch(event).catch(e => {
      // eslint-disable-next-line no-console
      console.error('[webhook] dispatch error:', e.message);
    });
  });
  return unsubscribe;
}

module.exports = { startWebhookDispatcher, signPayload, dispatch, MAX_ATTEMPTS };
