/**
 * AI 行动中心
 *
 * 把洞察转化为可审批、可执行、可追溯的行动：
 *   - replenish            低库存 → 生成 draft 采购单（按供应商分组）
 *   - notify_overdue       逾期应收 → 通知财务负责人催收
 *   - notify_stale_orders  滞留销售订单 → 通知销售跟进
 *
 * 所有行动都记录在 ai_actions 表，支持待审批 / 已执行 / 已拒绝状态，
 * 执行结果写审计日志并发布领域事件（可被 Webhook 订阅）。
 */
const { v4: uuidv4 } = require('uuid');
const { publish } = require('../../utils/events');
const { logAudit } = require('../../middleware/audit');
const { scopeFilter } = require('../../utils/scope');

const ACTION_TYPES = {
  replenish: { module: 'inventory', label: '智能补货', icon: 'fa-solid fa-boxes-stacked' },
  notify_overdue: { module: 'finance', label: '应收催收', icon: 'fa-solid fa-file-invoice-dollar' },
  notify_stale_orders: { module: 'crm', label: '订单跟进', icon: 'fa-solid fa-clock' },
};

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

function hasModuleAccess(authz, module) {
  if (!authz) return false;
  if (authz.isSuperAdmin) return true;
  return (authz.permissions || []).some(p => p === '*' || p === module || p === `${module}.*`);
}

