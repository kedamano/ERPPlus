const express = require('express');
const { authenticate, requireAnyPermission } = require('../../middleware/auth');
const { orgContext } = require('../../middleware/org');
const {
  getDb, currentOrgId, uuidv4, today, genNo, wrap, badRequest,
  pagedQuery, auditLog, requireFields, toNumber,
} = require('./common');

const router = express.Router();
router.use(authenticate, requireAnyPermission('production', 'operations'), orgContext);

function syncPlanProgress(db, planId) {
  if (!planId) return;
  const plan = db.prepare('SELECT id, planned_qty FROM production_plans WHERE id = ?').get(planId);
  if (!plan) return;
  const done = db.prepare("SELECT COALESCE(SUM(completed_qty), 0) as done FROM work_orders WHERE plan_id = ? AND status != 'cancelled'").get(planId).done;
  let status = 'planned';
  if (done > 0 && done < plan.planned_qty) status = 'in_progress';
  if (plan.planned_qty > 0 && done >= plan.planned_qty) status = 'completed';
  db.prepare("UPDATE production_plans SET completed_qty = ?, status = ?, updated_at = datetime('now') WHERE id = ?").run(done, status, planId);
}

function getPostedWorkOrderQty(db, workOrderId) {
  const rows = db.prepare(`SELECT product_id, SUM(CASE WHEN type='in' THEN quantity ELSE -quantity END) as qty
    FROM inventory_transactions WHERE reference_id = ? AND reference_type = 'work_order' GROUP BY product_id`).all(workOrderId);
  const map = new Map();
  for (const row of rows) map.set(row.product_id, row.qty || 0);
  return map;
}

function syncWorkOrderInventory(db, workOrder, operatorId) {
  if (!workOrder) return;
  const desired = new Map();
  if (workOrder.status === 'completed') {
    const qty = toNumber(workOrder.completed_qty) || toNumber(workOrder.quantity);
    if (workOrder.product_id && qty > 0) desired.set(workOrder.product_id, qty);
  }
  const current = getPostedWorkOrderQty(db, workOrder.id);
  const productIds = new Set([...desired.keys(), ...current.keys()]);
  for (const productId of productIds) {
    const target = desired.get(productId) || 0;
    const posted = current.get(productId) || 0;
    const delta = target - posted;
    if (Math.abs(delta) < 1e-9) continue;
    const prod = db.prepare('SELECT id, stock_qty FROM products WHERE id = ?').get(productId);
    if (!prod) continue;
    const before = prod.stock_qty || 0;
    const after = before + delta;
    db.prepare("UPDATE products SET stock_qty = ?, updated_at = datetime('now') WHERE id = ?").run(after, productId);
    db.prepare(`INSERT INTO inventory_transactions (id, product_id, type, quantity, before_qty, after_qty, reference_id, reference_type, operator_id, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'work_order', ?, ?)`).run(
      uuidv4(), productId, delta > 0 ? 'in' : 'out', Math.abs(delta), before, after, workOrder.id, operatorId || null,
      delta > 0 ? '生产工单完工入库' : '生产工单库存冲回'
    );
  }
}

