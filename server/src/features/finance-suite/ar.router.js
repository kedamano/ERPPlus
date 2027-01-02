const {
  financeRouter, wrap, badRequest, round2, resolveCurrency, uuidv4, auditLog, getDb,
  currentOrgId, pagedQuery, today, currentPeriod, genNo,
} = require('./common');

const router = financeRouter('ar');

function getDocument(db, id, orgId) {
  const doc = db.prepare(`SELECT d.*, c.name as customer_name FROM ar_documents d LEFT JOIN customers c ON c.id = d.customer_id WHERE d.id = ? AND d.org_id = ?`).get(id, orgId);
  if (!doc) throw badRequest('应收单据不存在', 404);
  return doc;
}

function refreshDocStatus(db, docId) {
  const doc = db.prepare('SELECT * FROM ar_documents WHERE id = ?').get(docId);
  if (!doc) return;
  const status = doc.received_amount >= doc.total - 0.005 ? 'paid' : (doc.received_amount > 0 ? 'partial' : 'open');
  db.prepare("UPDATE ar_documents SET status = ?, updated_at = datetime('now') WHERE id = ?").run(status, docId);
}

function agingBuckets(docs) {
  const buckets = { current: 0, d1_30: 0, d31_60: 0, d61_90: 0, d90_plus: 0 };
  const todayStr = today();
  for (const doc of docs) {
    const remaining = round2((doc.total - doc.received_amount) * (doc.exchange_rate || 1));
    if (!doc.due_date || doc.due_date >= todayStr) { buckets.current = round2(buckets.current + remaining); continue; }
    const days = Math.floor((new Date(todayStr) - new Date(doc.due_date)) / 86400000);
    if (days <= 30) buckets.d1_30 = round2(buckets.d1_30 + remaining);
    else if (days <= 60) buckets.d31_60 = round2(buckets.d31_60 + remaining);
    else if (days <= 90) buckets.d61_90 = round2(buckets.d61_90 + remaining);
    else buckets.d90_plus = round2(buckets.d90_plus + remaining);
  }
  return buckets;
}

router.get('/documents', wrap((req) => {
  const db = getDb();
  const { status = '', customer_id = '', keyword = '', aging = '', min_remaining = '' } = req.query;
  const extra = [];
  const params = [];
  if (status) { extra.push('d.status = ?'); params.push(status); }
  if (customer_id) { extra.push('d.customer_id = ?'); params.push(customer_id); }
  if (keyword) { extra.push('(d.doc_no LIKE ? OR d.invoice_no LIKE ? OR c.name LIKE ?)'); params.push(`%${keyword}%`, `%${keyword}%`, `%${keyword}%`); }
  // 未收金额下限（服务端筛选，分页总数因此准确）
  if (min_remaining !== '' && Number.isFinite(Number(min_remaining))) {
    extra.push('(d.total - d.received_amount) >= ?');
    params.push(Number(min_remaining));
  }
  // 账龄：与前端账龄桶同口径（到期末收为「未到期」，按到期日距今天数分桶）
  const overdueDays = "CAST(julianday(date('now')) - julianday(d.due_date) AS INTEGER)";
  const agingExpr = {
    current: "(d.due_date IS NULL OR d.due_date = '' OR d.due_date >= date('now'))",
    d1_30: `d.due_date < date('now') AND ${overdueDays} BETWEEN 1 AND 30`,
    d31_60: `d.due_date < date('now') AND ${overdueDays} BETWEEN 31 AND 60`,
    d61_90: `d.due_date < date('now') AND ${overdueDays} BETWEEN 61 AND 90`,
    d90_plus: `d.due_date < date('now') AND ${overdueDays} > 90`,
  }[aging];
  if (agingExpr) extra.push(`(${agingExpr})`);
  const result = pagedQuery(db, {
    req,
    select: 'd.*, c.name as customer_name',
    from: 'ar_documents d LEFT JOIN customers c ON c.id = d.customer_id',
    where: `WHERE d.org_id = ?${extra.length ? ' AND ' + extra.join(' AND ') : ''}`,
    params: [currentOrgId(req), ...params],
    orderBy: 'd.issue_date DESC, d.created_at DESC',
  });
  result.data = result.data.map(d => ({ ...d, remaining: round2(d.total - d.received_amount) }));
  return result;
}));

