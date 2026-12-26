const {
  financeRouter, wrap, badRequest, round2, uuidv4, auditLog, getDb,
  currentOrgId, pagedQuery, today, currentPeriod, genNo,
} = require('./common');

const router = financeRouter('assets');

function getAsset(db, id, orgId) {
  const asset = db.prepare(`SELECT a.*, c.name as category_name, d.name as department_name
    FROM fixed_assets a
    LEFT JOIN fixed_asset_categories c ON c.id = a.category_id
    LEFT JOIN departments d ON d.id = a.department_id
    WHERE a.id = ? AND a.org_id = ?`).get(id, orgId);
  if (!asset) throw badRequest('固定资产不存在', 404);
  return asset;
}

router.get('/categories', wrap((req) => {
  const db = getDb();
  return db.prepare('SELECT * FROM fixed_asset_categories WHERE org_id = ? ORDER BY code').all(currentOrgId(req));
}));

router.post('/categories', auditLog('finance', 'create_asset_category'), wrap((req) => {
  const db = getDb();
  const d = req.body || {};
  if (!d.code || !d.name) throw badRequest('分类编码与名称不能为空');
  const orgId = currentOrgId(req);
  if (db.prepare('SELECT 1 FROM fixed_asset_categories WHERE org_id = ? AND code = ?').get(orgId, d.code)) throw badRequest('分类编码已存在');
  const id = uuidv4();
  db.prepare(`INSERT INTO fixed_asset_categories (id, org_id, code, name, useful_life_months, residual_rate, depreciation_method, account_code)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(id, orgId, d.code, d.name, Number(d.useful_life_months) || 60, Number(d.residual_rate ?? 0.05), d.depreciation_method || 'straight_line', d.account_code || '1601');
  return { id, message: '资产分类创建成功' };
}));

router.put('/categories/:id', auditLog('finance', 'update_asset_category', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const existing = db.prepare('SELECT * FROM fixed_asset_categories WHERE id = ? AND org_id = ?').get(req.params.id, currentOrgId(req));
  if (!existing) throw badRequest('资产分类不存在', 404);
  const d = req.body || {};
  db.prepare(`UPDATE fixed_asset_categories SET name = ?, useful_life_months = ?, residual_rate = ?, depreciation_method = ?, account_code = ? WHERE id = ?`)
    .run(d.name ?? existing.name, Number(d.useful_life_months ?? existing.useful_life_months), Number(d.residual_rate ?? existing.residual_rate), d.depreciation_method ?? existing.depreciation_method, d.account_code ?? existing.account_code, existing.id);
  return { message: '资产分类更新成功' };
}));

router.delete('/categories/:id', auditLog('finance', 'delete_asset_category', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const existing = db.prepare('SELECT id FROM fixed_asset_categories WHERE id = ? AND org_id = ?').get(req.params.id, currentOrgId(req));
  if (!existing) throw badRequest('资产分类不存在', 404);
  if (db.prepare('SELECT 1 FROM fixed_assets WHERE category_id = ?').get(existing.id)) throw badRequest('该分类下存在资产，无法删除');
  db.prepare('DELETE FROM fixed_asset_categories WHERE id = ?').run(existing.id);
  return { message: '资产分类已删除' };
}));

router.get('/assets', wrap((req) => {
  const db = getDb();
  const { status = '', category_id = '', keyword = '' } = req.query;
  const extra = [];
  const params = [];
  if (status) { extra.push('a.status = ?'); params.push(status); }
  if (category_id) { extra.push('a.category_id = ?'); params.push(category_id); }
  if (keyword) { extra.push('(a.asset_no LIKE ? OR a.name LIKE ? OR a.custodian LIKE ?)'); params.push(`%${keyword}%`, `%${keyword}%`, `%${keyword}%`); }
  return pagedQuery(db, {
    req,
    select: 'a.*, c.name as category_name, d.name as department_name',
    from: 'fixed_assets a LEFT JOIN fixed_asset_categories c ON c.id = a.category_id LEFT JOIN departments d ON d.id = a.department_id',
    where: `WHERE a.org_id = ?${extra.length ? ' AND ' + extra.join(' AND ') : ''}`,
    params: [currentOrgId(req), ...params],
    orderBy: 'a.asset_no ASC',
  });
}));

router.post('/assets', auditLog('finance', 'create_asset'), wrap((req) => {
  const db = getDb();
  const d = req.body || {};
  if (!d.name) throw badRequest('资产名称不能为空');
  const orgId = currentOrgId(req);
  const original = Number(d.original_value);
  if (!Number.isFinite(original) || original <= 0) throw badRequest('资产原值必须大于 0');
  const category = d.category_id ? db.prepare('SELECT * FROM fixed_asset_categories WHERE id = ? AND org_id = ?').get(d.category_id, orgId) : null;
  const assetNo = d.asset_no || genNo('FA');
  if (db.prepare('SELECT 1 FROM fixed_assets WHERE org_id = ? AND asset_no = ?').get(orgId, assetNo)) throw badRequest('资产编号已存在');
  const residualRate = Number(d.residual_rate ?? category?.residual_rate ?? 0.05);
  const life = Number(d.useful_life_months ?? category?.useful_life_months ?? 60);
  const method = d.depreciation_method || category?.depreciation_method || 'straight_line';
  const accumulated = Number(d.accumulated_depreciation) || 0;
  const net = round2(original - accumulated);
  const id = uuidv4();
  db.prepare(`INSERT INTO fixed_assets
    (id, org_id, asset_no, name, category_id, department_id, custodian, location, purchase_date, original_value, residual_rate, useful_life_months, depreciation_method, accumulated_depreciation, net_value, status, currency, notes, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(id, orgId, assetNo, d.name, d.category_id || null, d.department_id || null, d.custodian || null, d.location || null, d.purchase_date || today(), original, residualRate, life, method, accumulated, net, d.status || 'in_use', d.currency || 'CNY', d.notes || null, req.user.id);
  return { id, asset_no: assetNo, net_value: net, message: '固定资产卡片创建成功' };
}));

router.get('/assets/:id', wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const asset = getAsset(db, req.params.id, orgId);
  const depreciations = db.prepare('SELECT * FROM fixed_asset_depreciations WHERE asset_id = ? ORDER BY period DESC').all(asset.id);
  const changes = db.prepare(`SELECT ch.*, fd.name as from_department_name, td.name as to_department_name
    FROM fixed_asset_changes ch
    LEFT JOIN departments fd ON fd.id = ch.from_department_id
    LEFT JOIN departments td ON td.id = ch.to_department_id
    WHERE ch.asset_id = ? ORDER BY ch.created_at DESC`).all(asset.id);
  return { ...asset, depreciations, changes };
}));