function dateOffset(days) {
  const d = new Date(Date.now() + days * 86400000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function httpError(status, message, code) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  return err;
}

function safeParse(value, fallback) {
  try {
    const parsed = typeof value === 'string' ? JSON.parse(value) : value;
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

function serializeAction(row) {
  if (!row) return null;
  return {
    id: row.id,
    type: row.type,
    module: row.module,
    typeLabel: ACTION_TYPES[row.type]?.label || row.type,
    icon: ACTION_TYPES[row.type]?.icon || 'fa-solid fa-bolt',
    title: row.title,
    summary: row.summary,
    payload: safeParse(row.payload, {}),
    status: row.status,
    requested_by: row.requested_by,
    requester_name: row.requester_name || null,
    decided_by: row.decided_by,
    decider_name: row.decider_name || null,
    decided_at: row.decided_at,
    decision_note: row.decision_note,
    result: safeParse(row.result, null),
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

/** 低库存补货：按供应商分组生成 draft 采购单（直接执行与审批执行共用） */
function createReplenishOrders(db, { productIds = null, userId = null } = {}) {
  const rows = db.prepare(
    `SELECT p.id, p.code, p.name, p.unit, p.stock_qty, p.min_stock, p.max_stock, p.cost_price, p.supplier_id,
            s.name AS supplier_name
     FROM products p LEFT JOIN suppliers s ON s.id = p.supplier_id
     WHERE p.status = 'active' AND p.stock_qty <= p.min_stock
     ORDER BY (p.stock_qty - p.min_stock) ASC`
  ).all();

  const candidates = Array.isArray(productIds) && productIds.length > 0
    ? rows.filter(r => productIds.includes(r.id))
    : rows;

  const skipped = [];
  const bySupplier = new Map();
  for (const p of candidates) {
    if (!p.supplier_id) {
      skipped.push({ id: p.id, code: p.code, name: p.name, reason: '未关联供应商' });
      continue;
    }
    const target = Math.max(p.min_stock * 2, p.min_stock + 1);
    const cap = p.max_stock > 0 ? Math.min(target, p.max_stock) : target;
    const quantity = Math.max(1, Math.ceil(cap - p.stock_qty));
    const unitPrice = Number(p.cost_price) || 0;
    if (!bySupplier.has(p.supplier_id)) {
      bySupplier.set(p.supplier_id, { supplier_id: p.supplier_id, supplier_name: p.supplier_name, items: [] });
    }
    bySupplier.get(p.supplier_id).items.push({
      product_id: p.id, code: p.code, name: p.name, unit: p.unit,
      quantity, unit_price: unitPrice, amount: round2(quantity * unitPrice),
    });
  }

  if (bySupplier.size === 0) {
    return { created: [], skipped, totalAmount: 0, message: '没有可生成采购草稿的低库存产品' };
  }

  const today = dateOffset(0);
  const expected = dateOffset(7);
  const stamp = today.replace(/-/g, '');
  const created = [];
  const insertOrder = db.prepare(
    `INSERT INTO purchase_orders (id, order_no, supplier_id, total_amount, status, order_date, expected_date, created_by, notes)
     VALUES (?, ?, ?, ?, 'draft', ?, ?, ?, ?)`
  );
  const insertItem = db.prepare(
    `INSERT INTO purchase_order_items (id, order_id, product_id, quantity, unit_price, amount)
     VALUES (?, ?, ?, ?, ?, ?)`
  );

  const run = db.transaction(() => {
    let seq = 1;
    for (const group of bySupplier.values()) {
      let orderNo = `PO${stamp}${String(seq).padStart(3, '0')}`;
      while (db.prepare('SELECT 1 FROM purchase_orders WHERE order_no = ?').get(orderNo)) {
        seq += 1;
        orderNo = `PO${stamp}${String(seq).padStart(3, '0')}`;
      }
      seq += 1;
      const totalAmount = round2(group.items.reduce((a, it) => a + it.amount, 0));
      const orderId = uuidv4();
      insertOrder.run(orderId, orderNo, group.supplier_id, totalAmount, today, expected, userId, 'AI 智能补货建议自动生成');
      for (const it of group.items) {
        insertItem.run(uuidv4(), orderId, it.product_id, it.quantity, it.unit_price, it.amount);
      }
      created.push({
        id: orderId,
        order_no: orderNo,
        supplier_id: group.supplier_id,
        supplier_name: group.supplier_name,
        total_amount: totalAmount,
        items: group.items,
      });
    }
  });
  run();

  const totalAmount = round2(created.reduce((a, o) => a + o.total_amount, 0));
  return {
    created,
    skipped,
    totalAmount,
    message: `已生成 ${created.length} 张采购草稿`,
  };
}

function queryOverdueInvoices(db, req) {
  const s = scopeFilter(req, { ownerColumns: 'i.created_by', orgColumn: 'i.org_id' });
  const totals = db.prepare(
    `SELECT COALESCE(SUM(i.total - i.paid_amount), 0) AS amount, COUNT(*) AS count
     FROM invoices i WHERE i.type = 'sales' AND i.status != 'paid'
       AND i.due_date IS NOT NULL AND i.due_date < date('now')${s.sql}`
  ).get(...s.params);
  const debtors = db.prepare(
    `SELECT c.name, COALESCE(SUM(i.total - i.paid_amount), 0) AS amount
     FROM invoices i JOIN customers c ON c.id = i.customer_id
     WHERE i.type = 'sales' AND i.status != 'paid'
       AND i.due_date IS NOT NULL AND i.due_date < date('now')${s.sql}
     GROUP BY c.id ORDER BY amount DESC LIMIT 3`
  ).all(...s.params);
  return { amount: round2(totals.amount), count: totals.count, debtors };
}

function queryStaleOrders(db, req) {
  const s = scopeFilter(req, { ownerColumns: 'so.created_by', orgColumn: 'so.org_id' });
  const rows = db.prepare(
    `SELECT so.order_no, so.total_amount, so.created_by, c.name AS customer_name
     FROM sales_orders so LEFT JOIN customers c ON c.id = so.customer_id
     WHERE so.status IN ('draft', 'confirmed') AND so.created_at < datetime('now', '-7 days')${s.sql}
     ORDER BY so.created_at ASC LIMIT 10`
  ).all(...s.params);
  return {
    count: rows.length,
    amount: round2(rows.reduce((a, r) => a + (r.total_amount || 0), 0)),
    orders: rows,
  };
}

function buildPreview(db, req, type) {
  if (type === 'replenish') {
    const rows = db.prepare(
      `SELECT p.id, p.stock_qty, p.min_stock, p.max_stock, p.cost_price
       FROM products p WHERE p.status = 'active' AND p.stock_qty <= p.min_stock`
    ).all();
    let estimated = 0;
    for (const p of rows) {
      const target = Math.max(p.min_stock * 2, p.min_stock + 1);
      const cap = p.max_stock > 0 ? Math.min(target, p.max_stock) : target;
      estimated += Math.max(1, Math.ceil(cap - p.stock_qty)) * (Number(p.cost_price) || 0);
    }
    return {
      title: '生成补货采购草稿',
      summary: `${rows.length} 个低库存 SKU，预计采购成本 ¥${Math.round(estimated).toLocaleString()}`,
      payload: { productIds: rows.map(r => r.id) },
    };
  }
  if (type === 'notify_overdue') {
    const overdue = queryOverdueInvoices(db, req);
    return {
      title: '发起逾期应收催收',
      summary: `${overdue.count} 张逾期发票，未回款 ¥${overdue.amount.toLocaleString()}`,
      payload: {},
    };
  }
  if (type === 'notify_stale_orders') {
    const stale = queryStaleOrders(db, req);
    return {
      title: '跟进滞留销售订单',
      summary: `${stale.count} 张销售订单超过 7 天未推进，涉及金额 ¥${stale.amount.toLocaleString()}`,
      payload: {},
    };
  }
  throw httpError(400, '不支持的 AI 行动类型', 10010000001);
}

function findApprovers(db, module) {
  return db.prepare(
    `SELECT DISTINCT u.id FROM users u
     JOIN user_roles ur ON ur.user_id = u.id
     JOIN roles r ON r.id = ur.role_id
     WHERE u.status = 'active' AND (r.permissions LIKE '%"*"%' OR r.permissions LIKE ?)`
  ).all(`%"${module}"%`).map(r => r.id);
}

function notifyUsers(db, userIds, { title, content, type = 'info' }) {
  const unique = [...new Set(userIds.filter(Boolean))];
  const insert = db.prepare('INSERT INTO notifications (id, user_id, title, content, type) VALUES (?, ?, ?, ?, ?)');
  for (const userId of unique) insert.run(uuidv4(), userId, title, content, type);
  return unique.length;
}

function getActionRow(db, id) {
  return db.prepare(
    `SELECT a.*, ru.full_name AS requester_name, du.full_name AS decider_name
     FROM ai_actions a
     LEFT JOIN users ru ON ru.id = a.requested_by
     LEFT JOIN users du ON du.id = a.decided_by
     WHERE a.id = ?`
  ).get(id);
}

function createAction(db, req, { type, payload = {} }) {
  const meta = ACTION_TYPES[type];
  if (!meta) throw httpError(400, '不支持的 AI 行动类型', 10010000001);
  if (!hasModuleAccess(req.authz, meta.module)) {
    throw httpError(403, '无权发起该模块的 AI 行动', 10010000203);
  }
  const preview = buildPreview(db, req, type);
  const id = uuidv4();
  const mergedPayload = { ...preview.payload, ...(payload && typeof payload === 'object' ? payload : {}) };
  db.prepare(
    `INSERT INTO ai_actions (id, type, module, title, summary, payload, status, requested_by)
     VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)`
  ).run(id, type, meta.module, preview.title, preview.summary, JSON.stringify(mergedPayload), req.user?.id || null);

  const approvers = findApprovers(db, meta.module).filter(uid => uid !== req.user?.id);
  const targets = approvers.length > 0 ? approvers : [req.user?.id];
  notifyUsers(db, targets, {
    title: `AI 行动待审批：${preview.title}`,
    content: preview.summary,
    type: 'warning',
  });

  publish('ai.action.created', { actionId: id, type, module: meta.module, title: preview.title, summary: preview.summary }, { actorId: req.user?.id });
  logAudit(req.user?.id, 'ai_action_created', meta.module, id, { type, summary: preview.summary }, req.ip);
  return serializeAction(getActionRow(db, id));
}

function listActions(db, req, { status = '', limit = 30 } = {}) {
  const modules = Object.entries(ACTION_TYPES)
    .filter(([, meta]) => hasModuleAccess(req.authz, meta.module))
    .map(([, meta]) => meta.module);
  const uniqueModules = [...new Set(modules)];
  if (uniqueModules.length === 0) return [];
  const safeLimit = Math.min(Math.max(parseInt(limit, 10) || 30, 1), 100);
  const params = [...uniqueModules];
  let where = `WHERE a.module IN (${uniqueModules.map(() => '?').join(',')})`;
  if (status) {
    where += ' AND a.status = ?';
    params.push(status);
  }
  const rows = db.prepare(
    `SELECT a.*, ru.full_name AS requester_name, du.full_name AS decider_name
     FROM ai_actions a
     LEFT JOIN users ru ON ru.id = a.requested_by
     LEFT JOIN users du ON du.id = a.decided_by
     ${where}
     ORDER BY CASE a.status WHEN 'pending' THEN 0 ELSE 1 END, a.created_at DESC
     LIMIT ?`
  ).all(...params, safeLimit);
  return rows.map(serializeAction);
}

function executeAction(db, req, action) {
  if (action.type === 'replenish') {
    const result = createReplenishOrders(db, { productIds: action.payload?.productIds || null, userId: req.user?.id });
    logAudit(req.user?.id, 'ai_replenish', 'inventory', action.id, {
      order_nos: result.created.map(o => o.order_no),
      product_count: result.created.reduce((a, o) => a + o.items.length, 0),
      total_amount: result.totalAmount,
    }, req.ip);
    return result;
  }
  if (action.type === 'notify_overdue') {
    const overdue = queryOverdueInvoices(db, req);
    const targets = findApprovers(db, 'finance');
    const names = overdue.debtors.map(d => `${d.name}（¥${d.amount.toLocaleString()}）`).join('、');
    const notified = notifyUsers(db, targets, {
      title: `应收催收提醒：${overdue.count} 张发票逾期 ¥${overdue.amount.toLocaleString()}`,
      content: names ? `重点欠款方：${names}` : '请尽快核对逾期应收并安排催收。',
      type: 'warning',
    });
    return { notified, count: overdue.count, amount: overdue.amount, debtors: overdue.debtors };
  }
  if (action.type === 'notify_stale_orders') {
    const stale = queryStaleOrders(db, req);
    const targets = findApprovers(db, 'crm');
    const orderNos = stale.orders.map(o => o.order_no).join('、');
    const notified = notifyUsers(db, targets, {
      title: `销售订单跟进提醒：${stale.count} 张订单超过 7 天未推进`,
      content: orderNos ? `涉及订单：${orderNos}，合计 ¥${stale.amount.toLocaleString()}` : '请尽快跟进滞留销售订单。',
      type: 'warning',
    });
    return { notified, count: stale.count, amount: stale.amount, orderNos: stale.orders.map(o => o.order_no) };
  }
  throw httpError(400, '不支持的 AI 行动类型', 10010000001);
}

function approveAction(db, req, id) {
  const row = getActionRow(db, id);
  if (!row) throw httpError(404, 'AI 行动不存在', 10010000004);
  if (row.status !== 'pending') throw httpError(409, `该行动已处理（${row.status}），不能重复审批`, 10010000009);
  const meta = ACTION_TYPES[row.type];
  if (!meta || !hasModuleAccess(req.authz, meta.module)) {
    throw httpError(403, '无权审批该模块的 AI 行动', 10010000203);
  }
  const action = serializeAction(row);
  const result = executeAction(db, req, action);
  db.prepare(
    `UPDATE ai_actions SET status = 'executed', decided_by = ?, decided_at = datetime('now'), result = ?, updated_at = datetime('now') WHERE id = ?`
  ).run(req.user?.id || null, JSON.stringify(result), id);
  publish('ai.action.executed', { actionId: id, type: row.type, module: row.module, result }, { actorId: req.user?.id });
  if (row.requested_by && row.requested_by !== req.user?.id) {
    notifyUsers(db, [row.requested_by], {
      title: `AI 行动已执行：${row.title}`,
      content: result.message || row.summary || '',
      type: 'success',
    });
  }
  return { action: serializeAction(getActionRow(db, id)), result };
}

function rejectAction(db, req, id, note = '') {
  const row = getActionRow(db, id);
  if (!row) throw httpError(404, 'AI 行动不存在', 10010000004);
  if (row.status !== 'pending') throw httpError(409, `该行动已处理（${row.status}），不能重复审批`, 10010000009);
  const meta = ACTION_TYPES[row.type];
  if (!meta || !hasModuleAccess(req.authz, meta.module)) {
    throw httpError(403, '无权审批该模块的 AI 行动', 10010000203);
  }
  const safeNote = typeof note === 'string' ? note.slice(0, 200) : '';
  db.prepare(
    `UPDATE ai_actions SET status = 'rejected', decided_by = ?, decided_at = datetime('now'), decision_note = ?, updated_at = datetime('now') WHERE id = ?`
  ).run(req.user?.id || null, safeNote, id);
  publish('ai.action.rejected', { actionId: id, type: row.type, module: row.module, note: safeNote }, { actorId: req.user?.id });
  if (row.requested_by && row.requested_by !== req.user?.id) {
    notifyUsers(db, [row.requested_by], {
      title: `AI 行动已拒绝：${row.title}`,
      content: safeNote || '审批人已拒绝该行动。',
      type: 'warning',
    });
  }
  logAudit(req.user?.id, 'ai_action_rejected', meta.module, id, { type: row.type, note: safeNote }, req.ip);
  return serializeAction(getActionRow(db, id));
}

module.exports = {
  ACTION_TYPES,
  createReplenishOrders,
  createAction,
  listActions,
  approveAction,
  rejectAction,
  hasModuleAccess,
};
