const express = require('express');
const { getDb } = require('../../database/db');
const { authenticate, requirePermission } = require('../../middleware/auth');
const { idempotency } = require('../../../../services/shared/src/middleware/idempotency');
const { INVENTORY, COMMON } = require('../../../../services/shared/src/errors');
const { publish } = require('../../utils/events');
const { v4: uuidv4 } = require('uuid');
const { parsePagination, paginate } = require('../../middleware/pagination');
const { paginationValidation, productValidation, supplierValidation } = require('../../middleware/validation');
const { auditLog } = require('../../middleware/audit');
const { orgContext } = require('../../middleware/org');
const { orgFilter, currentOrgId } = require('../../utils/org');
const { resolveCurrency, round2 } = require('../../utils/currency');

const router = express.Router();
router.use(authenticate, requirePermission('inventory'), orgContext);

// 写操作幂等保护（收货会改库存，重放会造成库存翻倍）
const idem = idempotency({ getDb });

// 供应商列表
router.get('/suppliers', paginationValidation, (req, res) => {
  const db = getDb();
  const { page, limit, offset } = parsePagination(req.query);
  const { search = '' } = req.query;
  let where = 'WHERE 1=1';
  const params = [];
  if (search) { where += ' AND (name LIKE ? OR contact_person LIKE ?)'; params.push(`%${search}%`, `%${search}%`); }
  where += ' AND org_id = ?'; params.push(currentOrgId(req));

  const total = db.prepare(`SELECT COUNT(*) as cnt FROM suppliers ${where}`).get(...params).cnt;
  const suppliers = db.prepare(`SELECT * FROM suppliers ${where} ORDER BY credit_rating, name LIMIT ? OFFSET ?`).all(...params, limit, offset);
  res.json(paginate(suppliers, total, page, limit));
});

