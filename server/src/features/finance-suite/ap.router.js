const {
  financeRouter, wrap, badRequest, round2, resolveCurrency, uuidv4, auditLog, getDb,
  currentOrgId, pagedQuery, today, currentPeriod, genNo,
} = require('./common');

const router = financeRouter('ap');

function getDocument(db, id, orgId) {
  const doc = db.prepare(`SELECT d.*, s.name as supplier_name FROM ap_documents d LEFT JOIN suppliers s ON s.id = d.supplier_id WHERE d.id = ? AND d.org_id = ?`).get(id, orgId);
  if (!doc) throw badRequest('应付单据不存在', 404);
  return doc;
}

function refreshDocStatus(db, docId) {
  const doc = db.prepare('SELECT * FROM ap_documents WHERE id = ?').get(docId);
  if (!doc) return;
  const status = doc.paid_amount >= doc.total - 0.005 ? 'paid' : (doc.paid_amount > 0 ? 'partial' : 'open');
  db.prepare("UPDATE ap_documents SET status = ?, updated_at = datetime('now') WHERE id = ?").run(status, docId);
}

router.get('/documents', wrap((req) => {
  const db = getDb();
  const { status = '', supplier_id = '', keyword = '' } = req.query;
  const extra = [];
  const params = [];
  if (status) { extra.push('d.status = ?'); params.push(status); }
  if (supplier_id) { extra.push('d.supplier_id = ?'); params.push(supplier_id); }
  if (keyword) { extra.push('(d.doc_no LIKE ? OR d.invoice_no LIKE ? OR s.name LIKE ?)'); params.push(`%${keyword}%`, `%${keyword}%`, `%${keyword}%`); }
  const result = pagedQuery(db, {
    req,
    select: 'd.*, s.name as supplier_name',
    from: 'ap_documents d LEFT JOIN suppliers s ON s.id = d.supplier_id',
    where: `WHERE d.org_id = ?${extra.length ? ' AND ' + extra.join(' AND ') : ''}`,
    params: [currentOrgId(req), ...params],
    orderBy: 'd.issue_date DESC, d.created_at DESC',
  });
  result.data = result.data.map(d => ({ ...d, remaining: round2(d.total - d.paid_amount) }));
  return result;
}));

router.post('/documents', auditLog('finance', 'create_ap_document'), wrap((req) => {
  const db = getDb();
  const d = req.body || {};
  const orgId = currentOrgId(req);
  if (!d.supplier_id) throw badRequest('请选择供应商');
  const supplier = db.prepare('SELECT id FROM suppliers WHERE id = ? AND org_id = ?').get(d.supplier_id, orgId);
  if (!supplier) throw badRequest('供应商不存在', 404);
  const amount = Number(d.amount);
  if (!Number.isFinite(amount) || amount <= 0) throw badRequest('金额必须大于 0');
  const taxRate = d.tax_rate === undefined || d.tax_rate === '' ? 0.13 : Number(d.tax_rate);
  if (!Number.isFinite(taxRate) || taxRate < 0) throw badRequest('税率无效');
  const tax = d.tax !== undefined && d.tax !== '' ? Number(d.tax) : round2(amount * taxRate);
  const total = round2(amount + tax);
  const { currency, exchangeRate, error } = resolveCurrency(d.currency, db);
  if (error) throw badRequest(error);
  const baseTotal = round2(total * exchangeRate);
  const docNo = d.doc_no || genNo('AP');
  if (db.prepare('SELECT 1 FROM ap_documents WHERE org_id = ? AND doc_no = ?').get(orgId, docNo)) throw badRequest('单据编号已存在');
  const id = uuidv4();
  db.prepare(`INSERT INTO ap_documents (id, org_id, doc_no, supplier_id, type, invoice_no, amount, tax, total, currency, exchange_rate, base_total, paid_amount, issue_date, due_date, status, notes, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, 'open', ?, ?)`)
    .run(id, orgId, docNo, supplier.id, d.type || 'invoice', d.invoice_no || null, amount, tax, total, currency, exchangeRate, baseTotal, d.issue_date || today(), d.due_date || null, d.notes || null, req.user.id);
  return { id, doc_no: docNo, total, currency, exchange_rate: exchangeRate, base_total: baseTotal, message: '应付单据创建成功' };
}));

