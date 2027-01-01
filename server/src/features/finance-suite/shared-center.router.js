const {
  financeRouter, wrap, badRequest, parseJson, round2, uuidv4, auditLog, getDb,
  currentOrgId, pagedQuery, genNo,
} = require('./common');

const router = financeRouter('shared');

const CAPABILITIES = [
  { key: 'task_pool', name: '任务池', description: '统一归集各业务模块提交的财务共享任务' },
  { key: 'claim', name: '任务认领', description: '共享会计从任务池自主认领待办任务' },
  { key: 'assign', name: '任务分配', description: '主管按技能与负载分配任务及复核人' },
  { key: 'approve', name: '任务审批', description: '复核人审批通过任务并留痕' },
  { key: 'reject', name: '任务退回', description: '复核不通过退回并记录原因' },
  { key: 'transfer', name: '任务转派', description: '支持任务在共享人员之间转派' },
  { key: 'complete', name: '任务完成', description: '任务处理完成并归档' },
  { key: 'priority', name: '优先级管理', description: '高/中/低优先级标记与排序' },
  { key: 'batch', name: '批量处理', description: '批量认领、审批、退回、完成与分配' },
  { key: 'logs', name: '任务轨迹', description: '完整记录任务状态流转与操作日志' },
  { key: 'notes', name: '任务备注', description: '任务处理备注与补充说明' },
  { key: 'attachments', name: '附件管理', description: '任务关联单据与附件信息' },
  { key: 'catalog', name: '服务目录', description: '定义共享服务项目、分类与 SLA' },
  { key: 'knowledge', name: '知识库', description: '共享审核要点与常见问题知识沉淀' },
  { key: 'quality', name: '质量抽检', description: '对已完成任务进行质量评分与问题记录' },
  { key: 'routing', name: '路由规则', description: '按任务类型与优先级自动路由到处理角色' },
  { key: 'overdue', name: '超时预警', description: '识别已超期未完成任务并预警' },
  { key: 'workload', name: '工作量统计', description: '按处理人统计任务量与完成情况' },
  { key: 'source_trace', name: '来源追溯', description: '追溯任务来源模块与来源单据' },
  { key: 'sla', name: '服务时效', description: '按 SLA 统计按时完成率' },
  { key: 'dashboard', name: '运营看板', description: '共享中心整体运营指标看板' },
  { key: 'performance', name: '绩效分析', description: '处理人质量、时效与工作量综合分析' },
];

function getTask(db, id, orgId) {
  const task = db.prepare(`SELECT t.*, u.full_name as assignee_name, r.full_name as reviewer_name, c.full_name as creator_name
    FROM shared_tasks t
    LEFT JOIN users u ON u.id = t.assignee_id
    LEFT JOIN users r ON r.id = t.reviewer_id
    LEFT JOIN users c ON c.id = t.created_by
    WHERE t.id = ? AND t.org_id = ?`).get(id, orgId);
  if (!task) throw badRequest('共享任务不存在', 404);
  return task;
}