router.post('/documents', auditLog('finance', 'create_ar_document'), wrap((req) => {
  const db = getDb();
  const d = req.body || {};
  const orgId = currentOrgId(req);
  if (!d.customer_id) throw badRequest('请选择客户');
  const customer = db.prepare('SELECT id FROM customers WHERE id = ? AND org_id = ?').get(d.customer_id, orgId);
  if (!customer) throw badRequest('客户不存在', 404);
  const amount = Number(d.amount);
  if (!Number.isFinite(amount) || amount <= 0) throw badRequest('金额必须大于 0');
  const taxRate = d.tax_rate === undefined || d.tax_rate === '' ? 0.13 : Number(d.tax_rate);
  if (!Number.isFinite(taxRate) || taxRate < 0) throw badRequest('税率无效');
  const tax = d.tax !== undefined && d.tax !== '' ? Number(d.tax) : round2(amount * taxRate);
  const total = round2(amount + tax);
  const { currency, exchangeRate, error } = resolveCurrency(d.currency, db);
  if (error) throw badRequest(error);
  const baseTotal = round2(total * exchangeRate);
  const docNo = d.doc_no || genNo('AR');
  if (db.prepare('SELECT 1 FROM ar_documents WHERE org_id = ? AND doc_no = ?').get(orgId, docNo)) throw badRequest('单据编号已存在');
  const id = uuidv4();
  db.prepare(`INSERT INTO ar_documents (id, org_id, doc_no, customer_id, type, invoice_no, amount, tax, total, currency, exchange_rate, base_total, received_amount, issue_date, due_date, status, notes, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, 'open', ?, ?)`)
    .run(id, orgId, docNo, customer.id, d.type || 'invoice', d.invoice_no || null, amount, tax, total, currency, exchangeRate, baseTotal, d.issue_date || today(), d.due_date || null, d.notes || null, req.user.id);
  return { id, doc_no: docNo, total, currency, exchange_rate: exchangeRate, base_total: baseTotal, message: '应收单据创建成功' };
}));

router.get('/documents/:id', wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const doc = getDocument(db, req.params.id, orgId);
  const allocations = db.prepare(`SELECT al.*, r.receipt_no, r.receipt_date FROM ar_receipt_allocations al JOIN ar_receipts r ON r.id = al.receipt_id WHERE al.document_id = ? ORDER BY r.receipt_date DESC`).all(doc.id);
  const actions = db.prepare('SELECT * FROM ar_collection_actions WHERE document_id = ? ORDER BY created_at DESC').all(doc.id);
  return { ...doc, remaining: round2(doc.total - doc.received_amount), allocations, collection_actions: actions };
}));

router.put('/documents/:id', auditLog('finance', 'update_ar_document', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = getDocument(db, req.params.id, orgId);
  const d = req.body || {};
  const amount = d.amount !== undefined ? Number(d.amount) : existing.amount;
  if (!Number.isFinite(amount) || amount <= 0) throw badRequest('金额必须大于 0');
  const tax = d.tax !== undefined ? Number(d.tax) : existing.tax;
  const total = round2(amount + tax);
  if (total < existing.received_amount) throw badRequest('单据总额不能小于已收款金额');
  const { currency, exchangeRate, error } = resolveCurrency(d.currency ?? existing.currency, db);
  if (error) throw badRequest(error);
  const baseTotal = round2(total * exchangeRate);
  db.prepare(`UPDATE ar_documents SET customer_id = ?, invoice_no = ?, amount = ?, tax = ?, total = ?, currency = ?, exchange_rate = ?, base_total = ?, issue_date = ?, due_date = ?, notes = ?, updated_at = datetime('now') WHERE id = ?`)
    .run(d.customer_id ?? existing.customer_id, d.invoice_no ?? existing.invoice_no, amount, tax, total, currency, exchangeRate, baseTotal, d.issue_date ?? existing.issue_date, d.due_date ?? existing.due_date, d.notes ?? existing.notes, existing.id);
  refreshDocStatus(db, existing.id);
  return { message: '应收单据更新成功', total, base_total: baseTotal };
}));

router.delete('/documents/:id', auditLog('finance', 'delete_ar_document', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const doc = getDocument(db, req.params.id, orgId);
  if (doc.received_amount > 0) throw badRequest('已发生收款的单据不能删除');
  db.prepare('DELETE FROM ar_documents WHERE id = ?').run(doc.id);
  return { message: '应收单据已删除' };
}));

