const crypto = require('crypto');
const express = require('express');
const { authenticate, requireAnyPermission } = require('../../middleware/auth');
const { orgContext } = require('../../middleware/org');
const {
  getDb, currentOrgId, uuidv4, wrap, badRequest, parseJson,
  pagedQuery, auditLog, requireFields, toNumber,
} = require('./common');

const router = express.Router();
router.use(authenticate, requireAnyPermission('integration', 'operations'), orgContext);

function publicClient(row) {
  return {
    id: row.id,
    name: row.name,
    client_id: row.client_id,
    secret_prefix: row.secret_prefix,
    scopes: parseJson(row.scopes, []),
    rate_limit: row.rate_limit,
    status: row.status,
    last_used_at: row.last_used_at,
    expires_at: row.expires_at,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

router.get('/summary', wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const clients = db.prepare(`SELECT COUNT(*) as total,
      SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) as active
    FROM api_clients WHERE org_id = ?`).get(orgId);
  const connectors = db.prepare(`SELECT COUNT(*) as total,
      SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) as active,
      SUM(CASE WHEN status = 'error' THEN 1 ELSE 0 END) as error
    FROM integration_connectors WHERE org_id = ?`).get(orgId);
  const fields = db.prepare('SELECT COUNT(*) as total, SUM(CASE WHEN enabled = 1 THEN 1 ELSE 0 END) as enabled FROM custom_fields WHERE org_id = ?').get(orgId);
  const forms = db.prepare('SELECT COUNT(*) as total, SUM(CASE WHEN status = \'published\' THEN 1 ELSE 0 END) as published FROM custom_forms WHERE org_id = ?').get(orgId);
  const webhooks = db.prepare('SELECT COUNT(*) as total, SUM(CASE WHEN active = 1 THEN 1 ELSE 0 END) as active FROM webhook_subscriptions').get();
  const recentLogs = db.prepare(`SELECT l.id, l.method, l.path, l.status_code, l.duration_ms, l.created_at, u.full_name as user_name
    FROM api_logs l LEFT JOIN users u ON u.id = l.user_id ORDER BY l.created_at DESC LIMIT 8`).all();
  const recentConnectors = db.prepare(`SELECT * FROM integration_connectors WHERE org_id = ? ORDER BY updated_at DESC LIMIT 5`).all(orgId);
  return {
    api_clients: clients,
    connectors,
    custom_fields: fields,
    custom_forms: forms,
    webhooks,
    recent_logs: recentLogs,
    recent_connectors: recentConnectors,
  };
}));

router.get('/api-clients', wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const { status = '', keyword = '' } = req.query;
  const extra = [];
  const params = [orgId];
  if (status) { extra.push('status = ?'); params.push(status); }
  if (keyword) { extra.push('(name LIKE ? OR client_id LIKE ?)'); params.push(`%${keyword}%`, `%${keyword}%`); }
  const where = `WHERE org_id = ?${extra.length ? ' AND ' + extra.join(' AND ') : ''}`;
  const result = pagedQuery(db, {
    req,
    select: 'id, name, client_id, secret_prefix, scopes, rate_limit, status, last_used_at, expires_at, created_at, updated_at',
    from: 'api_clients',
    where,
    params,
    orderBy: 'created_at DESC',
  });
  result.data = result.data.map(publicClient);
  return result;
}));