router.post('/suppliers', supplierValidation.create, (req, res) => {
  const db = getDb();
  const d = req.body;
  const id = uuidv4();
  try {
    db.prepare(`INSERT INTO suppliers (id, name, contact_person, contact_phone, contact_email, address, category, credit_rating, payment_terms, notes, status, org_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(id, d.name, d.contact_person, d.contact_phone, d.contact_email, d.address, d.category, d.credit_rating || 'B', d.payment_terms || 'net30', d.notes, d.status || 'active', currentOrgId(req));
    res.json({ id, message: '供应商创建成功' });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

// 更新供应商
router.put('/suppliers/:id', supplierValidation.update, (req, res) => {
  const db = getDb();
  const d = req.body;
  try {
    const info = db.prepare(`UPDATE suppliers SET name=?, contact_person=?, contact_phone=?, contact_email=?, address=?, category=?, credit_rating=?, payment_terms=?, notes=?, status=?, updated_at=datetime('now') WHERE id=? AND org_id=?`
    ).run(d.name, d.contact_person, d.contact_phone, d.contact_email, d.address, d.category, d.credit_rating, d.payment_terms, d.notes, d.status, req.params.id, currentOrgId(req));
    if (!info.changes) return res.status(404).json({ error: '供应商不存在' });
    res.json({ message: '更新成功' });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

// 删除供应商
router.delete('/suppliers/:id', auditLog('inventory', 'delete_supplier', { getTargetId: (req) => req.params.id }), (req, res) => {
  const db = getDb();
  try {
    const info = db.prepare('DELETE FROM suppliers WHERE id = ? AND org_id = ?').run(req.params.id, currentOrgId(req));
    if (!info.changes) return res.status(404).json({ error: '供应商不存在' });
    res.json({ message: '删除成功' });
  } catch { res.status(400).json({ error: '删除失败，该供应商可能有关联数据' }); }
});

// 产品列表
router.get('/products', paginationValidation, (req, res) => {
  const db = getDb();
  const { page, limit, offset } = parsePagination(req.query);
  const { search = '', category = '', low_stock = '' } = req.query;
  let where = 'WHERE 1=1';
  const params = [];
  if (search) { where += ' AND (p.name LIKE ? OR p.code LIKE ?)'; params.push(`%${search}%`, `%${search}%`); }
  if (category) { where += ' AND p.category = ?'; params.push(category); }
  if (low_stock === '1') { where += ' AND p.stock_qty <= p.min_stock'; }
  const org = orgFilter(req, 'p');
  where += org.sql; params.push(...org.params);

  const total = db.prepare(`SELECT COUNT(*) as cnt FROM products p ${where}`).get(...params).cnt;
  const products = db.prepare(`
    SELECT p.*, s.name as supplier_name FROM products p
    LEFT JOIN suppliers s ON p.supplier_id = s.id
    ${where} ORDER BY p.code LIMIT ? OFFSET ?
  `).all(...params, limit, offset);
  res.json(paginate(products, total, page, limit));
});

router.post('/products', productValidation.create, (req, res) => {
  const db = getDb();
  const d = req.body;
  const id = uuidv4();
  try {
    db.prepare(`INSERT INTO products (id, code, name, category, unit, cost_price, sale_price, stock_qty, min_stock, max_stock, supplier_id, description, org_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(id, d.code, d.name, d.category, d.unit || '件', d.cost_price || 0, d.sale_price || 0, d.stock_qty || 0, d.min_stock || 10, d.max_stock || 1000, d.supplier_id, d.description, currentOrgId(req));
    res.json({ id, message: '产品创建成功' });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

router.put('/products/:id', productValidation.update, (req, res) => {
  const db = getDb();
  const d = req.body;
  const info = db.prepare(`UPDATE products SET name=?, category=?, unit=?, cost_price=?, sale_price=?, min_stock=?, max_stock=?, status=?, updated_at=datetime('now') WHERE id=? AND org_id=?`
  ).run(d.name, d.category, d.unit, d.cost_price, d.sale_price, d.min_stock, d.max_stock, d.status, req.params.id, currentOrgId(req));
  if (!info.changes) return res.status(404).json({ error: '产品不存在' });
  res.json({ message: '更新成功' });
});

// 采购订单 - 使用 JOIN 避免 N+1 查询
router.get('/purchase-orders', paginationValidation, (req, res) => {
  const db = getDb();
  const { page, limit, offset } = parsePagination(req.query);
  const { status = '', search = '' } = req.query;
  let where = 'WHERE 1=1';
  const params = [];
  if (status) { where += ' AND po.status = ?'; params.push(status); }
  if (search) { where += ' AND (po.order_no LIKE ? OR s.name LIKE ?)'; params.push(`%${search}%`, `%${search}%`); }
  const org = orgFilter(req, 'po');
  where += org.sql; params.push(...org.params);

  const total = db.prepare(`SELECT COUNT(*) as cnt FROM purchase_orders po LEFT JOIN suppliers s ON po.supplier_id = s.id ${where}`).get(...params).cnt;
  
  // 先分页取当前页订单（只 JOIN 供应商/用户，不聚合明细），再按当前页 id 批量取明细。
  // 避免对全表 GROUP BY 聚合后才 LIMIT —— 十万级订单下该写法需先聚合全部明细再排序截断。
  const rows = db.prepare(`
    SELECT po.*, s.name as supplier_name, u.full_name as creator_name
    FROM purchase_orders po
    LEFT JOIN suppliers s ON po.supplier_id = s.id
    LEFT JOIN users u ON po.created_by = u.id
    ${where}
    ORDER BY po.created_at DESC
    LIMIT ? OFFSET ?
  `).all(...params, limit, offset);

  const itemsByOrder = new Map();
  if (rows.length > 0) {
    const ids = rows.map(o => o.id);
    const placeholders = ids.map(() => '?').join(',');
    const itemRows = db.prepare(`
      SELECT poi.order_id, poi.id, poi.product_id, poi.quantity, poi.unit_price, poi.amount,
             p.name as product_name, p.unit
      FROM purchase_order_items poi
      LEFT JOIN products p ON poi.product_id = p.id
      WHERE poi.order_id IN (${placeholders})
    `).all(...ids);
    for (const { order_id, ...item } of itemRows) {
      if (!itemsByOrder.has(order_id)) itemsByOrder.set(order_id, []);
      itemsByOrder.get(order_id).push(item);
    }
  }

  const result = rows.map(o => ({ ...o, items: itemsByOrder.get(o.id) || [] }));

  res.json(paginate(result, total, page, limit));
});

router.post('/purchase-orders', idem, (req, res) => {
  const db = getDb();
  const d = req.body;

  // 明细校验：空明细、缺产品、数量或单价非正数都会让入库数字失真
  const items = Array.isArray(d.items) ? d.items : [];
  if (items.length === 0) {
    return res.status(INVENTORY.PURCHASE_ORDER_EMPTY_ITEMS.status).json(INVENTORY.PURCHASE_ORDER_EMPTY_ITEMS.toJSON());
  }
  if (!d.supplier_id) {
    return res.status(COMMON.INVALID_PARAM.status).json({ error: '必须选择供应商', code: COMMON.INVALID_PARAM.code });
  }
  for (const item of items) {
    if (!item.product_id) {
      return res.status(COMMON.INVALID_PARAM.status).json({ error: '每条明细必须选择产品', code: COMMON.INVALID_PARAM.code });
    }
    const qty = Number(item.quantity);
    const price = Number(item.unit_price);
    if (!Number.isFinite(qty) || qty <= 0 || !Number.isFinite(price) || price < 0) {
      return res.status(INVENTORY.PURCHASE_ORDER_INVALID_ITEM.status).json(INVENTORY.PURCHASE_ORDER_INVALID_ITEM.toJSON());
    }
  }

  const id = uuidv4();
  const orderNo = 'PO' + new Date().toISOString().slice(0, 10).replace(/-/g, '') + String(Date.now()).slice(-3);
  const totalAmount = items.reduce((s, i) => s + Number(i.quantity) * Number(i.unit_price), 0);
  const { currency, exchangeRate, error: currencyError } = resolveCurrency(d.currency, db);
  if (currencyError) {
    return res.status(COMMON.INVALID_PARAM.status).json({ error: currencyError, code: COMMON.INVALID_PARAM.code });
  }
  const baseTotal = round2(totalAmount * exchangeRate);

  const insertOrder = db.transaction(() => {
    db.prepare(`INSERT INTO purchase_orders (id, order_no, supplier_id, total_amount, status, order_date, expected_date, created_by, notes, org_id, currency, exchange_rate, base_total)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(id, orderNo, d.supplier_id, totalAmount, 'draft', d.order_date || new Date().toISOString().slice(0, 10), d.expected_date, req.user.id, d.notes, currentOrgId(req), currency, exchangeRate, baseTotal);
    for (const item of items) {
      db.prepare(`INSERT INTO purchase_order_items (id, order_id, product_id, quantity, unit_price, amount) VALUES (?, ?, ?, ?, ?, ?)`
      ).run(uuidv4(), id, item.product_id, Number(item.quantity), Number(item.unit_price), Number(item.quantity) * Number(item.unit_price));
    }
  });
  insertOrder();
  res.json({ id, order_no: orderNo, currency, exchange_rate: exchangeRate, base_total: baseTotal, message: '采购订单创建成功' });
});

// 采购订单状态机：只允许单向推进，避免"已收货"退回后被再次收货造成库存重复增加。
// 状态链与前端、BI 统计保持一致：draft → (pending) → approved → received。
// draft 也允许直接收货：轻量 ERP 常见小单不区分审批环节；
// 关键不变量是 received / cancelled 为终态，不可再变更。
const PO_TRANSITIONS = {
  draft: ['pending', 'approved', 'received', 'cancelled'],
  pending: ['approved', 'cancelled'],
  approved: ['received', 'cancelled'],
  received: [],          // 终态：已入库
  cancelled: [],         // 终态
};

// 更新采购订单状态（收货会写库存流水，必须幂等）
router.put('/purchase-orders/:id/status', idem, (req, res) => {
  const db = getDb();
  const { status } = req.body;
  const order = db.prepare('SELECT id, order_no, status FROM purchase_orders WHERE id = ? AND org_id = ?').get(req.params.id, currentOrgId(req));
  if (!order) return res.status(INVENTORY.PURCHASE_ORDER_NOT_EXISTS.status).json(INVENTORY.PURCHASE_ORDER_NOT_EXISTS.toJSON());

  // 幂等重放：同一目标状态重复提交视为成功但不重复生效
  // （幂等键已覆盖 HTTP 层重放，这里兜住"换 key 但重复点击"的情况）
  if (order.status === status) {
    return res.json({ message: '状态未变化', status });
  }

  const allowed = PO_TRANSITIONS[order.status] || [];
  if (!allowed.includes(status)) {
    return res.status(INVENTORY.PURCHASE_ORDER_INVALID_STATUS.status).json({
      ...INVENTORY.PURCHASE_ORDER_INVALID_STATUS.toJSON(),
      error: `采购订单当前状态为 ${order.status}，不能变更为 ${status}`,
      from: order.status,
      to: status,
      allowed,
    });
  }

  let receivedItems = [];
  // 收货：改状态与加库存放在同一事务里，避免加了一半库存而订单状态没更新
  const applyStatus = db.transaction(() => {
    db.prepare('UPDATE purchase_orders SET status = ? WHERE id = ?').run(status, req.params.id);
    if (status !== 'received') return;

    const items = db.prepare('SELECT * FROM purchase_order_items WHERE order_id = ?').all(req.params.id);
    for (const item of items) {
      const prod = db.prepare('SELECT stock_qty FROM products WHERE id = ?').get(item.product_id);
      if (!prod) continue; // 产品已被删除：跳过而不是静默写入坏流水
      const newQty = prod.stock_qty + item.quantity;
      db.prepare('UPDATE products SET stock_qty = ?, updated_at = datetime(\'now\') WHERE id = ?').run(newQty, item.product_id);
      db.prepare(`INSERT INTO inventory_transactions (id, product_id, type, quantity, before_qty, after_qty, reference_id, reference_type, operator_id)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(uuidv4(), item.product_id, 'in', item.quantity, prod.stock_qty, newQty, req.params.id, 'purchase_order', req.user.id);
      receivedItems.push({ product_id: item.product_id, quantity: item.quantity, before_qty: prod.stock_qty, after_qty: newQty });
    }
  });
  applyStatus();

  // 事务性写入完成后发布领域事件（订阅者：缓存失效、Webhook 等）
  if (status === 'received') {
    publish('inventory.purchase_order.received', {
      order_id: req.params.id,
      order_no: order.order_no,
      items: receivedItems,
    }, { actorId: req.user?.id });
  }
  res.json({ message: '状态更新成功', status });
});

// 库存统计
// 兼容旧路径 /api/inventory/inventory/stats（历史调用方与测试），规范路径为 /api/inventory/stats
router.get(['/stats', '/inventory/stats'], (req, res) => {
  try {
    const db = getDb();
    const orgId = currentOrgId(req);
    const totalProducts = db.prepare("SELECT COUNT(*) as cnt FROM products WHERE status='active' AND org_id = ?").get(orgId).cnt;
    const lowStock = db.prepare("SELECT COUNT(*) as cnt FROM products WHERE stock_qty <= min_stock AND status='active' AND org_id = ?").get(orgId).cnt;
    const totalValue = db.prepare("SELECT SUM(stock_qty * cost_price) as val FROM products WHERE status='active' AND org_id = ?").get(orgId).val || 0;
    const totalSuppliers = db.prepare("SELECT COUNT(*) as cnt FROM suppliers WHERE status='active' AND org_id = ?").get(orgId).cnt;
    const categoryStats = db.prepare("SELECT category, COUNT(*) as count, SUM(stock_qty) as total_qty, SUM(stock_qty * cost_price) as total_value FROM products WHERE status='active' AND org_id = ? GROUP BY category").all(orgId);
    const recentTx = db.prepare(`
      SELECT it.*, p.name as product_name, u.full_name as operator_name
      FROM inventory_transactions it JOIN products p ON it.product_id = p.id
      LEFT JOIN users u ON it.operator_id = u.id WHERE p.org_id = ? ORDER BY it.created_at DESC LIMIT 20
    `).all(orgId);
    res.json({ totalProducts, lowStock, totalValue: Math.round(totalValue), totalSuppliers, categoryStats, recentTx });
  } catch (e) { res.status(500).json({ error: '获取库存统计失败: ' + e.message }); }
});

module.exports = router;
