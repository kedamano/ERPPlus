/**
 * 云业务分库分表策略（逻辑分片）
 *
 * SQLite 单机部署下不物理拆库，但所有云业务表统一按「租户 + 时间」生成 shard_key：
 *   - 租户维度：org_id（总部 / 华东分公司 / 未来更多法人主体）
 *   - 时间维度：YYYY-MM（按业务生效日期或创建日期）
 *
 * 迁移到 MySQL / PostgreSQL 时，可按 shard_key 直接做：
 *   - 分库：org_id 哈希取模（tenant shard）
 *   - 分表：shard_key 中的月份做 range/list partition 或按月归档表
 *
 * 当前落地：
 *   - 高频日志表（hr_employment_changes / org_change_logs）写入 shard_key
 *   - 复合索引覆盖 (org_id, shard_key, created_at) 与业务状态查询
 *   - 提供 resolveShard / buildShardKey / parseShardKey 供后续归档任务复用
 */

const SHARD_POLICY = {
  tenantKey: 'org_id',
  timeKey: 'month',
  highVolumeTables: [
    'hr_employment_changes',
    'hr_secondment_logs',
    'org_change_logs',
    'audit_logs',
    'gl_vouchers',
    'shared_task_logs',
  ],
  archiveAfterMonths: 24,
};

const pad = (n) => String(n).padStart(2, '0');

function normalizeDate(date) {
  if (date instanceof Date && !Number.isNaN(date.getTime())) return date;
  if (typeof date === 'string' && date.trim()) {
    const parsed = new Date(date);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  return new Date();
}

function buildShardKey(orgId, date) {
  const d = normalizeDate(date);
  const tenant = String(orgId || 'org-hq').trim() || 'org-hq';
  return `${tenant}:${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

function parseShardKey(shardKey) {
  const raw = String(shardKey || '');
  const idx = raw.lastIndexOf(':');
  if (idx <= 0) return null;
  const orgId = raw.slice(0, idx);
  const month = raw.slice(idx + 1);
  if (!/^\d{4}-\d{2}$/.test(month)) return null;
  return { orgId, month };
}

function resolveShard(orgId, date) {
  const shardKey = buildShardKey(orgId, date);
  const parsed = parseShardKey(shardKey);
  return {
    shardKey,
    orgId: parsed.orgId,
    month: parsed.month,
    tenantBucket: hashTenant(parsed.orgId),
  };
}

function hashTenant(orgId) {
  let hash = 0;
  for (const ch of String(orgId || '')) hash = ((hash << 5) - hash + ch.charCodeAt(0)) | 0;
  return Math.abs(hash) % 16;
}

function shardTableName(baseTable, shardKey) {
  const safe = String(shardKey || '').replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  return `${baseTable}__${safe || 'default'}`;
}

module.exports = {
  SHARD_POLICY,
  buildShardKey,
  parseShardKey,
  resolveShard,
  hashTenant,
  shardTableName,
};