function addLog(db, taskId, action, fromStatus, toStatus, operatorId, comment) {
  db.prepare('INSERT INTO shared_task_logs (id, task_id, action, from_status, to_status, operator_id, comment) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(uuidv4(), taskId, action, fromStatus || null, toStatus || null, operatorId || null, comment || null);
}

function transition(req, id, action, nextStatus, extra = {}) {
  const db = getDb();
  const orgId = currentOrgId(req);
  const task = getTask(db, id, orgId);
  const updates = [];
  const params = [];
  if (extra.assignee_id !== undefined) { updates.push('assignee_id = ?'); params.push(extra.assignee_id); }
  if (extra.reviewer_id !== undefined) { updates.push('reviewer_id = ?'); params.push(extra.reviewer_id); }
  if (extra.priority !== undefined) { updates.push('priority = ?'); params.push(extra.priority); }
  if (extra.notes !== undefined) { updates.push('notes = ?'); params.push(extra.notes); }
  if (nextStatus) { updates.push('status = ?'); params.push(nextStatus); }
  if (action === 'claim') { updates.push('claimed_at = datetime(\'now\')'); }
  if (action === 'complete') { updates.push('completed_at = datetime(\'now\')'); }
  updates.push("updated_at = datetime('now')");
  db.prepare(`UPDATE shared_tasks SET ${updates.join(', ')} WHERE id = ?`).run(...params, task.id);
  addLog(db, task.id, action, task.status, nextStatus || task.status, req.user.id, extra.comment || null);
  return getTask(db, task.id, orgId);
}

router.get('/capabilities', wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const counts = {
    task_pool: db.prepare('SELECT COUNT(*) as cnt FROM shared_tasks WHERE org_id = ?').get(orgId).cnt,
    catalog: db.prepare('SELECT COUNT(*) as cnt FROM shared_service_catalog WHERE org_id = ?').get(orgId).cnt,
    knowledge: db.prepare('SELECT COUNT(*) as cnt FROM shared_knowledge WHERE org_id = ?').get(orgId).cnt,
    quality: db.prepare('SELECT COUNT(*) as cnt FROM shared_quality_checks WHERE org_id = ?').get(orgId).cnt,
    routing: db.prepare('SELECT COUNT(*) as cnt FROM shared_routing_rules WHERE org_id = ?').get(orgId).cnt,
    overdue: db.prepare("SELECT COUNT(*) as cnt FROM shared_tasks WHERE org_id = ? AND due_at < date('now') AND status NOT IN ('completed','rejected')").get(orgId).cnt,
  };
  return { total: CAPABILITIES.length, items: CAPABILITIES.map(c => ({ ...c, count: counts[c.key] ?? null })) };
}));

router.get('/tasks', wrap((req) => {
  const db = getDb();
  const { status = '', type = '', priority = '', assignee_id = '', source_module = '', keyword = '', overdue = '' } = req.query;
  const extra = [];
  const params = [];
  if (status) { extra.push('t.status = ?'); params.push(status); }
  if (type) { extra.push('t.type = ?'); params.push(type); }
  if (priority) { extra.push('t.priority = ?'); params.push(priority); }
  if (assignee_id) { extra.push('t.assignee_id = ?'); params.push(assignee_id); }
  if (source_module) { extra.push('t.source_module = ?'); params.push(source_module); }
  if (keyword) { extra.push('(t.task_no LIKE ? OR t.title LIKE ?)'); params.push(`%${keyword}%`, `%${keyword}%`); }
  if (overdue === '1' || overdue === 'true') extra.push("t.due_at < date('now') AND t.status NOT IN ('completed','rejected')");
  const result = pagedQuery(db, {
    req,
    select: 't.*, u.full_name as assignee_name, r.full_name as reviewer_name, c.full_name as creator_name',
    from: 'shared_tasks t LEFT JOIN users u ON u.id = t.assignee_id LEFT JOIN users r ON r.id = t.reviewer_id LEFT JOIN users c ON c.id = t.created_by',
    where: `WHERE t.org_id = ?${extra.length ? ' AND ' + extra.join(' AND ') : ''}`,
    params: [currentOrgId(req), ...params],
    orderBy: "CASE t.priority WHEN 'high' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END, t.due_at ASC, t.created_at DESC",
  });
  result.data = result.data.map(t => ({ ...t, payload: parseJson(t.payload, {}) }));
  return result;
}));

