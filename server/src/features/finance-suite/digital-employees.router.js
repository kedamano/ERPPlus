const {
  financeRouter, wrap, badRequest, parseJson, round2, uuidv4, auditLog, getDb,
  currentOrgId, pagedQuery, genNo,
} = require('./common');

const router = financeRouter('digital');

function getEmployee(db, id, orgId) {
  const emp = db.prepare('SELECT * FROM digital_employees WHERE id = ? AND org_id = ?').get(id, orgId);
  if (!emp) throw badRequest('数字员工不存在', 404);
  return { ...emp, skills: parseJson(emp.skills, []) };
}

router.get('/stats', wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const totals = db.prepare(`SELECT COUNT(*) as total,
      SUM(CASE WHEN status = 'online' THEN 1 ELSE 0 END) as online,
      SUM(CASE WHEN status = 'busy' THEN 1 ELSE 0 END) as busy,
      SUM(CASE WHEN status = 'offline' THEN 1 ELSE 0 END) as offline,
      COALESCE(SUM(tasks_completed), 0) as tasks_completed,
      COALESCE(AVG(success_rate), 0) as avg_success_rate
    FROM digital_employees WHERE org_id = ?`).get(orgId);
  const byType = db.prepare('SELECT type, COUNT(*) as cnt FROM digital_employees WHERE org_id = ? GROUP BY type').all(orgId);
  const taskStats = db.prepare(`SELECT COUNT(*) as total,
      SUM(CASE WHEN status = 'success' THEN 1 ELSE 0 END) as success,
      SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) as failed,
      SUM(CASE WHEN status = 'running' THEN 1 ELSE 0 END) as running,
      COALESCE(AVG(duration_ms), 0) as avg_duration_ms
    FROM digital_employee_tasks WHERE org_id = ?`).get(orgId);
  return {
    total: totals.total,
    online: totals.online || 0,
    busy: totals.busy || 0,
    offline: totals.offline || 0,
    tasks_completed: totals.tasks_completed || 0,
    avg_success_rate: round2(totals.avg_success_rate || 0),
    by_type: byType,
    task_total: taskStats.total || 0,
    task_success: taskStats.success || 0,
    task_failed: taskStats.failed || 0,
    task_running: taskStats.running || 0,
    avg_duration_ms: Math.round(taskStats.avg_duration_ms || 0),
  };
}));

router.get('/tasks', wrap((req) => {
  const db = getDb();
  const { employee_id = '', status = '', type = '' } = req.query;
  const extra = [];
  const params = [];
  if (employee_id) { extra.push('t.employee_id = ?'); params.push(employee_id); }
  if (status) { extra.push('t.status = ?'); params.push(status); }
  if (type) { extra.push('t.type = ?'); params.push(type); }
  const result = pagedQuery(db, {
    req,
    select: 't.*, e.name as employee_name, e.code as employee_code',
    from: 'digital_employee_tasks t LEFT JOIN digital_employees e ON e.id = t.employee_id',
    where: `WHERE t.org_id = ?${extra.length ? ' AND ' + extra.join(' AND ') : ''}`,
    params: [currentOrgId(req), ...params],
    orderBy: 't.created_at DESC',
  });
  result.data = result.data.map(t => ({ ...t, input: parseJson(t.input, {}), output: parseJson(t.output, {}) }));
  return result;
}));

router.get('/logs', wrap((req) => {
  const db = getDb();
  const { employee_id = '', level = '' } = req.query;
  const extra = [];
  const params = [];
  if (employee_id) { extra.push('l.employee_id = ?'); params.push(employee_id); }
  if (level) { extra.push('l.level = ?'); params.push(level); }
  return pagedQuery(db, {
    req,
    select: 'l.*, e.name as employee_name, e.code as employee_code',
    from: 'digital_employee_logs l LEFT JOIN digital_employees e ON e.id = l.employee_id',
    where: `WHERE l.org_id = ?${extra.length ? ' AND ' + extra.join(' AND ') : ''}`,
    params: [currentOrgId(req), ...params],
    orderBy: 'l.created_at DESC',
  });
}));

router.get('/', wrap((req) => {
  const db = getDb();
  const { status = '', type = '', keyword = '' } = req.query;
  const extra = [];
  const params = [];
  if (status) { extra.push('status = ?'); params.push(status); }
  if (type) { extra.push('type = ?'); params.push(type); }
  if (keyword) { extra.push('(code LIKE ? OR name LIKE ? OR role LIKE ?)'); params.push(`%${keyword}%`, `%${keyword}%`, `%${keyword}%`); }
  const rows = db.prepare(`SELECT * FROM digital_employees WHERE org_id = ?${extra.length ? ' AND ' + extra.join(' AND ') : ''} ORDER BY code`).all(currentOrgId(req), ...params);
  return rows.map(e => ({ ...e, skills: parseJson(e.skills, []) }));
}));

router.post('/', auditLog('finance', 'create_digital_employee'), wrap((req) => {
  const db = getDb();
  const d = req.body || {};
  if (!d.name) throw badRequest('数字员工名称不能为空');
  const orgId = currentOrgId(req);
  const code = d.code || genNo('DE-');
  if (db.prepare('SELECT 1 FROM digital_employees WHERE org_id = ? AND code = ?').get(orgId, code)) throw badRequest('数字员工编码已存在');
  const id = uuidv4();
  db.prepare(`INSERT INTO digital_employees (id, org_id, code, name, type, role, skills, status, schedule, description, last_heartbeat)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`)
    .run(id, orgId, code, d.name, d.type || 'ai_agent', d.role || null, JSON.stringify(Array.isArray(d.skills) ? d.skills : []), d.status || 'online', d.schedule || '7×24', d.description || null);
  return { id, code, message: '数字员工创建成功' };
}));

