const express = require('express');
const { getDb } = require('../../database/db');
const { authenticate, requirePermission } = require('../../middleware/auth');
const { auditLog } = require('../../middleware/audit');
const { COMMON } = require('../../../../services/shared/src/errors');
const { v4: uuidv4 } = require('uuid');

const router = express.Router();
router.use(authenticate);

/** 当前用户可访问的组织列表 */
router.get('/', (req, res) => {
  try {
    const db = getDb();
    const isSuper = !!req.authz?.isSuperAdmin;
    const rows = isSuper
      ? db.prepare("SELECT * FROM organizations WHERE status != 'deleted' ORDER BY CASE id WHEN 'org-hq' THEN 0 ELSE 1 END, created_at").all()
      : db.prepare(`
          SELECT o.* FROM organizations o
          JOIN user_organizations uo ON uo.org_id = o.id
          WHERE uo.user_id = ? AND o.status = 'active'
          ORDER BY uo.is_default DESC, o.created_at
        `).all(req.user.id);
    const defaultOrg = db.prepare('SELECT org_id FROM users WHERE id = ?').get(req.user.id)?.org_id || 'org-hq';
    res.json(rows.map(o => ({ ...o, is_default: o.id === defaultOrg })));
  } catch (e) {
    res.status(500).json({ error: '获取组织列表失败: ' + e.message });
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
    const id = d.id && /^[a-z0-9-]+$/i.test(d.id) ? d.id : 'org-' + uuidv4().slice(0, 8);
    db.prepare(`INSERT INTO organizations (id, code, name, short_name, tax_no, address, phone, base_currency, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active')`).run(
      id, code, name, d.short_name || name, d.tax_no || null, d.address || null, d.phone || null, d.base_currency || 'CNY'
    );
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
    db.prepare(`UPDATE organizations SET name = ?, short_name = ?, tax_no = ?, address = ?, phone = ?, base_currency = ?, status = ?, updated_at = datetime('now') WHERE id = ?`)
      .run(
        name,
        d.short_name !== undefined ? d.short_name : existing.short_name,
        d.tax_no !== undefined ? d.tax_no : existing.tax_no,
        d.address !== undefined ? d.address : existing.address,
        d.phone !== undefined ? d.phone : existing.phone,
        d.base_currency !== undefined ? d.base_currency : existing.base_currency,
        d.status !== undefined ? d.status : existing.status,
        req.params.id
      );
    res.json({ message: '组织更新成功' });
  } catch (e) {
    res.status(400).json({ error: '更新组织失败: ' + e.message });
  }
});

module.exports = router;