router.post('/tasks', auditLog('finance', 'create_shared_task'), wrap((req) => {
  const db = getDb();
  const d = req.body || {};
  if (!d.title) throw badRequest('任务标题不能为空');
  const orgId = currentOrgId(req);
  const id = uuidv4();
  const taskNo = d.task_no || genNo('ST');
  db.prepare(`INSERT INTO shared_tasks (id, org_id, task_no, title, type, source_module, source_id, priority, status, assignee_id, reviewer_id, amount, currency, due_at, payload, notes, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(id, orgId, taskNo, d.title, d.type || 'general', d.source_module || 'manual', d.source_id || null, d.priority || 'medium', d.assignee_id ? 'claimed' : 'pending', d.assignee_id || null, d.reviewer_id || null, Number(d.amount) || 0, d.currency || 'CNY', d.due_at || null, JSON.stringify(d.payload || {}), d.notes || null, req.user.id);
  addLog(db, id, 'create', null, d.assignee_id ? 'claimed' : 'pending', req.user.id, d.notes || '创建共享任务');
  return { id, task_no: taskNo, message: '共享任务创建成功' };
}));

router.post('/tasks/batch', auditLog('finance', 'batch_shared_tasks'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const { ids, action, assignee_id, reviewer_id, comment } = req.body || {};
  if (!Array.isArray(ids) || ids.length === 0) throw badRequest('请选择要处理的任务');
  if (!['claim', 'assign', 'approve', 'reject', 'complete'].includes(action)) throw badRequest('不支持的批量操作');
  const results = [];
  const tx = db.transaction(() => {
    for (const id of ids) {
      const task = db.prepare('SELECT * FROM shared_tasks WHERE id = ? AND org_id = ?').get(id, orgId);
      if (!task) { results.push({ id, success: false, error: '任务不存在' }); continue; }
      try {
        if (action === 'claim') transition(req, id, 'claim', 'claimed', { assignee_id: req.user.id, comment });
        else if (action === 'assign') transition(req, id, 'assign', task.status === 'pending' ? 'claimed' : task.status, { assignee_id: assignee_id || task.assignee_id, reviewer_id: reviewer_id ?? task.reviewer_id, comment });
        else if (action === 'approve') transition(req, id, 'approve', 'approved', { comment });
        else if (action === 'reject') transition(req, id, 'reject', 'rejected', { comment });
        else if (action === 'complete') transition(req, id, 'complete', 'completed', { comment });
        results.push({ id, success: true });
      } catch (e) {
        results.push({ id, success: false, error: e.message });
      }
    }
  });
  tx();
  return { total: ids.length, success: results.filter(r => r.success).length, results };
}));

router.get('/tasks/:id', wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const task = getTask(db, req.params.id, orgId);
  const logs = db.prepare(`SELECT l.*, u.full_name as operator_name FROM shared_task_logs l LEFT JOIN users u ON u.id = l.operator_id WHERE l.task_id = ? ORDER BY l.created_at DESC`).all(task.id);
  const quality = db.prepare('SELECT * FROM shared_quality_checks WHERE task_id = ? ORDER BY checked_at DESC').all(task.id);
  return { ...task, payload: parseJson(task.payload, {}), logs, quality_checks: quality };
}));

router.post('/tasks/:id/claim', auditLog('finance', 'claim_shared_task', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const task = getTask(db, req.params.id, currentOrgId(req));
  if (task.status !== 'pending') throw badRequest('只有待认领任务可以认领');
  return { task: transition(req, task.id, 'claim', 'claimed', { assignee_id: req.user.id, comment: req.body?.comment }), message: '任务认领成功' };
}));

router.post('/tasks/:id/assign', auditLog('finance', 'assign_shared_task', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const task = getTask(db, req.params.id, currentOrgId(req));
  const d = req.body || {};
  if (!d.assignee_id && !d.reviewer_id) throw badRequest('请指定处理人或复核人');
  const nextStatus = task.status === 'pending' ? 'claimed' : task.status;
  return { task: transition(req, task.id, 'assign', nextStatus, { assignee_id: d.assignee_id ?? task.assignee_id, reviewer_id: d.reviewer_id ?? task.reviewer_id, comment: d.comment || '任务分配' }), message: '任务分配成功' };
}));

router.post('/tasks/:id/approve', auditLog('finance', 'approve_shared_task', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const task = getTask(db, req.params.id, currentOrgId(req));
  if (['completed', 'rejected'].includes(task.status)) throw badRequest('当前状态不可审批');
  return { task: transition(req, task.id, 'approve', 'approved', { reviewer_id: req.user.id, comment: req.body?.comment || '审批通过' }), message: '任务审批通过' };
}));

router.post('/tasks/:id/reject', auditLog('finance', 'reject_shared_task', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const task = getTask(db, req.params.id, currentOrgId(req));
  if (['completed', 'rejected'].includes(task.status)) throw badRequest('当前状态不可退回');
  return { task: transition(req, task.id, 'reject', 'rejected', { reviewer_id: req.user.id, comment: req.body?.comment || '退回修改' }), message: '任务已退回' };
}));

router.post('/tasks/:id/complete', auditLog('finance', 'complete_shared_task', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const task = getTask(db, req.params.id, currentOrgId(req));
  if (task.status === 'completed') throw badRequest('任务已完成');
  return { task: transition(req, task.id, 'complete', 'completed', { comment: req.body?.comment || '任务完成' }), message: '任务已完成' };
}));

router.post('/tasks/:id/transfer', auditLog('finance', 'transfer_shared_task', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const task = getTask(db, req.params.id, currentOrgId(req));
  const d = req.body || {};
  if (!d.assignee_id) throw badRequest('请选择转派处理人');
  if (d.assignee_id === task.assignee_id) throw badRequest('转派处理人与当前处理人相同');
  return { task: transition(req, task.id, 'transfer', 'claimed', { assignee_id: d.assignee_id, comment: d.comment || '任务转派' }), message: '任务转派成功' };
}));

router.post('/tasks/:id/priority', auditLog('finance', 'update_shared_task_priority', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const task = getTask(db, req.params.id, currentOrgId(req));
  const priority = req.body?.priority;
  if (!['high', 'medium', 'low'].includes(priority)) throw badRequest('优先级只能是 high / medium / low');
  const priorityLabel = { high: '高', medium: '中', low: '低' }[priority] || priority;
  return { task: transition(req, task.id, 'priority', task.status, { priority, comment: `优先级调整为${priorityLabel}` }), message: '优先级已更新' };
}));

router.post('/tasks/:id/notes', auditLog('finance', 'update_shared_task_notes', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const task = getTask(db, req.params.id, currentOrgId(req));
  const notes = req.body?.notes ?? '';
  db.prepare("UPDATE shared_tasks SET notes = ?, updated_at = datetime('now') WHERE id = ?").run(notes, task.id);
  addLog(db, task.id, 'notes', task.status, task.status, req.user.id, '更新任务备注');
  return { message: '任务备注已更新', notes };
}));

router.get('/tasks/:id/logs', wrap((req) => {
  const db = getDb();
  const task = getTask(db, req.params.id, currentOrgId(req));
  return db.prepare(`SELECT l.*, u.full_name as operator_name FROM shared_task_logs l LEFT JOIN users u ON u.id = l.operator_id WHERE l.task_id = ? ORDER BY l.created_at DESC`).all(task.id);
}));

router.get('/overdue', wrap((req) => {
  const db = getDb();
  const rows = db.prepare(`SELECT t.*, u.full_name as assignee_name, CAST(julianday('now') - julianday(t.due_at) AS INTEGER) as overdue_days
    FROM shared_tasks t LEFT JOIN users u ON u.id = t.assignee_id
    WHERE t.org_id = ? AND t.due_at < date('now') AND t.status NOT IN ('completed','rejected')
    ORDER BY t.due_at ASC`).all(currentOrgId(req));
  return { data: rows, total: rows.length };
}));

router.get('/workload', wrap((req) => {
  const db = getDb();
  const rows = db.prepare(`SELECT u.id as user_id, u.full_name as name,
      COUNT(t.id) as total,
      SUM(CASE WHEN t.status IN ('pending','claimed','in_review') THEN 1 ELSE 0 END) as active,
      SUM(CASE WHEN t.status = 'completed' THEN 1 ELSE 0 END) as completed,
      SUM(CASE WHEN t.status = 'rejected' THEN 1 ELSE 0 END) as rejected
    FROM shared_tasks t JOIN users u ON u.id = t.assignee_id
    WHERE t.org_id = ? GROUP BY u.id ORDER BY total DESC`).all(currentOrgId(req));
  return { data: rows, total: rows.length };
}));

router.get('/catalog', wrap((req) => {
  const db = getDb();
  return db.prepare('SELECT * FROM shared_service_catalog WHERE org_id = ? ORDER BY category, code').all(currentOrgId(req));
}));

router.post('/catalog', auditLog('finance', 'create_shared_service'), wrap((req) => {
  const db = getDb();
  const d = req.body || {};
  if (!d.code || !d.name) throw badRequest('服务编码与名称不能为空');
  const orgId = currentOrgId(req);
  if (db.prepare('SELECT 1 FROM shared_service_catalog WHERE org_id = ? AND code = ?').get(orgId, d.code)) throw badRequest('服务编码已存在');
  const id = uuidv4();
  db.prepare('INSERT INTO shared_service_catalog (id, org_id, code, name, category, sla_hours, description) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(id, orgId, d.code, d.name, d.category || '通用', Number(d.sla_hours) || 24, d.description || null);
  return { id, message: '共享服务创建成功' };
}));

router.put('/catalog/:id', auditLog('finance', 'update_shared_service', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const existing = db.prepare('SELECT * FROM shared_service_catalog WHERE id = ? AND org_id = ?').get(req.params.id, currentOrgId(req));
  if (!existing) throw badRequest('共享服务不存在', 404);
  const d = req.body || {};
  db.prepare('UPDATE shared_service_catalog SET name = ?, category = ?, sla_hours = ?, description = ?, status = ? WHERE id = ?')
    .run(d.name ?? existing.name, d.category ?? existing.category, Number(d.sla_hours ?? existing.sla_hours), d.description ?? existing.description, d.status ?? existing.status, existing.id);
  return { message: '共享服务更新成功' };
}));

router.delete('/catalog/:id', auditLog('finance', 'delete_shared_service', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const existing = db.prepare('SELECT id FROM shared_service_catalog WHERE id = ? AND org_id = ?').get(req.params.id, currentOrgId(req));
  if (!existing) throw badRequest('共享服务不存在', 404);
  db.prepare('DELETE FROM shared_service_catalog WHERE id = ?').run(existing.id);
  return { message: '共享服务已删除' };
}));

router.get('/knowledge', wrap((req) => {
  const db = getDb();
  const rows = db.prepare('SELECT * FROM shared_knowledge WHERE org_id = ? ORDER BY created_at DESC').all(currentOrgId(req));
  return rows.map(r => ({ ...r, tags: parseJson(r.tags, []) }));
}));

router.post('/knowledge', auditLog('finance', 'create_shared_knowledge'), wrap((req) => {
  const db = getDb();
  const d = req.body || {};
  if (!d.title) throw badRequest('知识标题不能为空');
  const id = uuidv4();
  db.prepare('INSERT INTO shared_knowledge (id, org_id, title, category, content, tags, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(id, currentOrgId(req), d.title, d.category || '通用', d.content || '', JSON.stringify(Array.isArray(d.tags) ? d.tags : []), req.user.id);
  return { id, message: '知识条目创建成功' };
}));

router.put('/knowledge/:id', auditLog('finance', 'update_shared_knowledge', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const existing = db.prepare('SELECT * FROM shared_knowledge WHERE id = ? AND org_id = ?').get(req.params.id, currentOrgId(req));
  if (!existing) throw badRequest('知识条目不存在', 404);
  const d = req.body || {};
  db.prepare("UPDATE shared_knowledge SET title = ?, category = ?, content = ?, tags = ?, updated_at = datetime('now') WHERE id = ?")
    .run(d.title ?? existing.title, d.category ?? existing.category, d.content ?? existing.content, JSON.stringify(d.tags ?? parseJson(existing.tags, [])), existing.id);
  return { message: '知识条目更新成功' };
}));

router.delete('/knowledge/:id', auditLog('finance', 'delete_shared_knowledge', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const existing = db.prepare('SELECT id FROM shared_knowledge WHERE id = ? AND org_id = ?').get(req.params.id, currentOrgId(req));
  if (!existing) throw badRequest('知识条目不存在', 404);
  db.prepare('DELETE FROM shared_knowledge WHERE id = ?').run(existing.id);
  return { message: '知识条目已删除' };
}));

router.get('/quality-checks', wrap((req) => {
  const db = getDb();
  return pagedQuery(db, {
    req,
    select: 'q.*, t.task_no, t.title as task_title, u.full_name as checker_name',
    from: 'shared_quality_checks q LEFT JOIN shared_tasks t ON t.id = q.task_id LEFT JOIN users u ON u.id = q.checker_id',
    where: 'WHERE q.org_id = ?',
    params: [currentOrgId(req)],
    orderBy: 'q.checked_at DESC',
  });
}));

router.post('/quality-checks', auditLog('finance', 'create_quality_check'), wrap((req) => {
  const db = getDb();
  const d = req.body || {};
  const orgId = currentOrgId(req);
  if (!d.task_id) throw badRequest('请选择抽检任务');
  const task = db.prepare('SELECT id FROM shared_tasks WHERE id = ? AND org_id = ?').get(d.task_id, orgId);
  if (!task) throw badRequest('任务不存在', 404);
  const score = Number(d.score);
  if (!Number.isFinite(score) || score < 0 || score > 100) throw badRequest('质量评分应在 0-100 之间');
  const id = uuidv4();
  db.prepare('INSERT INTO shared_quality_checks (id, org_id, task_id, checker_id, score, result, issues) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(id, orgId, task.id, req.user.id, score, d.result || (score >= 90 ? 'pass' : 'issue'), d.issues || null);
  return { id, message: '质量抽检记录创建成功' };
}));

router.get('/routing-rules', wrap((req) => {
  const db = getDb();
  const rows = db.prepare('SELECT * FROM shared_routing_rules WHERE org_id = ? ORDER BY priority ASC').all(currentOrgId(req));
  return rows.map(r => ({ ...r, condition: parseJson(r.condition, {}) }));
}));

router.post('/routing-rules', auditLog('finance', 'create_routing_rule'), wrap((req) => {
  const db = getDb();
  const d = req.body || {};
  if (!d.name) throw badRequest('规则名称不能为空');
  const id = uuidv4();
  db.prepare('INSERT INTO shared_routing_rules (id, org_id, name, condition, target_role, priority, enabled) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(id, currentOrgId(req), d.name, JSON.stringify(d.condition || {}), d.target_role || '财务经理', Number(d.priority) || 10, d.enabled === 0 ? 0 : 1);
  return { id, message: '路由规则创建成功' };
}));

router.put('/routing-rules/:id', auditLog('finance', 'update_routing_rule', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const existing = db.prepare('SELECT * FROM shared_routing_rules WHERE id = ? AND org_id = ?').get(req.params.id, currentOrgId(req));
  if (!existing) throw badRequest('路由规则不存在', 404);
  const d = req.body || {};
  db.prepare('UPDATE shared_routing_rules SET name = ?, condition = ?, target_role = ?, priority = ?, enabled = ? WHERE id = ?')
    .run(d.name ?? existing.name, JSON.stringify(d.condition ?? parseJson(existing.condition, {})), d.target_role ?? existing.target_role, Number(d.priority ?? existing.priority), d.enabled === undefined ? existing.enabled : (d.enabled ? 1 : 0), existing.id);
  return { message: '路由规则更新成功' };
}));

router.delete('/routing-rules/:id', auditLog('finance', 'delete_routing_rule', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const existing = db.prepare('SELECT id FROM shared_routing_rules WHERE id = ? AND org_id = ?').get(req.params.id, currentOrgId(req));
  if (!existing) throw badRequest('路由规则不存在', 404);
  db.prepare('DELETE FROM shared_routing_rules WHERE id = ?').run(existing.id);
  return { message: '路由规则已删除' };
}));

router.get('/stats', wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const byStatus = db.prepare('SELECT status, COUNT(*) as cnt FROM shared_tasks WHERE org_id = ? GROUP BY status').all(orgId);
  const byType = db.prepare('SELECT type, COUNT(*) as cnt, COALESCE(SUM(amount), 0) as amount FROM shared_tasks WHERE org_id = ? GROUP BY type').all(orgId);
  const byPriority = db.prepare('SELECT priority, COUNT(*) as cnt FROM shared_tasks WHERE org_id = ? GROUP BY priority').all(orgId);
  const total = db.prepare('SELECT COUNT(*) as cnt FROM shared_tasks WHERE org_id = ?').get(orgId).cnt;
  const completed = db.prepare("SELECT COUNT(*) as cnt FROM shared_tasks WHERE org_id = ? AND status = 'completed'").get(orgId).cnt;
  const overdue = db.prepare("SELECT COUNT(*) as cnt FROM shared_tasks WHERE org_id = ? AND due_at < date('now') AND status NOT IN ('completed','rejected')").get(orgId).cnt;
  const avgHours = db.prepare("SELECT COALESCE(AVG((julianday(completed_at) - julianday(created_at)) * 24), 0) as hours FROM shared_tasks WHERE org_id = ? AND completed_at IS NOT NULL").get(orgId).hours;
  const finished = db.prepare('SELECT COUNT(*) as cnt FROM shared_tasks WHERE org_id = ? AND completed_at IS NOT NULL').get(orgId).cnt;
  const slaMet = db.prepare("SELECT COUNT(*) as cnt FROM shared_tasks WHERE org_id = ? AND completed_at IS NOT NULL AND (due_at IS NULL OR completed_at <= due_at)").get(orgId).cnt;
  const quality = db.prepare('SELECT COALESCE(AVG(score), 0) as avg_score, COUNT(*) as cnt FROM shared_quality_checks WHERE org_id = ?').get(orgId);
  const workload = db.prepare(`SELECT u.full_name as name, COUNT(t.id) as total,
      SUM(CASE WHEN t.status = 'completed' THEN 1 ELSE 0 END) as completed
    FROM shared_tasks t JOIN users u ON u.id = t.assignee_id WHERE t.org_id = ? GROUP BY u.id ORDER BY total DESC LIMIT 5`).all(orgId);
  return {
    total,
    completed,
    completion_rate: total ? round2((completed / total) * 100) : 0,
    overdue,
    avg_completion_hours: round2(avgHours),
    sla_compliance_rate: finished ? round2((slaMet / finished) * 100) : 100,
    quality_avg_score: round2(quality.avg_score),
    quality_checks: quality.cnt,
    by_status: byStatus,
    by_type: byType,
    by_priority: byPriority,
    workload,
    catalog_count: db.prepare('SELECT COUNT(*) as cnt FROM shared_service_catalog WHERE org_id = ?').get(orgId).cnt,
    knowledge_count: db.prepare('SELECT COUNT(*) as cnt FROM shared_knowledge WHERE org_id = ?').get(orgId).cnt,
    routing_rules_count: db.prepare('SELECT COUNT(*) as cnt FROM shared_routing_rules WHERE org_id = ?').get(orgId).cnt,
    capabilities_count: CAPABILITIES.length,
  };
}));

module.exports = router;
