const express = require('express');
const { authenticate, requireAnyPermission } = require('../../middleware/auth');
const { orgContext } = require('../../middleware/org');
const {
  getDb, currentOrgId, uuidv4, wrap, badRequest, parseJson,
  pagedQuery, auditLog, requireFields,
} = require('./common');

const router = express.Router();
router.use(authenticate, requireAnyPermission('collaboration', 'operations'), orgContext);

function normalizeSteps(steps) {
  if (!Array.isArray(steps)) return [];
  return steps.map((step, index) => ({
    name: String(step?.name || `审批节点 ${index + 1}`).trim(),
    role: String(step?.role || '').trim(),
    approver_id: step?.approver_id || null,
  }));
}

function workflowDetail(db, id, orgId) {
  const instance = db.prepare(`SELECT i.*, d.name as definition_name, d.steps_json, u.full_name as applicant_name
    FROM workflow_instances i
    LEFT JOIN workflow_definitions d ON d.id = i.definition_id
    LEFT JOIN users u ON u.id = i.applicant_id
    WHERE i.id = ? AND i.org_id = ?`).get(id, orgId);
  if (!instance) throw badRequest('审批实例不存在', 404);
  const steps = parseJson(instance.steps_json, []);
  const actions = db.prepare(`SELECT a.*, u.full_name as actor_name FROM workflow_actions a
    LEFT JOIN users u ON u.id = a.actor_id WHERE a.instance_id = ? ORDER BY a.created_at ASC, a.step_index ASC`).all(id);
  return {
    ...instance,
    steps,
    current_step_name: steps[instance.current_step]?.name || null,
    total_steps: steps.length,
    payload: parseJson(instance.payload_json, {}),
    actions,
  };
}

router.get('/summary', wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const tasks = db.prepare(`SELECT COUNT(*) as total,
      SUM(CASE WHEN status = 'todo' THEN 1 ELSE 0 END) as todo,
      SUM(CASE WHEN status = 'in_progress' THEN 1 ELSE 0 END) as in_progress,
      SUM(CASE WHEN status = 'done' THEN 1 ELSE 0 END) as done,
      SUM(CASE WHEN status = 'blocked' THEN 1 ELSE 0 END) as blocked,
      SUM(CASE WHEN status != 'done' AND due_date IS NOT NULL AND due_date < date('now') THEN 1 ELSE 0 END) as overdue
    FROM collab_tasks WHERE org_id = ?`).get(orgId);
  const docs = db.prepare(`SELECT COUNT(*) as total,
      SUM(CASE WHEN status = 'published' THEN 1 ELSE 0 END) as published,
      SUM(CASE WHEN status = 'draft' THEN 1 ELSE 0 END) as draft
    FROM collab_documents WHERE org_id = ?`).get(orgId);
  const workflows = db.prepare(`SELECT COUNT(*) as total,
      SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) as pending,
      SUM(CASE WHEN status = 'approved' THEN 1 ELSE 0 END) as approved,
      SUM(CASE WHEN status = 'rejected' THEN 1 ELSE 0 END) as rejected
    FROM workflow_instances WHERE org_id = ?`).get(orgId);
  const recentTasks = db.prepare(`SELECT t.*, u.full_name as assignee_name, p.name as project_name
    FROM collab_tasks t LEFT JOIN users u ON u.id = t.assignee_id LEFT JOIN projects p ON p.id = t.project_id
    WHERE t.org_id = ? ORDER BY t.created_at DESC LIMIT 5`).all(orgId);
  const pendingApprovals = db.prepare(`SELECT i.*, d.name as definition_name, u.full_name as applicant_name
    FROM workflow_instances i LEFT JOIN workflow_definitions d ON d.id = i.definition_id
    LEFT JOIN users u ON u.id = i.applicant_id
    WHERE i.org_id = ? AND i.status = 'pending' ORDER BY i.created_at DESC LIMIT 5`).all(orgId);
  return { tasks, documents: docs, workflows, recent_tasks: recentTasks, pending_approvals: pendingApprovals };
}));

