const {
  financeRouter, wrap, badRequest, round2, resolveCurrency, uuidv4, auditLog, getDb,
  currentOrgId, pagedQuery, today, currentPeriod, genNo,
} = require('./common');

const router = financeRouter('cash');

router.get('/accounts', wrap((req) => {
  const db = getDb();
  return db.prepare('SELECT * FROM cash_accounts WHERE org_id = ? ORDER BY type, name').all(currentOrgId(req));
}));

router.post('/accounts', auditLog('finance', 'create_cash_account'), wrap((req) => {
  const db = getDb();
  const d = req.body || {};
  if (!d.name) throw badRequest('账户名称不能为空');
  const orgId = currentOrgId(req);
  const { currency, error } = resolveCurrency(d.currency, db);
  if (error) throw badRequest(error);
  const id = uuidv4();
  db.prepare('INSERT INTO cash_accounts (id, org_id, name, account_no, bank_name, type, currency, balance, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(id, orgId, d.name, d.account_no || null, d.bank_name || null, d.type || 'bank', currency, Number(d.balance) || 0, d.status || 'active');
  return { id, message: '出纳账户创建成功' };
}));

router.put('/accounts/:id', auditLog('finance', 'update_cash_account', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const existing = db.prepare('SELECT * FROM cash_accounts WHERE id = ? AND org_id = ?').get(req.params.id, currentOrgId(req));
  if (!existing) throw badRequest('出纳账户不存在', 404);
  const d = req.body || {};
  db.prepare("UPDATE cash_accounts SET name = ?, account_no = ?, bank_name = ?, type = ?, status = ?, updated_at = datetime('now') WHERE id = ?")
    .run(d.name ?? existing.name, d.account_no ?? existing.account_no, d.bank_name ?? existing.bank_name, d.type ?? existing.type, d.status ?? existing.status, existing.id);
  return { message: '出纳账户更新成功' };
}));

router.get('/transactions', wrap((req) => {
  const db = getDb();
  const { account_id = '', type = '', date_from = '', date_to = '', keyword = '' } = req.query;
  const extra = [];
  const params = [];
  if (account_id) { extra.push('t.account_id = ?'); params.push(account_id); }
  if (type) { extra.push('t.type = ?'); params.push(type); }
  if (date_from) { extra.push('t.txn_date >= ?'); params.push(date_from); }
  if (date_to) { extra.push('t.txn_date <= ?'); params.push(date_to); }
  if (keyword) { extra.push('(t.txn_no LIKE ? OR t.counterparty LIKE ? OR t.notes LIKE ?)'); params.push(`%${keyword}%`, `%${keyword}%`, `%${keyword}%`); }
  return pagedQuery(db, {
    req,
    select: 't.*, a.name as account_name, a.type as account_type, u.full_name as creator_name',
    from: 'cash_transactions t LEFT JOIN cash_accounts a ON a.id = t.account_id LEFT JOIN users u ON u.id = t.created_by',
    where: `WHERE t.org_id = ?${extra.length ? ' AND ' + extra.join(' AND ') : ''}`,
    params: [currentOrgId(req), ...params],
    orderBy: 't.txn_date DESC, t.created_at DESC',
  });
}));

router.post('/transactions', auditLog('finance', 'create_cash_transaction'), wrap((req) => {
  const db = getDb();
  const d = req.body || {};
  const orgId = currentOrgId(req);
  if (!d.account_id) throw badRequest('请选择出纳账户');
  const account = db.prepare('SELECT * FROM cash_accounts WHERE id = ? AND org_id = ?').get(d.account_id, orgId);
  if (!account) throw badRequest('出纳账户不存在', 404);
  if (!['receipt', 'payment'].includes(d.type)) throw badRequest('交易类型只能是 receipt 或 payment');
  const amount = Number(d.amount);
  if (!Number.isFinite(amount) || amount <= 0) throw badRequest('金额必须大于 0');
  const { currency, exchangeRate, error } = resolveCurrency(d.currency, db);
  if (error) throw badRequest(error);
  const baseAmount = round2(amount * exchangeRate);
  if (d.type === 'payment' && account.balance < baseAmount) throw badRequest('账户余额不足');
  const txnNo = d.txn_no || genNo('CT');
  if (db.prepare('SELECT 1 FROM cash_transactions WHERE org_id = ? AND txn_no = ?').get(orgId, txnNo)) throw badRequest('交易单号已存在');
  const id = uuidv4();
  const tx = db.transaction(() => {
    db.prepare(`INSERT INTO cash_transactions (id, org_id, txn_no, account_id, type, amount, currency, exchange_rate, base_amount, txn_date, counterparty, method, reference_type, reference_id, status, notes, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'posted', ?, ?)`)
      .run(id, orgId, txnNo, account.id, d.type, amount, currency, exchangeRate, baseAmount, d.txn_date || today(), d.counterparty || null, d.method || (account.type === 'cash' ? 'cash' : 'bank'), d.reference_type || 'other', d.reference_id || null, d.notes || null, req.user.id);
    const newBalance = d.type === 'receipt' ? round2(account.balance + baseAmount) : round2(account.balance - baseAmount);
    db.prepare("UPDATE cash_accounts SET balance = ?, updated_at = datetime('now') WHERE id = ?").run(newBalance, account.id);
  });
  tx();
  return { id, txn_no: txnNo, base_amount: baseAmount, message: '现金银行交易登记成功' };
}));

