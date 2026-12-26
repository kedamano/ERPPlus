const {
  financeRouter, wrap, badRequest, parseJson, round2, uuidv4, auditLog, getDb,
  currentOrgId, pagedQuery, today, currentPeriod,
} = require('./common');

const router = financeRouter('gl');

router.get('/periods', wrap((req) => {
  const db = getDb();
  return db.prepare('SELECT * FROM gl_periods WHERE org_id = ? ORDER BY period DESC').all(currentOrgId(req));
}));

router.post('/periods/:period/close', auditLog('finance', 'close_gl_period', { getTargetId: (req) => req.params.period }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const period = String(req.params.period || '').trim();
  if (!/^\d{4}-\d{2}$/.test(period)) throw badRequest('会计期间格式应为 YYYY-MM');
  const existing = db.prepare('SELECT * FROM gl_periods WHERE org_id = ? AND period = ?').get(orgId, period);
  if (existing?.status === 'closed') throw badRequest('该会计期间已结账');
  if (existing) {
    db.prepare("UPDATE gl_periods SET status = 'closed', closed_at = datetime('now'), closed_by = ? WHERE id = ?").run(req.user.id, existing.id);
  } else {
    db.prepare("INSERT INTO gl_periods (id, org_id, period, status, closed_at, closed_by) VALUES (?, ?, ?, 'closed', datetime('now'), ?)").run(uuidv4(), orgId, period, req.user.id);
  }
  return { message: '期间结账成功', period, status: 'closed' };
}));

router.post('/periods/:period/reopen', auditLog('finance', 'reopen_gl_period', { getTargetId: (req) => req.params.period }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const period = String(req.params.period || '').trim();
  const existing = db.prepare('SELECT * FROM gl_periods WHERE org_id = ? AND period = ?').get(orgId, period);
  if (!existing) throw badRequest('会计期间不存在', 404);
  if (existing.status !== 'closed') throw badRequest('该会计期间未结账');
  db.prepare("UPDATE gl_periods SET status = 'open', closed_at = NULL, closed_by = NULL WHERE id = ?").run(existing.id);
  return { message: '期间已反结账', period, status: 'open' };
}));

router.get('/templates', wrap((req) => {
  const db = getDb();
  const rows = db.prepare('SELECT * FROM gl_voucher_templates WHERE org_id = ? ORDER BY created_at DESC').all(currentOrgId(req));
  return rows.map(r => ({ ...r, entries: parseJson(r.entries, []) }));
}));

router.post('/templates', auditLog('finance', 'create_voucher_template'), wrap((req) => {
  const db = getDb();
  const d = req.body || {};
  if (!d.name) throw badRequest('模板名称不能为空');
  const entries = Array.isArray(d.entries) ? d.entries : [];
  const id = uuidv4();
  db.prepare('INSERT INTO gl_voucher_templates (id, org_id, name, type, description, entries, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(id, currentOrgId(req), d.name, d.type || 'general', d.description || null, JSON.stringify(entries), req.user.id);
  return { id, message: '凭证模板创建成功' };
}));

router.put('/templates/:id', auditLog('finance', 'update_voucher_template', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const existing = db.prepare('SELECT * FROM gl_voucher_templates WHERE id = ? AND org_id = ?').get(req.params.id, currentOrgId(req));
  if (!existing) throw badRequest('凭证模板不存在', 404);
  const d = req.body || {};
  db.prepare("UPDATE gl_voucher_templates SET name = ?, type = ?, description = ?, entries = ?, updated_at = datetime('now') WHERE id = ?")
    .run(d.name ?? existing.name, d.type ?? existing.type, d.description ?? existing.description, JSON.stringify(d.entries ?? parseJson(existing.entries, [])), existing.id);
  return { message: '凭证模板更新成功' };
}));

router.delete('/templates/:id', auditLog('finance', 'delete_voucher_template', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const existing = db.prepare('SELECT id FROM gl_voucher_templates WHERE id = ? AND org_id = ?').get(req.params.id, currentOrgId(req));
  if (!existing) throw badRequest('凭证模板不存在', 404);
  db.prepare('DELETE FROM gl_voucher_templates WHERE id = ?').run(existing.id);
  return { message: '凭证模板已删除' };
}));

router.get('/vouchers', wrap((req) => {
  const db = getDb();
  const { status = '', period = '', keyword = '' } = req.query;
  const extra = [];
  const params = [];
  if (status) { extra.push('v.status = ?'); params.push(status); }
  if (period) { extra.push('substr(v.date, 1, 7) = ?'); params.push(period); }
  if (keyword) { extra.push('(v.voucher_no LIKE ? OR v.description LIKE ?)'); params.push(`%${keyword}%`, `%${keyword}%`); }
  const result = pagedQuery(db, {
    req,
    select: 'v.*, u.full_name as creator_name',
    from: 'vouchers v LEFT JOIN users u ON v.created_by = u.id',
    where: `WHERE v.org_id = ?${extra.length ? ' AND ' + extra.join(' AND ') : ''}`,
    params: [currentOrgId(req), ...params],
    orderBy: 'v.date DESC, v.voucher_no DESC',
  });
  const ids = result.data.map(v => v.id);
  if (ids.length) {
    const placeholders = ids.map(() => '?').join(',');
    const items = db.prepare(`SELECT vi.voucher_id, vi.id, vi.account_id, vi.description, vi.debit, vi.credit, a.code as account_code, a.name as account_name
      FROM voucher_items vi LEFT JOIN accounts a ON a.id = vi.account_id WHERE vi.voucher_id IN (${placeholders})`).all(...ids);
    const map = new Map();
    for (const it of items) {
      if (!map.has(it.voucher_id)) map.set(it.voucher_id, []);
      map.get(it.voucher_id).push(it);
    }
    result.data = result.data.map(v => ({ ...v, items: map.get(v.id) || [] }));
  }
  return result;
}));

