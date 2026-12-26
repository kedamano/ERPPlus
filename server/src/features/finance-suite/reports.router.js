const {
  financeRouter, wrap, badRequest, parseJson, round2, uuidv4, auditLog, getDb,
  currentOrgId, currentPeriod,
} = require('./common');

const router = financeRouter('reports');

function periodActivity(db, orgId, period) {
  return db.prepare(`
    SELECT a.code, a.name, a.type,
           COALESCE(SUM(vi.debit), 0) as debit,
           COALESCE(SUM(vi.credit), 0) as credit
    FROM voucher_items vi
    JOIN vouchers v ON v.id = vi.voucher_id
    JOIN accounts a ON a.id = vi.account_id
    WHERE v.org_id = ? AND substr(v.date, 1, 7) = ?
    GROUP BY a.id
    ORDER BY a.code
  `).all(orgId, period);
}

function accountBalances(db) {
  return db.prepare('SELECT * FROM accounts ORDER BY code').all();
}

function buildBalanceSheet(db, orgId, period) {
  const accounts = accountBalances(db);
  const assets = accounts.filter(a => a.type === 'asset').map(a => ({
    code: a.code, name: a.name, amount: round2(a.code === '1602' ? -Math.abs(a.balance) : a.balance),
  }));
  const liabilities = accounts.filter(a => a.type === 'liability').map(a => ({ code: a.code, name: a.name, amount: round2(a.balance) }));
  const equity = accounts.filter(a => a.type === 'equity').map(a => ({ code: a.code, name: a.name, amount: round2(a.balance) }));
  const totalAssets = round2(assets.reduce((s, r) => s + r.amount, 0));
  const totalLiabilities = round2(liabilities.reduce((s, r) => s + r.amount, 0));
  const totalEquity = round2(equity.reduce((s, r) => s + r.amount, 0));
  return {
    period,
    assets,
    liabilities,
    equity,
    total_assets: totalAssets,
    total_liabilities: totalLiabilities,
    total_equity: totalEquity,
    total_liabilities_equity: round2(totalLiabilities + totalEquity),
    balanced: totalAssets === round2(totalLiabilities + totalEquity),
  };
}

function buildIncomeStatement(db, orgId, period) {
  const rows = periodActivity(db, orgId, period);
  const revenueRows = rows.filter(r => r.type === 'revenue').map(r => ({
    code: r.code, name: r.name, amount: round2(r.credit - r.debit),
  }));
  const expenseRows = rows.filter(r => r.type === 'expense').map(r => ({
    code: r.code, name: r.name, amount: round2(r.debit - r.credit),
  }));
  const totalRevenue = round2(revenueRows.reduce((s, r) => s + r.amount, 0));
  const totalExpense = round2(expenseRows.reduce((s, r) => s + r.amount, 0));
  return {
    period,
    revenue: revenueRows,
    expenses: expenseRows,
    total_revenue: totalRevenue,
    total_expense: totalExpense,
    net_profit: round2(totalRevenue - totalExpense),
  };
}

function buildCashFlow(db, orgId, period) {
  const rows = db.prepare(`
    SELECT type, reference_type, method, COUNT(*) as cnt, COALESCE(SUM(base_amount), 0) as amount
    FROM cash_transactions
    WHERE org_id = ? AND substr(txn_date, 1, 7) = ? AND status = 'posted'
    GROUP BY type, reference_type, method
  `).all(orgId, period);
  const receipts = round2(rows.filter(r => r.type === 'receipt').reduce((s, r) => s + r.amount, 0));
  const payments = round2(rows.filter(r => r.type === 'payment').reduce((s, r) => s + r.amount, 0));
  const byReference = {};
  for (const r of rows) {
    const key = r.reference_type || 'other';
    if (!byReference[key]) byReference[key] = { reference_type: key, receipt: 0, payment: 0 };
    if (r.type === 'receipt') byReference[key].receipt = round2(byReference[key].receipt + r.amount);
    else byReference[key].payment = round2(byReference[key].payment + r.amount);
  }
  const accounts = db.prepare('SELECT COALESCE(SUM(balance), 0) as total FROM cash_accounts WHERE org_id = ?').get(orgId).total;
  return {
    period,
    receipts,
    payments,
    net_flow: round2(receipts - payments),
    cash_balance: round2(accounts),
    by_reference: Object.values(byReference).map(r => ({ ...r, net: round2(r.receipt - r.payment) })),
    details: rows.map(r => ({ ...r, amount: round2(r.amount) })),
  };
}

router.get('/templates', wrap((req) => {
  const db = getDb();
  const rows = db.prepare('SELECT * FROM report_templates WHERE org_id = ? ORDER BY is_system DESC, code').all(currentOrgId(req));
  return rows.map(r => ({ ...r, formula: parseJson(r.formula, []) }));
}));