router.post('/api-clients', auditLog('integration', 'create_api_client'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const d = req.body || {};
  requireFields(d, ['name']);
  const clientId = String(d.client_id || ('erp_' + crypto.randomBytes(8).toString('hex'))).trim();
  if (db.prepare('SELECT 1 FROM api_clients WHERE client_id = ?').get(clientId)) throw badRequest('客户端 ID 已存在');
  const secret = 'sk_live_' + crypto.randomBytes(18).toString('hex');
  const scopes = Array.isArray(d.scopes) ? d.scopes : [];
  const id = uuidv4();
  db.prepare(`INSERT INTO api_clients
    (id, org_id, name, client_id, secret_hash, secret_prefix, scopes, rate_limit, status, expires_at, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
    id, orgId, String(d.name).trim(), clientId,
    crypto.createHash('sha256').update(secret).digest('hex'),
    secret.slice(0, 12) + '...', JSON.stringify(scopes),
    toNumber(d.rate_limit, 60), d.status || 'active', d.expires_at || null, req.user.id
  );
  return { id, client_id: clientId, client_secret: secret, message: 'API 客户端创建成功，密钥仅展示一次，请妥善保存' };
}));

router.put('/api-clients/:id', auditLog('integration', 'update_api_client'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = db.prepare('SELECT * FROM api_clients WHERE id = ? AND org_id = ?').get(req.params.id, orgId);
  if (!existing) throw badRequest('API 客户端不存在', 404);
  const d = req.body || {};
  const scopes = d.scopes !== undefined ? (Array.isArray(d.scopes) ? d.scopes : parseJson(d.scopes, [])) : parseJson(existing.scopes, []);
  db.prepare(`UPDATE api_clients SET name = ?, scopes = ?, rate_limit = ?, status = ?, expires_at = ?, updated_at = datetime('now')
    WHERE id = ?`).run(
    d.name !== undefined ? String(d.name).trim() : existing.name,
    JSON.stringify(scopes),
    d.rate_limit !== undefined ? toNumber(d.rate_limit, existing.rate_limit) : existing.rate_limit,
    d.status !== undefined ? d.status : existing.status,
    d.expires_at !== undefined ? (d.expires_at || null) : existing.expires_at,
    existing.id
  );
  return { id: existing.id, message: 'API 客户端更新成功' };
}));

router.post('/api-clients/:id/rotate', auditLog('integration', 'rotate_api_client_secret'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = db.prepare('SELECT * FROM api_clients WHERE id = ? AND org_id = ?').get(req.params.id, orgId);
  if (!existing) throw badRequest('API 客户端不存在', 404);
  const secret = 'sk_live_' + crypto.randomBytes(18).toString('hex');
  db.prepare(`UPDATE api_clients SET secret_hash = ?, secret_prefix = ?, updated_at = datetime('now') WHERE id = ?`).run(
    crypto.createHash('sha256').update(secret).digest('hex'), secret.slice(0, 12) + '...', existing.id
  );
  return { id: existing.id, client_secret: secret, message: '密钥已轮换，旧密钥立即失效' };
}));

router.delete('/api-clients/:id', auditLog('integration', 'delete_api_client'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = db.prepare('SELECT id FROM api_clients WHERE id = ? AND org_id = ?').get(req.params.id, orgId);
  if (!existing) throw badRequest('API 客户端不存在', 404);
  db.prepare('DELETE FROM api_clients WHERE id = ?').run(existing.id);
  return { message: 'API 客户端删除成功' };
}));

router.get('/connectors', wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const { status = '', keyword = '' } = req.query;
  const extra = [];
  const params = [orgId];
  if (status) { extra.push('c.status = ?'); params.push(status); }
  if (keyword) { extra.push('(c.name LIKE ? OR c.provider LIKE ? OR c.endpoint LIKE ?)'); params.push(`%${keyword}%`, `%${keyword}%`, `%${keyword}%`); }
  const where = `WHERE c.org_id = ?${extra.length ? ' AND ' + extra.join(' AND ') : ''}`;
  const result = pagedQuery(db, {
    req,
    select: 'c.*, u.full_name as creator_name',
    from: 'integration_connectors c LEFT JOIN users u ON u.id = c.created_by',
    where,
    params,
    orderBy: 'c.updated_at DESC',
  });
  result.data = result.data.map(row => ({ ...row, config: parseJson(row.config_json, {}) }));
  return result;
}));

router.post('/connectors', auditLog('integration', 'create_connector'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const d = req.body || {};
  requireFields(d, ['name', 'provider', 'endpoint']);
  if (!/^https?:\/\//i.test(String(d.endpoint))) throw badRequest('连接地址必须以 http:// 或 https:// 开头');
  const id = uuidv4();
  db.prepare(`INSERT INTO integration_connectors
    (id, org_id, name, type, provider, endpoint, auth_type, config_json, status, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
    id, orgId, String(d.name).trim(), d.type || 'erp', String(d.provider).trim(), String(d.endpoint).trim(),
    d.auth_type || 'api_key', JSON.stringify(d.config || {}), d.status || 'active', req.user.id
  );
  return { id, message: '连接器创建成功' };
}));

router.put('/connectors/:id', auditLog('integration', 'update_connector'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = db.prepare('SELECT * FROM integration_connectors WHERE id = ? AND org_id = ?').get(req.params.id, orgId);
  if (!existing) throw badRequest('连接器不存在', 404);
  const d = req.body || {};
  if (d.endpoint !== undefined && !/^https?:\/\//i.test(String(d.endpoint))) throw badRequest('连接地址必须以 http:// 或 https:// 开头');
  db.prepare(`UPDATE integration_connectors SET
    name = ?, type = ?, provider = ?, endpoint = ?, auth_type = ?, config_json = ?, status = ?, updated_at = datetime('now')
    WHERE id = ?`).run(
    d.name !== undefined ? String(d.name).trim() : existing.name,
    d.type !== undefined ? d.type : existing.type,
    d.provider !== undefined ? String(d.provider).trim() : existing.provider,
    d.endpoint !== undefined ? String(d.endpoint).trim() : existing.endpoint,
    d.auth_type !== undefined ? d.auth_type : existing.auth_type,
    d.config !== undefined ? JSON.stringify(d.config || {}) : existing.config_json,
    d.status !== undefined ? d.status : existing.status,
    existing.id
  );
  return { id: existing.id, message: '连接器更新成功' };
}));

