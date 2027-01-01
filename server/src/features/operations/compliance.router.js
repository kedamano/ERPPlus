const express = require('express');
const { authenticate, requireAnyPermission } = require('../../middleware/auth');
const { orgContext } = require('../../middleware/org');
const {
  getDb, currentOrgId, uuidv4, today, wrap, badRequest,
  pagedQuery, auditLog, requireFields, toNumber,
} = require('./common');

const router = express.Router();
router.use(authenticate, requireAnyPermission('compliance', 'operations'), orgContext);

function riskLevel(score) {
  if (score >= 16) return 'critical';
  if (score >= 12) return 'high';
  if (score >= 6) return 'medium';
  return 'low';
}

router.get('/summary', wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const policies = db.prepare(`SELECT COUNT(*) as total,
      SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) as active,
      SUM(CASE WHEN status = 'draft' THEN 1 ELSE 0 END) as draft,
      SUM(CASE WHEN status = 'active' AND review_date IS NOT NULL AND review_date <= date('now', '+30 day') THEN 1 ELSE 0 END) as due_review
    FROM compliance_policies WHERE org_id = ?`).get(orgId);
  const risks = db.prepare(`SELECT COUNT(*) as total,
      SUM(CASE WHEN level = 'critical' THEN 1 ELSE 0 END) as critical,
      SUM(CASE WHEN level = 'high' THEN 1 ELSE 0 END) as high,
      SUM(CASE WHEN level = 'medium' THEN 1 ELSE 0 END) as medium,
      SUM(CASE WHEN level = 'low' THEN 1 ELSE 0 END) as low,
      SUM(CASE WHEN status != 'closed' THEN 1 ELSE 0 END) as open
    FROM risk_assessments WHERE org_id = ?`).get(orgId);
  const checks = db.prepare(`SELECT COUNT(*) as total,
      SUM(CASE WHEN result = 'pass' THEN 1 ELSE 0 END) as passed,
      SUM(CASE WHEN result = 'fail' THEN 1 ELSE 0 END) as failed,
      SUM(CASE WHEN result = 'pending' THEN 1 ELSE 0 END) as pending,
      SUM(CASE WHEN status != 'closed' THEN 1 ELSE 0 END) as open
    FROM compliance_checks WHERE org_id = ?`).get(orgId);
  const highRisks = db.prepare(`SELECT r.*, d.name as department_name, u.full_name as owner_name
    FROM risk_assessments r LEFT JOIN departments d ON d.id = r.department_id LEFT JOIN users u ON u.id = r.owner_id
    WHERE r.org_id = ? AND r.status != 'closed' AND r.level IN ('critical', 'high')
    ORDER BY r.risk_score DESC LIMIT 5`).all(orgId);
  const upcomingReviews = db.prepare(`SELECT p.*, u.full_name as owner_name FROM compliance_policies p
    LEFT JOIN users u ON u.id = p.owner_id
    WHERE p.org_id = ? AND p.status = 'active' AND p.review_date IS NOT NULL
    ORDER BY p.review_date ASC LIMIT 5`).all(orgId);
  return {
    policies,
    risks,
    checks: { ...checks, pass_rate: checks.total > 0 ? Math.round((checks.passed / checks.total) * 10000) / 100 : 0 },
    high_risks: highRisks,
    upcoming_reviews: upcomingReviews,
  };
}));

router.get('/policies', wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const { status = '', risk_level = '', keyword = '' } = req.query;
  const extra = [];
  const params = [orgId];
  if (status) { extra.push('p.status = ?'); params.push(status); }
  if (risk_level) { extra.push('p.risk_level = ?'); params.push(risk_level); }
  if (keyword) { extra.push('(p.title LIKE ? OR p.regulation LIKE ? OR p.category LIKE ?)'); params.push(`%${keyword}%`, `%${keyword}%`, `%${keyword}%`); }
  const where = `WHERE p.org_id = ?${extra.length ? ' AND ' + extra.join(' AND ') : ''}`;
  return pagedQuery(db, {
    req,
    select: 'p.*, u.full_name as owner_name',
    from: 'compliance_policies p LEFT JOIN users u ON u.id = p.owner_id',
    where,
    params,
    orderBy: 'p.created_at DESC',
  });
}));

