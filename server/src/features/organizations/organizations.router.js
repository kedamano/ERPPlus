const express = require('express');
const { getDb } = require('../../database/db');
const { authenticate, requirePermission } = require('../../middleware/auth');
const { auditLog } = require('../../middleware/audit');
const { COMMON } = require('../../../../services/shared/src/errors');
const { v4: uuidv4 } = require('uuid');

const router = express.Router();
router.use(authenticate);

function accessibleOrgs(db, req) {
  const isSuper = !!req.authz?.isSuperAdmin;
  const rows = isSuper
    ? db.prepare(`SELECT o.*, u.full_name as leader_name, p.name as parent_name,
        (SELECT COUNT(*) FROM organizations c WHERE c.parent_id = o.id AND c.status != 'deleted') as children_count
        FROM organizations o
        LEFT JOIN users u ON u.id = o.leader_id
        LEFT JOIN organizations p ON p.id = o.parent_id
        WHERE o.status != 'deleted'
        ORDER BY COALESCE(o.sort_order, 0), CASE o.id WHEN 'org-hq' THEN 0 ELSE 1 END, o.created_at`).all()
    : db.prepare(`SELECT o.*, u.full_name as leader_name, p.name as parent_name,
        (SELECT COUNT(*) FROM organizations c WHERE c.parent_id = o.id AND c.status != 'deleted') as children_count
        FROM organizations o
        JOIN user_organizations uo ON uo.org_id = o.id
        LEFT JOIN users u ON u.id = o.leader_id
        LEFT JOIN organizations p ON p.id = o.parent_id
        WHERE uo.user_id = ? AND o.status = 'active'
        ORDER BY uo.is_default DESC, COALESCE(o.sort_order, 0), o.created_at`).all(req.user.id);
  const defaultOrg = db.prepare('SELECT org_id FROM users WHERE id = ?').get(req.user.id)?.org_id || 'org-hq';
  return rows.map(o => ({ ...o, is_default: o.id === defaultOrg }));
}

function buildTree(rows) {
  const map = new Map(rows.map(o => [o.id, { ...o, children: [] }]));
  const roots = [];
  for (const node of map.values()) {
    if (node.parent_id && map.has(node.parent_id)) map.get(node.parent_id).children.push(node);
    else roots.push(node);
  }
  return roots;
}

function refreshOrgPaths(db, id) {
  const org = db.prepare('SELECT * FROM organizations WHERE id = ?').get(id);
  if (!org) return;
  const parent = org.parent_id ? db.prepare('SELECT level, path FROM organizations WHERE id = ?').get(org.parent_id) : null;
  const level = parent ? (parent.level || 1) + 1 : 1;
  const path = parent ? `${parent.path || '/' + org.parent_id}/${org.id}` : `/${org.id}`;
  db.prepare('UPDATE organizations SET level = ?, path = ? WHERE id = ?').run(level, path, id);
  const children = db.prepare('SELECT id FROM organizations WHERE parent_id = ?').all(id);
  for (const child of children) refreshOrgPaths(db, child.id);
}

/** 当前用户可访问的组织列表 */
router.get('/', (req, res) => {
  try {
    const db = getDb();
    res.json(accessibleOrgs(db, req));
  } catch (e) {
    res.status(500).json({ error: '获取组织列表失败: ' + e.message });
  }
});

/** 集团组织树 */
router.get('/tree', (req, res) => {
  try {
    const db = getDb();
    res.json(buildTree(accessibleOrgs(db, req)));
  } catch (e) {
    res.status(500).json({ error: '获取组织树失败: ' + e.message });
  }
});

/** 组织详情 */
router.get('/:id', (req, res) => {
  try {
    const db = getDb();
    const org = db.prepare(`SELECT o.*, u.full_name as leader_name, p.name as parent_name
      FROM organizations o LEFT JOIN users u ON u.id = o.leader_id LEFT JOIN organizations p ON p.id = o.parent_id
      WHERE o.id = ?`).get(req.params.id);
    if (!org || org.status === 'deleted') return res.status(404).json(COMMON.NOT_FOUND.toJSON());
    const isSuper = !!req.authz?.isSuperAdmin;
    if (!isSuper) {
      const access = db.prepare('SELECT 1 FROM user_organizations WHERE user_id = ? AND org_id = ?').get(req.user.id, org.id);
      if (!access || org.status !== 'active') return res.status(403).json(COMMON.FORBIDDEN.toJSON());
    }
    let children = db.prepare("SELECT * FROM organizations WHERE parent_id = ? AND status != 'deleted' ORDER BY COALESCE(sort_order, 0), created_at").all(org.id);
    if (!isSuper) {
      const accessibleIds = new Set(accessibleOrgs(db, req).map(o => o.id));
      children = children.filter(c => accessibleIds.has(c.id));
    }
    res.json({ ...org, children });
  } catch (e) {
    res.status(500).json({ error: '获取组织详情失败: ' + e.message });
  }
});