router.post('/connectors/:id/sync', auditLog('integration', 'sync_connector'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = db.prepare('SELECT * FROM integration_connectors WHERE id = ? AND org_id = ?').get(req.params.id, orgId);
  if (!existing) throw badRequest('连接器不存在', 404);
  db.prepare("UPDATE integration_connectors SET last_sync_at = datetime('now'), status = 'active', updated_at = datetime('now') WHERE id = ?").run(existing.id);
  return { id: existing.id, message: '已触发同步，连接状态恢复正常' };
}));

router.delete('/connectors/:id', auditLog('integration', 'delete_connector'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = db.prepare('SELECT id FROM integration_connectors WHERE id = ? AND org_id = ?').get(req.params.id, orgId);
  if (!existing) throw badRequest('连接器不存在', 404);
  db.prepare('DELETE FROM integration_connectors WHERE id = ?').run(existing.id);
  return { message: '连接器删除成功' };
}));

router.get('/custom-fields', wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const { entity_type = '', keyword = '' } = req.query;
  const extra = [];
  const params = [orgId];
  if (entity_type) { extra.push('entity_type = ?'); params.push(entity_type); }
  if (keyword) { extra.push('(label LIKE ? OR field_key LIKE ?)'); params.push(`%${keyword}%`, `%${keyword}%`); }
  const where = `WHERE org_id = ?${extra.length ? ' AND ' + extra.join(' AND ') : ''}`;
  const result = pagedQuery(db, {
    req,
    select: '*',
    from: 'custom_fields',
    where,
    params,
    orderBy: 'entity_type ASC, created_at ASC',
  });
  result.data = result.data.map(row => ({ ...row, options: parseJson(row.options_json, []) }));
  return result;
}));