router.get('/summary', wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const planStats = db.prepare(`SELECT
      COUNT(*) as total,
      SUM(CASE WHEN status = 'in_progress' THEN 1 ELSE 0 END) as in_progress,
      SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) as completed,
      COALESCE(SUM(planned_qty), 0) as planned_qty,
      COALESCE(SUM(completed_qty), 0) as completed_qty
    FROM production_plans WHERE org_id = ?`).get(orgId);
  const orderStats = db.prepare(`SELECT
      COUNT(*) as total,
      SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) as pending,
      SUM(CASE WHEN status = 'in_progress' THEN 1 ELSE 0 END) as in_progress,
      SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) as completed,
      SUM(CASE WHEN status = 'paused' THEN 1 ELSE 0 END) as paused,
      SUM(CASE WHEN status NOT IN ('completed', 'cancelled') AND due_date IS NOT NULL AND due_date < date('now') THEN 1 ELSE 0 END) as overdue
    FROM work_orders WHERE org_id = ?`).get(orgId);
  const qualityStats = db.prepare(`SELECT
      COUNT(*) as total,
      SUM(CASE WHEN result = 'pass' THEN 1 ELSE 0 END) as passed,
      SUM(CASE WHEN result = 'fail' THEN 1 ELSE 0 END) as failed,
      COALESCE(SUM(sample_qty), 0) as sample_qty,
      COALESCE(SUM(qualified_qty), 0) as qualified_qty
    FROM quality_inspections WHERE org_id = ?`).get(orgId);
  const workshops = db.prepare(`SELECT COALESCE(workshop, '未分配') as workshop, COUNT(*) as orders,
      COALESCE(SUM(quantity), 0) as quantity, COALESCE(SUM(completed_qty), 0) as completed_qty
    FROM work_orders WHERE org_id = ? GROUP BY COALESCE(workshop, '未分配') ORDER BY orders DESC`).all(orgId);
  const recentOrders = db.prepare(`SELECT w.*, u.full_name as assignee_name, p.plan_no
    FROM work_orders w LEFT JOIN users u ON u.id = w.assignee_id LEFT JOIN production_plans p ON p.id = w.plan_id
    WHERE w.org_id = ? ORDER BY w.created_at DESC LIMIT 5`).all(orgId);
  return {
    plans: planStats,
    orders: orderStats,
    quality: {
      ...qualityStats,
      pass_rate: qualityStats.sample_qty > 0 ? Math.round((qualityStats.qualified_qty / qualityStats.sample_qty) * 10000) / 100 : 0,
    },
    workshops,
    recent_orders: recentOrders,
  };
}));

router.get('/plans', wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const { status = '', keyword = '' } = req.query;
  const extra = [];
  const params = [orgId];
  if (status) { extra.push('p.status = ?'); params.push(status); }
  if (keyword) { extra.push('(p.plan_no LIKE ? OR p.product_name LIKE ? OR p.workshop LIKE ?)'); params.push(`%${keyword}%`, `%${keyword}%`, `%${keyword}%`); }
  const where = `WHERE p.org_id = ?${extra.length ? ' AND ' + extra.join(' AND ') : ''}`;
  return pagedQuery(db, {
    req,
    select: `p.*, u.full_name as creator_name,
      CASE WHEN p.planned_qty > 0 THEN ROUND(p.completed_qty * 100.0 / p.planned_qty, 1) ELSE 0 END as progress`,
    from: 'production_plans p LEFT JOIN users u ON u.id = p.created_by',
    where,
    params,
    orderBy: 'p.created_at DESC',
  });
}));