/** 新增组织（仅超级管理员） */
router.post('/', requirePermission('system'), auditLog('system', 'create_organization'), (req, res) => {
  try {
    if (!req.authz?.isSuperAdmin) return res.status(403).json(COMMON.FORBIDDEN.toJSON());
    const db = getDb();
    const d = req.body || {};
    const name = String(d.name || '').trim();
    const code = String(d.code || '').trim().toUpperCase();
    if (!name || !code) return res.status(400).json({ error: '组织名称与编码不能为空', code: COMMON.INVALID_PARAM.code });
    if (db.prepare('SELECT 1 FROM organizations WHERE code = ?').get(code)) {
      return res.status(400).json({ error: '组织编码已存在', code: COMMON.INVALID_PARAM.code });
    }
    if (d.parent_id && !db.prepare('SELECT 1 FROM organizations WHERE id = ?').get(d.parent_id)) {
      return res.status(400).json({ error: '上级组织不存在', code: COMMON.INVALID_PARAM.code });
    }
    const id = d.id && /^[a-z0-9-]+$/i.test(d.id) ? d.id : 'org-' + uuidv4().slice(0, 8);
    db.prepare(`INSERT INTO organizations (id, code, name, short_name, tax_no, address, phone, base_currency, status,
      parent_id, org_type, leader_id, effective_from, effective_to, sort_order, description)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?, ?, ?)`).run(
      id, code, name, d.short_name || name, d.tax_no || null, d.address || null, d.phone || null, d.base_currency || 'CNY',
      d.parent_id || null, d.org_type || 'company', d.leader_id || null, d.effective_from || null, d.effective_to || null,
      Number(d.sort_order) || 0, d.description || null
    );
    refreshOrgPaths(db, id);
    res.json({ id, code, name, message: '组织创建成功' });
  } catch (e) {
    res.status(400).json({ error: '创建组织失败: ' + e.message });
  }
});

/** 更新组织（仅超级管理员） */
router.put('/:id', requirePermission('system'), auditLog('system', 'update_organization', { getTargetId: (req) => req.params.id }), (req, res) => {
  try {
    if (!req.authz?.isSuperAdmin) return res.status(403).json(COMMON.FORBIDDEN.toJSON());
    const db = getDb();
    const existing = db.prepare('SELECT * FROM organizations WHERE id = ?').get(req.params.id);
    if (!existing) return res.status(404).json(COMMON.NOT_FOUND.toJSON());
    const d = req.body || {};
    const name = d.name !== undefined ? String(d.name).trim() : existing.name;
    if (!name) return res.status(400).json({ error: '组织名称不能为空', code: COMMON.INVALID_PARAM.code });
    if (d.parent_id && d.parent_id === existing.id) return res.status(400).json({ error: '上级组织不能是自身', code: COMMON.INVALID_PARAM.code });
    if (d.parent_id && !db.prepare('SELECT 1 FROM organizations WHERE id = ?').get(d.parent_id)) {
      return res.status(400).json({ error: '上级组织不存在', code: COMMON.INVALID_PARAM.code });
    }
    db.prepare(`UPDATE organizations SET name = ?, short_name = ?, tax_no = ?, address = ?, phone = ?, base_currency = ?, status = ?,
      parent_id = ?, org_type = ?, leader_id = ?, effective_from = ?, effective_to = ?, sort_order = ?, description = ?, updated_at = datetime('now')
      WHERE id = ?`).run(
      name,
      d.short_name !== undefined ? d.short_name : existing.short_name,
      d.tax_no !== undefined ? d.tax_no : existing.tax_no,
      d.address !== undefined ? d.address : existing.address,
      d.phone !== undefined ? d.phone : existing.phone,
      d.base_currency !== undefined ? d.base_currency : existing.base_currency,
      d.status !== undefined ? d.status : existing.status,
      d.parent_id !== undefined ? (d.parent_id || null) : existing.parent_id,
      d.org_type !== undefined ? d.org_type : existing.org_type,
      d.leader_id !== undefined ? (d.leader_id || null) : existing.leader_id,
      d.effective_from !== undefined ? d.effective_from : existing.effective_from,
      d.effective_to !== undefined ? d.effective_to : existing.effective_to,
      d.sort_order !== undefined ? Number(d.sort_order) || 0 : existing.sort_order,
      d.description !== undefined ? d.description : existing.description,
      req.params.id
    );
    refreshOrgPaths(db, req.params.id);
    res.json({ message: '组织更新成功' });
  } catch (e) {
    res.status(400).json({ error: '更新组织失败: ' + e.message });
  }
});

module.exports = router;
