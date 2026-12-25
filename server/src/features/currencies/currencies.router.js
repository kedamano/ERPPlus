const express = require('express');
const { getDb } = require('../../database/db');
const { authenticate, requirePermission } = require('../../middleware/auth');
const { auditLog } = require('../../middleware/audit');
const { COMMON } = require('../../../../services/shared/src/errors');
const { listCurrencies, getCurrency, round2 } = require('../../utils/currency');

const router = express.Router();
router.use(authenticate);

/** 币种与汇率列表 */
router.get('/', (req, res) => {
  try {
    res.json(listCurrencies(getDb()));
  } catch (e) {
    res.status(500).json({ error: '获取币种列表失败: ' + e.message });
  }
});

/** 换算：?from=USD&to=CNY&amount=100 */
router.get('/convert', (req, res) => {
  try {
    const db = getDb();
    const from = getCurrency(req.query.from || 'CNY', db);
    const to = getCurrency(req.query.to || 'CNY', db);
    const amount = Number(req.query.amount);
    if (!from || !to) return res.status(400).json({ error: '币种不存在', code: COMMON.INVALID_PARAM.code });
    if (!Number.isFinite(amount)) return res.status(400).json({ error: '金额必须是数字', code: COMMON.INVALID_PARAM.code });
    const rate = Number(from.rate_to_base) / Number(to.rate_to_base);
    res.json({
      from: from.code, to: to.code, amount,
      rate: Math.round(rate * 1000000) / 1000000,
      result: round2(amount * rate),
    });
  } catch (e) {
    res.status(500).json({ error: '币种换算失败: ' + e.message });
  }
});

/** 新增币种（仅超级管理员） */
router.post('/', requirePermission('finance'), auditLog('finance', 'create_currency'), (req, res) => {
  try {
    if (!req.authz?.isSuperAdmin) return res.status(403).json(COMMON.FORBIDDEN.toJSON());
    const db = getDb();
    const d = req.body || {};
    const code = String(d.code || '').trim().toUpperCase();
    const name = String(d.name || '').trim();
    const rate = Number(d.rate_to_base);
    if (!/^[A-Z]{3}$/.test(code)) return res.status(400).json({ error: '币种代码需为 3 位大写字母', code: COMMON.INVALID_PARAM.code });
    if (!name) return res.status(400).json({ error: '币种名称不能为空', code: COMMON.INVALID_PARAM.code });
    if (!Number.isFinite(rate) || rate <= 0) return res.status(400).json({ error: '汇率必须大于 0', code: COMMON.INVALID_PARAM.code });
    if (getCurrency(code, db)) return res.status(400).json({ error: '币种已存在', code: COMMON.INVALID_PARAM.code });
    db.prepare('INSERT INTO currencies (code, name, symbol, rate_to_base, is_base) VALUES (?, ?, ?, ?, 0)')
      .run(code, name, d.symbol || code, rate);
    res.json({ code, name, rate_to_base: rate, message: '币种创建成功' });
  } catch (e) {
    res.status(400).json({ error: '创建币种失败: ' + e.message });
  }
});

/** 更新币种汇率/名称（仅超级管理员） */
router.put('/:code', requirePermission('finance'), auditLog('finance', 'update_currency', { getTargetId: (req) => req.params.code }), (req, res) => {
  try {
    if (!req.authz?.isSuperAdmin) return res.status(403).json(COMMON.FORBIDDEN.toJSON());
    const db = getDb();
    const existing = getCurrency(req.params.code, db);
    if (!existing) return res.status(404).json(COMMON.NOT_FOUND.toJSON());
    const d = req.body || {};
    const rate = d.rate_to_base !== undefined ? Number(d.rate_to_base) : Number(existing.rate_to_base);
    if (!Number.isFinite(rate) || rate <= 0) return res.status(400).json({ error: '汇率必须大于 0', code: COMMON.INVALID_PARAM.code });
    if (existing.is_base && rate !== 1) return res.status(400).json({ error: '本位币汇率固定为 1', code: COMMON.INVALID_PARAM.code });
    db.prepare(`UPDATE currencies SET name = ?, symbol = ?, rate_to_base = ?, updated_at = datetime('now') WHERE code = ?`)
      .run(d.name !== undefined ? d.name : existing.name, d.symbol !== undefined ? d.symbol : existing.symbol, rate, existing.code);
    res.json({ code: existing.code, rate_to_base: rate, message: '汇率更新成功' });
  } catch (e) {
    res.status(400).json({ error: '更新币种失败: ' + e.message });
  }
});

module.exports = router;