router.get('/transactions/:id', wrap((req) => {
  const db = getDb();
  const txn = db.prepare(`SELECT t.*, a.name as account_name FROM cash_transactions t LEFT JOIN cash_accounts a ON a.id = t.account_id WHERE t.id = ? AND t.org_id = ?`).get(req.params.id, currentOrgId(req));
  if (!txn) throw badRequest('交易记录不存在', 404);
  return txn;
}));

router.get('/reconciliations', wrap((req) => {
  const db = getDb();
  const { account_id = '', period = '' } = req.query;
  const extra = [];
  const params = [];
  if (account_id) { extra.push('r.account_id = ?'); params.push(account_id); }
  if (period) { extra.push('r.period = ?'); params.push(period); }
  return pagedQuery(db, {
    req,
    select: 'r.*, a.name as account_name, a.account_no',
    from: 'bank_reconciliations r LEFT JOIN cash_accounts a ON a.id = r.account_id',
    where: `WHERE r.org_id = ?${extra.length ? ' AND ' + extra.join(' AND ') : ''}`,
    params: [currentOrgId(req), ...params],
    orderBy: 'r.period DESC, r.created_at DESC',
  });
}));

router.post('/reconciliations', auditLog('finance', 'create_bank_reconciliation'), wrap((req) => {
  const db = getDb();
  const d = req.body || {};
  const orgId = currentOrgId(req);
  if (!d.account_id) throw badRequest('请选择银行账户');
  const account = db.prepare('SELECT * FROM cash_accounts WHERE id = ? AND org_id = ?').get(d.account_id, orgId);
  if (!account) throw badRequest('出纳账户不存在', 404);
  const period = d.period || currentPeriod();
  const statementBalance = Number(d.bank_statement_balance);
  if (!Number.isFinite(statementBalance)) throw badRequest('银行对账单余额无效');
  const id = uuidv4();
  const tx = db.transaction(() => {
    db.prepare('INSERT INTO bank_reconciliations (id, org_id, account_id, period, bank_statement_balance, book_balance, difference, status, notes, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, orgId, account.id, period, statementBalance, account.balance, round2(statementBalance - account.balance), 'draft', d.notes || null, req.user.id);
    const txns = db.prepare("SELECT * FROM cash_transactions WHERE org_id = ? AND account_id = ? AND substr(txn_date, 1, 7) = ?").all(orgId, account.id, period);
    for (const t of txns) {
      db.prepare('INSERT INTO bank_reconciliation_items (id, reconciliation_id, transaction_id, bank_ref, amount, matched) VALUES (?, ?, ?, ?, ?, 0)')
        .run(uuidv4(), id, t.id, t.txn_no, t.type === 'receipt' ? t.base_amount : -t.base_amount);
    }
  });
  tx();
  return { id, book_balance: account.balance, difference: round2(statementBalance - account.balance), message: '银行对账单创建成功' };
}));

router.post('/reconciliations/:id/confirm', auditLog('finance', 'confirm_bank_reconciliation', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const rec = db.prepare('SELECT * FROM bank_reconciliations WHERE id = ? AND org_id = ?').get(req.params.id, currentOrgId(req));
  if (!rec) throw badRequest('银行对账单不存在', 404);
  if (rec.status === 'confirmed') throw badRequest('对账单已确认');
  db.prepare("UPDATE bank_reconciliations SET status = 'confirmed' WHERE id = ?").run(rec.id);
  db.prepare('UPDATE bank_reconciliation_items SET matched = 1 WHERE reconciliation_id = ?').run(rec.id);
  return { message: '银行对账已确认', status: 'confirmed' };
}));