router.get('/tasks', wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const { status = '', priority = '', keyword = '', project_id = '' } = req.query;
  const extra = [];
  const params = [orgId];
  if (status) { extra.push('t.status = ?'); params.push(status); }
  if (priority) { extra.push('t.priority = ?'); params.push(priority); }
  if (project_id) { extra.push('t.project_id = ?'); params.push(project_id); }
  if (keyword) { extra.push('(t.title LIKE ? OR t.description LIKE ?)'); params.push(`%${keyword}%`, `%${keyword}%`); }
  const where = `WHERE t.org_id = ?${extra.length ? ' AND ' + extra.join(' AND ') : ''}`;
  return pagedQuery(db, {
    req,
    select: 't.*, u.full_name as assignee_name, c.full_name as creator_name, p.name as project_name',
    from: 'collab_tasks t LEFT JOIN users u ON u.id = t.assignee_id LEFT JOIN users c ON c.id = t.creator_id LEFT JOIN projects p ON p.id = t.project_id',
    where,
    params,
    orderBy: "CASE t.priority WHEN 'high' THEN 0 WHEN 'normal' THEN 1 ELSE 2 END, t.due_date ASC, t.created_at DESC",
  });
}));

router.post('/tasks', auditLog('collaboration', 'create_task'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const d = req.body || {};
  requireFields(d, ['title']);
  if (d.project_id && !db.prepare('SELECT 1 FROM projects WHERE id = ? AND org_id = ?').get(d.project_id, orgId)) throw badRequest('项目不存在');
  if (d.assignee_id && !db.prepare('SELECT 1 FROM users WHERE id = ?').get(d.assignee_id)) throw badRequest('负责人不存在');
  const id = uuidv4();
  const status = d.status || 'todo';
  db.prepare(`INSERT INTO collab_tasks
    (id, org_id, title, description, project_id, assignee_id, creator_id, priority, status, due_date, completed_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
    id, orgId, String(d.title).trim(), d.description || null, d.project_id || null,
    d.assignee_id || req.user.id, req.user.id, d.priority || 'normal', status,
    d.due_date || null, status === 'done' ? new Date().toISOString().slice(0, 19).replace('T', ' ') : null
  );
  return { id, message: '协同任务创建成功' };
}));

router.put('/tasks/:id', auditLog('collaboration', 'update_task'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = db.prepare('SELECT * FROM collab_tasks WHERE id = ? AND org_id = ?').get(req.params.id, orgId);
  if (!existing) throw badRequest('协同任务不存在', 404);
  const d = req.body || {};
  const status = d.status !== undefined ? d.status : existing.status;
  const completedAt = status === 'done'
    ? (existing.completed_at || new Date().toISOString().slice(0, 19).replace('T', ' '))
    : null;
  db.prepare(`UPDATE collab_tasks SET
    title = ?, description = ?, project_id = ?, assignee_id = ?, priority = ?, status = ?,
    due_date = ?, completed_at = ?, updated_at = datetime('now') WHERE id = ?`).run(
    d.title !== undefined ? String(d.title).trim() : existing.title,
    d.description !== undefined ? d.description : existing.description,
    d.project_id !== undefined ? (d.project_id || null) : existing.project_id,
    d.assignee_id !== undefined ? (d.assignee_id || null) : existing.assignee_id,
    d.priority !== undefined ? d.priority : existing.priority,
    status,
    d.due_date !== undefined ? d.due_date : existing.due_date,
    completedAt,
    existing.id
  );
  return { id: existing.id, message: '协同任务更新成功' };
}));

router.delete('/tasks/:id', auditLog('collaboration', 'delete_task'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = db.prepare('SELECT id FROM collab_tasks WHERE id = ? AND org_id = ?').get(req.params.id, orgId);
  if (!existing) throw badRequest('协同任务不存在', 404);
  db.prepare('DELETE FROM collab_tasks WHERE id = ?').run(existing.id);
  return { message: '协同任务删除成功' };
}));

router.get('/documents', wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const { status = '', category = '', keyword = '' } = req.query;
  const extra = [];
  const params = [orgId];
  if (status) { extra.push('d.status = ?'); params.push(status); }
  if (category) { extra.push('d.category = ?'); params.push(category); }
  if (keyword) { extra.push('(d.title LIKE ? OR d.content LIKE ?)'); params.push(`%${keyword}%`, `%${keyword}%`); }
  const where = `WHERE d.org_id = ?${extra.length ? ' AND ' + extra.join(' AND ') : ''}`;
  return pagedQuery(db, {
    req,
    select: 'd.*, u.full_name as owner_name',
    from: 'collab_documents d LEFT JOIN users u ON u.id = d.owner_id',
    where,
    params,
    orderBy: 'd.updated_at DESC',
  });
}));

router.post('/documents', auditLog('collaboration', 'create_document'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const d = req.body || {};
  requireFields(d, ['title']);
  const id = uuidv4();
  db.prepare(`INSERT INTO collab_documents
    (id, org_id, title, category, content, version, status, owner_id, shared_with)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
    id, orgId, String(d.title).trim(), d.category || 'general', d.content || '',
    Number(d.version) || 1, d.status || 'draft', d.owner_id || req.user.id, d.shared_with || null
  );
  return { id, message: '协同文档创建成功' };
}));