router.post('/plans', auditLog('production', 'create_production_plan'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const d = req.body || {};
  requireFields(d, ['product_id', 'planned_qty']);
  const product = db.prepare('SELECT id, name FROM products WHERE id = ?').get(d.product_id);
  if (!product) throw badRequest('产品不存在');
  const plannedQty = toNumber(d.planned_qty);
  if (plannedQty <= 0) throw badRequest('计划数量必须大于 0');
  const planNo = String(d.plan_no || genNo('PP')).trim();
  if (db.prepare('SELECT 1 FROM production_plans WHERE org_id = ? AND plan_no = ?').get(orgId, planNo)) throw badRequest('生产计划编号已存在');
  const id = uuidv4();
  db.prepare(`INSERT INTO production_plans
    (id, org_id, plan_no, product_id, product_name, planned_qty, completed_qty, workshop, start_date, end_date, status, notes, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
    id, orgId, planNo, product.id, product.name, plannedQty, toNumber(d.completed_qty),
    d.workshop || null, d.start_date || today(), d.end_date || null, d.status || 'planned',
    d.notes || null, req.user.id
  );
  return { id, plan_no: planNo, message: '生产计划创建成功' };
}));

router.put('/plans/:id', auditLog('production', 'update_production_plan'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = db.prepare('SELECT * FROM production_plans WHERE id = ? AND org_id = ?').get(req.params.id, orgId);
  if (!existing) throw badRequest('生产计划不存在', 404);
  const d = req.body || {};
  let productName = existing.product_name;
  if (d.product_id !== undefined && d.product_id !== existing.product_id) {
    const product = db.prepare('SELECT id, name FROM products WHERE id = ?').get(d.product_id);
    if (!product) throw badRequest('产品不存在');
    productName = product.name;
  }
  const plannedQty = d.planned_qty !== undefined ? toNumber(d.planned_qty) : existing.planned_qty;
  if (plannedQty <= 0) throw badRequest('计划数量必须大于 0');
  db.prepare(`UPDATE production_plans SET
    product_id = ?, product_name = ?, planned_qty = ?, completed_qty = ?, workshop = ?,
    start_date = ?, end_date = ?, status = ?, notes = ?, updated_at = datetime('now')
    WHERE id = ?`).run(
    d.product_id !== undefined ? d.product_id : existing.product_id,
    productName,
    plannedQty,
    d.completed_qty !== undefined ? toNumber(d.completed_qty) : existing.completed_qty,
    d.workshop !== undefined ? d.workshop : existing.workshop,
    d.start_date !== undefined ? d.start_date : existing.start_date,
    d.end_date !== undefined ? d.end_date : existing.end_date,
    d.status !== undefined ? d.status : existing.status,
    d.notes !== undefined ? d.notes : existing.notes,
    existing.id
  );
  return { id: existing.id, message: '生产计划更新成功' };
}));

router.delete('/plans/:id', auditLog('production', 'delete_production_plan'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = db.prepare('SELECT * FROM production_plans WHERE id = ? AND org_id = ?').get(req.params.id, orgId);
  if (!existing) throw badRequest('生产计划不存在', 404);
  const linked = db.prepare('SELECT COUNT(*) as cnt FROM work_orders WHERE plan_id = ?').get(existing.id).cnt;
  if (linked > 0) throw badRequest('该计划下存在工单，无法删除');
  db.prepare('DELETE FROM production_plans WHERE id = ?').run(existing.id);
  return { message: '生产计划删除成功' };
}));

router.get('/work-orders', wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const { status = '', keyword = '', plan_id = '' } = req.query;
  const extra = [];
  const params = [orgId];
  if (status) { extra.push('w.status = ?'); params.push(status); }
  if (plan_id) { extra.push('w.plan_id = ?'); params.push(plan_id); }
  if (keyword) { extra.push('(w.order_no LIKE ? OR w.product_name LIKE ? OR w.workshop LIKE ?)'); params.push(`%${keyword}%`, `%${keyword}%`, `%${keyword}%`); }
  const where = `WHERE w.org_id = ?${extra.length ? ' AND ' + extra.join(' AND ') : ''}`;
  return pagedQuery(db, {
    req,
    select: `w.*, u.full_name as assignee_name, p.plan_no,
      CASE WHEN w.quantity > 0 THEN ROUND(w.completed_qty * 100.0 / w.quantity, 1) ELSE 0 END as progress`,
    from: 'work_orders w LEFT JOIN users u ON u.id = w.assignee_id LEFT JOIN production_plans p ON p.id = w.plan_id',
    where,
    params,
    orderBy: 'w.created_at DESC',
  });
}));

router.post('/work-orders', auditLog('production', 'create_work_order'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const d = req.body || {};
  requireFields(d, ['product_id', 'quantity']);
  const product = db.prepare('SELECT id, name FROM products WHERE id = ?').get(d.product_id);
  if (!product) throw badRequest('产品不存在');
  const quantity = toNumber(d.quantity);
  if (quantity <= 0) throw badRequest('工单数量必须大于 0');
  if (d.plan_id && !db.prepare('SELECT 1 FROM production_plans WHERE id = ? AND org_id = ?').get(d.plan_id, orgId)) throw badRequest('生产计划不存在');
  const orderNo = String(d.order_no || genNo('WO')).trim();
  if (db.prepare('SELECT 1 FROM work_orders WHERE org_id = ? AND order_no = ?').get(orgId, orderNo)) throw badRequest('工单编号已存在');
  const id = uuidv4();
  const status = d.status || 'pending';
  const completedQty = status === 'completed' ? quantity : toNumber(d.completed_qty);
  const tx = db.transaction(() => {
    db.prepare(`INSERT INTO work_orders
      (id, org_id, order_no, plan_id, product_id, product_name, quantity, completed_qty, workshop, assignee_id, priority, status, start_date, due_date, completed_at, notes, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      id, orgId, orderNo, d.plan_id || null, product.id, product.name, quantity, completedQty,
      d.workshop || null, d.assignee_id || null, d.priority || 'normal', status,
      d.start_date || today(), d.due_date || null, status === 'completed' ? new Date().toISOString().slice(0, 19).replace('T', ' ') : null,
      d.notes || null, req.user.id
    );
    const created = db.prepare('SELECT * FROM work_orders WHERE id = ?').get(id);
    syncWorkOrderInventory(db, created, req.user.id);
  });
  tx();
  syncPlanProgress(db, d.plan_id);
  return { id, order_no: orderNo, message: '生产工单创建成功' };
}));

