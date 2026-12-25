/**
 * 销售订单 —— 采购侧的对称实现，补齐销售业务闭环
 *
 * 业务链路：销售订单 → 确认 → 出库（扣库存 + 写流水）→ 开票（应收）→ 收款核销
 *
 * 关键不变量：
 *  - 状态单向推进，shipped / closed / cancelled 为终态，不可回退
 *    （回退后再次出库会造成库存重复扣减，与采购收货的坑同源）
 *  - 出库时校验库存，不足则整单回滚，不允许部分出库留下脏数据
 *  - 改状态、扣库存、写流水在同一事务内，避免"扣了库存但订单没更新"
 */
const express = require('express');
const { getDb } = require('../../database/db');
const { authenticate, requirePermission } = require('../../middleware/auth');
const { idempotency } = require('../../../../services/shared/src/middleware/idempotency');
const { INVENTORY, FINANCE, COMMON } = require('../../../../services/shared/src/errors');
const { publish } = require('../../utils/events');
const { scopeFilter, guardRow } = require('../../utils/scope');
const { v4: uuidv4 } = require('uuid');
const { parsePagination, paginate } = require('../../middleware/pagination');
const { auditLog } = require('../../middleware/audit');
const { orgContext } = require('../../middleware/org');
const { orgFilter, currentOrgId } = require('../../utils/org');
const { resolveCurrency, round2 } = require('../../utils/currency');

const router = express.Router();
// 销售订单属于销售侧业务，挂在 crm 权限下（销售经理默认拥有该权限）
router.use(authenticate, requirePermission('crm'), orgContext);

const idem = idempotency({ getDb });

// 状态机：draft → (pending) → confirmed → shipped → closed；closed/cancelled 为终态
// draft 允许直接发货：小单常不区分审批环节（与采购侧一致）；
// 关键不变量是 shipped 之后不可回退，否则再次发货会重复扣库存。
const SO_TRANSITIONS = {
  draft: ['pending', 'confirmed', 'shipped', 'cancelled'],
  pending: ['confirmed', 'cancelled'],
  confirmed: ['shipped', 'cancelled'],
  shipped: ['closed'],
  closed: [],
  cancelled: [],
};

/** 订单号：SO + 日期 + 尾号 */
function nextOrderNo(prefix = 'SO') {
  return prefix + new Date().toISOString().slice(0, 10).replace(/-/g, '') + String(Date.now()).slice(-4);
}

/** 校验明细：数量与单价必须为正，产品必须存在 */
function validateItems(db, items, orgId) {
  if (!Array.isArray(items) || items.length === 0) {
    return { error: INVENTORY.SALES_ORDER_EMPTY_ITEMS.toJSON() };
  }
  for (const item of items) {
    if (!item.product_id) {
      return { error: { error: '每条明细必须选择产品', code: COMMON.INVALID_PARAM.code } };
    }
    const qty = Number(item.quantity);
    const price = Number(item.unit_price);
    if (!Number.isFinite(qty) || qty <= 0 || !Number.isFinite(price) || price < 0) {
      return { error: INVENTORY.SALES_ORDER_INVALID_ITEM.toJSON() };
    }
    if (!db.prepare('SELECT id FROM products WHERE id = ? AND org_id = ?').get(item.product_id, orgId)) {
      return { error: { error: '明细中的产品不存在，请重新选择', code: COMMON.INVALID_PARAM.code } };
    }
  }
  return { items };
}