router.post('/policies', auditLog('compliance', 'create_policy'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const d = req.body || {};
  requireFields(d, ['title']);
  const id = uuidv4();
  db.prepare(`INSERT INTO compliance_policies
    (id, org_id, title, category, regulation, description, owner_id, effective_date, review_date, status, risk_level)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
    id, orgId, String(d.title).trim(), d.category || 'internal', d.regulation || null,
    d.description || null, d.owner_id || req.user.id, d.effective_date || today(),
    d.review_date || null, d.status || 'active', d.risk_level || 'medium'
  );
  return { id, message: '合规制度创建成功' };
}));

router.put('/policies/:id', auditLog('compliance', 'update_policy'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = db.prepare('SELECT * FROM compliance_policies WHERE id = ? AND org_id = ?').get(req.params.id, orgId);
  if (!existing) throw badRequest('合规制度不存在', 404);
  const d = req.body || {};
  db.prepare(`UPDATE compliance_policies SET
    title = ?, category = ?, regulation = ?, description = ?, owner_id = ?, effective_date = ?,
    review_date = ?, status = ?, risk_level = ?, updated_at = datetime('now') WHERE id = ?`).run(
    d.title !== undefined ? String(d.title).trim() : existing.title,
    d.category !== undefined ? d.category : existing.category,
    d.regulation !== undefined ? d.regulation : existing.regulation,
    d.description !== undefined ? d.description : existing.description,
    d.owner_id !== undefined ? d.owner_id : existing.owner_id,
    d.effective_date !== undefined ? d.effective_date : existing.effective_date,
    d.review_date !== undefined ? (d.review_date || null) : existing.review_date,
    d.status !== undefined ? d.status : existing.status,
    d.risk_level !== undefined ? d.risk_level : existing.risk_level,
    existing.id
  );
  return { id: existing.id, message: '合规制度更新成功' };
}));

router.delete('/policies/:id', auditLog('compliance', 'delete_policy'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = db.prepare('SELECT id FROM compliance_policies WHERE id = ? AND org_id = ?').get(req.params.id, orgId);
  if (!existing) throw badRequest('合规制度不存在', 404);
  const used = db.prepare('SELECT COUNT(*) as cnt FROM compliance_checks WHERE policy_id = ?').get(existing.id).cnt;
  if (used > 0) throw badRequest('该制度已有关联检查记录，无法删除');
  db.prepare('DELETE FROM compliance_policies WHERE id = ?').run(existing.id);
  return { message: '合规制度删除成功' };
}));

router.get('/risks', wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const { level = '', status = '', keyword = '' } = req.query;
  const extra = [];
  const params = [orgId];
  if (level) { extra.push('r.level = ?'); params.push(level); }
  if (status) { extra.push('r.status = ?'); params.push(status); }
  if (keyword) { extra.push('(r.title LIKE ? OR r.category LIKE ? OR r.mitigation LIKE ?)'); params.push(`%${keyword}%`, `%${keyword}%`, `%${keyword}%`); }
  const where = `WHERE r.org_id = ?${extra.length ? ' AND ' + extra.join(' AND ') : ''}`;
  return pagedQuery(db, {
    req,
    select: 'r.*, d.name as department_name, u.full_name as owner_name',
    from: 'risk_assessments r LEFT JOIN departments d ON d.id = r.department_id LEFT JOIN users u ON u.id = r.owner_id',
    where,
    params,
    orderBy: 'r.risk_score DESC, r.created_at DESC',
  });
}));

router.post('/risks', auditLog('compliance', 'create_risk'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const d = req.body || {};
  requireFields(d, ['title']);
  const likelihood = Math.min(5, Math.max(1, toNumber(d.likelihood, 3)));
  const impact = Math.min(5, Math.max(1, toNumber(d.impact, 3)));
  const score = likelihood * impact;
  const id = uuidv4();
  db.prepare(`INSERT INTO risk_assessments
    (id, org_id, title, department_id, category, likelihood, impact, risk_score, level, owner_id, mitigation, status, assessed_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
    id, orgId, String(d.title).trim(), d.department_id || null, d.category || null,
    likelihood, impact, score, riskLevel(score), d.owner_id || req.user.id,
    d.mitigation || null, d.status || 'open', d.assessed_at || today()
  );
  return { id, risk_score: score, level: riskLevel(score), message: '风险评估创建成功' };
}));