router.put('/work-orders/:id', auditLog('production', 'update_work_order'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = db.prepare('SELECT * FROM work_orders WHERE id = ? AND org_id = ?').get(req.params.id, orgId);
  if (!existing) throw badRequest('生产工单不存在', 404);
  const d = req.body || {};
  const quantity = d.quantity !== undefined ? toNumber(d.quantity) : existing.quantity;
  if (quantity <= 0) throw badRequest('工单数量必须大于 0');
  const status = d.status !== undefined ? d.status : existing.status;
  let completedQty = d.completed_qty !== undefined ? toNumber(d.completed_qty) : existing.completed_qty;
  if (status === 'completed') completedQty = quantity;
  const completedAt = status === 'completed'
    ? (existing.completed_at || new Date().toISOString().slice(0, 19).replace('T', ' '))
    : null;
  const tx = db.transaction(() => {
    db.prepare(`UPDATE work_orders SET
      plan_id = ?, product_id = ?, product_name = ?, quantity = ?, completed_qty = ?, workshop = ?,
      assignee_id = ?, priority = ?, status = ?, start_date = ?, due_date = ?, completed_at = ?,
      notes = ?, updated_at = datetime('now') WHERE id = ?`).run(
      d.plan_id !== undefined ? (d.plan_id || null) : existing.plan_id,
      d.product_id !== undefined ? d.product_id : existing.product_id,
      d.product_name !== undefined ? d.product_name : existing.product_name,
      quantity, completedQty,
      d.workshop !== undefined ? d.workshop : existing.workshop,
      d.assignee_id !== undefined ? (d.assignee_id || null) : existing.assignee_id,
      d.priority !== undefined ? d.priority : existing.priority,
      status,
      d.start_date !== undefined ? d.start_date : existing.start_date,
      d.due_date !== undefined ? d.due_date : existing.due_date,
      completedAt,
      d.notes !== undefined ? d.notes : existing.notes,
      existing.id
    );
    const updated = db.prepare('SELECT * FROM work_orders WHERE id = ?').get(existing.id);
    syncWorkOrderInventory(db, updated, req.user.id);
  });
  tx();
  syncPlanProgress(db, existing.plan_id);
  if (d.plan_id !== undefined && d.plan_id !== existing.plan_id) syncPlanProgress(db, d.plan_id);
  return { id: existing.id, message: '生产工单更新成功' };
}));

router.delete('/work-orders/:id', auditLog('production', 'delete_work_order'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = db.prepare('SELECT * FROM work_orders WHERE id = ? AND org_id = ?').get(req.params.id, orgId);
  if (!existing) throw badRequest('生产工单不存在', 404);
  const tx = db.transaction(() => {
    syncWorkOrderInventory(db, { ...existing, status: 'cancelled' }, req.user.id);
    db.prepare('DELETE FROM quality_inspections WHERE work_order_id = ?').run(existing.id);
    db.prepare('DELETE FROM work_orders WHERE id = ?').run(existing.id);
  });
  tx();
  syncPlanProgress(db, existing.plan_id);
  return { message: '生产工单删除成功' };
}));

router.get('/quality', wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const { result = '', keyword = '', work_order_id = '' } = req.query;
  const extra = [];
  const params = [orgId];
  if (result) { extra.push('q.result = ?'); params.push(result); }
  if (work_order_id) { extra.push('q.work_order_id = ?'); params.push(work_order_id); }
  if (keyword) { extra.push('(q.inspection_no LIKE ? OR q.product_name LIKE ? OR q.batch_no LIKE ?)'); params.push(`%${keyword}%`, `%${keyword}%`, `%${keyword}%`); }
  const where = `WHERE q.org_id = ?${extra.length ? ' AND ' + extra.join(' AND ') : ''}`;
  return pagedQuery(db, {
    req,
    select: `q.*, w.order_no, u.full_name as inspector_name,
      CASE WHEN q.sample_qty > 0 THEN ROUND(q.qualified_qty * 100.0 / q.sample_qty, 1) ELSE 0 END as pass_rate`,
    from: 'quality_inspections q LEFT JOIN work_orders w ON w.id = q.work_order_id LEFT JOIN users u ON u.id = q.inspector_id',
    where,
    params,
    orderBy: 'q.created_at DESC',
  });
}));