// 销售订单列表（按创建人做数据范围）
router.get('/sales-orders', (req, res) => {
  try {
    const db = getDb();
    const { page, limit, offset } = parsePagination(req.query);
    const { status = '', customer_id = '', search = '' } = req.query;
    let where = 'WHERE 1=1';
    const params = [];
    if (status) { where += ' AND so.status = ?'; params.push(status); }
    if (customer_id) { where += ' AND so.customer_id = ?'; params.push(customer_id); }
    if (search) { where += ' AND (so.order_no LIKE ? OR c.name LIKE ?)'; params.push(`%${search}%`, `%${search}%`); }
    const org = orgFilter(req, 'so');
    where += org.sql; params.push(...org.params);

    const scope = scopeFilter(req, { ownerColumns: 'so.created_by' });
    const total = db.prepare(`SELECT COUNT(*) as cnt FROM sales_orders so LEFT JOIN customers c ON so.customer_id = c.id ${where}${scope.sql}`)
      .get(...params, ...scope.params).cnt;

    // 先分页取当前页订单（只 JOIN 客户/用户，不聚合明细），
    // 再按当前页订单 id 批量取明细。避免对全表做 GROUP BY 聚合后才 LIMIT —— 十万级
    // 订单下后者需先把全部订单与其明细聚合完再排序截断，实测 P95 超过 300ms。
    const rows = db.prepare(`
      SELECT so.*, c.name as customer_name, u.full_name as creator_name
      FROM sales_orders so
      LEFT JOIN customers c ON so.customer_id = c.id
      LEFT JOIN users u ON so.created_by = u.id
      ${where}${scope.sql}
      ORDER BY so.created_at DESC
      LIMIT ? OFFSET ?
    `).all(...params, ...scope.params, limit, offset);

    // 批量取当前页订单的明细（一页最多 limit 个订单，IN 列表很小）
    const itemsByOrder = new Map();
    if (rows.length > 0) {
      const ids = rows.map(o => o.id);
      const placeholders = ids.map(() => '?').join(',');
      const itemRows = db.prepare(`
        SELECT soi.order_id, soi.id, soi.product_id, soi.quantity, soi.unit_price, soi.amount,
               p.name as product_name, p.unit
        FROM sales_order_items soi
        LEFT JOIN products p ON soi.product_id = p.id
        WHERE soi.order_id IN (${placeholders})
      `).all(...ids);
      for (const { order_id, ...item } of itemRows) {
        if (!itemsByOrder.has(order_id)) itemsByOrder.set(order_id, []);
        itemsByOrder.get(order_id).push(item);
      }
    }

    const result = rows.map(o => ({ ...o, items: itemsByOrder.get(o.id) || [] }));
    res.json(paginate(result, total, page, limit));
  } catch (e) { res.status(500).json({ error: '获取销售订单失败: ' + e.message }); }
});

// 单个销售订单详情
router.get('/sales-orders/:id', (req, res) => {
  const db = getDb();
  const scope = scopeFilter(req, { ownerColumns: 'so.created_by', orgColumn: 'so.org_id' });
  const order = db.prepare(`
    SELECT so.*, c.name as customer_name, u.full_name as creator_name
    FROM sales_orders so
    LEFT JOIN customers c ON so.customer_id = c.id
    LEFT JOIN users u ON so.created_by = u.id
    WHERE so.id = ?${scope.sql}
  `).get(req.params.id, ...scope.params);
  if (!order) return res.status(INVENTORY.SALES_ORDER_NOT_EXISTS.status).json(INVENTORY.SALES_ORDER_NOT_EXISTS.toJSON());
  order.items = db.prepare(`
    SELECT soi.*, p.name as product_name, p.unit FROM sales_order_items soi
    LEFT JOIN products p ON soi.product_id = p.id WHERE soi.order_id = ?
  `).all(req.params.id);
  res.json(order);
});

