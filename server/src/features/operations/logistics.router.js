const express = require('express');
const { authenticate, requireAnyPermission } = require('../../middleware/auth');
const { orgContext } = require('../../middleware/org');
const { publish } = require('../../utils/events');
const {
  getDb, currentOrgId, uuidv4, today, genNo, wrap, badRequest,
  pagedQuery, auditLog, requireFields, toNumber,
} = require('./common');

const router = express.Router();
router.use(authenticate, requireAnyPermission('logistics', 'operations'), orgContext);

const STATUS_LABELS = {
  pending: '待发运', in_transit: '运输中', delivered: '已签收', exception: '异常',
};

function shipmentDetail(db, id, orgId) {
  const shipment = db.prepare(`SELECT s.*, c.name as customer_name, so.order_no as sales_order_no
    FROM logistics_shipments s
    LEFT JOIN customers c ON c.id = s.customer_id
    LEFT JOIN sales_orders so ON so.id = s.sales_order_id
    WHERE s.id = ? AND s.org_id = ?`).get(id, orgId);
  if (!shipment) throw badRequest('物流单不存在', 404);
  const items = db.prepare('SELECT * FROM logistics_shipment_items WHERE shipment_id = ? ORDER BY created_at').all(id);
  const events = db.prepare('SELECT * FROM logistics_tracking_events WHERE shipment_id = ? ORDER BY event_time DESC, created_at DESC').all(id);
  return { ...shipment, items, events };
}

function syncSalesOrderForShipment(db, shipment, operatorId) {
  if (!shipment?.sales_order_id) return;
  if (!['in_transit', 'delivered'].includes(shipment.status)) return;
  const order = db.prepare('SELECT * FROM sales_orders WHERE id = ? AND org_id = ?').get(shipment.sales_order_id, shipment.org_id);
  if (!order) return;
  if (!['draft', 'pending', 'confirmed'].includes(order.status)) return;
  const items = db.prepare('SELECT * FROM sales_order_items WHERE order_id = ?').all(order.id);
  if (!items.length) return;
  for (const item of items) {
    const prod = db.prepare('SELECT id, name, stock_qty FROM products WHERE id = ?').get(item.product_id);
    if (!prod) throw badRequest(`明细产品不存在（${item.product_id}），无法出库`);
    if ((prod.stock_qty || 0) < item.quantity) {
      throw badRequest(`产品「${prod.name}」库存不足：现有 ${prod.stock_qty || 0}，需要 ${item.quantity}`);
    }
  }
  const tx = db.transaction(() => {
    db.prepare("UPDATE sales_orders SET status = 'shipped', shipped_at = datetime('now') WHERE id = ?").run(order.id);
    for (const item of items) {
      const prod = db.prepare('SELECT stock_qty FROM products WHERE id = ?').get(item.product_id);
      const before = prod.stock_qty || 0;
      const after = before - item.quantity;
      db.prepare("UPDATE products SET stock_qty = ?, updated_at = datetime('now') WHERE id = ?").run(after, item.product_id);
      db.prepare(`INSERT INTO inventory_transactions (id, product_id, type, quantity, before_qty, after_qty, reference_id, reference_type, operator_id, notes)
        VALUES (?, ?, 'out', ?, ?, ?, ?, 'sales_order', ?, ?)`).run(
        uuidv4(), item.product_id, item.quantity, before, after, order.id, operatorId || null, '物流发运驱动销售订单出库'
      );
    }
  });
  tx();
  publish('sales.order.shipped', {
    order_id: order.id,
    order_no: order.order_no,
    customer_id: order.customer_id,
    items,
  }, { actorId: operatorId });
}