router.post('/quality', auditLog('production', 'create_quality_inspection'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const d = req.body || {};
  requireFields(d, ['product_id', 'sample_qty']);
  const product = db.prepare('SELECT id, name FROM products WHERE id = ?').get(d.product_id);
  if (!product) throw badRequest('产品不存在');
  const sampleQty = toNumber(d.sample_qty);
  if (sampleQty <= 0) throw badRequest('抽检数量必须大于 0');
  const qualifiedQty = d.qualified_qty !== undefined ? toNumber(d.qualified_qty) : sampleQty;
  if (qualifiedQty < 0 || qualifiedQty > sampleQty) throw badRequest('合格数量必须在 0 到抽检数量之间');
  const defectQty = sampleQty - qualifiedQty;
  const result = d.result || (defectQty === 0 ? 'pass' : 'fail');
  const inspectionNo = String(d.inspection_no || genNo('QI')).trim();
  if (db.prepare('SELECT 1 FROM quality_inspections WHERE org_id = ? AND inspection_no = ?').get(orgId, inspectionNo)) throw badRequest('质检单号已存在');
  const id = uuidv4();
  db.prepare(`INSERT INTO quality_inspections
    (id, org_id, inspection_no, work_order_id, product_id, product_name, batch_no, inspection_type, sample_qty, qualified_qty, defect_qty, result, inspector_id, inspected_at, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
    id, orgId, inspectionNo, d.work_order_id || null, product.id, product.name, d.batch_no || null,
    d.inspection_type || 'process', sampleQty, qualifiedQty, defectQty, result,
    d.inspector_id || req.user.id, d.inspected_at || today(), d.notes || null
  );
  return { id, inspection_no: inspectionNo, message: '质检记录创建成功' };
}));

router.put('/quality/:id', auditLog('production', 'update_quality_inspection'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = db.prepare('SELECT * FROM quality_inspections WHERE id = ? AND org_id = ?').get(req.params.id, orgId);
  if (!existing) throw badRequest('质检记录不存在', 404);
  const d = req.body || {};
  const sampleQty = d.sample_qty !== undefined ? toNumber(d.sample_qty) : existing.sample_qty;
  if (sampleQty <= 0) throw badRequest('抽检数量必须大于 0');
  const qualifiedQty = d.qualified_qty !== undefined ? toNumber(d.qualified_qty) : existing.qualified_qty;
  if (qualifiedQty < 0 || qualifiedQty > sampleQty) throw badRequest('合格数量必须在 0 到抽检数量之间');
  const defectQty = sampleQty - qualifiedQty;
  const result = d.result || (defectQty === 0 ? 'pass' : 'fail');
  db.prepare(`UPDATE quality_inspections SET
    work_order_id = ?, product_id = ?, product_name = ?, batch_no = ?, inspection_type = ?,
    sample_qty = ?, qualified_qty = ?, defect_qty = ?, result = ?, inspector_id = ?, inspected_at = ?, notes = ?
    WHERE id = ?`).run(
    d.work_order_id !== undefined ? (d.work_order_id || null) : existing.work_order_id,
    d.product_id !== undefined ? d.product_id : existing.product_id,
    d.product_name !== undefined ? d.product_name : existing.product_name,
    d.batch_no !== undefined ? d.batch_no : existing.batch_no,
    d.inspection_type !== undefined ? d.inspection_type : existing.inspection_type,
    sampleQty, qualifiedQty, defectQty, result,
    d.inspector_id !== undefined ? d.inspector_id : existing.inspector_id,
    d.inspected_at !== undefined ? d.inspected_at : existing.inspected_at,
    d.notes !== undefined ? d.notes : existing.notes,
    existing.id
  );
  return { id: existing.id, message: '质检记录更新成功' };
}));

router.delete('/quality/:id', auditLog('production', 'delete_quality_inspection'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = db.prepare('SELECT id FROM quality_inspections WHERE id = ? AND org_id = ?').get(req.params.id, orgId);
  if (!existing) throw badRequest('质检记录不存在', 404);
  db.prepare('DELETE FROM quality_inspections WHERE id = ?').run(existing.id);
  return { message: '质检记录删除成功' };
}));

module.exports = router;
