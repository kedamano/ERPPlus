const {
  financeRouter, wrap, badRequest, round2, resolveCurrency, uuidv4, auditLog, getDb,
  currentOrgId, pagedQuery, today, currentPeriod, genNo,
} = require('./common');

const router = financeRouter('expenses');

function getClaim(db, id, orgId) {
  const claim = db.prepare(`SELECT c.*, u.full_name as applicant_name, d.name as department_name, a.full_name as approver_name, p.name as project_name
    FROM expense_claims c
    LEFT JOIN users u ON u.id = c.applicant_id
    LEFT JOIN departments d ON d.id = c.department_id
    LEFT JOIN users a ON a.id = c.approver_id
    LEFT JOIN projects p ON p.id = c.project_id
    WHERE c.id = ? AND c.org_id = ?`).get(id, orgId);
  if (!claim) throw badRequest('费用报销单不存在', 404);
  return claim;
}

function claimItems(db, claimId) {
  return db.prepare('SELECT * FROM expense_claim_items WHERE claim_id = ?').all(claimId);
}

function claimAllocations(db, claimId) {
  return db.prepare(`SELECT al.*, p.name as project_name FROM expense_allocations al LEFT JOIN projects p ON p.id = al.project_id WHERE al.claim_id = ?`).all(claimId);
}

function budgetFor(db, orgId, departmentId, category, period) {
  if (!departmentId || !category) return null;
  return db.prepare('SELECT * FROM expense_budgets WHERE org_id = ? AND department_id = ? AND category = ? AND period = ?').get(orgId, departmentId, category, period);
}

router.get('/claims', wrap((req) => {
  const db = getDb();
  const { status = '', category = '', department_id = '', keyword = '' } = req.query;
  const extra = [];
  const params = [];
  if (status) { extra.push('c.status = ?'); params.push(status); }
  if (category) { extra.push('c.category = ?'); params.push(category); }
  if (department_id) { extra.push('c.department_id = ?'); params.push(department_id); }
  if (keyword) {
    extra.push('(c.claim_no LIKE ? OR c.title LIKE ? OR u.full_name LIKE ? OR d.name LIKE ?)');
    params.push(`%${keyword}%`, `%${keyword}%`, `%${keyword}%`, `%${keyword}%`);
  }
  return pagedQuery(db, {
    req,
    select: 'c.*, u.full_name as applicant_name, d.name as department_name, a.full_name as approver_name',
    from: 'expense_claims c LEFT JOIN users u ON u.id = c.applicant_id LEFT JOIN departments d ON d.id = c.department_id LEFT JOIN users a ON a.id = c.approver_id',
    where: `WHERE c.org_id = ?${extra.length ? ' AND ' + extra.join(' AND ') : ''}`,
    params: [currentOrgId(req), ...params],
    orderBy: 'c.created_at DESC',
  });
}));