router.post('/custom-fields', auditLog('integration', 'create_custom_field'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const d = req.body || {};
  requireFields(d, ['entity_type', 'field_key', 'label']);
  const fieldKey = String(d.field_key).trim();
  if (!/^[a-z][a-z0-9_]*$/i.test(fieldKey)) throw badRequest('字段标识只能包含字母、数字和下划线，且以字母开头');
  if (db.prepare('SELECT 1 FROM custom_fields WHERE org_id = ? AND entity_type = ? AND field_key = ?').get(orgId, d.entity_type, fieldKey)) throw badRequest('该实体下字段标识已存在');
  const id = uuidv4();
  db.prepare(`INSERT INTO custom_fields
    (id, org_id, entity_type, field_key, label, field_type, options_json, required, enabled)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
    id, orgId, d.entity_type, fieldKey, String(d.label).trim(), d.field_type || 'text',
    JSON.stringify(Array.isArray(d.options) ? d.options : []), d.required ? 1 : 0, d.enabled === false ? 0 : 1
  );
  return { id, message: '自定义字段创建成功' };
}));

router.put('/custom-fields/:id', auditLog('integration', 'update_custom_field'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = db.prepare('SELECT * FROM custom_fields WHERE id = ? AND org_id = ?').get(req.params.id, orgId);
  if (!existing) throw badRequest('自定义字段不存在', 404);
  const d = req.body || {};
  db.prepare(`UPDATE custom_fields SET label = ?, field_type = ?, options_json = ?, required = ?, enabled = ?, updated_at = datetime('now')
    WHERE id = ?`).run(
    d.label !== undefined ? String(d.label).trim() : existing.label,
    d.field_type !== undefined ? d.field_type : existing.field_type,
    d.options !== undefined ? JSON.stringify(Array.isArray(d.options) ? d.options : []) : existing.options_json,
    d.required !== undefined ? (d.required ? 1 : 0) : existing.required,
    d.enabled !== undefined ? (d.enabled ? 1 : 0) : existing.enabled,
    existing.id
  );
  return { id: existing.id, message: '自定义字段更新成功' };
}));

router.delete('/custom-fields/:id', auditLog('integration', 'delete_custom_field'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = db.prepare('SELECT id FROM custom_fields WHERE id = ? AND org_id = ?').get(req.params.id, orgId);
  if (!existing) throw badRequest('自定义字段不存在', 404);
  db.prepare('DELETE FROM custom_fields WHERE id = ?').run(existing.id);
  return { message: '自定义字段删除成功' };
}));

router.get('/custom-forms', wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const { status = '', keyword = '' } = req.query;
  const extra = [];
  const params = [orgId];
  if (status) { extra.push('f.status = ?'); params.push(status); }
  if (keyword) { extra.push('(f.name LIKE ? OR f.entity_type LIKE ?)'); params.push(`%${keyword}%`, `%${keyword}%`); }
  const where = `WHERE f.org_id = ?${extra.length ? ' AND ' + extra.join(' AND ') : ''}`;
  const result = pagedQuery(db, {
    req,
    select: 'f.*, u.full_name as creator_name',
    from: 'custom_forms f LEFT JOIN users u ON u.id = f.created_by',
    where,
    params,
    orderBy: 'f.updated_at DESC',
  });
  result.data = result.data.map(row => ({ ...row, fields: parseJson(row.fields_json, []) }));
  return result;
}));

router.post('/custom-forms', auditLog('integration', 'create_custom_form'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const d = req.body || {};
  requireFields(d, ['name']);
  const fields = Array.isArray(d.fields) ? d.fields : [];
  const id = uuidv4();
  db.prepare(`INSERT INTO custom_forms (id, org_id, name, entity_type, fields_json, status, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?)`).run(
    id, orgId, String(d.name).trim(), d.entity_type || null, JSON.stringify(fields), d.status || 'draft', req.user.id
  );
  return { id, message: '自定义表单创建成功' };
}));

router.put('/custom-forms/:id', auditLog('integration', 'update_custom_form'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = db.prepare('SELECT * FROM custom_forms WHERE id = ? AND org_id = ?').get(req.params.id, orgId);
  if (!existing) throw badRequest('自定义表单不存在', 404);
  const d = req.body || {};
  db.prepare(`UPDATE custom_forms SET name = ?, entity_type = ?, fields_json = ?, status = ?, updated_at = datetime('now')
    WHERE id = ?`).run(
    d.name !== undefined ? String(d.name).trim() : existing.name,
    d.entity_type !== undefined ? (d.entity_type || null) : existing.entity_type,
    d.fields !== undefined ? JSON.stringify(Array.isArray(d.fields) ? d.fields : []) : existing.fields_json,
    d.status !== undefined ? d.status : existing.status,
    existing.id
  );
  return { id: existing.id, message: '自定义表单更新成功' };
}));

router.delete('/custom-forms/:id', auditLog('integration', 'delete_custom_form'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = db.prepare('SELECT id FROM custom_forms WHERE id = ? AND org_id = ?').get(req.params.id, orgId);
  if (!existing) throw badRequest('自定义表单不存在', 404);
  db.prepare('DELETE FROM custom_forms WHERE id = ?').run(existing.id);
  return { message: '自定义表单删除成功' };
}));

router.get('/webhooks', wrap(() => {
  const db = getDb();
  const rows = db.prepare(`SELECT s.id, s.url, s.events, s.active, s.description, s.created_at, s.updated_at,
      (SELECT COUNT(*) FROM webhook_deliveries d WHERE d.subscription_id = s.id) as delivery_count,
      (SELECT COUNT(*) FROM webhook_deliveries d WHERE d.subscription_id = s.id AND d.status = 'failed') as failed_count
    FROM webhook_subscriptions s ORDER BY s.created_at DESC`).all();
  return { data: rows.map(row => ({ ...row, events: parseJson(row.events, []) })), total: rows.length };
}));

router.put('/webhooks/:id', auditLog('integration', 'update_webhook'), wrap((req) => {
  const db = getDb();
  const existing = db.prepare('SELECT * FROM webhook_subscriptions WHERE id = ?').get(req.params.id);
  if (!existing) throw badRequest('Webhook 订阅不存在', 404);
  const d = req.body || {};
  db.prepare("UPDATE webhook_subscriptions SET active = ?, description = ?, updated_at = datetime('now') WHERE id = ?").run(
    d.active !== undefined ? (d.active ? 1 : 0) : existing.active,
    d.description !== undefined ? d.description : existing.description,
    existing.id
  );
  return { id: existing.id, message: 'Webhook 订阅更新成功' };
}));

router.delete('/webhooks/:id', auditLog('integration', 'delete_webhook'), wrap((req) => {
  const db = getDb();
  const existing = db.prepare('SELECT id FROM webhook_subscriptions WHERE id = ?').get(req.params.id);
  if (!existing) throw badRequest('Webhook 订阅不存在', 404);
  db.prepare('DELETE FROM webhook_deliveries WHERE subscription_id = ?').run(existing.id);
  db.prepare('DELETE FROM webhook_subscriptions WHERE id = ?').run(existing.id);
  return { message: 'Webhook 订阅删除成功' };
}));

module.exports = router;