router.post('/templates', auditLog('finance', 'create_report_template'), wrap((req) => {
  const db = getDb();
  const d = req.body || {};
  if (!d.code || !d.name) throw badRequest('报表编码与名称不能为空');
  const orgId = currentOrgId(req);
  if (db.prepare('SELECT 1 FROM report_templates WHERE org_id = ? AND code = ?').get(orgId, d.code)) throw badRequest('报表编码已存在');
  const id = uuidv4();
  db.prepare('INSERT INTO report_templates (id, org_id, code, name, type, formula, is_system, created_by) VALUES (?, ?, ?, ?, ?, ?, 0, ?)')
    .run(id, orgId, d.code, d.name, d.type || 'custom', JSON.stringify(Array.isArray(d.formula) ? d.formula : []), req.user.id);
  return { id, message: '报表模板创建成功' };
}));

router.put('/templates/:id', auditLog('finance', 'update_report_template', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const existing = db.prepare('SELECT * FROM report_templates WHERE id = ? AND org_id = ?').get(req.params.id, currentOrgId(req));
  if (!existing) throw badRequest('报表模板不存在', 404);
  if (existing.is_system) throw badRequest('系统报表模板不可修改');
  const d = req.body || {};
  db.prepare("UPDATE report_templates SET name = ?, type = ?, formula = ?, updated_at = datetime('now') WHERE id = ?")
    .run(d.name ?? existing.name, d.type ?? existing.type, JSON.stringify(d.formula ?? parseJson(existing.formula, [])), existing.id);
  return { message: '报表模板更新成功' };
}));

router.delete('/templates/:id', auditLog('finance', 'delete_report_template', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const existing = db.prepare('SELECT * FROM report_templates WHERE id = ? AND org_id = ?').get(req.params.id, currentOrgId(req));
  if (!existing) throw badRequest('报表模板不存在', 404);
  if (existing.is_system) throw badRequest('系统报表模板不可删除');
  db.prepare('DELETE FROM report_templates WHERE id = ?').run(existing.id);
  return { message: '报表模板已删除' };
}));

router.get('/balance-sheet', wrap((req) => {
  const db = getDb();
  return buildBalanceSheet(db, currentOrgId(req), req.query.period || currentPeriod());
}));

router.get('/income-statement', wrap((req) => {
  const db = getDb();
  return buildIncomeStatement(db, currentOrgId(req), req.query.period || currentPeriod());
}));

router.get('/cash-flow', wrap((req) => {
  const db = getDb();
  return buildCashFlow(db, currentOrgId(req), req.query.period || currentPeriod());
}));

router.get('/custom/:code', wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const period = req.query.period || currentPeriod();
  const tpl = db.prepare('SELECT * FROM report_templates WHERE org_id = ? AND code = ?').get(orgId, req.params.code);
  if (!tpl) throw badRequest('报表模板不存在', 404);
  const formula = parseJson(tpl.formula, []);
  const accounts = accountBalances(db);
  const activity = periodActivity(db, orgId, period);
  const activityByCode = Object.fromEntries(activity.map(a => [a.code, a]));
  const lines = formula.map(line => {
    const codes = Array.isArray(line.account_codes) ? line.account_codes : [];
    let amount = 0;
    for (const code of codes) {
      const acc = accounts.find(a => a.code === code);
      if (!acc) continue;
      if (acc.type === 'revenue' || acc.type === 'expense') {
        const act = activityByCode[code];
        amount += act ? (acc.type === 'revenue' ? act.credit - act.debit : act.debit - act.credit) : 0;
      } else {
        amount += acc.balance;
      }
    }
    return { label: line.label || codes.join('+'), account_codes: codes, amount: round2(amount * (Number(line.sign) || 1)) };
  });
  return {
    code: tpl.code,
    name: tpl.name,
    type: tpl.type,
    period,
    lines,
    total: round2(lines.reduce((s, l) => s + l.amount, 0)),
  };
}));

router.get('/summary', wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const period = req.query.period || currentPeriod();
  const bs = buildBalanceSheet(db, orgId, period);
  const is = buildIncomeStatement(db, orgId, period);
  const cf = buildCashFlow(db, orgId, period);
  return {
    period,
    total_assets: bs.total_assets,
    total_liabilities: bs.total_liabilities,
    total_equity: bs.total_equity,
    balanced: bs.balanced,
    total_revenue: is.total_revenue,
    total_expense: is.total_expense,
    net_profit: is.net_profit,
    cash_balance: cf.cash_balance,
    net_cash_flow: cf.net_flow,
    templates_count: db.prepare('SELECT COUNT(*) as cnt FROM report_templates WHERE org_id = ?').get(orgId).cnt,
  };
}));

module.exports = router;