router.get('/:id', wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const emp = getEmployee(db, req.params.id, orgId);
  const tasks = db.prepare('SELECT * FROM digital_employee_tasks WHERE employee_id = ? ORDER BY created_at DESC LIMIT 20').all(emp.id)
    .map(t => ({ ...t, input: parseJson(t.input, {}), output: parseJson(t.output, {}) }));
  const logs = db.prepare('SELECT * FROM digital_employee_logs WHERE employee_id = ? ORDER BY created_at DESC LIMIT 50').all(emp.id);
  return { ...emp, tasks, logs };
}));

router.put('/:id', auditLog('finance', 'update_digital_employee', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = getEmployee(db, req.params.id, orgId);
  const d = req.body || {};
  db.prepare(`UPDATE digital_employees SET name = ?, type = ?, role = ?, skills = ?, status = ?, schedule = ?, description = ?, updated_at = datetime('now') WHERE id = ?`)
    .run(d.name ?? existing.name, d.type ?? existing.type, d.role ?? existing.role, JSON.stringify(d.skills ?? existing.skills), d.status ?? existing.status, d.schedule ?? existing.schedule, d.description ?? existing.description, existing.id);
  return { message: '数字员工更新成功' };
}));

router.delete('/:id', auditLog('finance', 'delete_digital_employee', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = getEmployee(db, req.params.id, orgId);
  db.prepare('DELETE FROM digital_employee_logs WHERE employee_id = ?').run(existing.id);
  db.prepare('DELETE FROM digital_employee_tasks WHERE employee_id = ?').run(existing.id);
  db.prepare('DELETE FROM digital_employees WHERE id = ?').run(existing.id);
  return { message: '数字员工已删除' };
}));

router.post('/:id/status', auditLog('finance', 'update_digital_employee_status', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const existing = getEmployee(db, req.params.id, orgId);
  const status = req.body?.status;
  if (!['online', 'offline', 'busy'].includes(status)) throw badRequest('状态只能是 online / offline / busy');
  db.prepare("UPDATE digital_employees SET status = ?, last_heartbeat = datetime('now'), updated_at = datetime('now') WHERE id = ?").run(status, existing.id);
  db.prepare('INSERT INTO digital_employee_logs (id, org_id, employee_id, level, message) VALUES (?, ?, ?, ?, ?)')
    .run(uuidv4(), orgId, existing.id, 'info', `状态切换为 ${status}`);
  return { message: '状态已更新', status };
}));

router.post('/:id/run', auditLog('finance', 'run_digital_employee_task', { getTargetId: (req) => req.params.id }), wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const emp = getEmployee(db, req.params.id, orgId);
  if (emp.status === 'offline') throw badRequest('数字员工已离线，无法执行任务');
  const d = req.body || {};
  const title = d.title || `${emp.name} 自动任务`;
  const type = d.type || 'manual';
  const input = d.input || {};
  const shouldFail = input.fail === true || input.fail === 'true';
  const duration = 300 + Math.floor(Math.random() * 600);
  const taskId = uuidv4();
  const output = shouldFail
    ? { reason: input.fail_reason || '执行失败，请检查输入数据' }
    : { summary: `${emp.name} 已完成「${title}」`, handled: input.count || 1, skills: emp.skills };
  const status = shouldFail ? 'failed' : 'success';
  const tx = db.transaction(() => {
    db.prepare(`INSERT INTO digital_employee_tasks (id, org_id, employee_id, title, type, status, input, output, duration_ms, error, started_at, finished_at, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'), ?)`)
      .run(taskId, orgId, emp.id, title, type, status, JSON.stringify(input), JSON.stringify(output), duration, shouldFail ? output.reason : null, req.user.id);
    db.prepare(`UPDATE digital_employees SET tasks_completed = tasks_completed + ?, last_heartbeat = datetime('now'), updated_at = datetime('now') WHERE id = ?`)
      .run(shouldFail ? 0 : 1, emp.id);
    db.prepare('INSERT INTO digital_employee_logs (id, org_id, employee_id, task_id, level, message) VALUES (?, ?, ?, ?, ?, ?)')
      .run(uuidv4(), orgId, emp.id, taskId, shouldFail ? 'error' : 'info', shouldFail ? `任务失败：${output.reason}` : `任务完成：${title}`);
  });
  tx();
  return {
    id: taskId,
    employee_id: emp.id,
    title,
    type,
    status,
    input,
    output,
    duration_ms: duration,
    message: shouldFail ? '任务执行失败' : '任务执行成功',
  };
}));

router.get('/:id/tasks', wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const emp = getEmployee(db, req.params.id, orgId);
  const rows = db.prepare('SELECT * FROM digital_employee_tasks WHERE employee_id = ? ORDER BY created_at DESC').all(emp.id);
  return { data: rows.map(t => ({ ...t, input: parseJson(t.input, {}), output: parseJson(t.output, {}) })), total: rows.length };
}));

router.get('/:id/logs', wrap((req) => {
  const db = getDb();
  const orgId = currentOrgId(req);
  const emp = getEmployee(db, req.params.id, orgId);
  const rows = db.prepare('SELECT * FROM digital_employee_logs WHERE employee_id = ? ORDER BY created_at DESC').all(emp.id);
  return { data: rows, total: rows.length };
}));

module.exports = router;