router.put('/assets/:id', auditLog('finance', 'update_asset', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = getAsset(db, req.params.id, orgId);
  const d = req.body || {};
  const original = d.original_value !== undefined ? Number(d.original_value) : existing.original_value;
  if (!Number.isFinite(original) || original <= 0) throw badRequest('资产原值必须大于 0');
  const accumulated = d.accumulated_depreciation !== undefined ? Number(d.accumulated_depreciation) : existing.accumulated_depreciation;
  const net = round2(original - accumulated);
  db.prepare(`UPDATE fixed_assets SET name = ?, category_id = ?, department_id = ?, custodian = ?, location = ?, purchase_date = ?,
    original_value = ?, residual_rate = ?, useful_life_months = ?, depreciation_method = ?, accumulated_depreciation = ?, net_value = ?, status = ?, notes = ?, updated_at = datetime('now')
    WHERE id = ?`)
    .run(d.name ?? existing.name, d.category_id ?? existing.category_id, d.department_id ?? existing.department_id, d.custodian ?? existing.custodian, d.location ?? existing.location, d.purchase_date ?? existing.purchase_date, original, Number(d.residual_rate ?? existing.residual_rate), Number(d.useful_life_months ?? existing.useful_life_months), d.depreciation_method ?? existing.depreciation_method, accumulated, net, d.status ?? existing.status, d.notes ?? existing.notes, existing.id);
  return { message: '固定资产更新成功', net_value: net };
}));

router.post('/assets/:id/transfer', auditLog('finance', 'transfer_asset', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const asset = getAsset(db, req.params.id, orgId);
  if (asset.status === 'disposed') throw badRequest('已处置资产不能调拨');
  const d = req.body || {};
  const toDept = d.to_department_id || asset.department_id;
  db.prepare("UPDATE fixed_assets SET department_id = ?, location = ?, custodian = ?, updated_at = datetime('now') WHERE id = ?")
    .run(toDept, d.location ?? asset.location, d.custodian ?? asset.custodian, asset.id);
  db.prepare(`INSERT INTO fixed_asset_changes (id, org_id, asset_id, type, change_date, from_department_id, to_department_id, amount, reason, result, created_by)
    VALUES (?, ?, ?, 'transfer', ?, ?, ?, 0, ?, '已调拨', ?)`)
    .run(uuidv4(), orgId, asset.id, d.change_date || today(), asset.department_id, toDept, d.reason || '资产调拨', req.user.id);
  return { message: '资产调拨成功' };
}));

router.post('/assets/:id/dispose', auditLog('finance', 'dispose_asset', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const asset = getAsset(db, req.params.id, orgId);
  if (asset.status === 'disposed') throw badRequest('资产已处置');
  const d = req.body || {};
  const amount = Number(d.amount ?? asset.net_value) || 0;
  db.prepare("UPDATE fixed_assets SET status = 'disposed', updated_at = datetime('now') WHERE id = ?").run(asset.id);
  db.prepare(`INSERT INTO fixed_asset_changes (id, org_id, asset_id, type, change_date, from_department_id, to_department_id, amount, reason, result, created_by)
    VALUES (?, ?, ?, 'dispose', ?, ?, NULL, ?, ?, '已处置', ?)`)
    .run(uuidv4(), orgId, asset.id, d.change_date || today(), asset.department_id, amount, d.reason || '资产处置', req.user.id);
  return { message: '资产处置成功', amount };
}));