router.get('/receipts', wrap((req) => {
  const db = getDb();
  const { customer_id = '', keyword = '' } = req.query;
  const extra = [];
  const params = [];
  if (customer_id) { extra.push('r.customer_id = ?'); params.push(customer_id); }
  if (keyword) { extra.push('(r.receipt_no LIKE ? OR c.name LIKE ?)'); params.push(`%${keyword}%`, `%${keyword}%`); }
  return pagedQuery(db, {
    req,
    select: 'r.*, c.name as customer_name, u.full_name as creator_name',
    from: 'ar_receipts r LEFT JOIN customers c ON c.id = r.customer_id LEFT JOIN users u ON u.id = r.created_by',
    where: `WHERE r.org_id = ?${extra.length ? ' AND ' + extra.join(' AND ') : ''}`,
    params: [currentOrgId(req), ...params],
    orderBy: 'r.receipt_date DESC, r.created_at DESC',
  });
}));

router.post('/receipts', auditLog('finance', 'create_ar_receipt'), wrap((req) => {
  const db = getDb();
  const d = req.body || {};
  const orgId = currentOrgId(req);
  if (!d.customer_id) throw badRequest('请选择客户');
  const customer = db.prepare('SELECT id FROM customers WHERE id = ? AND org_id = ?').get(d.customer_id, orgId);
  if (!customer) throw badRequest('客户不存在', 404);
  const amount = Number(d.amount);
  if (!Number.isFinite(amount) || amount <= 0) throw badRequest('收款金额必须大于 0');
  const { currency, exchangeRate, error } = resolveCurrency(d.currency, db);
  if (error) throw badRequest(error);
  const baseAmount = round2(amount * exchangeRate);
  const receiptNo = d.receipt_no || genNo('REC');
  if (db.prepare('SELECT 1 FROM ar_receipts WHERE org_id = ? AND receipt_no = ?').get(orgId, receiptNo)) throw badRequest('收款单号已存在');
  const receiptId = uuidv4();
  const allocations = [];
  const tx = db.transaction(() => {
    db.prepare(`INSERT INTO ar_receipts (id, org_id, receipt_no, customer_id, amount, currency, exchange_rate, base_amount, receipt_date, method, bank_account, status, notes, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'posted', ?, ?)`)
      .run(receiptId, orgId, receiptNo, customer.id, amount, currency, exchangeRate, baseAmount, d.receipt_date || today(), d.method || 'bank', d.bank_account || null, d.notes || null, req.user.id);
    let remaining = amount;
    const requested = Array.isArray(d.allocations) && d.allocations.length
      ? d.allocations
      : db.prepare("SELECT id as document_id, total - received_amount as amount FROM ar_documents WHERE org_id = ? AND customer_id = ? AND status IN ('open','partial') ORDER BY COALESCE(due_date, issue_date) ASC").all(orgId, customer.id);
    for (const al of requested) {
      if (remaining <= 0.005) break;
      const doc = db.prepare('SELECT * FROM ar_documents WHERE id = ? AND org_id = ?').get(al.document_id, orgId);
      if (!doc) throw badRequest('核销的应收单据不存在', 404);
      if (doc.customer_id !== customer.id) throw badRequest('应收单据与收款客户不一致');
      const docRemaining = round2(doc.total - doc.received_amount);
      if (docRemaining <= 0) continue;
      const allocAmount = round2(Math.min(Number(al.amount) || remaining, remaining, docRemaining));
      if (allocAmount <= 0) continue;
      db.prepare('INSERT INTO ar_receipt_allocations (id, receipt_id, document_id, amount) VALUES (?, ?, ?, ?)').run(uuidv4(), receiptId, doc.id, allocAmount);
      db.prepare("UPDATE ar_documents SET received_amount = ?, updated_at = datetime('now') WHERE id = ?").run(round2(doc.received_amount + allocAmount), doc.id);
      refreshDocStatus(db, doc.id);
      remaining = round2(remaining - allocAmount);
      allocations.push({ document_id: doc.id, doc_no: doc.doc_no, amount: allocAmount });
    }
  });
  tx();
  return { id: receiptId, receipt_no: receiptNo, amount, base_amount: baseAmount, allocations, unallocated: round2(amount - allocations.reduce((s, a) => s + a.amount, 0)), message: '收款单创建成功' };
}));

