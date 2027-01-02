const express = require('express');
const { getDb } = require('../../database/db');
const { authenticate, requirePermission } = require('../../middleware/auth');
const { scopeFilter } = require('../../utils/scope');
const { FINANCE, COMMON } = require('../../../../services/shared/src/errors');
const { idempotency } = require('../../../../services/shared/src/middleware/idempotency');
const { publish } = require('../../utils/events');
const { v4: uuidv4 } = require('uuid');
const { parsePagination, paginate } = require('../../middleware/pagination');
const { auditLog } = require('../../middleware/audit');
const { orgContext } = require('../../middleware/org');
const { orgFilter, currentOrgId } = require('../../utils/org');
const { resolveCurrency, round2 } = require('../../utils/currency');

const router = express.Router();
router.use(authenticate, requirePermission('finance'), orgContext);

// 写操作幂等保护：同 Idempotency-Key 重放不重复生效
const idem = idempotency({ getDb });

// 科目列表
router.get('/accounts', (req, res) => {
  const db = getDb();
  const accounts = db.prepare('SELECT * FROM accounts ORDER BY code').all();
  res.json(accounts);
});

// 凭证列表
router.get('/vouchers', (req, res) => {
  try {
    const db = getDb();
    const { page, limit, offset } = parsePagination(req.query);
    const { status = '', date_from = '', date_to = '' } = req.query;
    let where = 'WHERE 1=1';
    const params = [];
    if (status) { where += ' AND v.status = ?'; params.push(status); }
    if (date_from) { where += ' AND v.date >= ?'; params.push(date_from); }
    if (date_to) { where += ' AND v.date <= ?'; params.push(date_to); }
    const org = orgFilter(req, 'v');
    where += org.sql; params.push(...org.params);

    const scope = scopeFilter(req, { ownerColumns: 'v.created_by' });
    const total = db.prepare(`SELECT COUNT(*) as cnt FROM vouchers v ${where}${scope.sql}`).get(...params, ...scope.params).cnt;

    // 先分页取当前页凭证（只 JOIN 用户，不聚合明细），再按当前页 id 批量取明细。
    // 避免对全表 GROUP BY 聚合后才 LIMIT —— 大量凭证下后者需先聚合全部明细再排序截断。
    const rows = db.prepare(`
      SELECT v.*, u.full_name as creator_name
      FROM vouchers v
      LEFT JOIN users u ON v.created_by = u.id
      ${where}${scope.sql}
      ORDER BY v.date DESC, v.voucher_no DESC
      LIMIT ? OFFSET ?
    `).all(...params, ...scope.params, limit, offset);

    const itemsByVoucher = new Map();
    if (rows.length > 0) {
      const ids = rows.map(v => v.id);
      const placeholders = ids.map(() => '?').join(',');
      const itemRows = db.prepare(`
        SELECT vi.voucher_id, vi.id, vi.account_id, vi.description, vi.debit, vi.credit,
               a.name as account_name, a.code as account_code
        FROM voucher_items vi
        LEFT JOIN accounts a ON vi.account_id = a.id
        WHERE vi.voucher_id IN (${placeholders})
      `).all(...ids);
      for (const { voucher_id, ...item } of itemRows) {
        if (!itemsByVoucher.has(voucher_id)) itemsByVoucher.set(voucher_id, []);
        itemsByVoucher.get(voucher_id).push(item);
      }
    }

    const result = rows.map(v => ({ ...v, items: itemsByVoucher.get(v.id) || [] }));

    res.json(paginate(result, total, page, limit));
  } catch (e) { res.status(500).json({ error: '获取凭证列表失败: ' + e.message }); }
});