router.put('/documents/:id', auditLog('collaboration', 'update_document'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = db.prepare('SELECT * FROM collab_documents WHERE id = ? AND org_id = ?').get(req.params.id, orgId);
  if (!existing) throw badRequest('协同文档不存在', 404);
  const d = req.body || {};
  const contentChanged = d.content !== undefined && d.content !== existing.content;
  const version = d.version !== undefined ? Number(d.version) : (contentChanged ? (existing.version || 1) + 1 : existing.version);
  db.prepare(`UPDATE collab_documents SET
    title = ?, category = ?, content = ?, version = ?, status = ?, owner_id = ?, shared_with = ?, updated_at = datetime('now')
    WHERE id = ?`).run(
    d.title !== undefined ? String(d.title).trim() : existing.title,
    d.category !== undefined ? d.category : existing.category,
    d.content !== undefined ? d.content : existing.content,
    version,
    d.status !== undefined ? d.status : existing.status,
    d.owner_id !== undefined ? d.owner_id : existing.owner_id,
    d.shared_with !== undefined ? d.shared_with : existing.shared_with,
    existing.id
  );
  return { id: existing.id, message: '协同文档更新成功' };
}));

router.delete('/documents/:id', auditLog('collaboration', 'delete_document'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = db.prepare('SELECT id FROM collab_documents WHERE id = ? AND org_id = ?').get(req.params.id, orgId);
  if (!existing) throw badRequest('协同文档不存在', 404);
  db.prepare('DELETE FROM collab_documents WHERE id = ?').run(existing.id);
  return { message: '协同文档删除成功' };
}));

router.get('/workflows', wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const rows = db.prepare(`SELECT d.*, u.full_name as creator_name,
      (SELECT COUNT(*) FROM workflow_instances i WHERE i.definition_id = d.id) as instance_count,
      (SELECT COUNT(*) FROM workflow_instances i WHERE i.definition_id = d.id AND i.status = 'pending') as pending_count
    FROM workflow_definitions d LEFT JOIN users u ON u.id = d.created_by
    WHERE d.org_id = ? ORDER BY d.created_at DESC`).all(orgId);
  return { data: rows.map(row => ({ ...row, steps: parseJson(row.steps_json, []) })), total: rows.length };
}));

