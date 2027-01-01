const crypto = require('crypto');
const { v4: uuidv4 } = require('uuid');

const pad = (n) => String(n).padStart(2, '0');
const fmtDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const daysAgo = (n) => fmtDate(new Date(Date.now() - n * 86400000));
const daysAhead = (n) => fmtDate(new Date(Date.now() + n * 86400000));
const now = () => new Date().toISOString().slice(0, 19).replace('T', ' ');

function seedOperations(db) {
  const count = (table) => {
    try { return db.prepare(`SELECT COUNT(*) as cnt FROM ${table}`).get().cnt; } catch { return 1; }
  };
  const isEmpty = (table) => count(table) === 0;

  const products = db.prepare('SELECT id, code, name FROM products ORDER BY code LIMIT 8').all();
  const customers = db.prepare('SELECT id, name FROM customers ORDER BY name LIMIT 8').all();
  const users = db.prepare('SELECT id, username, full_name FROM users ORDER BY username').all();
  const departments = db.prepare('SELECT id, name FROM departments ORDER BY name').all();
  const projects = db.prepare('SELECT id, name FROM projects ORDER BY created_at DESC LIMIT 4').all();
  const salesOrders = db.prepare('SELECT id, order_no, customer_id FROM sales_orders ORDER BY created_at DESC LIMIT 4').all();
  const admin = users.find(u => u.username === 'admin') || users[0];
  const manager = users.find(u => u.username === 'zhangwei') || admin;
  const finance = users.find(u => u.username === 'wangfang') || admin;
  const sales = users.find(u => u.username === 'chenjun') || admin;
  const hr = users.find(u => u.username === 'lihua') || admin;
  const dev = users.find(u => u.username === 'zhaoming') || admin;
  if (!admin || products.length === 0) return;

  const productAt = (i) => products[i % products.length];
  const customerAt = (i) => customers[i % Math.max(customers.length, 1)] || { id: null, name: '示例客户' };

  if (isEmpty('production_plans')) {
    const insert = db.prepare(`INSERT INTO production_plans
      (id, org_id, plan_no, product_id, product_name, planned_qty, completed_qty, workshop, start_date, end_date, status, notes, created_by, created_at, updated_at)
      VALUES (?, 'org-hq', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    const rows = [
      ['PP' + daysAgo(20).replace(/-/g, '') + '01', productAt(0), 500, 320, '一号装配车间', daysAgo(20), daysAhead(10), 'in_progress', '智能传感器模块A型月度生产计划', admin],
      ['PP' + daysAgo(35).replace(/-/g, '') + '02', productAt(5), 200, 200, '二号电子车间', daysAgo(35), daysAgo(5), 'completed', '工业控制板XK-200 批量交付', manager],
      ['PP' + daysAgo(3).replace(/-/g, '') + '03', productAt(1), 150, 0, '精密加工车间', daysAgo(3), daysAhead(25), 'planned', '精密轴承组件备货计划', manager],
    ];
    for (const [planNo, p, planned, completed, workshop, start, end, status, notes, owner] of rows) {
      insert.run(uuidv4(), planNo, p.id, p.name, planned, completed, workshop, start, end, status, notes, owner.id, now(), now());
    }
  }

  const plans = db.prepare('SELECT id, plan_no, product_id, product_name FROM production_plans ORDER BY created_at').all();
  if (isEmpty('work_orders') && plans.length > 0) {
    const insert = db.prepare(`INSERT INTO work_orders
      (id, org_id, order_no, plan_id, product_id, product_name, quantity, completed_qty, workshop, assignee_id, priority, status, start_date, due_date, completed_at, notes, created_by, created_at, updated_at)
      VALUES (?, 'org-hq', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    const rows = [
      [plans[0], 200, 120, '一号装配车间', dev, 'high', 'in_progress', daysAgo(8), daysAhead(4), null, '传感器模块装配'],
      [plans[0], 150, 0, '一号装配车间', dev, 'normal', 'pending', daysAhead(2), daysAhead(12), null, '待排产'],
      [plans[1], 200, 200, '二号电子车间', manager, 'high', 'completed', daysAgo(30), daysAgo(6), daysAgo(6) + ' 16:20:00', '已完成入库'],
      [plans[2], 80, 20, '精密加工车间', dev, 'normal', 'paused', daysAgo(2), daysAhead(18), null, '等待原材料到货'],
    ];
    rows.forEach((r, idx) => {
      const [plan, qty, done, workshop, assignee, priority, status, start, due, completed, notes] = r;
      insert.run(uuidv4(), 'WO' + daysAgo(10 - idx).replace(/-/g, '') + pad(idx + 1), plan.id, plan.product_id, plan.product_name, qty, done, workshop, assignee.id, priority, status, start, due, completed, notes, manager.id, now(), now());
    });
  }

  const workOrders = db.prepare('SELECT id, order_no, product_id, product_name FROM work_orders ORDER BY created_at').all();
  if (isEmpty('quality_inspections') && workOrders.length > 0) {
    const insert = db.prepare(`INSERT INTO quality_inspections
      (id, org_id, inspection_no, work_order_id, product_id, product_name, batch_no, inspection_type, sample_qty, qualified_qty, defect_qty, result, inspector_id, inspected_at, notes, created_at)
      VALUES (?, 'org-hq', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    const rows = [
      [workOrders[0], 'B2026-001', 'process', 50, 48, 2, 'pass', dev, daysAgo(2) + ' 10:30:00', '过程抽检，2 件外观瑕疵已隔离'],
      [workOrders[2] || workOrders[0], 'B2026-002', 'final', 80, 80, 0, 'pass', manager, daysAgo(6) + ' 15:10:00', '成品全检合格'],
      [workOrders[3] || workOrders[0], 'B2026-003', 'incoming', 30, 26, 4, 'fail', dev, daysAgo(1) + ' 09:20:00', '来料尺寸超差，已退回供应商'],
    ];
    rows.forEach((r, idx) => {
      const [wo, batch, type, sample, qualified, defect, result, inspector, at, notes] = r;
      insert.run(uuidv4(), 'QI' + daysAgo(8 - idx).replace(/-/g, '') + pad(idx + 1), wo.id, wo.product_id, wo.product_name, batch, type, sample, qualified, defect, result, inspector.id, at, notes, now());
    });
  }

  if (isEmpty('logistics_shipments')) {
    const insertShip = db.prepare(`INSERT INTO logistics_shipments
      (id, org_id, shipment_no, sales_order_id, customer_id, customer_name, carrier, tracking_no, origin, destination, ship_date, expected_date, delivered_at, status, freight_cost, notes, created_by, created_at, updated_at)
      VALUES (?, 'org-hq', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    const insertItem = db.prepare(`INSERT INTO logistics_shipment_items (id, shipment_id, product_id, product_name, quantity, created_at)
      VALUES (?, ?, ?, ?, ?, ?)`);
    const insertEvent = db.prepare(`INSERT INTO logistics_tracking_events (id, shipment_id, event_time, location, status, description, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)`);
    const rows = [
      { carrier: '顺丰速运', tracking: 'SF13800010001', origin: '上海张江仓', dest: '珠海格力工业园', ship: daysAgo(3), expected: daysAhead(1), delivered: null, status: 'in_transit', cost: 1860, customer: customerAt(2), order: salesOrders[0], items: [[0, 20], [5, 10]] },
      { carrier: '京东物流', tracking: 'JD0099887766', origin: '上海张江仓', dest: '深圳比亚迪电子园', ship: daysAgo(12), expected: daysAgo(8), delivered: daysAgo(8) + ' 14:20:00', status: 'delivered', cost: 2450, customer: customerAt(3), order: salesOrders[1], items: [[1, 15], [6, 5]] },
      { carrier: '德邦物流', tracking: 'DB20260003', origin: '苏州工业园仓', dest: '北京中建三局项目部', ship: daysAhead(1), expected: daysAhead(4), delivered: null, status: 'pending', cost: 980, customer: customerAt(0), order: salesOrders[2], items: [[0, 30], [2, 10]] },
    ];
    rows.forEach((r, idx) => {
      const id = uuidv4();
      insertShip.run(id, 'SH' + daysAgo(15 - idx * 4).replace(/-/g, '') + pad(idx + 1), r.order?.id || null, r.customer.id, r.customer.name, r.carrier, r.tracking, r.origin, r.dest, r.ship, r.expected, r.delivered, r.status, r.cost, '演示物流单', sales.id, now(), now());
      for (const [pi, qty] of r.items) {
        const p = productAt(pi);
        insertItem.run(uuidv4(), id, p.id, p.name, qty, now());
      }
      insertEvent.run(uuidv4(), id, r.ship + ' 09:00:00', r.origin, 'picked_up', '货物已揽收，准备发运', now());
      if (r.status !== 'pending') {
        insertEvent.run(uuidv4(), id, daysAgo(idx === 0 ? 1 : 10) + ' 18:30:00', idx === 0 ? '南京转运中心' : r.dest, 'in_transit', '运输途中，预计按时送达', now());
      }
      if (r.status === 'delivered') {
        insertEvent.run(uuidv4(), id, r.delivered, r.dest, 'delivered', '客户已签收', now());
      }
    });
  }

  if (isEmpty('collab_tasks')) {
    const insert = db.prepare(`INSERT INTO collab_tasks
      (id, org_id, title, description, project_id, assignee_id, creator_id, priority, status, due_date, completed_at, created_at, updated_at)
      VALUES (?, 'org-hq', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    const rows = [
      ['完成传感器模块工艺文件评审', '组织研发、生产、质量三方评审新版工艺文件', projects[0]?.id || null, dev, manager, 'high', 'in_progress', daysAhead(3), null],
      ['核对本月供应商对账单', '与采购、财务核对三家核心供应商对账差异', null, finance, manager, 'normal', 'todo', daysAhead(5), null],
      ['更新新员工入职指引', '补充远程办公与信息安全章节', null, hr, manager, 'normal', 'done', daysAgo(2), daysAgo(1) + ' 17:00:00'],
      ['客户交付风险复盘', '梳理延期交付订单并制定补救计划', projects[1]?.id || null, sales, manager, 'high', 'blocked', daysAhead(1), null],
    ];
    rows.forEach((r, idx) => {
      const [title, desc, projectId, assignee, creator, priority, status, due, completed] = r;
      insert.run(uuidv4(), title, desc, projectId, assignee.id, creator.id, priority, status, due, completed, now(), now());
    });
  }

  if (isEmpty('collab_documents')) {
    const insert = db.prepare(`INSERT INTO collab_documents
      (id, org_id, title, category, content, version, status, owner_id, shared_with, created_at, updated_at)
      VALUES (?, 'org-hq', ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    const rows = [
      ['生产异常处理标准作业流程', 'process', '1. 发现异常立即停线并上报班组长；\n2. 30 分钟内完成初步原因分析；\n3. 质量部确认处置方案后恢复生产。', 2, 'published', manager],
      ['2026 年度供应商准入评估办法', 'policy', '从质量、交付、价格、服务四个维度进行季度评估，评分低于 70 分启动整改。', 1, 'published', finance],
      ['客户投诉响应模板', 'template', '首响时限 2 小时，24 小时内给出临时措施，72 小时内提交根因分析与永久措施。', 1, 'draft', sales],
    ];
    for (const [title, category, content, version, status, owner] of rows) {
      insert.run(uuidv4(), title, category, content, version, status, owner.id, '全员', now(), now());
    }
  }

  if (isEmpty('workflow_definitions')) {
    const insert = db.prepare(`INSERT INTO workflow_definitions
      (id, org_id, name, module, description, steps_json, status, created_by, created_at, updated_at)
      VALUES (?, 'org-hq', ?, ?, ?, ?, 'active', ?, ?, ?)`);
    const defs = [
      ['费用报销审批', 'finance', '员工费用报销多级审批流程', [{ name: '部门负责人审批', role: '部门负责人' }, { name: '财务复核', role: '财务经理' }, { name: '出纳付款', role: '出纳' }]],
      ['采购申请审批', 'inventory', '采购申请从需求提出到总经理审批', [{ name: '部门负责人审批', role: '部门负责人' }, { name: '采购复核', role: '采购专员' }, { name: '财务预算审核', role: '财务经理' }, { name: '总经理审批', role: '总经理' }]],
      ['员工转正审批', 'hr', '试用期员工转正申请流程', [{ name: '直属主管评价', role: '直属主管' }, { name: 'HR 复核', role: 'HRBP' }, { name: '部门负责人审批', role: '部门负责人' }]],
    ];
    for (const [name, module, desc, steps] of defs) {
      insert.run(uuidv4(), name, module, desc, JSON.stringify(steps), admin.id, now(), now());
    }
  }

  const defs = db.prepare('SELECT id, name FROM workflow_definitions ORDER BY created_at').all();
  if (isEmpty('workflow_instances') && defs.length > 0) {
    const insertInst = db.prepare(`INSERT INTO workflow_instances
      (id, org_id, definition_id, title, business_type, business_id, applicant_id, current_step, status, payload_json, created_at, updated_at)
      VALUES (?, 'org-hq', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    const insertAction = db.prepare(`INSERT INTO workflow_actions (id, instance_id, step_index, step_name, action, actor_id, comment, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
    const rows = [
      { def: defs[0], title: '张伟 4 月差旅费报销', type: 'expense', applicant: sales, step: 1, status: 'pending', payload: { amount: 3860, reason: '珠海客户现场支持' }, actions: [{ idx: 0, name: '部门负责人审批', action: 'approve', actor: manager, comment: '费用真实合理' }] },
      { def: defs[1], title: '工业控制板原材料采购申请', type: 'purchase', applicant: manager, step: 2, status: 'pending', payload: { amount: 128000, reason: 'Q3 生产备料' }, actions: [{ idx: 0, name: '部门负责人审批', action: 'approve', actor: admin, comment: '同意采购' }, { idx: 1, name: '采购复核', action: 'approve', actor: finance, comment: '已比价三家供应商' }] },
      { def: defs[2], title: '李华试用期转正申请', type: 'probation', applicant: hr, step: 3, status: 'approved', payload: { employee: '李华' }, actions: [{ idx: 0, name: '直属主管评价', action: 'approve', actor: manager, comment: '表现优秀' }, { idx: 1, name: 'HR 复核', action: 'approve', actor: hr, comment: '材料齐全' }, { idx: 2, name: '部门负责人审批', action: 'approve', actor: admin, comment: '同意转正' }] },
    ];
    for (const r of rows) {
      const id = uuidv4();
      insertInst.run(id, r.def.id, r.title, r.type, uuidv4(), r.applicant.id, r.step, r.status, JSON.stringify(r.payload), now(), now());
      for (const a of r.actions) {
        insertAction.run(uuidv4(), id, a.idx, a.name, a.action, a.actor.id, a.comment, now());
      }
    }
  }

  if (isEmpty('api_clients')) {
    const insert = db.prepare(`INSERT INTO api_clients
      (id, org_id, name, client_id, secret_hash, secret_prefix, scopes, rate_limit, status, last_used_at, expires_at, created_by, created_at, updated_at)
      VALUES (?, 'org-hq', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    const rows = [
      ['WMS 仓储系统对接', 'erp_wms_prod', ['inventory:read', 'inventory:write', 'logistics:read'], 120, 'active', daysAgo(0) + ' 08:15:00', daysAhead(180)],
      ['BI 报表数据抽取', 'erp_bi_reader', ['finance:read', 'sales:read', 'production:read'], 60, 'active', daysAgo(1) + ' 22:00:00', daysAhead(365)],
      ['旧版移动端（待下线）', 'erp_mobile_legacy', ['crm:read'], 30, 'inactive', daysAgo(45) + ' 10:00:00', daysAgo(-1)],
    ];
    for (const [name, clientId, scopes, rate, status, lastUsed, expires] of rows) {
      const secret = 'sk_live_' + crypto.randomBytes(12).toString('hex');
      insert.run(uuidv4(), name, clientId, crypto.createHash('sha256').update(secret).digest('hex'), secret.slice(0, 12) + '...', JSON.stringify(scopes), rate, status, lastUsed, expires, admin.id, now(), now());
    }
  }

  if (isEmpty('integration_connectors')) {
    const insert = db.prepare(`INSERT INTO integration_connectors
      (id, org_id, name, type, provider, endpoint, auth_type, config_json, status, last_sync_at, created_by, created_at, updated_at)
      VALUES (?, 'org-hq', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    const rows = [
      ['钉钉审批同步', 'oa', '钉钉开放平台', 'https://oapi.dingtalk.com', 'app_secret', { agent_id: 'demo-agent', sync_approval: true }, 'active', daysAgo(0) + ' 09:30:00'],
      ['企业微信通讯录', 'oa', '企业微信', 'https://qyapi.weixin.qq.com', 'corp_secret', { corp_id: 'demo-corp', sync_departments: true }, 'active', daysAgo(1) + ' 18:00:00'],
      ['金蝶云星空凭证同步', 'finance', '金蝶云星空', 'https://api.kingdee.com', 'oauth2', { account_set: 'ERPPlus', sync_vouchers: true }, 'error', daysAgo(3) + ' 02:00:00'],
    ];
    for (const [name, type, provider, endpoint, auth, config, status, lastSync] of rows) {
      insert.run(uuidv4(), name, type, provider, endpoint, auth, JSON.stringify(config), status, lastSync, admin.id, now(), now());
    }
  }

  if (isEmpty('custom_fields')) {
    const insert = db.prepare(`INSERT INTO custom_fields
      (id, org_id, entity_type, field_key, label, field_type, options_json, required, enabled, created_at, updated_at)
      VALUES (?, 'org-hq', ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    const rows = [
      ['customer', 'industry_segment', '细分行业', 'select', ['电子制造', '汽车电子', '新能源', '建筑工程'], 0, 1],
      ['customer', 'credit_code', '统一社会信用代码', 'text', [], 0, 1],
      ['product', 'shelf_life_days', '保质期（天）', 'number', [], 0, 1],
      ['employee', 'emergency_contact_relation', '紧急联系人关系', 'text', [], 0, 1],
      ['project', 'acceptance_standard', '验收标准', 'textarea', [], 0, 1],
    ];
    for (const [entity, key, label, type, options, required, enabled] of rows) {
      insert.run(uuidv4(), entity, key, label, type, JSON.stringify(options), required, enabled, now(), now());
    }
  }

  if (isEmpty('custom_forms')) {
    const insert = db.prepare(`INSERT INTO custom_forms
      (id, org_id, name, entity_type, fields_json, status, created_by, created_at, updated_at)
      VALUES (?, 'org-hq', ?, ?, ?, ?, ?, ?, ?)`);
    const rows = [
      ['客户准入登记表', 'customer', [{ key: 'company_name', label: '客户名称', type: 'text', required: true }, { key: 'industry_segment', label: '细分行业', type: 'select', options: ['电子制造', '汽车电子', '新能源'] }, { key: 'credit_code', label: '统一社会信用代码', type: 'text' }], 'published'],
      ['设备点检记录表', 'production', [{ key: 'equipment', label: '设备名称', type: 'text', required: true }, { key: 'check_date', label: '点检日期', type: 'date', required: true }, { key: 'result', label: '点检结果', type: 'select', options: ['正常', '异常'] }], 'draft'],
    ];
    for (const [name, entity, fields, status] of rows) {
      insert.run(uuidv4(), name, entity, JSON.stringify(fields), status, admin.id, now(), now());
    }
  }

  if (isEmpty('compliance_policies')) {
    const insert = db.prepare(`INSERT INTO compliance_policies
      (id, org_id, title, category, regulation, description, owner_id, effective_date, review_date, status, risk_level, created_at, updated_at)
      VALUES (?, 'org-hq', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    const rows = [
      ['数据安全与个人信息保护管理办法', 'data', '《个人信息保护法》《数据安全法》', '明确客户与员工个人信息的收集、存储、使用、共享和销毁要求。', finance, daysAgo(120), daysAhead(60), 'active', 'high'],
      ['反商业贿赂与廉洁从业规定', 'anti_bribery', '《反不正当竞争法》', '规范采购、销售、招投标等高风险场景的商业行为。', admin, daysAgo(200), daysAhead(30), 'active', 'high'],
      ['财务报销与发票合规指引', 'finance', '《会计法》《发票管理办法》', '规范费用报销凭证、审批权限与发票查验流程。', finance, daysAgo(90), daysAhead(90), 'active', 'medium'],
      ['供应商准入与年度评估制度', 'supply_chain', 'ISO 9001 质量管理体系', '建立供应商准入、绩效评估与退出机制。', manager, daysAgo(60), daysAhead(120), 'draft', 'medium'],
    ];
    for (const [title, category, regulation, desc, owner, effective, review, status, risk] of rows) {
      insert.run(uuidv4(), title, category, regulation, desc, owner.id, effective, review, status, risk, now(), now());
    }
  }

  if (isEmpty('risk_assessments')) {
    const insert = db.prepare(`INSERT INTO risk_assessments
      (id, org_id, title, department_id, category, likelihood, impact, risk_score, level, owner_id, mitigation, status, assessed_at, created_at, updated_at)
      VALUES (?, 'org-hq', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    const deptAt = (i) => departments[i % Math.max(departments.length, 1)]?.id || null;
    const rows = [
      ['核心供应商单一来源风险', deptAt(0), 'supply_chain', 4, 4, 16, 'high', manager, '开发第二供应商并建立安全库存', 'mitigating', daysAgo(5)],
      ['客户数据跨境传输合规风险', deptAt(1), 'data', 2, 5, 10, 'medium', finance, '完成数据出境安全评估并签署标准合同', 'open', daysAgo(8)],
      ['生产设备突发故障风险', deptAt(2), 'production', 3, 4, 12, 'high', dev, '增加关键备件库存并执行预防性维护', 'mitigating', daysAgo(3)],
      ['应收账款逾期风险', deptAt(3), 'finance', 3, 3, 9, 'medium', finance, '建立账龄预警与催收分级机制', 'open', daysAgo(1)],
    ];
    for (const [title, dept, category, likelihood, impact, score, level, owner, mitigation, status, assessed] of rows) {
      insert.run(uuidv4(), title, dept, category, likelihood, impact, score, level, owner.id, mitigation, status, assessed, now(), now());
    }
  }

  const policies = db.prepare('SELECT id, title FROM compliance_policies ORDER BY created_at').all();
  if (isEmpty('compliance_checks') && policies.length > 0) {
    const insert = db.prepare(`INSERT INTO compliance_checks
      (id, org_id, policy_id, title, check_date, result, findings, rectification, status, inspector_id, created_at, updated_at)
      VALUES (?, 'org-hq', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    const rows = [
      [policies[0], '客户信息访问权限季度检查', daysAgo(10), 'pass', '未发现越权访问，部分账号需补充审批记录', '已补充权限审批单', 'closed', finance],
      [policies[1], '采购合同廉洁条款抽查', daysAgo(4), 'fail', '2 份合同缺少廉洁承诺附件', '已通知采购部 7 日内补齐', 'rectifying', admin],
      [policies[2], '费用报销发票查验抽查', daysAgo(1), 'pending', '抽查 30 笔报销单，待完成发票真伪核验', '', 'open', finance],
    ];
    for (const [policy, title, date, result, findings, rectification, status, inspector] of rows) {
      insert.run(uuidv4(), policy.id, title, date, result, findings, rectification, status, inspector.id, now(), now());
    }
  }
}

module.exports = { seedOperations };