router.get('/documents/:id', wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const doc = getDocument(db, req.params.id, orgId);
  const allocations = db.prepare(`SELECT al.*, p.payment_no, p.payment_date FROM ap_payment_allocations al JOIN ap_payments p ON p.id = al.payment_id WHERE al.document_id = ? ORDER BY p.payment_date DESC`).all(doc.id);
  return { ...doc, remaining: round2(doc.total - doc.paid_amount), allocations };
}));

router.put('/documents/:id', auditLog('finance', 'update_ap_document', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = getDocument(db, req.params.id, orgId);
  const d = req.body || {};
  const amount = d.amount !== undefined ? Number(d.amount) : existing.amount;
  if (!Number.isFinite(amount) || amount <= 0) throw badRequest('金额必须大于 0');
  const tax = d.tax !== undefined ? Number(d.tax) : existing.tax;
  const total = round2(amount + tax);
  if (total < existing.paid_amount) throw badRequest('单据总额不能小于已付款金额');
  const { currency, exchangeRate, error } = resolveCurrency(d.currency ?? existing.currency, db);
  if (error) throw badRequest(error);
  const baseTotal = round2(total * exchangeRate);
  db.prepare(`UPDATE ap_documents SET supplier_id = ?, invoice_no = ?, amount = ?, tax = ?, total = ?, currency = ?, exchange_rate = ?, base_total = ?, issue_date = ?, due_date = ?, notes = ?, updated_at = datetime('now') WHERE id = ?`)
    .run(d.supplier_id ?? existing.supplier_id, d.invoice_no ?? existing.invoice_no, amount, tax, total, currency, exchangeRate, baseTotal, d.issue_date ?? existing.issue_date, d.due_date ?? existing.due_date, d.notes ?? existing.notes, existing.id);
  refreshDocStatus(db, existing.id);
  return { message: '应付单据更新成功', total, base_total: baseTotal };
}));

router.delete('/documents/:id', auditLog('finance', 'delete_ap_document', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const doc = getDocument(db, req.params.id, orgId);
  if (doc.paid_amount > 0) throw badRequest('已发生付款的单据不能删除');
  db.prepare('DELETE FROM ap_documents WHERE id = ?').run(doc.id);
  return { message: '应付单据已删除' };
}));

router.get('/payments', wrap((req) => {
  const db = getDb();
  const { supplier_id = '', keyword = '' } = req.query;
  const extra = [];
  const params = [];
  if (supplier_id) { extra.push('p.supplier_id = ?'); params.push(supplier_id); }
  if (keyword) { extra.push('(p.payment_no LIKE ? OR s.name LIKE ?)'); params.push(`%${keyword}%`, `%${keyword}%`); }
  return pagedQuery(db, {
    req,
    select: 'p.*, s.name as supplier_name, u.full_name as creator_name',
    from: 'ap_payments p LEFT JOIN suppliers s ON s.id = p.supplier_id LEFT JOIN users u ON u.id = p.created_by',
    where: `WHERE p.org_id = ?${extra.length ? ' AND ' + extra.join(' AND ') : ''}`,
    params: [currentOrgId(req), ...params],
    orderBy: 'p.payment_date DESC, p.created_at DESC',
  });
}));