router.get('/collections', wrap((req) => {
  const db = getDb();
  const { customer_id = '', document_id = '' } = req.query;
  const extra = [];
  const params = [];
  if (customer_id) { extra.push('a.customer_id = ?'); params.push(customer_id); }
  if (document_id) { extra.push('a.document_id = ?'); params.push(document_id); }
  return pagedQuery(db, {
    req,
    select: 'a.*, c.name as customer_name, d.doc_no, d.total, d.received_amount, u.full_name as creator_name',
    from: 'ar_collection_actions a LEFT JOIN customers c ON c.id = a.customer_id LEFT JOIN ar_documents d ON d.id = a.document_id LEFT JOIN users u ON u.id = a.created_by',
    where: `WHERE a.org_id = ?${extra.length ? ' AND ' + extra.join(' AND ') : ''}`,
    params: [currentOrgId(req), ...params],
    orderBy: 'a.created_at DESC',
  });
}));

router.post('/collections', auditLog('finance', 'create_ar_collection_action'), wrap((req) => {
  const db = getDb();
  const d = req.body || {};
  const orgId = currentOrgId(req);
  if (!d.document_id) throw badRequest('请选择应收单据');
  const doc = getDocument(db, d.document_id, orgId);
  const id = uuidv4();
  db.prepare('INSERT INTO ar_collection_actions (id, org_id, document_id, customer_id, action_type, result, promised_date, promised_amount, notes, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(id, orgId, doc.id, doc.customer_id, d.action_type || 'call', d.result || null, d.promised_date || null, Number(d.promised_amount) || 0, d.notes || null, req.user.id);
  return { id, message: '催收记录创建成功' };
}));

router.get('/reconciliations', wrap((req) => {
  const db = getDb();
  const { customer_id = '', period = '' } = req.query;
  const extra = [];
  const params = [];
  if (customer_id) { extra.push('r.customer_id = ?'); params.push(customer_id); }
  if (period) { extra.push('r.period = ?'); params.push(period); }
  return pagedQuery(db, {
    req,
    select: 'r.*, c.name as customer_name',
    from: 'ar_reconciliations r LEFT JOIN customers c ON c.id = r.customer_id',
    where: `WHERE r.org_id = ?${extra.length ? ' AND ' + extra.join(' AND ') : ''}`,
    params: [currentOrgId(req), ...params],
    orderBy: 'r.period DESC, r.created_at DESC',
  });
}));

router.post('/reconciliations', auditLog('finance', 'create_ar_reconciliation'), wrap((req) => {
  const db = getDb();
  const d = req.body || {};
  const orgId = currentOrgId(req);
  if (!d.customer_id) throw badRequest('请选择客户');
  const customer = db.prepare('SELECT id FROM customers WHERE id = ? AND org_id = ?').get(d.customer_id, orgId);
  if (!customer) throw badRequest('客户不存在', 404);
  const period = d.period || currentPeriod();
  const statementAmount = Number(d.statement_amount);
  if (!Number.isFinite(statementAmount) || statementAmount < 0) throw badRequest('对账单金额无效');
  const bookAmount = round2(db.prepare("SELECT COALESCE(SUM(base_total), 0) as amt FROM ar_documents WHERE org_id = ? AND customer_id = ? AND substr(issue_date, 1, 7) = ?").get(orgId, customer.id, period).amt);
  const id = uuidv4();
  db.prepare('INSERT INTO ar_reconciliations (id, org_id, customer_id, period, statement_amount, book_amount, difference, status, notes, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(id, orgId, customer.id, period, statementAmount, bookAmount, round2(statementAmount - bookAmount), 'draft', d.notes || null, req.user.id);
  return { id, book_amount: bookAmount, difference: round2(statementAmount - bookAmount), message: '应收对账单创建成功' };
}));

router.post('/reconciliations/:id/confirm', auditLog('finance', 'confirm_ar_reconciliation', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const rec = db.prepare('SELECT * FROM ar_reconciliations WHERE id = ? AND org_id = ?').get(req.params.id, currentOrgId(req));
  if (!rec) throw badRequest('对账单不存在', 404);
  if (rec.status === 'confirmed') throw badRequest('对账单已确认');
  db.prepare("UPDATE ar_reconciliations SET status = 'confirmed' WHERE id = ?").run(rec.id);
  return { message: '应收对账已确认', status: 'confirmed' };
}));

router.get('/write-offs', wrap((req) => {
  const db = getDb();
  return pagedQuery(db, {
    req,
    select: 'w.*, c.name as customer_name, d.doc_no, u.full_name as approver_name',
    from: 'ar_write_offs w LEFT JOIN customers c ON c.id = w.customer_id LEFT JOIN ar_documents d ON d.id = w.document_id LEFT JOIN users u ON u.id = w.approved_by',
    where: 'WHERE w.org_id = ?',
    params: [currentOrgId(req)],
    orderBy: 'w.created_at DESC',
  });
}));

router.post('/write-offs', auditLog('finance', 'create_ar_write_off'), wrap((req) => {
  const db = getDb();
  const d = req.body || {};
  const orgId = currentOrgId(req);
  if (!d.document_id) throw badRequest('请选择应收单据');
  const doc = getDocument(db, d.document_id, orgId);
  const amount = Number(d.amount);
  if (!Number.isFinite(amount) || amount <= 0) throw badRequest('核销金额必须大于 0');
  const remaining = round2(doc.total - doc.received_amount);
  if (amount > remaining + 0.005) throw badRequest(`核销金额不能超过未收金额 ${remaining}`);
  const id = uuidv4();
  const tx = db.transaction(() => {
    db.prepare('INSERT INTO ar_write_offs (id, org_id, document_id, customer_id, amount, reason, approved_by) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(id, orgId, doc.id, doc.customer_id, amount, d.reason || null, req.user.id);
    const newReceived = round2(doc.received_amount + amount);
    const status = newReceived >= doc.total - 0.005 ? 'written_off' : 'partial';
    db.prepare("UPDATE ar_documents SET received_amount = ?, status = ?, updated_at = datetime('now') WHERE id = ?").run(newReceived, status, doc.id);
  });
  tx();
  return { id, message: '应收核销成功', remaining: round2(remaining - amount) };
}));

router.get('/aging', wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const docs = db.prepare("SELECT * FROM ar_documents WHERE org_id = ? AND status IN ('open','partial')").all(orgId);
  const buckets = agingBuckets(docs);
  const byCustomer = db.prepare(`SELECT c.id as customer_id, c.name as customer_name,
      COUNT(d.id) as cnt,
      COALESCE(SUM((d.total - d.received_amount) * COALESCE(d.exchange_rate, 1)), 0) as amount
    FROM ar_documents d JOIN customers c ON c.id = d.customer_id
    WHERE d.org_id = ? AND d.status IN ('open','partial')
    GROUP BY c.id ORDER BY amount DESC`).all(orgId);
  return { buckets, by_customer: byCustomer.map(r => ({ ...r, amount: round2(r.amount) })), total: round2(Object.values(buckets).reduce((s, v) => s + v, 0)) };
}));