router.get('/summary', wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const stats = db.prepare(`SELECT
      COUNT(*) as total,
      SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) as pending,
      SUM(CASE WHEN status = 'in_transit' THEN 1 ELSE 0 END) as in_transit,
      SUM(CASE WHEN status = 'delivered' THEN 1 ELSE 0 END) as delivered,
      SUM(CASE WHEN status = 'exception' THEN 1 ELSE 0 END) as exception,
      COALESCE(SUM(freight_cost), 0) as freight_cost
    FROM logistics_shipments WHERE org_id = ?`).get(orgId);
  const delivered = db.prepare(`SELECT COUNT(*) as total,
      SUM(CASE WHEN delivered_at IS NOT NULL AND expected_date IS NOT NULL AND date(delivered_at) <= expected_date THEN 1 ELSE 0 END) as on_time
    FROM logistics_shipments WHERE org_id = ? AND status = 'delivered'`).get(orgId);
  const carriers = db.prepare(`SELECT COALESCE(carrier, '未指定') as carrier, COUNT(*) as shipments,
      COALESCE(SUM(freight_cost), 0) as freight_cost
    FROM logistics_shipments WHERE org_id = ? GROUP BY COALESCE(carrier, '未指定') ORDER BY shipments DESC`).all(orgId);
  const recent = db.prepare(`SELECT s.*, c.name as customer_name
    FROM logistics_shipments s LEFT JOIN customers c ON c.id = s.customer_id
    WHERE s.org_id = ? ORDER BY s.created_at DESC LIMIT 5`).all(orgId);
  return {
    ...stats,
    on_time_rate: delivered.total > 0 ? Math.round((delivered.on_time / delivered.total) * 10000) / 100 : 0,
    carriers,
    recent,
  };
}));

router.get('/shipments', wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const { status = '', keyword = '' } = req.query;
  const extra = [];
  const params = [orgId];
  if (status) { extra.push('s.status = ?'); params.push(status); }
  if (keyword) {
    extra.push('(s.shipment_no LIKE ? OR s.tracking_no LIKE ? OR s.carrier LIKE ? OR s.destination LIKE ? OR c.name LIKE ?)');
    params.push(`%${keyword}%`, `%${keyword}%`, `%${keyword}%`, `%${keyword}%`, `%${keyword}%`);
  }
  const where = `WHERE s.org_id = ?${extra.length ? ' AND ' + extra.join(' AND ') : ''}`;
  return pagedQuery(db, {
    req,
    select: `s.*, c.name as customer_name, so.order_no as sales_order_no,
      (SELECT COUNT(*) FROM logistics_shipment_items i WHERE i.shipment_id = s.id) as item_count,
      (SELECT e.description FROM logistics_tracking_events e WHERE e.shipment_id = s.id ORDER BY e.event_time DESC, e.created_at DESC LIMIT 1) as latest_event`,
    from: 'logistics_shipments s LEFT JOIN customers c ON c.id = s.customer_id LEFT JOIN sales_orders so ON so.id = s.sales_order_id',
    where,
    params,
    orderBy: 's.created_at DESC',
  });
}));

router.get('/shipments/:id', wrap((req) => {
  const db = getDb();
  return shipmentDetail(db, req.params.id, currentOrgId(req));
}));