router.put('/risks/:id', auditLog('compliance', 'update_risk'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = db.prepare('SELECT * FROM risk_assessments WHERE id = ? AND org_id = ?').get(req.params.id, orgId);
  if (!existing) throw badRequest('风险评估不存在', 404);
  const d = req.body || {};
  const likelihood = d.likelihood !== undefined ? Math.min(5, Math.max(1, toNumber(d.likelihood, existing.likelihood))) : existing.likelihood;
  const impact = d.impact !== undefined ? Math.min(5, Math.max(1, toNumber(d.impact, existing.impact))) : existing.impact;
  const score = likelihood * impact;
  db.prepare(`UPDATE risk_assessments SET
    title = ?, department_id = ?, category = ?, likelihood = ?, impact = ?, risk_score = ?, level = ?,
    owner_id = ?, mitigation = ?, status = ?, assessed_at = ?, updated_at = datetime('now') WHERE id = ?`).run(
    d.title !== undefined ? String(d.title).trim() : existing.title,
    d.department_id !== undefined ? (d.department_id || null) : existing.department_id,
    d.category !== undefined ? d.category : existing.category,
    likelihood, impact, score, riskLevel(score),
    d.owner_id !== undefined ? d.owner_id : existing.owner_id,
    d.mitigation !== undefined ? d.mitigation : existing.mitigation,
    d.status !== undefined ? d.status : existing.status,
    d.assessed_at !== undefined ? d.assessed_at : existing.assessed_at,
    existing.id
  );
  return { id: existing.id, risk_score: score, level: riskLevel(score), message: '风险评估更新成功' };
}));

router.delete('/risks/:id', auditLog('compliance', 'delete_risk'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = db.prepare('SELECT id FROM risk_assessments WHERE id = ? AND org_id = ?').get(req.params.id, orgId);
  if (!existing) throw badRequest('风险评估不存在', 404);
  db.prepare('DELETE FROM risk_assessments WHERE id = ?').run(existing.id);
  return { message: '风险评估删除成功' };
}));

router.get('/checks', wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const { result = '', status = '', keyword = '' } = req.query;
  const extra = [];
  const params = [orgId];
  if (result) { extra.push('c.result = ?'); params.push(result); }
  if (status) { extra.push('c.status = ?'); params.push(status); }
  if (keyword) { extra.push('(c.title LIKE ? OR c.findings LIKE ? OR p.title LIKE ?)'); params.push(`%${keyword}%`, `%${keyword}%`, `%${keyword}%`); }
  const where = `WHERE c.org_id = ?${extra.length ? ' AND ' + extra.join(' AND ') : ''}`;
  return pagedQuery(db, {
    req,
    select: 'c.*, p.title as policy_title, u.full_name as inspector_name',
    from: 'compliance_checks c LEFT JOIN compliance_policies p ON p.id = c.policy_id LEFT JOIN users u ON u.id = c.inspector_id',
    where,
    params,
    orderBy: 'c.check_date DESC, c.created_at DESC',
  });
}));

router.post('/checks', auditLog('compliance', 'create_check'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const d = req.body || {};
  requireFields(d, ['title']);
  if (d.policy_id && !db.prepare('SELECT 1 FROM compliance_policies WHERE id = ? AND org_id = ?').get(d.policy_id, orgId)) throw badRequest('合规制度不存在');
  const id = uuidv4();
  db.prepare(`INSERT INTO compliance_checks
    (id, org_id, policy_id, title, check_date, result, findings, rectification, status, inspector_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
    id, orgId, d.policy_id || null, String(d.title).trim(), d.check_date || today(),
    d.result || 'pending', d.findings || null, d.rectification || null,
    d.status || 'open', d.inspector_id || req.user.id
  );
  return { id, message: '合规检查创建成功' };
}));

router.put('/checks/:id', auditLog('compliance', 'update_check'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = db.prepare('SELECT * FROM compliance_checks WHERE id = ? AND org_id = ?').get(req.params.id, orgId);
  if (!existing) throw badRequest('合规检查不存在', 404);
  const d = req.body || {};
  db.prepare(`UPDATE compliance_checks SET
    policy_id = ?, title = ?, check_date = ?, result = ?, findings = ?, rectification = ?, status = ?, inspector_id = ?, updated_at = datetime('now')
    WHERE id = ?`).run(
    d.policy_id !== undefined ? (d.policy_id || null) : existing.policy_id,
    d.title !== undefined ? String(d.title).trim() : existing.title,
    d.check_date !== undefined ? d.check_date : existing.check_date,
    d.result !== undefined ? d.result : existing.result,
    d.findings !== undefined ? d.findings : existing.findings,
    d.rectification !== undefined ? d.rectification : existing.rectification,
    d.status !== undefined ? d.status : existing.status,
    d.inspector_id !== undefined ? d.inspector_id : existing.inspector_id,
    existing.id
  );
  return { id: existing.id, message: '合规检查更新成功' };
}));

router.delete('/checks/:id', auditLog('compliance', 'delete_check'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = db.prepare('SELECT id FROM compliance_checks WHERE id = ? AND org_id = ?').get(req.params.id, orgId);
  if (!existing) throw badRequest('合规检查不存在', 404);
  db.prepare('DELETE FROM compliance_checks WHERE id = ?').run(existing.id);
  return { message: '合规检查删除成功' };
}));

module.exports = router;
