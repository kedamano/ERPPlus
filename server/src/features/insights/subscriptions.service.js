/**
 * 经营洞察订阅与推送
 *
 * 用户可订阅经营洞察提醒：
 *   - 站内通知：新出现的高优先级洞察写入 notifications
 *   - Webhook：发布 insights.alert / insights.digest 领域事件，供外部系统订阅
 *
 * 自动提醒在 GET /api/insights 生成洞察后触发：
 * 与上次记录的洞察 ID 集合对比，只推送新增且达到订阅级别的洞察，避免重复打扰。
 */
const { v4: uuidv4 } = require('uuid');
const { publish } = require('../../utils/events');

const SEVERITY_RANK = { info: 0, opportunity: 1, warning: 2, critical: 3 };
const SEVERITY_LABEL = { critical: '紧急', warning: '风险', opportunity: '机会', info: '提示' };
const MIN_SEVERITIES = ['warning', 'critical', 'all'];
const CHANNELS = ['in_app', 'webhook'];

function httpError(status, message, code) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  return err;
}

function safeParse(value, fallback) {
  try {
    const parsed = typeof value === 'string' ? JSON.parse(value) : value;
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

function normalize(row) {
  if (!row) {
    return { enabled: false, min_severity: 'warning', channels: ['in_app'], last_notified_at: null };
  }
  const parsedChannels = safeParse(row.channels, ['in_app']);
  const channels = Array.isArray(parsedChannels)
    ? parsedChannels.filter(c => CHANNELS.includes(c))
    : ['in_app'];
  return {
    enabled: !!row.enabled,
    min_severity: MIN_SEVERITIES.includes(row.min_severity) ? row.min_severity : 'warning',
    channels: channels.length ? channels : ['in_app'],
    last_notified_at: row.last_notified_at || null,
  };
}

function getSubscription(db, userId) {
  if (!userId) return normalize(null);
  const row = db.prepare('SELECT * FROM insight_subscriptions WHERE user_id = ?').get(userId);
  return normalize(row);
}

function saveSubscription(db, userId, input = {}) {
  if (!userId) throw httpError(401, '未登录', 10010000101);
  const current = getSubscription(db, userId);
  const enabled = input.enabled === undefined ? current.enabled : !!input.enabled;
  const minSeverity = MIN_SEVERITIES.includes(input.min_severity) ? input.min_severity : current.min_severity;
  let channels = current.channels;
  if (Array.isArray(input.channels)) {
    const filtered = input.channels.filter(c => CHANNELS.includes(c));
    channels = filtered.length ? filtered : ['in_app'];
  }
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO insight_subscriptions (id, user_id, enabled, min_severity, channels, last_insight_ids, updated_at)
    VALUES (?, ?, ?, ?, ?, NULL, ?)
    ON CONFLICT(user_id) DO UPDATE SET
      enabled = excluded.enabled,
      min_severity = excluded.min_severity,
      channels = excluded.channels,
      last_insight_ids = CASE WHEN excluded.enabled = 1 AND insight_subscriptions.enabled = 0 THEN NULL ELSE insight_subscriptions.last_insight_ids END,
      updated_at = excluded.updated_at
  `).run(uuidv4(), userId, enabled ? 1 : 0, minSeverity, JSON.stringify(channels), now);
  return getSubscription(db, userId);
}

function filterInsights(insights, minSeverity) {
  if (!Array.isArray(insights)) return [];
  if (minSeverity === 'all') return insights;
  const threshold = SEVERITY_RANK[minSeverity] ?? SEVERITY_RANK.warning;
  return insights.filter(i => (SEVERITY_RANK[i.severity] ?? 0) >= threshold);
}

function buildDigest(insights, headline) {
  const lines = insights.slice(0, 5).map(i => `• [${SEVERITY_LABEL[i.severity] || i.severity}] ${i.title}`);
  if (insights.length > 5) lines.push(`…等 ${insights.length} 条洞察`);
  return {
    title: `经营洞察提醒：${headline || '经营健康度更新'}`,
    content: lines.join('\n'),
  };
}

function createNotification(db, userId, title, content, type) {
  db.prepare('INSERT INTO notifications (id, user_id, title, content, type) VALUES (?, ?, ?, ?, ?)')
    .run(uuidv4(), userId, title, content, type);
}

function markNotified(db, userId, insightIds) {
  db.prepare(`UPDATE insight_subscriptions
    SET last_notified_at = datetime('now'), last_insight_ids = ?, updated_at = datetime('now')
    WHERE user_id = ?`).run(JSON.stringify(insightIds), userId);
}

/**
 * 手动推送当前洞察摘要（不要求已开启订阅，便于用户预览推送效果）。
 */
function sendDigest(db, { userId, insights, headline, health, actorId, trigger = 'manual' }) {
  if (!userId) throw httpError(401, '未登录', 10010000101);
  const sub = getSubscription(db, userId);
  const matched = filterInsights(insights, sub.min_severity);
  if (matched.length === 0) {
    return { sent: 0, matched: 0, channels: sub.channels, message: '当前没有符合订阅级别的洞察' };
  }
  const { title, content } = buildDigest(matched, headline);
  if (sub.channels.includes('in_app')) {
    createNotification(db, userId, title, content, matched.some(i => i.severity === 'critical') ? 'warning' : 'info');
  }
  markNotified(db, userId, (insights || []).map(i => i.id));
  publish('insights.digest', {
    userId, trigger, count: matched.length, channels: sub.channels,
    insightIds: matched.map(i => i.id), headline, health,
  }, { actorId });
  return {
    sent: 1,
    matched: matched.length,
    channels: sub.channels,
    title,
    content,
    insights: matched.map(i => ({ id: i.id, title: i.title, severity: i.severity })),
  };
}

/**
 * 自动提醒：对比上次记录的洞察 ID，只推送新增且达到订阅级别的洞察。
 * 首次开启后的第一次调用只建立基线，不发送通知。
 */
function syncAlerts(db, { userId, insights, headline, health }) {
  if (!userId) return null;
  const row = db.prepare('SELECT * FROM insight_subscriptions WHERE user_id = ?').get(userId);
  if (!row || !row.enabled) return null;
  const sub = normalize(row);
  const currentIds = (insights || []).map(i => i.id);
  const previous = safeParse(row.last_insight_ids, null);
  if (!Array.isArray(previous)) {
    db.prepare('UPDATE insight_subscriptions SET last_insight_ids = ?, updated_at = datetime(\'now\') WHERE user_id = ?')
      .run(JSON.stringify(currentIds), userId);
    return null;
  }
  const prevSet = new Set(previous);
  const newInsights = (insights || []).filter(i => !prevSet.has(i.id));
  const matched = filterInsights(newInsights, sub.min_severity);
  if (matched.length === 0) {
    db.prepare('UPDATE insight_subscriptions SET last_insight_ids = ?, updated_at = datetime(\'now\') WHERE user_id = ?')
      .run(JSON.stringify(currentIds), userId);
    return null;
  }
  const { title, content } = buildDigest(matched, headline);
  if (sub.channels.includes('in_app')) {
    createNotification(db, userId, title, content, matched.some(i => i.severity === 'critical') ? 'warning' : 'info');
  }
  markNotified(db, userId, currentIds);
  publish('insights.alert', {
    userId, count: matched.length, channels: sub.channels,
    insightIds: matched.map(i => i.id), headline, health,
  }, { actorId: userId });
  return { sent: 1, matched: matched.length, title, insightIds: matched.map(i => i.id) };
}

module.exports = {
  SEVERITY_RANK,
  MIN_SEVERITIES,
  CHANNELS,
  getSubscription,
  saveSubscription,
  filterInsights,
  sendDigest,
  syncAlerts,
};