// 创建销售订单
router.post('/sales-orders', idem, auditLog('inventory', 'create_sales_order'), (req, res) => {
  const db = getDb();
  const d = req.body;

  if (!d.customer_id) {
    return res.status(INVENTORY.SALES_ORDER_MISSING_CUSTOMER.status).json(INVENTORY.SALES_ORDER_MISSING_CUSTOMER.toJSON());
  }
  const orgId = currentOrgId(req);
  if (!db.prepare('SELECT id FROM customers WHERE id = ? AND org_id = ?').get(d.customer_id, orgId)) {
    return res.status(COMMON.INVALID_PARAM.status).json({ error: '所选客户不存在，请重新选择', code: COMMON.INVALID_PARAM.code });
  }
  const { items, error } = validateItems(db, d.items, orgId);
  if (error) {
    const status = error.status || COMMON.INVALID_PARAM.status;
    return res.status(status).json(error);
  }
  const { currency, exchangeRate, error: currencyError } = resolveCurrency(d.currency, db);
  if (currencyError) {
    return res.status(COMMON.INVALID_PARAM.status).json({ error: currencyError, code: COMMON.INVALID_PARAM.code });
  }

  const id = uuidv4();
  const orderNo = nextOrderNo();
  const totalAmount = items.reduce((s, i) => s + Number(i.quantity) * Number(i.unit_price), 0);
  const baseTotal = round2(totalAmount * exchangeRate);

  const create = db.transaction(() => {
    db.prepare(`INSERT INTO sales_orders (id, order_no, customer_id, total_amount, status, order_date, expected_date, created_by, notes, org_id, currency, exchange_rate, base_total)
      VALUES (?, ?, ?, ?, 'draft', ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      id, orderNo, d.customer_id, totalAmount,
      d.order_date || new Date().toISOString().slice(0, 10), d.expected_date || null, req.user.id, d.notes || null,
      orgId, currency, exchangeRate, baseTotal
    );
    const insItem = db.prepare('INSERT INTO sales_order_items (id, order_id, product_id, quantity, unit_price, amount) VALUES (?, ?, ?, ?, ?, ?)');
    for (const item of items) {
      insItem.run(uuidv4(), id, item.product_id, Number(item.quantity), Number(item.unit_price), Number(item.quantity) * Number(item.unit_price));
    }
  });
  create();

  publish('sales.order.created', { id, order_no: orderNo, customer_id: d.customer_id, total_amount: totalAmount, currency, base_total: baseTotal }, { actorId: req.user?.id });
  res.json({ id, order_no: orderNo, total_amount: totalAmount, currency, exchange_rate: exchangeRate, base_total: baseTotal, message: '销售订单创建成功' });
});

// 更新销售订单状态（shipped 会出库扣减库存）
router.put('/sales-orders/:id/status', idem, (req, res) => {
  const db = getDb();
  const { status } = req.body;

  // 行级授权：列表按创建人过滤了，写接口也必须同样过滤，
  // 否则「仅本人」角色的用户可以直接改别人订单的状态（含发货扣库存）。
  const order = guardRow(req, res, {
    table: 'sales_orders',
    id: req.params.id,
    columns: 'id, order_no, status, customer_id',
    ownerColumns: 'created_by',
    orgColumn: 's.org_id',
  });
  if (!order) return;

  // 幂等重放：目标状态与当前一致，视为成功但不重复生效（不会重复扣库存）
  if (order.status === status) {
    return res.json({ message: '状态未变化', status });
  }

  const allowed = SO_TRANSITIONS[order.status] || [];
  if (!allowed.includes(status)) {
    return res.status(INVENTORY.SALES_ORDER_INVALID_STATUS.status).json({
      ...INVENTORY.SALES_ORDER_INVALID_STATUS.toJSON(),
      error: `销售订单当前状态为 ${order.status}，不能变更为 ${status}`,
      from: order.status,
      to: status,
      allowed,
    });
  }

  // 出库前先整体校验库存：任一产品不足则整单拒绝，避免部分出库
  let shippedItems = [];
  if (status === 'shipped') {
    const items = db.prepare('SELECT * FROM sales_order_items WHERE order_id = ?').all(req.params.id);
    if (items.length === 0) {
      return res.status(INVENTORY.SALES_ORDER_EMPTY_ITEMS.status).json(INVENTORY.SALES_ORDER_EMPTY_ITEMS.toJSON());
    }
    for (const item of items) {
      const prod = db.prepare('SELECT id, name, stock_qty FROM products WHERE id = ?').get(item.product_id);
      if (!prod) {
        return res.status(COMMON.INVALID_PARAM.status).json({ error: `明细产品不存在（${item.product_id}），无法出库`, code: COMMON.INVALID_PARAM.code });
      }
      if (prod.stock_qty < item.quantity) {
        return res.status(INVENTORY.SALES_ORDER_INSUFFICIENT_STOCK.status).json({
          ...INVENTORY.SALES_ORDER_INSUFFICIENT_STOCK.toJSON(),
          error: `产品「${prod.name}」库存不足：现有 ${prod.stock_qty}，需要 ${item.quantity}`,
          product_id: prod.id,
          available: prod.stock_qty,
          required: item.quantity,
        });
      }
    }
  }

  // 改状态与扣库存放在同一事务：要么都成功，要么都回滚
  const apply = db.transaction(() => {
    const sets = ['status = ?'];
    const values = [status];
    if (status === 'shipped') {
      sets.push("shipped_at = datetime('now')");
    }
    db.prepare(`UPDATE sales_orders SET ${sets.join(', ')} WHERE id = ?`).run(...values, req.params.id);

    if (status !== 'shipped') return;
    const items = db.prepare('SELECT * FROM sales_order_items WHERE order_id = ?').all(req.params.id);
    for (const item of items) {
      const prod = db.prepare('SELECT stock_qty FROM products WHERE id = ?').get(item.product_id);
      const newQty = prod.stock_qty - item.quantity;
      db.prepare("UPDATE products SET stock_qty = ?, updated_at = datetime('now') WHERE id = ?").run(newQty, item.product_id);
      db.prepare(`INSERT INTO inventory_transactions (id, product_id, type, quantity, before_qty, after_qty, reference_id, reference_type, operator_id)
        VALUES (?, ?, 'out', ?, ?, ?, ?, 'sales_order', ?)`).run(
        uuidv4(), item.product_id, item.quantity, prod.stock_qty, newQty, req.params.id, req.user.id
      );
      shippedItems.push({ product_id: item.product_id, quantity: item.quantity, before_qty: prod.stock_qty, after_qty: newQty });
    }
  });
  apply();

  if (status === 'shipped') {
    publish('sales.order.shipped', {
      order_id: req.params.id,
      order_no: order.order_no,
      customer_id: order.customer_id,
      items: shippedItems,
    }, { actorId: req.user?.id });
  }
  res.json({ message: '状态更新成功', status });
});

// 销售订单开票：生成关联该订单的应收发票
router.post('/sales-orders/:id/invoice', idem, auditLog('finance', 'invoice_sales_order', { getTargetId: (req) => req.params.id }), (req, res) => {
  const db = getDb();

  // 开票会产生真实应收账款，同样需要行级授权，不能只靠列表过滤
  const order = guardRow(req, res, { table: 'sales_orders', id: req.params.id, ownerColumns: 'created_by', orgColumn: 's.org_id' });
  if (!order) return;

  // 只有已发货的订单才开票（未发货就开票会导致"票货不符"）
  if (order.status !== 'shipped' && order.status !== 'closed') {
    return res.status(INVENTORY.SALES_ORDER_INVALID_STATUS.status).json({
      ...INVENTORY.SALES_ORDER_INVALID_STATUS.toJSON(),
      error: '只有已发货的销售订单才能开票',
      from: order.status,
    });
  }

  // 同一订单只能开一次票，避免重复确认收入
  const existing = db.prepare("SELECT id, invoice_no FROM invoices WHERE order_ref_id = ? AND type = 'sales'").get(order.id);
  if (existing) {
    return res.status(INVENTORY.SALES_ORDER_ALREADY_INVOICED.status).json({
      ...INVENTORY.SALES_ORDER_ALREADY_INVOICED.toJSON(),
      invoice_id: existing.id,
      invoice_no: existing.invoice_no,
    });
  }

  const taxRate = req.body.tax_rate === undefined || req.body.tax_rate === null || req.body.tax_rate === ''
    ? 0.13
    : Number(req.body.tax_rate);
  if (!Number.isFinite(taxRate) || taxRate < 0) {
    return res.status(FINANCE.INVOICE_INVALID_TAX_RATE.status).json(FINANCE.INVOICE_INVALID_TAX_RATE.toJSON());
  }

  const amount = Number(order.total_amount) || 0;
  if (amount <= 0) {
    return res.status(FINANCE.INVOICE_INVALID_AMOUNT.status).json(FINANCE.INVOICE_INVALID_AMOUNT.toJSON());
  }
  const tax = Math.round(amount * taxRate * 100) / 100;
  const total = Math.round((amount + tax) * 100) / 100;
  const currency = order.currency || 'CNY';
  const exchangeRate = Number(order.exchange_rate) || 1;
  const baseTotal = round2(total * exchangeRate);
  const id = uuidv4();
  const invNo = 'AR' + new Date().toISOString().slice(0, 10).replace(/-/g, '') + String(Date.now()).slice(-4);

  db.prepare(`INSERT INTO invoices (id, invoice_no, type, customer_id, amount, tax, total, due_date, status, notes, created_by, order_ref_id, org_id, currency, exchange_rate, base_total)
    VALUES (?, ?, 'sales', ?, ?, ?, ?, ?, 'unpaid', ?, ?, ?, ?, ?, ?, ?)`).run(
    id, invNo, order.customer_id, amount, tax, total,
    req.body.due_date || null, `销售订单 ${order.order_no} 开票`, req.user?.id || null, order.id,
    currentOrgId(req), currency, exchangeRate, baseTotal
  );

  publish('finance.invoice.created', { id, invoice_no: invNo, type: 'sales', amount, total, currency, base_total: baseTotal, order_id: order.id }, { actorId: req.user?.id });
  res.json({ id, invoice_no: invNo, total, currency, exchange_rate: exchangeRate, base_total: baseTotal, message: '开票成功' });
});

module.exports = router;
