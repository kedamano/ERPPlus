const {
  financeRouter, wrap, badRequest, round2, uuidv4, auditLog, getDb,
  currentOrgId, pagedQuery, currentPeriod,
} = require('./common');

const router = financeRouter('inventory');

function computeRecord(d) {
  const openingQty = Number(d.opening_qty) || 0;
  const openingCost = Number(d.opening_cost) || 0;
  const inQty = Number(d.in_qty) || 0;
  const inCost = Number(d.in_cost) || 0;
  const outQty = Number(d.out_qty) || 0;
  const availableQty = openingQty + inQty;
  const availableCost = openingCost + inCost;
  const unitCost = availableQty > 0 ? availableCost / availableQty : 0;
  const outCost = d.out_cost !== undefined && d.out_cost !== '' ? Number(d.out_cost) : round2(outQty * unitCost);
  const closingQty = round2(availableQty - outQty);
  const closingCost = round2(availableCost - outCost);
  return {
    opening_qty: openingQty,
    opening_cost: round2(openingCost),
    in_qty: inQty,
    in_cost: round2(inCost),
    out_qty: outQty,
    out_cost: round2(outCost),
    closing_qty: closingQty,
    closing_cost: closingCost,
    unit_cost: round2(unitCost),
  };
}

function upsertRecord(db, orgId, productId, period, method, d) {
  const c = computeRecord(d);
  const existing = db.prepare('SELECT id FROM inventory_cost_records WHERE org_id = ? AND product_id = ? AND period = ?').get(orgId, productId, period);
  if (existing) {
    db.prepare(`UPDATE inventory_cost_records SET method = ?, opening_qty = ?, opening_cost = ?, in_qty = ?, in_cost = ?, out_qty = ?, out_cost = ?, closing_qty = ?, closing_cost = ?, unit_cost = ? WHERE id = ?`)
      .run(method, c.opening_qty, c.opening_cost, c.in_qty, c.in_cost, c.out_qty, c.out_cost, c.closing_qty, c.closing_cost, c.unit_cost, existing.id);
    return existing.id;
  }
  const id = uuidv4();
  db.prepare(`INSERT INTO inventory_cost_records (id, org_id, product_id, period, method, opening_qty, opening_cost, in_qty, in_cost, out_qty, out_cost, closing_qty, closing_cost, unit_cost)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(id, orgId, productId, period, method, c.opening_qty, c.opening_cost, c.in_qty, c.in_cost, c.out_qty, c.out_cost, c.closing_qty, c.closing_cost, c.unit_cost);
  return id;
}

router.get('/records', wrap((req) => {
  const db = getDb();
  const { period = '', product_id = '', keyword = '' } = req.query;
  const extra = [];
  const params = [];
  if (period) { extra.push('r.period = ?'); params.push(period); }
  if (product_id) { extra.push('r.product_id = ?'); params.push(product_id); }
  if (keyword) { extra.push('(p.name LIKE ? OR p.code LIKE ?)'); params.push(`%${keyword}%`, `%${keyword}%`); }
  return pagedQuery(db, {
    req,
    select: 'r.*, p.name as product_name, p.code as product_code, p.unit, p.stock_qty',
    from: 'inventory_cost_records r LEFT JOIN products p ON p.id = r.product_id',
    where: `WHERE r.org_id = ?${extra.length ? ' AND ' + extra.join(' AND ') : ''}`,
    params: [currentOrgId(req), ...params],
    orderBy: 'r.period DESC, p.code ASC',
  });
}));

router.post('/records', auditLog('finance', 'save_inventory_cost_record'), wrap((req) => {
  const db = getDb();
  const d = req.body || {};
  const orgId = currentOrgId(req);
  if (!d.product_id) throw badRequest('请选择产品');
  const product = db.prepare('SELECT id FROM products WHERE id = ? AND org_id = ?').get(d.product_id, orgId);
  if (!product) throw badRequest('产品不存在', 404);
  const period = d.period || currentPeriod();
  if (!/^\d{4}-\d{2}$/.test(period)) throw badRequest('会计期间格式应为 YYYY-MM');
  const id = upsertRecord(db, orgId, product.id, period, d.method || 'moving_average', d);
  const record = db.prepare('SELECT * FROM inventory_cost_records WHERE id = ?').get(id);
  return { ...record, message: '存货成本记录保存成功' };
}));

router.post('/records/calculate', auditLog('finance', 'calculate_inventory_cost'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const period = req.body?.period || currentPeriod();
  if (!/^\d{4}-\d{2}$/.test(period)) throw badRequest('会计期间格式应为 YYYY-MM');
  const products = db.prepare('SELECT id, code, name, stock_qty, cost_price FROM products WHERE org_id = ?').all(orgId);
  const items = [];
  const tx = db.transaction(() => {
    for (const p of products) {
      const qty = Number(p.stock_qty) || 0;
      const unit = Number(p.cost_price) || 0;
      const id = upsertRecord(db, orgId, p.id, period, 'moving_average', {
        opening_qty: 0, opening_cost: 0, in_qty: qty, in_cost: round2(qty * unit), out_qty: 0, out_cost: 0,
      });
      const rec = db.prepare('SELECT * FROM inventory_cost_records WHERE id = ?').get(id);
      items.push({ product_id: p.id, product_code: p.code, product_name: p.name, ...rec });
    }
  });
  tx();
  const totalCost = round2(items.reduce((s, i) => s + i.closing_cost, 0));
  return { period, count: items.length, total_closing_cost: totalCost, items, message: `已计算 ${items.length} 个产品的存货成本` };
}));

router.get('/adjustments', wrap((req) => {
  const db = getDb();
  const { period = '', status = '', product_id = '' } = req.query;
  const extra = [];
  const params = [];
  if (period) { extra.push('a.period = ?'); params.push(period); }
  if (status) { extra.push('a.status = ?'); params.push(status); }
  if (product_id) { extra.push('a.product_id = ?'); params.push(product_id); }
  return pagedQuery(db, {
    req,
    select: 'a.*, p.name as product_name, p.code as product_code, u.full_name as creator_name, ap.full_name as approver_name',
    from: 'inventory_cost_adjustments a LEFT JOIN products p ON p.id = a.product_id LEFT JOIN users u ON u.id = a.created_by LEFT JOIN users ap ON ap.id = a.approved_by',
    where: `WHERE a.org_id = ?${extra.length ? ' AND ' + extra.join(' AND ') : ''}`,
    params: [currentOrgId(req), ...params],
    orderBy: 'a.created_at DESC',
  });
}));

router.post('/adjustments', auditLog('finance', 'create_inventory_cost_adjustment'), wrap((req) => {
  const db = getDb();
  const d = req.body || {};
  const orgId = currentOrgId(req);
  if (!d.product_id) throw badRequest('请选择产品');
  const product = db.prepare('SELECT id FROM products WHERE id = ? AND org_id = ?').get(d.product_id, orgId);
  if (!product) throw badRequest('产品不存在', 404);
  const amount = Number(d.amount);
  if (!Number.isFinite(amount) || amount <= 0) throw badRequest('调整金额必须大于 0');
  const period = d.period || currentPeriod();
  const id = uuidv4();
  db.prepare('INSERT INTO inventory_cost_adjustments (id, org_id, product_id, period, type, amount, reason, status, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(id, orgId, product.id, period, d.type || 'adjust', amount, d.reason || null, 'pending', req.user.id);
  return { id, message: '成本调整单创建成功' };
}));

router.post('/adjustments/:id/approve', auditLog('finance', 'approve_inventory_cost_adjustment', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const adj = db.prepare('SELECT * FROM inventory_cost_adjustments WHERE id = ? AND org_id = ?').get(req.params.id, orgId);
  if (!adj) throw badRequest('成本调整单不存在', 404);
  if (adj.status !== 'pending') throw badRequest('该调整单已处理');
  const tx = db.transaction(() => {
    db.prepare("UPDATE inventory_cost_adjustments SET status = 'approved', approved_by = ?, approved_at = datetime('now') WHERE id = ?").run(req.user.id, adj.id);
    const rec = db.prepare('SELECT * FROM inventory_cost_records WHERE org_id = ? AND product_id = ? AND period = ?').get(orgId, adj.product_id, adj.period);
    if (rec) {
      const delta = adj.type === 'impairment' ? -adj.amount : adj.amount;
      const closingCost = round2(rec.closing_cost + delta);
      const unitCost = rec.closing_qty > 0 ? round2(closingCost / rec.closing_qty) : rec.unit_cost;
      db.prepare('UPDATE inventory_cost_records SET closing_cost = ?, unit_cost = ? WHERE id = ?').run(closingCost, unitCost, rec.id);
    }
  });
  tx();
  return { message: '成本调整单已审批通过' };
}));

router.post('/adjustments/:id/reject', auditLog('finance', 'reject_inventory_cost_adjustment', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const adj = db.prepare('SELECT * FROM inventory_cost_adjustments WHERE id = ? AND org_id = ?').get(req.params.id, orgId);
  if (!adj) throw badRequest('成本调整单不存在', 404);
  if (adj.status !== 'pending') throw badRequest('该调整单已处理');
  db.prepare("UPDATE inventory_cost_adjustments SET status = 'rejected', approved_by = ?, approved_at = datetime('now') WHERE id = ?").run(req.user.id, adj.id);
  return { message: '成本调整单已驳回' };
}));

router.get('/valuation', wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const period = req.query.period || currentPeriod();
  const rows = db.prepare(`SELECT r.*, p.name as product_name, p.code as product_code, p.unit, p.stock_qty
    FROM inventory_cost_records r LEFT JOIN products p ON p.id = r.product_id
    WHERE r.org_id = ? AND r.period = ? ORDER BY p.code`).all(orgId, period);
  return {
    period,
    data: rows,
    total_closing_qty: round2(rows.reduce((s, r) => s + r.closing_qty, 0)),
    total_closing_cost: round2(rows.reduce((s, r) => s + r.closing_cost, 0)),
  };
}));

router.get('/summary', wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const period = req.query.period || currentPeriod();
  const rec = db.prepare(`SELECT COUNT(*) as cnt, COALESCE(SUM(opening_cost), 0) as opening_cost, COALESCE(SUM(in_cost), 0) as in_cost,
    COALESCE(SUM(out_cost), 0) as out_cost, COALESCE(SUM(closing_cost), 0) as closing_cost, COALESCE(SUM(closing_qty), 0) as closing_qty
    FROM inventory_cost_records WHERE org_id = ? AND period = ?`).get(orgId, period);
  const adj = db.prepare(`SELECT COUNT(*) as cnt, COALESCE(SUM(amount), 0) as amount FROM inventory_cost_adjustments WHERE org_id = ? AND period = ? AND status = 'approved'`).get(orgId, period);
  const pending = db.prepare("SELECT COUNT(*) as cnt FROM inventory_cost_adjustments WHERE org_id = ? AND status = 'pending'").get(orgId).cnt;
  return {
    period,
    records_count: rec.cnt,
    opening_cost: round2(rec.opening_cost),
    in_cost: round2(rec.in_cost),
    out_cost: round2(rec.out_cost),
    closing_cost: round2(rec.closing_cost),
    closing_qty: round2(rec.closing_qty),
    approved_adjustments_amount: round2(adj.amount),
    approved_adjustments_count: adj.cnt,
    pending_adjustments_count: pending,
  };
}));

module.exports = router;