router.post('/shipments', auditLog('logistics', 'create_shipment'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const d = req.body || {};
  requireFields(d, ['customer_id', 'destination']);
  const customer = db.prepare('SELECT id, name FROM customers WHERE id = ?').get(d.customer_id);
  if (!customer) throw badRequest('客户不存在');
  if (d.sales_order_id && !db.prepare('SELECT 1 FROM sales_orders WHERE id = ? AND org_id = ?').get(d.sales_order_id, orgId)) throw badRequest('销售订单不存在');
  const shipmentNo = String(d.shipment_no || genNo('SH')).trim();
  if (db.prepare('SELECT 1 FROM logistics_shipments WHERE org_id = ? AND shipment_no = ?').get(orgId, shipmentNo)) throw badRequest('物流单号已存在');
  const items = Array.isArray(d.items) ? d.items : [];
  for (const item of items) {
    if (!item.product_id || toNumber(item.quantity) <= 0) throw badRequest('发货明细的产品与数量不能为空');
    if (!db.prepare('SELECT 1 FROM products WHERE id = ?').get(item.product_id)) throw badRequest('发货明细中的产品不存在');
  }
  const id = uuidv4();
  const status = d.status || 'pending';
  const tx = db.transaction(() => {
    db.prepare(`INSERT INTO logistics_shipments
      (id, org_id, shipment_no, sales_order_id, customer_id, customer_name, carrier, tracking_no, origin, destination, ship_date, expected_date, delivered_at, status, freight_cost, notes, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      id, orgId, shipmentNo, d.sales_order_id || null, customer.id, customer.name,
      d.carrier || null, d.tracking_no || null, d.origin || null, d.destination,
      d.ship_date || today(), d.expected_date || null,
      status === 'delivered' ? (d.delivered_at || new Date().toISOString().slice(0, 19).replace('T', ' ')) : null,
      status, toNumber(d.freight_cost), d.notes || null, req.user.id
    );
    const insertItem = db.prepare('INSERT INTO logistics_shipment_items (id, shipment_id, product_id, product_name, quantity) VALUES (?, ?, ?, ?, ?)');
    for (const item of items) {
      const product = db.prepare('SELECT id, name FROM products WHERE id = ?').get(item.product_id);
      insertItem.run(uuidv4(), id, product.id, product.name, toNumber(item.quantity));
    }
    db.prepare(`INSERT INTO logistics_tracking_events (id, shipment_id, event_time, location, status, description)
      VALUES (?, ?, ?, ?, ?, ?)`).run(
      uuidv4(), id, new Date().toISOString().slice(0, 19).replace('T', ' '),
      d.origin || '发货仓', status, status === 'pending' ? '物流单已创建，等待发运' : `物流单已创建（${STATUS_LABELS[status] || status}）`
    );
    const created = db.prepare('SELECT * FROM logistics_shipments WHERE id = ?').get(id);
    syncSalesOrderForShipment(db, created, req.user.id);
  });
  tx();
  return { id, shipment_no: shipmentNo, message: '物流单创建成功' };
}));

router.put('/shipments/:id', auditLog('logistics', 'update_shipment'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = db.prepare('SELECT * FROM logistics_shipments WHERE id = ? AND org_id = ?').get(req.params.id, orgId);
  if (!existing) throw badRequest('物流单不存在', 404);
  const d = req.body || {};
  let customerName = d.customer_name !== undefined ? d.customer_name : existing.customer_name;
  if (d.customer_id !== undefined && d.customer_id !== existing.customer_id) {
    const customer = d.customer_id ? db.prepare('SELECT id, name FROM customers WHERE id = ?').get(d.customer_id) : null;
    if (d.customer_id && !customer) throw badRequest('客户不存在');
    customerName = customer?.name || customerName;
  }
  const status = d.status !== undefined ? d.status : existing.status;
  const deliveredAt = status === 'delivered'
    ? (existing.delivered_at || d.delivered_at || new Date().toISOString().slice(0, 19).replace('T', ' '))
    : null;
  const tx = db.transaction(() => {
    db.prepare(`UPDATE logistics_shipments SET
      sales_order_id = ?, customer_id = ?, customer_name = ?, carrier = ?, tracking_no = ?,
      origin = ?, destination = ?, ship_date = ?, expected_date = ?, delivered_at = ?,
      status = ?, freight_cost = ?, notes = ?, updated_at = datetime('now') WHERE id = ?`).run(
      d.sales_order_id !== undefined ? (d.sales_order_id || null) : existing.sales_order_id,
      d.customer_id !== undefined ? d.customer_id : existing.customer_id,
      customerName,
      d.carrier !== undefined ? d.carrier : existing.carrier,
      d.tracking_no !== undefined ? d.tracking_no : existing.tracking_no,
      d.origin !== undefined ? d.origin : existing.origin,
      d.destination !== undefined ? d.destination : existing.destination,
      d.ship_date !== undefined ? d.ship_date : existing.ship_date,
      d.expected_date !== undefined ? d.expected_date : existing.expected_date,
      deliveredAt, status,
      d.freight_cost !== undefined ? toNumber(d.freight_cost) : existing.freight_cost,
      d.notes !== undefined ? d.notes : existing.notes,
      existing.id
    );
    if (Array.isArray(d.items)) {
      db.prepare('DELETE FROM logistics_shipment_items WHERE shipment_id = ?').run(existing.id);
      const insertItem = db.prepare('INSERT INTO logistics_shipment_items (id, shipment_id, product_id, product_name, quantity) VALUES (?, ?, ?, ?, ?)');
      for (const item of d.items) {
        if (!item.product_id || toNumber(item.quantity) <= 0) throw badRequest('发货明细的产品与数量不能为空');
        const product = db.prepare('SELECT id, name FROM products WHERE id = ?').get(item.product_id);
        if (!product) throw badRequest('发货明细中的产品不存在');
        insertItem.run(uuidv4(), existing.id, product.id, product.name, toNumber(item.quantity));
      }
    }
    if (status !== existing.status) {
      db.prepare(`INSERT INTO logistics_tracking_events (id, shipment_id, event_time, location, status, description)
        VALUES (?, ?, ?, ?, ?, ?)`).run(
        uuidv4(), existing.id, new Date().toISOString().slice(0, 19).replace('T', ' '),
        d.location || existing.destination || '运输节点', status, `状态更新为：${STATUS_LABELS[status] || status}`
      );
    }
    const updated = db.prepare('SELECT * FROM logistics_shipments WHERE id = ?').get(existing.id);
    syncSalesOrderForShipment(db, updated, req.user.id);
  });
  tx();
  return { id: existing.id, message: '物流单更新成功' };
}));

router.delete('/shipments/:id', auditLog('logistics', 'delete_shipment'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = db.prepare('SELECT id FROM logistics_shipments WHERE id = ? AND org_id = ?').get(req.params.id, orgId);
  if (!existing) throw badRequest('物流单不存在', 404);
  db.prepare('DELETE FROM logistics_tracking_events WHERE shipment_id = ?').run(existing.id);
  db.prepare('DELETE FROM logistics_shipment_items WHERE shipment_id = ?').run(existing.id);
  db.prepare('DELETE FROM logistics_shipments WHERE id = ?').run(existing.id);
  return { message: '物流单删除成功' };
}));

router.post('/shipments/:id/events', auditLog('logistics', 'add_tracking_event'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const shipment = db.prepare('SELECT * FROM logistics_shipments WHERE id = ? AND org_id = ?').get(req.params.id, orgId);
  if (!shipment) throw badRequest('物流单不存在', 404);
  const d = req.body || {};
  requireFields(d, ['description']);
  const status = d.status || shipment.status;
  const eventTime = d.event_time || new Date().toISOString().slice(0, 19).replace('T', ' ');
  db.prepare(`INSERT INTO logistics_tracking_events (id, shipment_id, event_time, location, status, description)
    VALUES (?, ?, ?, ?, ?, ?)`).run(uuidv4(), shipment.id, eventTime, d.location || null, status, d.description);
  if (d.status && d.status !== shipment.status) {
    const tx = db.transaction(() => {
      db.prepare("UPDATE logistics_shipments SET status = ?, delivered_at = CASE WHEN ? = 'delivered' THEN COALESCE(delivered_at, ?) ELSE NULL END, updated_at = datetime('now') WHERE id = ?")
        .run(status, status, eventTime, shipment.id);
      const updated = db.prepare('SELECT * FROM logistics_shipments WHERE id = ?').get(shipment.id);
      syncSalesOrderForShipment(db, updated, req.user.id);
    });
    tx();
  }
  return { message: '物流轨迹已更新' };
}));

module.exports = router;