router.get('/notes', wrap((req) => {
  const db = getDb();
  const { type = '', status = '' } = req.query;
  const extra = [];
  const params = [];
  if (type) { extra.push('n.type = ?'); params.push(type); }
  if (status) { extra.push('n.status = ?'); params.push(status); }
  return pagedQuery(db, {
    req,
    select: 'n.*, a.name as account_name',
    from: 'cash_notes n LEFT JOIN cash_accounts a ON a.id = n.account_id',
    where: `WHERE n.org_id = ?${extra.length ? ' AND ' + extra.join(' AND ') : ''}`,
    params: [currentOrgId(req), ...params],
    orderBy: 'n.issue_date DESC, n.created_at DESC',
  });
}));

router.post('/notes', auditLog('finance', 'create_cash_note'), wrap((req) => {
  const db = getDb();
  const d = req.body || {};
  const orgId = currentOrgId(req);
  if (!d.type || !['receipt', 'payment'].includes(d.type)) throw badRequest('票据类型只能是 receipt 或 payment');
  const amount = Number(d.amount);
  if (!Number.isFinite(amount) || amount <= 0) throw badRequest('票据金额必须大于 0');
  const noteNo = d.note_no || genNo('NOTE');
  if (db.prepare('SELECT 1 FROM cash_notes WHERE org_id = ? AND note_no = ?').get(orgId, noteNo)) throw badRequest('票据编号已存在');
  const id = uuidv4();
  db.prepare('INSERT INTO cash_notes (id, org_id, note_no, type, account_id, amount, currency, issue_date, due_date, drawer, payee, status, notes, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(id, orgId, noteNo, d.type, d.account_id || null, amount, d.currency || 'CNY', d.issue_date || today(), d.due_date || null, d.drawer || null, d.payee || null, d.status || (d.type === 'receipt' ? 'received' : 'issued'), d.notes || null, req.user.id);
  return { id, note_no: noteNo, message: '票据登记成功' };
}));

router.post('/notes/:id/status', auditLog('finance', 'update_cash_note_status', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const note = db.prepare('SELECT * FROM cash_notes WHERE id = ? AND org_id = ?').get(req.params.id, currentOrgId(req));
  if (!note) throw badRequest('票据不存在', 404);
  const status = req.body?.status;
  if (!['received', 'issued', 'endorsed', 'discounted', 'settled', 'voided'].includes(status)) throw badRequest('不支持的票据状态');
  db.prepare('UPDATE cash_notes SET status = ? WHERE id = ?').run(status, note.id);
  return { message: '票据状态已更新', status };
}));

router.get('/summary', wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const accounts = db.prepare('SELECT type, COUNT(*) as cnt, COALESCE(SUM(balance), 0) as balance FROM cash_accounts WHERE org_id = ? GROUP BY type').all(orgId);
  const totalBalance = round2(accounts.reduce((s, a) => s + a.balance, 0));
  const cashBalance = round2(accounts.find(a => a.type === 'cash')?.balance || 0);
  const bankBalance = round2(accounts.find(a => a.type === 'bank')?.balance || 0);
  const todayStr = today();
  const todayStats = db.prepare(`SELECT
      COALESCE(SUM(CASE WHEN type = 'receipt' THEN base_amount ELSE 0 END), 0) as receipts,
      COALESCE(SUM(CASE WHEN type = 'payment' THEN base_amount ELSE 0 END), 0) as payments
    FROM cash_transactions WHERE org_id = ? AND txn_date = ? AND status = 'posted'`).get(orgId, todayStr);
  const notes = db.prepare("SELECT COUNT(*) as cnt, COALESCE(SUM(amount), 0) as amount FROM cash_notes WHERE org_id = ? AND status NOT IN ('settled','voided')").get(orgId);
  const unreconciled = db.prepare("SELECT COUNT(*) as cnt FROM bank_reconciliations WHERE org_id = ? AND status = 'draft'").get(orgId).cnt;
  return {
    total_balance: totalBalance,
    cash_balance: cashBalance,
    bank_balance: bankBalance,
    accounts_count: accounts.reduce((s, a) => s + a.cnt, 0),
    accounts_by_type: accounts,
    today_receipts: round2(todayStats.receipts),
    today_payments: round2(todayStats.payments),
    notes_count: notes.cnt,
    notes_amount: round2(notes.amount),
    unreconciled_count: unreconciled,
    period: currentPeriod(),
  };
}));

module.exports = router;