router.post('/workflows', auditLog('collaboration', 'create_workflow'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const d = req.body || {};
  requireFields(d, ['name']);
  const steps = normalizeSteps(d.steps);
  if (steps.length === 0) throw badRequest('审批流程至少需要一个节点');
  const id = uuidv4();
  db.prepare(`INSERT INTO workflow_definitions (id, org_id, name, module, description, steps_json, status, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(
    id, orgId, String(d.name).trim(), d.module || 'general', d.description || null,
    JSON.stringify(steps), d.status || 'active', req.user.id
  );
  return { id, message: '审批流程创建成功' };
}));

router.put('/workflows/:id', auditLog('collaboration', 'update_workflow'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = db.prepare('SELECT * FROM workflow_definitions WHERE id = ? AND org_id = ?').get(req.params.id, orgId);
  if (!existing) throw badRequest('审批流程不存在', 404);
  const d = req.body || {};
  const steps = d.steps !== undefined ? normalizeSteps(d.steps) : parseJson(existing.steps_json, []);
  if (steps.length === 0) throw badRequest('审批流程至少需要一个节点');
  db.prepare(`UPDATE workflow_definitions SET name = ?, module = ?, description = ?, steps_json = ?, status = ?, updated_at = datetime('now')
    WHERE id = ?`).run(
    d.name !== undefined ? String(d.name).trim() : existing.name,
    d.module !== undefined ? d.module : existing.module,
    d.description !== undefined ? d.description : existing.description,
    JSON.stringify(steps),
    d.status !== undefined ? d.status : existing.status,
    existing.id
  );
  return { id: existing.id, message: '审批流程更新成功' };
}));

router.delete('/workflows/:id', auditLog('collaboration', 'delete_workflow'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = db.prepare('SELECT id FROM workflow_definitions WHERE id = ? AND org_id = ?').get(req.params.id, orgId);
  if (!existing) throw badRequest('审批流程不存在', 404);
  const used = db.prepare('SELECT COUNT(*) as cnt FROM workflow_instances WHERE definition_id = ?').get(existing.id).cnt;
  if (used > 0) throw badRequest('该流程已有审批实例，无法删除');
  db.prepare('DELETE FROM workflow_definitions WHERE id = ?').run(existing.id);
  return { message: '审批流程删除成功' };
}));

router.get('/workflow-instances', wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const { status = '', keyword = '', definition_id = '' } = req.query;
  const extra = [];
  const params = [orgId];
  if (status) { extra.push('i.status = ?'); params.push(status); }
  if (definition_id) { extra.push('i.definition_id = ?'); params.push(definition_id); }
  if (keyword) { extra.push('(i.title LIKE ? OR d.name LIKE ?)'); params.push(`%${keyword}%`, `%${keyword}%`); }
  const where = `WHERE i.org_id = ?${extra.length ? ' AND ' + extra.join(' AND ') : ''}`;
  const result = pagedQuery(db, {
    req,
    select: `i.*, d.name as definition_name, d.steps_json, u.full_name as applicant_name`,
    from: 'workflow_instances i LEFT JOIN workflow_definitions d ON d.id = i.definition_id LEFT JOIN users u ON u.id = i.applicant_id',
    where,
    params,
    orderBy: 'i.created_at DESC',
  });
  result.data = result.data.map(row => {
    const steps = parseJson(row.steps_json, []);
    return {
      ...row,
      steps,
      total_steps: steps.length,
      current_step_name: steps[row.current_step]?.name || null,
    };
  });
  return result;
}));

router.get('/workflow-instances/:id', wrap((req) => {
  const db = getDb();
  return workflowDetail(db, req.params.id, currentOrgId(req));
}));

router.post('/workflow-instances', auditLog('collaboration', 'create_workflow_instance'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const d = req.body || {};
  requireFields(d, ['definition_id', 'title']);
  const def = db.prepare('SELECT * FROM workflow_definitions WHERE id = ? AND org_id = ?').get(d.definition_id, orgId);
  if (!def) throw badRequest('审批流程不存在');
  if (def.status !== 'active') throw badRequest('审批流程已停用');
  const id = uuidv4();
  db.prepare(`INSERT INTO workflow_instances
    (id, org_id, definition_id, title, business_type, business_id, applicant_id, current_step, status, payload_json)
    VALUES (?, ?, ?, ?, ?, ?, ?, 0, 'pending', ?)`).run(
    id, orgId, def.id, String(d.title).trim(), d.business_type || def.module || null,
    d.business_id || null, d.applicant_id || req.user.id, JSON.stringify(d.payload || {})
  );
  return { id, message: '审批申请已提交' };
}));

router.post('/workflow-instances/:id/action', auditLog('collaboration', 'workflow_action'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const instance = db.prepare(`SELECT i.*, d.steps_json, d.name as definition_name
    FROM workflow_instances i LEFT JOIN workflow_definitions d ON d.id = i.definition_id
    WHERE i.id = ? AND i.org_id = ?`).get(req.params.id, orgId);
  if (!instance) throw badRequest('审批实例不存在', 404);
  if (instance.status !== 'pending') throw badRequest('该审批已结束，无法继续操作');
  const d = req.body || {};
  const action = d.action;
  if (!['approve', 'reject'].includes(action)) throw badRequest('审批动作必须为 approve 或 reject');
  const steps = parseJson(instance.steps_json, []);
  const currentStep = steps[instance.current_step] || { name: '审批' };
  const isSuper = !!req.authz?.isSuperAdmin;
  if (!isSuper) {
    if (instance.applicant_id === req.user.id) throw badRequest('不能审批本人提交的申请', 403);
    if (currentStep.approver_id && currentStep.approver_id !== req.user.id) {
      throw badRequest('当前节点未指定您为审批人', 403);
    }
    if (!currentStep.approver_id && currentStep.role) {
      const hasRole = db.prepare(`SELECT 1 FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = ? AND r.name = ?`).get(req.user.id, currentStep.role)
        || db.prepare(`SELECT 1 FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = ? AND r.name = ?`).get(req.user.id, currentStep.role);
      if (!hasRole) throw badRequest('当前节点需要指定角色审批', 403);
    }
  }
  db.prepare(`INSERT INTO workflow_actions (id, instance_id, step_index, step_name, action, actor_id, comment)
    VALUES (?, ?, ?, ?, ?, ?, ?)`).run(
    uuidv4(), instance.id, instance.current_step, currentStep.name, action, req.user.id, d.comment || null
  );
  if (action === 'reject') {
    db.prepare("UPDATE workflow_instances SET status = 'rejected', updated_at = datetime('now') WHERE id = ?").run(instance.id);
    return { id: instance.id, status: 'rejected', message: '审批已驳回' };
  }
  const nextStep = instance.current_step + 1;
  if (nextStep >= steps.length) {
    db.prepare("UPDATE workflow_instances SET status = 'approved', current_step = ?, updated_at = datetime('now') WHERE id = ?").run(nextStep, instance.id);
    return { id: instance.id, status: 'approved', message: '审批已通过' };
  }
  db.prepare("UPDATE workflow_instances SET current_step = ?, updated_at = datetime('now') WHERE id = ?").run(nextStep, instance.id);
  return { id: instance.id, status: 'pending', message: '审批已通过，进入下一节点' };
}));

router.delete('/workflow-instances/:id', auditLog('collaboration', 'delete_workflow_instance'), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = db.prepare('SELECT id FROM workflow_instances WHERE id = ? AND org_id = ?').get(req.params.id, orgId);
  if (!existing) throw badRequest('审批实例不存在', 404);
  db.prepare('DELETE FROM workflow_actions WHERE instance_id = ?').run(existing.id);
  db.prepare('DELETE FROM workflow_instances WHERE id = ?').run(existing.id);
  return { message: '审批实例删除成功' };
}));

module.exports = router;