router.get('/summary', wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const totals = db.prepare(`SELECT COUNT(*) as cnt, COALESCE(SUM(base_total), 0) as base_total, COALESCE(SUM(received_amount * COALESCE(exchange_rate, 1)), 0) as received_base
    FROM ar_documents WHERE org_id = ?`).get(orgId);
  const open = db.prepare("SELECT COUNT(*) as cnt, COALESCE(SUM((total - received_amount) * COALESCE(exchange_rate, 1)), 0) as amount FROM ar_documents WHERE org_id = ? AND status IN ('open','partial')").get(orgId);
  const overdue = db.prepare("SELECT COUNT(*) as cnt, COALESCE(SUM((total - received_amount) * COALESCE(exchange_rate, 1)), 0) as amount FROM ar_documents WHERE org_id = ? AND status IN ('open','partial') AND due_date < date('now')").get(orgId);
  const receivedMonth = db.prepare("SELECT COALESCE(SUM(base_amount), 0) as amount FROM ar_receipts WHERE org_id = ? AND substr(receipt_date, 1, 7) = ?").get(orgId, currentPeriod()).amount;
  const docs = db.prepare("SELECT * FROM ar_documents WHERE org_id = ? AND status IN ('open','partial')").all(orgId);
  const writeOffs = db.prepare('SELECT COUNT(*) as cnt, COALESCE(SUM(amount), 0) as amount FROM ar_write_offs WHERE org_id = ?').get(orgId);
  const collections = db.prepare('SELECT COUNT(*) as cnt FROM ar_collection_actions WHERE org_id = ?').get(orgId).cnt;
  return {
    documents_count: totals.cnt,
    total_base: round2(totals.base_total),
    received_base: round2(totals.received_base),
    receivable_amount: round2(open.amount),
    receivable_count: open.cnt,
    overdue_amount: round2(overdue.amount),
    overdue_count: overdue.cnt,
    received_this_month: round2(receivedMonth),
    customers_count: db.prepare('SELECT COUNT(*) as cnt FROM customers WHERE org_id = ?').get(orgId).cnt,
    aging: agingBuckets(docs),
    write_offs_count: writeOffs.cnt,
    write_offs_amount: round2(writeOffs.amount),
    collection_actions_count: collections,
    period: currentPeriod(),
  };
}));

module.exports = router;