router.post('/depreciate', auditLog('finance', 'run_depreciation'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const period = req.body?.period || currentPeriod();
  if (!/^\d{4}-\d{2}$/.test(period)) throw badRequest('会计期间格式应为 YYYY-MM');
  const assets = db.prepare("SELECT * FROM fixed_assets WHERE org_id = ? AND status = 'in_use'").all(orgId);
  const items = [];
  let total = 0;
  const tx = db.transaction(() => {
    for (const a of assets) {
      if (db.prepare('SELECT 1 FROM fixed_asset_depreciations WHERE asset_id = ? AND period = ?').get(a.id, period)) continue;
      const residual = a.original_value * a.residual_rate;
      const depreciable = Math.max(0, a.net_value - residual);
      if (depreciable <= 0) continue;
      const life = Number(a.useful_life_months) || 60;
      let amount = a.depreciation_method === 'double_declining'
        ? a.net_value * (2 / life)
        : (a.original_value * (1 - a.residual_rate)) / life;
      amount = round2(Math.min(amount, depreciable));
      if (amount <= 0) continue;
      const accumulatedAfter = round2(a.accumulated_depreciation + amount);
      const netAfter = round2(a.net_value - amount);
      db.prepare('INSERT INTO fixed_asset_depreciations (id, org_id, asset_id, period, amount, accumulated_after, net_value_after, status, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(uuidv4(), orgId, a.id, period, amount, accumulatedAfter, netAfter, 'posted', req.user.id);
      db.prepare("UPDATE fixed_assets SET accumulated_depreciation = ?, net_value = ?, updated_at = datetime('now') WHERE id = ?").run(accumulatedAfter, netAfter, a.id);
      total = round2(total + amount);
      items.push({ asset_id: a.id, asset_no: a.asset_no, name: a.name, amount, net_value_after: netAfter });
    }
  });
  tx();
  return { period, count: items.length, total_amount: total, items, message: items.length ? `已计提 ${items.length} 项资产折旧` : '本期没有需要计提折旧的资产' };
}));

router.get('/depreciations', wrap((req) => {
  const db = getDb();
  const { period = '', asset_id = '' } = req.query;
  const extra = [];
  const params = [];
  if (period) { extra.push('d.period = ?'); params.push(period); }
  if (asset_id) { extra.push('d.asset_id = ?'); params.push(asset_id); }
  return pagedQuery(db, {
    req,
    select: 'd.*, a.asset_no, a.name as asset_name',
    from: 'fixed_asset_depreciations d JOIN fixed_assets a ON a.id = d.asset_id',
    where: `WHERE d.org_id = ?${extra.length ? ' AND ' + extra.join(' AND ') : ''}`,
    params: [currentOrgId(req), ...params],
    orderBy: 'd.period DESC, a.asset_no ASC',
  });
}));

router.get('/changes', wrap((req) => {
  const db = getDb();
  return pagedQuery(db, {
    req,
    select: 'ch.*, a.asset_no, a.name as asset_name, fd.name as from_department_name, td.name as to_department_name',
    from: 'fixed_asset_changes ch JOIN fixed_assets a ON a.id = ch.asset_id LEFT JOIN departments fd ON fd.id = ch.from_department_id LEFT JOIN departments td ON td.id = ch.to_department_id',
    where: 'WHERE ch.org_id = ?',
    params: [currentOrgId(req)],
    orderBy: 'ch.created_at DESC',
  });
}));

router.get('/summary', wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const totals = db.prepare(`SELECT COUNT(*) as count, COALESCE(SUM(original_value), 0) as original_value,
    COALESCE(SUM(accumulated_depreciation), 0) as accumulated_depreciation, COALESCE(SUM(net_value), 0) as net_value
    FROM fixed_assets WHERE org_id = ?`).get(orgId);
  const byStatus = db.prepare('SELECT status, COUNT(*) as cnt, COALESCE(SUM(net_value), 0) as net_value FROM fixed_assets WHERE org_id = ? GROUP BY status').all(orgId);
  const byCategory = db.prepare(`SELECT c.name as category_name, COUNT(a.id) as cnt, COALESCE(SUM(a.original_value), 0) as original_value, COALESCE(SUM(a.net_value), 0) as net_value
    FROM fixed_assets a LEFT JOIN fixed_asset_categories c ON c.id = a.category_id WHERE a.org_id = ? GROUP BY a.category_id ORDER BY original_value DESC`).all(orgId);
  const period = req.query.period || currentPeriod();
  const periodDep = db.prepare('SELECT COUNT(*) as cnt, COALESCE(SUM(amount), 0) as amount FROM fixed_asset_depreciations WHERE org_id = ? AND period = ?').get(orgId, period);
  return {
    count: totals.count,
    original_value: round2(totals.original_value),
    accumulated_depreciation: round2(totals.accumulated_depreciation),
    net_value: round2(totals.net_value),
    by_status: byStatus,
    by_category: byCategory,
    period,
    period_depreciation_count: periodDep.cnt,
    period_depreciation_amount: round2(periodDep.amount),
    categories_count: db.prepare('SELECT COUNT(*) as cnt FROM fixed_asset_categories WHERE org_id = ?').get(orgId).cnt,
  };
}));

module.exports = router;