// 新增凭证
router.post('/vouchers', idem, auditLog('finance', 'create_voucher'), (req, res) => {
  try {
    const db = getDb();
    const d = req.body;

    // 校验必填字段
    if (!d.date) return res.status(FINANCE.VOUCHER_MISSING_DATE.status).json(FINANCE.VOUCHER_MISSING_DATE);
    if (!d.items || d.items.length === 0) return res.status(FINANCE.VOUCHER_MISSING_ITEMS.status).json(FINANCE.VOUCHER_MISSING_ITEMS);
    for (const item of d.items) {
      if (!item.account_id) return res.status(COMMON.INVALID_PARAM.status).json({ error: '每条明细必须选择会计科目', code: COMMON.INVALID_PARAM.code });
    }

    // 借贷平衡是复式记账的硬约束：不平衡的凭证会让后续账簿与报表全部失真。
    // 金额统一按分（两位小数）比较，避免浮点累加误差把平衡凭证判为不平衡。
    const totalDebit = d.items.reduce((s, i) => s + (Number(i.debit) || 0), 0);
    const totalCredit = d.items.reduce((s, i) => s + (Number(i.credit) || 0), 0);
    const round2 = (n) => Math.round(n * 100) / 100;
    if (round2(totalDebit) !== round2(totalCredit)) {
      return res.status(FINANCE.VOUCHER_NOT_BALANCED.status).json({
        ...FINANCE.VOUCHER_NOT_BALANCED.toJSON(),
        error: `借贷方金额不平衡：借方 ¥${round2(totalDebit)}，贷方 ¥${round2(totalCredit)}`,
        total_debit: round2(totalDebit),
        total_credit: round2(totalCredit),
      });
    }
    // 明细金额不能为负：负数分录应通过借贷方向表达，而不是负金额
    for (const item of d.items) {
      const debit = Number(item.debit) || 0;
      const credit = Number(item.credit) || 0;
      if (debit < 0 || credit < 0) {
        return res.status(COMMON.INVALID_PARAM.status).json({ error: '明细金额不能为负数', code: COMMON.INVALID_PARAM.code });
      }
      if (debit === 0 && credit === 0) {
        return res.status(COMMON.INVALID_PARAM.status).json({ error: '每条明细的借方或贷方金额不能同时为 0', code: COMMON.INVALID_PARAM.code });
      }
    }

    const id = uuidv4();
    const vno = 'V' + new Date().toISOString().slice(0, 10).replace(/-/g, '') + String(Date.now()).slice(-4);

    const tx = db.transaction(() => {
      db.prepare(`INSERT INTO vouchers (id, voucher_no, date, type, description, total_debit, total_credit, status, created_by, org_id)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(id, vno, d.date, d.type || 'general', d.description, totalDebit, totalCredit, 'draft', req.user?.id || null, currentOrgId(req));
      for (const item of d.items) {
        db.prepare(`INSERT INTO voucher_items (id, voucher_id, account_id, description, debit, credit) VALUES (?, ?, ?, ?, ?, ?)`
        ).run(uuidv4(), id, item.account_id, item.description, item.debit || 0, item.credit || 0);
      }
    });
    tx();
    publish('finance.voucher.created', { id, voucher_no: vno, total_debit: totalDebit, total_credit: totalCredit }, { actorId: req.user?.id });
    res.json({ id, voucher_no: vno, message: '凭证创建成功' });
  } catch (e) {
    console.error('Create voucher error:', e);
    res.status(500).json({ error: '创建凭证失败: ' + e.message });
  }
});

// 发票列表
router.get('/invoices', (req, res) => {
  const db = getDb();
  const { page, limit, offset } = parsePagination(req.query);
  const { type = '', status = '' } = req.query;
  let where = 'WHERE 1=1';
  const params = [];
  if (type) { where += ' AND i.type = ?'; params.push(type); }
  const overdueOnly = status === 'overdue';
  if (overdueOnly) {
    // 逾期：未结清（unpaid/partial）且到期日早于今天；由服务端筛选 + 分页，避免前端跨页拉全量再过滤
    where += " AND i.status IN ('unpaid', 'partial') AND i.due_date IS NOT NULL AND i.due_date <> '' AND i.due_date < date('now')";
  } else if (status) { where += ' AND i.status = ?'; params.push(status); }
  const org = orgFilter(req, 'i');
  where += org.sql; params.push(...org.params);

  const scope = scopeFilter(req, { ownerColumns: 'i.created_by' });
  const total = db.prepare(`SELECT COUNT(*) as cnt FROM invoices i ${where}${scope.sql}`).get(...params, ...scope.params).cnt;
  const invoices = db.prepare(`
    SELECT i.*, c.name as customer_name, s.name as supplier_name FROM invoices i
    LEFT JOIN customers c ON i.customer_id = c.id
    LEFT JOIN suppliers s ON i.supplier_id = s.id
    ${where}${scope.sql} ORDER BY ${overdueOnly ? 'i.due_date ASC, i.created_at DESC' : 'i.created_at DESC'} LIMIT ? OFFSET ?
  `).all(...params, ...scope.params, limit, offset);
  res.json(paginate(invoices, total, page, limit));
});

// 新增发票
router.post('/invoices', idem, auditLog('finance', 'create_invoice'), (req, res) => {
  try {
    const db = getDb();
    const d = req.body;

    // 类型必须是应收或应付
    if (!['sales', 'purchase'].includes(d.type)) {
      return res.status(FINANCE.INVOICE_INVALID_TYPE.status).json(FINANCE.INVOICE_INVALID_TYPE);
    }

    // 金额必须为正数，否则税额与合计均无意义
    const amount = Number(d.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      return res.status(FINANCE.INVOICE_INVALID_AMOUNT.status).json(FINANCE.INVOICE_INVALID_AMOUNT);
    }

    // 税率允许为 0，但不能是负数或非数字
    const taxRate = d.tax_rate === undefined || d.tax_rate === null || d.tax_rate === ''
      ? 0.13
      : Number(d.tax_rate);
    if (!Number.isFinite(taxRate) || taxRate < 0) {
      return res.status(FINANCE.INVOICE_INVALID_TAX_RATE.status).json(FINANCE.INVOICE_INVALID_TAX_RATE);
    }

    // 关联往来单位：应收必须挂客户，应付必须挂供应商。
    // 不再接受自由文本 party_name，避免发票查不到对方单位。
    const orgId = currentOrgId(req);
    let customerId = null;
    let supplierId = null;
    if (d.type === 'sales') {
      customerId = d.customer_id || null;
      if (!customerId) return res.status(FINANCE.INVOICE_MISSING_PARTY.status).json({ ...FINANCE.INVOICE_MISSING_PARTY.toJSON(), error: '应收发票必须选择关联客户' });
      const customer = db.prepare('SELECT id FROM customers WHERE id = ? AND org_id = ?').get(customerId, orgId);
      if (!customer) return res.status(FINANCE.INVOICE_MISSING_PARTY.status).json({ ...FINANCE.INVOICE_MISSING_PARTY.toJSON(), error: '所选客户不存在，请重新选择' });
    } else {
      supplierId = d.supplier_id || null;
      if (!supplierId) return res.status(FINANCE.INVOICE_MISSING_PARTY.status).json({ ...FINANCE.INVOICE_MISSING_PARTY.toJSON(), error: '应付发票必须选择关联供应商' });
      const supplier = db.prepare('SELECT id FROM suppliers WHERE id = ? AND org_id = ?').get(supplierId, orgId);
      if (!supplier) return res.status(400).json({ error: '所选供应商不存在，请重新选择' });
    }

    const { currency, exchangeRate, error: currencyError } = resolveCurrency(d.currency, db);
    if (currencyError) return res.status(COMMON.INVALID_PARAM.status).json({ error: currencyError, code: COMMON.INVALID_PARAM.code });

    const id = uuidv4();
    const invNo = (d.type === 'sales' ? 'AR' : 'AP') + new Date().toISOString().slice(0, 10).replace(/-/g, '') + String(Date.now()).slice(-4);
    const tax = round2(amount * taxRate);
    const total = round2(amount + tax);
    const baseTotal = round2(total * exchangeRate);

    db.prepare(`INSERT INTO invoices (id, invoice_no, type, customer_id, supplier_id, amount, tax, total, due_date, status, notes, created_by, org_id, currency, exchange_rate, base_total)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(id, invNo, d.type, customerId, supplierId, amount, tax, total, d.due_date || null, 'unpaid', d.notes || null, req.user?.id || null, orgId, currency, exchangeRate, baseTotal);

    publish('finance.invoice.created', { id, invoice_no: invNo, type: d.type, amount, total, currency, base_total: baseTotal }, { actorId: req.user?.id });
    res.json({ id, invoice_no: invNo, currency, exchange_rate: exchangeRate, base_total: baseTotal, message: '发票创建成功' });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// 发票付款（幂等：同一 Idempotency-Key 重放不会重复扣款）
router.patch('/invoices/:id/pay', idem, (req, res) => {
  try {
    const db = getDb();
    const { amount } = req.body;
    const inv = db.prepare('SELECT * FROM invoices WHERE id = ? AND org_id = ?').get(req.params.id, currentOrgId(req));
    if (!inv) return res.status(FINANCE.INVOICE_NOT_EXISTS.status).json(FINANCE.INVOICE_NOT_EXISTS);
    if (inv.status === 'paid') return res.status(FINANCE.INVOICE_ALREADY_PAID.status).json(FINANCE.INVOICE_ALREADY_PAID);
    if (amount !== undefined && amount !== null && amount !== '' && !(Number(amount) > 0)) {
      return res.status(FINANCE.INVOICE_INVALID_PAY_AMOUNT.status).json(FINANCE.INVOICE_INVALID_PAY_AMOUNT);
    }
    const remaining = inv.total - inv.paid_amount;
    const payAmt = amount ? Number(amount) : remaining;
    if (payAmt > remaining) {
      return res.status(FINANCE.INVOICE_OVERPAY.status).json({
        ...FINANCE.INVOICE_OVERPAY.toJSON(),
        error: `付款金额不能超过未付金额 ¥${remaining}`,
      });
    }
    const newPaid = inv.paid_amount + payAmt;
    const newStatus = newPaid >= inv.total ? 'paid' : 'partial';
    db.prepare('UPDATE invoices SET paid_amount=?, status=?, updated_at=datetime(\'now\') WHERE id=?').run(newPaid, newStatus, req.params.id);
    publish('finance.invoice.paid', {
      id: req.params.id,
      invoice_no: inv.invoice_no,
      pay_amount: payAmt,
      paid_amount: newPaid,
      status: newStatus,
    }, { actorId: req.user?.id });
    res.json({ message: newStatus === 'paid' ? '已全部付清' : '部分付款成功', paid_amount: newPaid, status: newStatus });
  } catch (e) { res.status(500).json({ error: '付款处理失败: ' + e.message }); }
});

// 删除发票
// 已发生付款的发票不能物理删除：删掉会连同付款记录一起消失，账目无法追溯。
// 财务上应先冲销/作废，再另行处理。删除动作本身也进审计。
router.delete('/invoices/:id', auditLog('finance', 'delete_invoice', { getTargetId: (req) => req.params.id }), (req, res) => {
  const db = getDb();
  try {
    const inv = db.prepare('SELECT id, invoice_no, status, paid_amount FROM invoices WHERE id = ? AND org_id = ?').get(req.params.id, currentOrgId(req));
    if (!inv) return res.status(FINANCE.INVOICE_NOT_EXISTS.status).json(FINANCE.INVOICE_NOT_EXISTS);
    if (Number(inv.paid_amount) > 0 || inv.status === 'paid') {
      return res.status(FINANCE.INVOICE_HAS_PAYMENT.status).json(FINANCE.INVOICE_HAS_PAYMENT.toJSON());
    }
    db.prepare('DELETE FROM invoices WHERE id = ?').run(req.params.id);
    res.json({ message: '删除成功' });
  } catch (e) { res.status(400).json({ error: '删除失败: ' + e.message }); }
});

// 财务统计
router.get('/stats', (req, res) => {
  try {
    const db = getDb();
    const orgId = currentOrgId(req);
    const cashBalance = db.prepare("SELECT balance FROM accounts WHERE code = '1001'").get()?.balance || 0;
    const bankBalance = db.prepare("SELECT balance FROM accounts WHERE code = '1002'").get()?.balance || 0;
    const receivables = db.prepare("SELECT SUM(COALESCE(NULLIF(base_total,0), total) - paid_amount * COALESCE(exchange_rate,1)) as amt FROM invoices WHERE type='sales' AND status!='paid' AND org_id = ?").get(orgId)?.amt || 0;
    const payables = db.prepare("SELECT SUM(COALESCE(NULLIF(base_total,0), total) - paid_amount * COALESCE(exchange_rate,1)) as amt FROM invoices WHERE type='purchase' AND status!='paid' AND org_id = ?").get(orgId)?.amt || 0;
    const overdueReceivables = db.prepare("SELECT COUNT(*) as cnt FROM invoices WHERE type='sales' AND due_date < date('now') AND status != 'paid' AND org_id = ?").get(orgId).cnt;
    const monthlyIncome = db.prepare(`
      SELECT strftime('%Y-%m', created_at) as month, SUM(amount * COALESCE(exchange_rate,1)) as total
      FROM invoices WHERE type='sales' AND org_id = ? AND created_at >= date('now', '-6 months')
      GROUP BY strftime('%Y-%m', created_at) ORDER BY month
    `).all(orgId);
    const monthlyExpense = db.prepare(`
      SELECT strftime('%Y-%m', created_at) as month, SUM(amount * COALESCE(exchange_rate,1)) as total
      FROM invoices WHERE type='purchase' AND org_id = ? AND created_at >= date('now', '-6 months')
      GROUP BY strftime('%Y-%m', created_at) ORDER BY month
    `).all(orgId);
    res.json({ cashBalance, bankBalance, receivables, payables, overdueReceivables, monthlyIncome, monthlyExpense,
      totalAssets: cashBalance + bankBalance + receivables,
      taxPayable: db.prepare("SELECT balance FROM accounts WHERE code='2221'").get()?.balance || 0 });
  } catch (e) { res.status(500).json({ error: '获取财务统计失败: ' + e.message }); }
});

module.exports = router;