router.post('/claims', auditLog('finance', 'create_expense_claim'), wrap((req) => {
  const db = getDb();
  const d = req.body || {};
  const orgId = currentOrgId(req);
  if (!d.title) throw badRequest('报销事由不能为空');
  const items = Array.isArray(d.items) ? d.items : [];
  const amount = d.amount !== undefined && d.amount !== '' ? Number(d.amount) : round2(items.reduce((s, i) => s + (Number(i.amount) || 0), 0));
  if (!Number.isFinite(amount) || amount <= 0) throw badRequest('报销金额必须大于 0');
  const { currency, exchangeRate, error } = resolveCurrency(d.currency, db);
  if (error) throw badRequest(error);
  const baseAmount = round2(amount * exchangeRate);
  const expenseDate = d.expense_date || today();
  const period = expenseDate.slice(0, 7);
  const status = d.status === 'submitted' ? 'submitted' : 'draft';
  const id = uuidv4();
  const claimNo = d.claim_no || genNo('EXP');
  const tx = db.transaction(() => {
    db.prepare(`INSERT INTO expense_claims (id, org_id, claim_no, title, category, applicant_id, department_id, amount, currency, exchange_rate, base_amount, expense_date, status, cost_center, project_id, description, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(id, orgId, claimNo, d.title, d.category || 'office', d.applicant_id || req.user.id, d.department_id || null, amount, currency, exchangeRate, baseAmount, expenseDate, status, d.cost_center || null, d.project_id || null, d.description || null, req.user.id);
    for (const it of items) {
      db.prepare('INSERT INTO expense_claim_items (id, claim_id, category, description, amount, tax_rate, invoice_no, expense_date) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .run(uuidv4(), id, it.category || d.category || 'office', it.description || null, Number(it.amount) || 0, Number(it.tax_rate) || 0, it.invoice_no || null, it.expense_date || expenseDate);
    }
    if (Array.isArray(d.allocations)) {
      for (const al of d.allocations) {
        db.prepare('INSERT INTO expense_allocations (id, claim_id, cost_center, project_id, ratio, amount) VALUES (?, ?, ?, ?, ?, ?)')
          .run(uuidv4(), id, al.cost_center || d.cost_center || null, al.project_id || null, Number(al.ratio) || 1, Number(al.amount) || 0);
      }
    }
  });
  tx();
  const budget = budgetFor(db, orgId, d.department_id, d.category || 'office', period);
  const budgetWarning = budget && budget.used_amount + baseAmount > budget.budget_amount ? '本次报销将超出部门预算' : null;
  return { id, claim_no: claimNo, amount, currency, exchange_rate: exchangeRate, base_amount: baseAmount, status, budget_warning: budgetWarning, message: '费用报销单创建成功' };
}));

router.get('/claims/:id', wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const claim = getClaim(db, req.params.id, orgId);
  return { ...claim, items: claimItems(db, claim.id), allocations: claimAllocations(db, claim.id) };
}));

router.put('/claims/:id', auditLog('finance', 'update_expense_claim', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = getClaim(db, req.params.id, orgId);
  if (!['draft', 'rejected'].includes(existing.status)) throw badRequest('只有草稿或已退回的报销单可以修改');
  const d = req.body || {};
  const items = Array.isArray(d.items) ? d.items : null;
  const amount = d.amount !== undefined ? Number(d.amount) : (items ? round2(items.reduce((s, i) => s + (Number(i.amount) || 0), 0)) : existing.amount);
  if (!Number.isFinite(amount) || amount <= 0) throw badRequest('报销金额必须大于 0');
  const { currency, exchangeRate, error } = resolveCurrency(d.currency ?? existing.currency, db);
  if (error) throw badRequest(error);
  const baseAmount = round2(amount * exchangeRate);
  const tx = db.transaction(() => {
    db.prepare(`UPDATE expense_claims SET title = ?, category = ?, department_id = ?, amount = ?, currency = ?, exchange_rate = ?, base_amount = ?, expense_date = ?, cost_center = ?, project_id = ?, description = ?, updated_at = datetime('now') WHERE id = ?`)
      .run(d.title ?? existing.title, d.category ?? existing.category, d.department_id ?? existing.department_id, amount, currency, exchangeRate, baseAmount, d.expense_date ?? existing.expense_date, d.cost_center ?? existing.cost_center, d.project_id ?? existing.project_id, d.description ?? existing.description, existing.id);
    if (items) {
      db.prepare('DELETE FROM expense_claim_items WHERE claim_id = ?').run(existing.id);
      for (const it of items) {
        db.prepare('INSERT INTO expense_claim_items (id, claim_id, category, description, amount, tax_rate, invoice_no, expense_date) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
          .run(uuidv4(), existing.id, it.category || d.category || existing.category, it.description || null, Number(it.amount) || 0, Number(it.tax_rate) || 0, it.invoice_no || null, it.expense_date || existing.expense_date);
      }
    }
  });
  tx();
  return { message: '费用报销单更新成功', amount, base_amount: baseAmount };
}));

router.post('/claims/:id/submit', auditLog('finance', 'submit_expense_claim', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const claim = getClaim(db, req.params.id, orgId);
  if (!['draft', 'rejected'].includes(claim.status)) throw badRequest('当前状态不可提交');
  db.prepare("UPDATE expense_claims SET status = 'submitted', updated_at = datetime('now') WHERE id = ?").run(claim.id);
  return { message: '报销单已提交审批', status: 'submitted' };
}));

router.post('/claims/:id/approve', auditLog('finance', 'approve_expense_claim', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const claim = getClaim(db, req.params.id, orgId);
  if (claim.status !== 'submitted') throw badRequest('只有已提交的报销单可以审批');
  const period = (claim.expense_date || today()).slice(0, 7);
  const budget = budgetFor(db, orgId, claim.department_id, claim.category, period);
  if (budget && budget.used_amount + claim.base_amount > budget.budget_amount) {
    throw badRequest(`超出部门预算：预算 ${budget.budget_amount}，已使用 ${budget.used_amount}，本次 ${claim.base_amount}`);
  }
  const tx = db.transaction(() => {
    db.prepare("UPDATE expense_claims SET status = 'approved', approver_id = ?, approved_at = datetime('now'), updated_at = datetime('now') WHERE id = ?").run(req.user.id, claim.id);
    if (budget) {
      db.prepare('UPDATE expense_budgets SET used_amount = ? WHERE id = ?').run(round2(budget.used_amount + claim.base_amount), budget.id);
    }
  });
  tx();
  return { message: '报销单审批通过', status: 'approved' };
}));

router.post('/claims/:id/reject', auditLog('finance', 'reject_expense_claim', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const claim = getClaim(db, req.params.id, orgId);
  if (claim.status !== 'submitted') throw badRequest('只有已提交的报销单可以退回');
  db.prepare("UPDATE expense_claims SET status = 'rejected', approver_id = ?, approved_at = datetime('now'), updated_at = datetime('now') WHERE id = ?").run(req.user.id, claim.id);
  return { message: '报销单已退回', status: 'rejected' };
}));

router.post('/claims/:id/pay', auditLog('finance', 'pay_expense_claim', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const claim = getClaim(db, req.params.id, orgId);
  if (claim.status !== 'approved') throw badRequest('只有已审批的报销单可以付款');
  const d = req.body || {};
  const method = d.payment_method || 'bank';
  let txnId = null;
  const tx = db.transaction(() => {
    db.prepare("UPDATE expense_claims SET status = 'paid', paid_at = datetime('now'), payment_method = ?, updated_at = datetime('now') WHERE id = ?").run(method, claim.id);
    if (d.account_id) {
      const account = db.prepare('SELECT * FROM cash_accounts WHERE id = ? AND org_id = ?').get(d.account_id, orgId);
      if (!account) throw badRequest('出纳账户不存在', 404);
      if (account.balance < claim.base_amount) throw badRequest('账户余额不足');
      txnId = uuidv4();
      db.prepare(`INSERT INTO cash_transactions (id, org_id, txn_no, account_id, type, amount, currency, exchange_rate, base_amount, txn_date, counterparty, method, reference_type, reference_id, status, notes, created_by)
        VALUES (?, ?, ?, ?, 'payment', ?, ?, ?, ?, ?, ?, ?, 'expense_claim', ?, 'posted', ?, ?)`)
        .run(txnId, orgId, genNo('CT'), account.id, claim.amount, claim.currency, claim.exchange_rate, claim.base_amount, today(), claim.title, method, claim.id, `报销付款：${claim.claim_no}`, req.user.id);
      db.prepare("UPDATE cash_accounts SET balance = ?, updated_at = datetime('now') WHERE id = ?").run(round2(account.balance - claim.base_amount), account.id);
    }
  });
  tx();
  return { message: '报销单已付款', status: 'paid', cash_transaction_id: txnId };
}));

router.delete('/claims/:id', auditLog('finance', 'delete_expense_claim', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const claim = getClaim(db, req.params.id, orgId);
  if (!['draft', 'rejected'].includes(claim.status)) throw badRequest('只有草稿或已退回的报销单可以删除');
  db.prepare('DELETE FROM expense_claims WHERE id = ?').run(claim.id);
  return { message: '报销单已删除' };
}));

router.get('/budgets', wrap((req) => {
  const db = getDb();
  const { period = '', department_id = '', category = '' } = req.query;
  const extra = [];
  const params = [];
  if (period) { extra.push('b.period = ?'); params.push(period); }
  if (department_id) { extra.push('b.department_id = ?'); params.push(department_id); }
  if (category) { extra.push('b.category = ?'); params.push(category); }
  const rows = db.prepare(`SELECT b.*, d.name as department_name,
      CASE WHEN b.budget_amount > 0 THEN ROUND(b.used_amount * 100.0 / b.budget_amount, 2) ELSE 0 END as usage_rate
    FROM expense_budgets b LEFT JOIN departments d ON d.id = b.department_id
    WHERE b.org_id = ?${extra.length ? ' AND ' + extra.join(' AND ') : ''} ORDER BY b.period DESC, d.name`).all(currentOrgId(req), ...params);
  return rows;
}));

router.post('/budgets', auditLog('finance', 'save_expense_budget'), wrap((req) => {
  const db = getDb();
  const d = req.body || {};
  const orgId = currentOrgId(req);
  if (!d.department_id || !d.category) throw badRequest('请选择部门与费用类别');
  const period = d.period || currentPeriod();
  const budgetAmount = Number(d.budget_amount);
  if (!Number.isFinite(budgetAmount) || budgetAmount <= 0) throw badRequest('预算金额必须大于 0');
  const existing = db.prepare('SELECT * FROM expense_budgets WHERE org_id = ? AND department_id = ? AND category = ? AND period = ?').get(orgId, d.department_id, d.category, period);
  if (existing) {
    db.prepare('UPDATE expense_budgets SET budget_amount = ? WHERE id = ?').run(budgetAmount, existing.id);
    return { id: existing.id, message: '预算已更新' };
  }
  const id = uuidv4();
  db.prepare('INSERT INTO expense_budgets (id, org_id, department_id, category, period, budget_amount, used_amount) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(id, orgId, d.department_id, d.category, period, budgetAmount, Number(d.used_amount) || 0);
  return { id, message: '预算创建成功' };
}));

router.put('/budgets/:id', auditLog('finance', 'update_expense_budget', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const existing = db.prepare('SELECT * FROM expense_budgets WHERE id = ? AND org_id = ?').get(req.params.id, currentOrgId(req));
  if (!existing) throw badRequest('预算不存在', 404);
  const d = req.body || {};
  const budgetAmount = d.budget_amount !== undefined ? Number(d.budget_amount) : existing.budget_amount;
  if (!Number.isFinite(budgetAmount) || budgetAmount <= 0) throw badRequest('预算金额必须大于 0');
  db.prepare('UPDATE expense_budgets SET budget_amount = ?, used_amount = ? WHERE id = ?')
    .run(budgetAmount, d.used_amount !== undefined ? Number(d.used_amount) : existing.used_amount, existing.id);
  return { message: '预算更新成功' };
}));

router.get('/allocations', wrap((req) => {
  const db = getDb();
  const { claim_id = '' } = req.query;
  const extra = [];
  const params = [];
  if (claim_id) { extra.push('al.claim_id = ?'); params.push(claim_id); }
  const rows = db.prepare(`SELECT al.*, c.claim_no, c.title as claim_title, p.name as project_name
    FROM expense_allocations al JOIN expense_claims c ON c.id = al.claim_id LEFT JOIN projects p ON p.id = al.project_id
    WHERE c.org_id = ?${extra.length ? ' AND ' + extra.join(' AND ') : ''} ORDER BY al.rowid DESC`).all(currentOrgId(req), ...params);
  return { data: rows, total: rows.length };
}));

router.get('/summary', wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const byStatus = db.prepare('SELECT status, COUNT(*) as cnt, COALESCE(SUM(base_amount), 0) as amount FROM expense_claims WHERE org_id = ? GROUP BY status').all(orgId);
  const statusMap = Object.fromEntries(byStatus.map(s => [s.status, s]));
  const total = db.prepare('SELECT COUNT(*) as cnt, COALESCE(SUM(base_amount), 0) as amount FROM expense_claims WHERE org_id = ?').get(orgId);
  const period = req.query.period || currentPeriod();
  const budgets = db.prepare('SELECT COUNT(*) as cnt, COALESCE(SUM(budget_amount), 0) as budget_amount, COALESCE(SUM(used_amount), 0) as used_amount FROM expense_budgets WHERE org_id = ? AND period = ?').get(orgId, period);
  const byCategory = db.prepare('SELECT category, COUNT(*) as cnt, COALESCE(SUM(base_amount), 0) as amount FROM expense_claims WHERE org_id = ? GROUP BY category ORDER BY amount DESC').all(orgId);
  return {
    total_count: total.cnt,
    total_amount: round2(total.amount),
    pending_count: statusMap.submitted?.cnt || 0,
    pending_amount: round2(statusMap.submitted?.amount || 0),
    approved_count: statusMap.approved?.cnt || 0,
    approved_amount: round2(statusMap.approved?.amount || 0),
    paid_count: statusMap.paid?.cnt || 0,
    paid_amount: round2(statusMap.paid?.amount || 0),
    rejected_count: statusMap.rejected?.cnt || 0,
    draft_count: statusMap.draft?.cnt || 0,
    by_status: byStatus,
    by_category: byCategory,
    period,
    budget_total: round2(budgets.budget_amount),
    budget_used: round2(budgets.used_amount),
    budget_usage_rate: budgets.budget_amount > 0 ? round2((budgets.used_amount / budgets.budget_amount) * 100) : 0,
    budgets_count: budgets.cnt,
  };
}));

module.exports = router;