router.post('/payments', auditLog('finance', 'create_ap_payment'), wrap((req) => {
  const db = getDb();
  const d = req.body || {};
  const orgId = currentOrgId(req);
  if (!d.supplier_id) throw badRequest('请选择供应商');
  const supplier = db.prepare('SELECT id FROM suppliers WHERE id = ? AND org_id = ?').get(d.supplier_id, orgId);
  if (!supplier) throw badRequest('供应商不存在', 404);
  const amount = Number(d.amount);
  if (!Number.isFinite(amount) || amount <= 0) throw badRequest('付款金额必须大于 0');
  const { currency, exchangeRate, error } = resolveCurrency(d.currency, db);
  if (error) throw badRequest(error);
  const baseAmount = round2(amount * exchangeRate);
  const paymentNo = d.payment_no || genNo('PAY');
  if (db.prepare('SELECT 1 FROM ap_payments WHERE org_id = ? AND payment_no = ?').get(orgId, paymentNo)) throw badRequest('付款单号已存在');
  const paymentId = uuidv4();
  const allocations = [];
  const tx = db.transaction(() => {
    db.prepare(`INSERT INTO ap_payments (id, org_id, payment_no, supplier_id, amount, currency, exchange_rate, base_amount, payment_date, method, bank_account, status, notes, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'posted', ?, ?)`)
      .run(paymentId, orgId, paymentNo, supplier.id, amount, currency, exchangeRate, baseAmount, d.payment_date || today(), d.method || 'bank', d.bank_account || null, d.notes || null, req.user.id);
    let remaining = amount;
    const requested = Array.isArray(d.allocations) && d.allocations.length
      ? d.allocations
      : db.prepare("SELECT id as document_id, total - paid_amount as amount FROM ap_documents WHERE org_id = ? AND supplier_id = ? AND status IN ('open','partial') ORDER BY COALESCE(due_date, issue_date) ASC").all(orgId, supplier.id);
    for (const al of requested) {
      if (remaining <= 0.005) break;
      const doc = db.prepare('SELECT * FROM ap_documents WHERE id = ? AND org_id = ?').get(al.document_id, orgId);
      if (!doc) throw badRequest('核销的应付单据不存在', 404);
      if (doc.supplier_id !== supplier.id) throw badRequest('应付单据与付款供应商不一致');
      const docRemaining = round2(doc.total - doc.paid_amount);
      if (docRemaining <= 0) continue;
      const allocAmount = round2(Math.min(Number(al.amount) || remaining, remaining, docRemaining));
      if (allocAmount <= 0) continue;
      db.prepare('INSERT INTO ap_payment_allocations (id, payment_id, document_id, amount) VALUES (?, ?, ?, ?)').run(uuidv4(), paymentId, doc.id, allocAmount);
      db.prepare("UPDATE ap_documents SET paid_amount = ?, updated_at = datetime('now') WHERE id = ?").run(round2(doc.paid_amount + allocAmount), doc.id);
      refreshDocStatus(db, doc.id);
      remaining = round2(remaining - allocAmount);
      allocations.push({ document_id: doc.id, doc_no: doc.doc_no, amount: allocAmount });
    }
  });
  tx();
  return { id: paymentId, payment_no: paymentNo, amount, base_amount: baseAmount, allocations, unallocated: round2(amount - allocations.reduce((s, a) => s + a.amount, 0)), message: '付款单创建成功' };
}));

router.get('/reconciliations', wrap((req) => {
  const db = getDb();
  const { supplier_id = '', period = '' } = req.query;
  const extra = [];
  const params = [];
  if (supplier_id) { extra.push('r.supplier_id = ?'); params.push(supplier_id); }
  if (period) { extra.push('r.period = ?'); params.push(period); }
  return pagedQuery(db, {
    req,
    select: 'r.*, s.name as supplier_name',
    from: 'ap_reconciliations r LEFT JOIN suppliers s ON s.id = r.supplier_id',
    where: `WHERE r.org_id = ?${extra.length ? ' AND ' + extra.join(' AND ') : ''}`,
    params: [currentOrgId(req), ...params],
    orderBy: 'r.period DESC, r.created_at DESC',
  });
}));