router.post('/vouchers/:id/post', auditLog('finance', 'post_voucher', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const v = db.prepare('SELECT * FROM vouchers WHERE id = ? AND org_id = ?').get(req.params.id, currentOrgId(req));
  if (!v) throw badRequest('凭证不存在', 404);
  if (v.status === 'posted') throw badRequest('凭证已过账');
  db.prepare("UPDATE vouchers SET status = 'posted' WHERE id = ?").run(v.id);
  return { message: '凭证已过账', id: v.id, status: 'posted' };
}));

router.get('/trial-balance', wrap((req) => {
  const db = getDb();
  const period = req.query.period || currentPeriod();
  const rows = db.prepare(`
    SELECT a.id as account_id, a.code, a.name, a.type,
           COALESCE(SUM(vi.debit), 0) as debit,
           COALESCE(SUM(vi.credit), 0) as credit
    FROM accounts a
    LEFT JOIN voucher_items vi ON vi.account_id = a.id
    LEFT JOIN vouchers v ON v.id = vi.voucher_id AND v.org_id = ? AND substr(v.date, 1, 7) = ?
    WHERE v.id IS NOT NULL
    GROUP BY a.id
    ORDER BY a.code
  `).all(currentOrgId(req), period);
  const normalized = rows.map(r => ({
    ...r,
    debit: round2(r.debit),
    credit: round2(r.credit),
    balance: round2(r.debit - r.credit),
  }));
  const totalDebit = round2(normalized.reduce((s, r) => s + r.debit, 0));
  const totalCredit = round2(normalized.reduce((s, r) => s + r.credit, 0));
  return { period, rows: normalized, total_debit: totalDebit, total_credit: totalCredit, balanced: totalDebit === totalCredit };
}));

router.get('/ledger', wrap((req) => {
  const db = getDb();
  const { account_id = '', period = '' } = req.query;
  const extra = [];
  const params = [];
  if (account_id) { extra.push('vi.account_id = ?'); params.push(account_id); }
  if (period) { extra.push('substr(v.date, 1, 7) = ?'); params.push(period); }
  const rows = db.prepare(`
    SELECT vi.id, vi.voucher_id, v.voucher_no, v.date, v.description as voucher_description,
           vi.description, vi.debit, vi.credit, a.code as account_code, a.name as account_name
    FROM voucher_items vi
    JOIN vouchers v ON v.id = vi.voucher_id
    JOIN accounts a ON a.id = vi.account_id
    WHERE v.org_id = ?${extra.length ? ' AND ' + extra.join(' AND ') : ''}
    ORDER BY v.date ASC, v.voucher_no ASC
  `).all(currentOrgId(req), ...params);
  let running = 0;
  const data = rows.map(r => {
    running = round2(running + r.debit - r.credit);
    return { ...r, balance: running };
  });
  return { data, total: data.length };
}));

router.get('/summary', wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const periods = db.prepare('SELECT status, COUNT(*) as cnt FROM gl_periods WHERE org_id = ? GROUP BY status').all(orgId);
  const periodMap = Object.fromEntries(periods.map(p => [p.status, p.cnt]));
  const voucherStats = db.prepare("SELECT COUNT(*) as total, SUM(CASE WHEN status = 'draft' THEN 1 ELSE 0 END) as draft, SUM(CASE WHEN status = 'posted' THEN 1 ELSE 0 END) as posted, COALESCE(SUM(total_debit), 0) as total_debit FROM vouchers WHERE org_id = ?").get(orgId);
  const templates = db.prepare('SELECT COUNT(*) as cnt FROM gl_voucher_templates WHERE org_id = ?').get(orgId).cnt;
  const current = db.prepare('SELECT * FROM gl_periods WHERE org_id = ? AND period = ?').get(orgId, currentPeriod());
  return {
    periods_open: periodMap.open || 0,
    periods_closed: periodMap.closed || 0,
    current_period: currentPeriod(),
    current_period_status: current?.status || 'open',
    vouchers_total: voucherStats.total || 0,
    vouchers_draft: voucherStats.draft || 0,
    vouchers_posted: voucherStats.posted || 0,
    total_debit: round2(voucherStats.total_debit || 0),
    templates_count: templates,
    today: today(),
  };
}));

module.exports = router;