router.post('/reconciliations', auditLog('finance', 'create_ap_reconciliation'), wrap((req) => {
  const db = getDb();
  const d = req.body || {};
  const orgId = currentOrgId(req);
  if (!d.supplier_id) throw badRequest('请选择供应商');
  const supplier = db.prepare('SELECT id FROM suppliers WHERE id = ? AND org_id = ?').get(d.supplier_id, orgId);
  if (!supplier) throw badRequest('供应商不存在', 404);
  const period = d.period || currentPeriod();
  const statementAmount = Number(d.statement_amount);
  if (!Number.isFinite(statementAmount) || statementAmount < 0) throw badRequest('对账单金额无效');
  const bookAmount = round2(db.prepare("SELECT COALESCE(SUM(base_total), 0) as amt FROM ap_documents WHERE org_id = ? AND supplier_id = ? AND substr(issue_date, 1, 7) = ?").get(orgId, supplier.id, period).amt);
  const id = uuidv4();
  db.prepare('INSERT INTO ap_reconciliations (id, org_id, supplier_id, period, statement_amount, book_amount, difference, status, notes, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(id, orgId, supplier.id, period, statementAmount, bookAmount, round2(statementAmount - bookAmount), 'draft', d.notes || null, req.user.id);
  return { id, book_amount: bookAmount, difference: round2(statementAmount - bookAmount), message: '应付对账单创建成功' };
}));

router.post('/reconciliations/:id/confirm', auditLog('finance', 'confirm_ap_reconciliation', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const rec = db.prepare('SELECT * FROM ap_reconciliations WHERE id = ? AND org_id = ?').get(req.params.id, currentOrgId(req));
  if (!rec) throw badRequest('对账单不存在', 404);
  if (rec.status === 'confirmed') throw badRequest('对账单已确认');
  db.prepare("UPDATE ap_reconciliations SET status = 'confirmed' WHERE id = ?").run(rec.id);
  return { message: '应付对账已确认', status: 'confirmed' };
}));

router.get('/summary', wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const totals = db.prepare(`SELECT COUNT(*) as cnt, COALESCE(SUM(base_total), 0) as base_total, COALESCE(SUM(paid_amount * COALESCE(exchange_rate, 1)), 0) as paid_base
    FROM ap_documents WHERE org_id = ?`).get(orgId);
  const open = db.prepare("SELECT COUNT(*) as cnt, COALESCE(SUM((total - paid_amount) * COALESCE(exchange_rate, 1)), 0) as amount FROM ap_documents WHERE org_id = ? AND status IN ('open','partial')").get(orgId);
  const overdue = db.prepare("SELECT COUNT(*) as cnt, COALESCE(SUM((total - paid_amount) * COALESCE(exchange_rate, 1)), 0) as amount FROM ap_documents WHERE org_id = ? AND status IN ('open','partial') AND due_date < date('now')").get(orgId);
  const paidMonth = db.prepare("SELECT COALESCE(SUM(base_amount), 0) as amount FROM ap_payments WHERE org_id = ? AND substr(payment_date, 1, 7) = ?").get(orgId, currentPeriod()).amount;
  const docs = db.prepare("SELECT total, paid_amount, exchange_rate, due_date FROM ap_documents WHERE org_id = ? AND status IN ('open','partial')").all(orgId);
  const buckets = { current: 0, d1_30: 0, d31_60: 0, d61_90: 0, d90_plus: 0 };
  const todayStr = today();
  for (const doc of docs) {
    const remaining = round2((doc.total - doc.paid_amount) * (doc.exchange_rate || 1));
    if (!doc.due_date || doc.due_date >= todayStr) { buckets.current = round2(buckets.current + remaining); continue; }
    const days = Math.floor((new Date(todayStr) - new Date(doc.due_date)) / 86400000);
    if (days <= 30) buckets.d1_30 = round2(buckets.d1_30 + remaining);
    else if (days <= 60) buckets.d31_60 = round2(buckets.d31_60 + remaining);
    else if (days <= 90) buckets.d61_90 = round2(buckets.d61_90 + remaining);
    else buckets.d90_plus = round2(buckets.d90_plus + remaining);
  }
  return {
    documents_count: totals.cnt,
    total_base: round2(totals.base_total),
    paid_base: round2(totals.paid_base),
    payable_amount: round2(open.amount),
    payable_count: open.cnt,
    overdue_amount: round2(overdue.amount),
    overdue_count: overdue.cnt,
    paid_this_month: round2(paidMonth),
    suppliers_count: db.prepare('SELECT COUNT(*) as cnt FROM suppliers WHERE org_id = ?').get(orgId).cnt,
    aging: buckets,
    period: currentPeriod(),
  };
}));

module.exports = router;
