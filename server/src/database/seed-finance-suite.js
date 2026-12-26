/**
 * 财务云演示数据：总账、固定资产、财务报表、共享中心、数字员工、
 * 存货核算、费用核算、应付、应收、出纳。
 * 仅在首次初始化（users 为空）时由 seedDatabase 调用。
 */
const { v4: uuidv4 } = require('uuid');

function seedFinanceSuite(db) {
  const pad = (n) => String(n).padStart(2, '0');
  const fmtDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const daysAgo = (n) => fmtDate(new Date(Date.now() - n * 86400000));
  const daysLater = (n) => fmtDate(new Date(Date.now() + n * 86400000));
  const periodOf = (offsetMonths = 0) => {
    const d = new Date();
    d.setDate(1);
    d.setMonth(d.getMonth() + offsetMonths);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
  };
  const currentPeriod = periodOf(0);

  const user = (name) => db.prepare('SELECT id FROM users WHERE username = ?').get(name)?.id || null;
  const admin = user('admin');
  const finance = user('wangfang');
  const sales = user('chenjun');
  const hr = user('lihua');
  const dev = user('zhaoming');

  const deptRows = db.prepare('SELECT id, name FROM departments').all();
  const dept = (name) => deptRows.find(d => d.name === name)?.id || deptRows[0]?.id || null;
  const customers = db.prepare("SELECT id, name FROM customers WHERE org_id = 'org-hq' ORDER BY rowid LIMIT 6").all();
  const suppliers = db.prepare("SELECT id, name FROM suppliers WHERE org_id = 'org-hq' ORDER BY rowid LIMIT 5").all();
  const products = db.prepare("SELECT id, code, name, cost_price, sale_price, stock_qty FROM products WHERE org_id = 'org-hq' ORDER BY code LIMIT 6").all();
  const projects = db.prepare("SELECT id, name FROM projects WHERE org_id = 'org-hq' ORDER BY rowid LIMIT 4").all();
  const eastCustomer = db.prepare("SELECT id FROM customers WHERE org_id = 'org-east' LIMIT 1").get()?.id || null;
  const eastSupplier = db.prepare("SELECT id FROM suppliers WHERE org_id = 'org-east' LIMIT 1").get()?.id || null;

  // 补充财务云需要的会计科目
  const extraAccounts = [
    ['1405', '库存商品', 'asset', 0],
    ['1601', '固定资产', 'asset', 0],
    ['1602', '累计折旧', 'asset', 0],
    ['5001', '实收资本', 'equity', 3635000],
    ['4103', '本年利润', 'equity', 0],
    ['6602', '管理费用', 'expense', 0],
    ['6603', '财务费用', 'expense', 0],
  ];
  const insertAccount = db.prepare('INSERT OR IGNORE INTO accounts (id, code, name, type, balance) VALUES (?, ?, ?, ?, ?)');
  for (const [code, name, type, balance] of extraAccounts) insertAccount.run(uuidv4(), code, name, type, balance);

  // ===================== 总账 =====================
  const insertPeriod = db.prepare('INSERT OR IGNORE INTO gl_periods (id, org_id, period, status, closed_at, closed_by) VALUES (?, ?, ?, ?, ?, ?)');
  insertPeriod.run(uuidv4(), 'org-hq', periodOf(-2), 'closed', daysAgo(40), finance);
  insertPeriod.run(uuidv4(), 'org-hq', periodOf(-1), 'closed', daysAgo(10), finance);
  insertPeriod.run(uuidv4(), 'org-hq', currentPeriod, 'open', null, null);
  insertPeriod.run(uuidv4(), 'org-east', currentPeriod, 'open', null, null);

  const insertTemplate = db.prepare('INSERT INTO gl_voucher_templates (id, org_id, name, type, description, entries, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)');
  insertTemplate.run(uuidv4(), 'org-hq', '收到客户货款', 'receipt', '借：银行存款 / 贷：应收账款', JSON.stringify([
    { account_code: '1002', description: '收到客户货款', debit: 100000, credit: 0 },
    { account_code: '1122', description: '冲减应收账款', debit: 0, credit: 100000 },
  ]), finance);
  insertTemplate.run(uuidv4(), 'org-hq', '费用报销', 'expense', '借：管理费用 / 贷：银行存款', JSON.stringify([
    { account_code: '6602', description: '报销办公费用', debit: 5000, credit: 0 },
    { account_code: '1002', description: '支付报销款', debit: 0, credit: 5000 },
  ]), finance);

  // ===================== 固定资产 =====================
  const catIds = [uuidv4(), uuidv4(), uuidv4(), uuidv4(), uuidv4()];
  const insertCat = db.prepare('INSERT INTO fixed_asset_categories (id, org_id, code, name, useful_life_months, residual_rate, depreciation_method, account_code) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
  insertCat.run(catIds[0], 'org-hq', 'FA-HOUSE', '房屋建筑物', 240, 0.05, 'straight_line', '1601');
  insertCat.run(catIds[1], 'org-hq', 'FA-MACHINE', '机器设备', 120, 0.05, 'straight_line', '1601');
  insertCat.run(catIds[2], 'org-hq', 'FA-VEHICLE', '运输工具', 60, 0.05, 'double_declining', '1601');
  insertCat.run(catIds[3], 'org-hq', 'FA-ELECTRONIC', '电子设备', 36, 0.05, 'straight_line', '1601');
  insertCat.run(catIds[4], 'org-hq', 'FA-FURNITURE', '办公家具', 60, 0.05, 'straight_line', '1601');
  const eastCatId = uuidv4();
  insertCat.run(eastCatId, 'org-east', 'FA-ELECTRONIC', '电子设备', 36, 0.05, 'straight_line', '1601');

  const assetIds = [uuidv4(), uuidv4(), uuidv4(), uuidv4(), uuidv4(), uuidv4()];
  const insertAsset = db.prepare(`INSERT INTO fixed_assets
    (id, org_id, asset_no, name, category_id, department_id, custodian, location, purchase_date, original_value, residual_rate, useful_life_months, depreciation_method, accumulated_depreciation, net_value, status, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const assetPlan = [
    [assetIds[0], 'org-hq', 'FA2026001', '总部办公楼', catIds[0], dept('总经办'), '张伟', '上海张江', daysAgo(900), 12000000, 0.05, 240, 'straight_line', 1710000, 10290000, 'in_use'],
    [assetIds[1], 'org-hq', 'FA2026002', 'SMT 贴片生产线', catIds[1], dept('生产部'), '周强', '苏州工厂', daysAgo(500), 3600000, 0.05, 120, 'straight_line', 570000, 3030000, 'in_use'],
    [assetIds[2], 'org-hq', 'FA2026003', '商务接待车辆', catIds[2], dept('销售部'), '陈军', '上海', daysAgo(300), 420000, 0.05, 60, 'double_declining', 266000, 154000, 'in_use'],
    [assetIds[3], 'org-hq', 'FA2026004', '研发服务器集群', catIds[3], dept('信息技术部'), '赵明', '机房', daysAgo(200), 680000, 0.05, 36, 'straight_line', 143556, 536444, 'in_use'],
    [assetIds[4], 'org-hq', 'FA2026005', '会议室家具', catIds[4], dept('总经办'), '张伟', '总部', daysAgo(600), 120000, 0.05, 60, 'straight_line', 22800, 97200, 'idle'],
    [assetIds[5], 'org-hq', 'FA2026006', '旧款检测设备', catIds[1], dept('生产部'), '周强', '苏州工厂', daysAgo(1200), 260000, 0.05, 120, 'straight_line', 247000, 13000, 'disposed'],
  ];
  for (const a of assetPlan) insertAsset.run(...a, finance);
  const eastAssetId = uuidv4();
  insertAsset.run(eastAssetId, 'org-east', 'FA-E001', '华东研发笔记本', eastCatId, dept('信息技术部'), '张伟', '南京', daysAgo(120), 18000, 0.05, 36, 'straight_line', 1900, 16100, 'in_use', finance);

  const insertDep = db.prepare('INSERT OR IGNORE INTO fixed_asset_depreciations (id, org_id, asset_id, period, amount, accumulated_after, net_value_after, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
  for (const offset of [-2, -1]) {
    const p = periodOf(offset);
    for (const [id, orgId, , , , , , , , original, residualRate, life, method, acc, net] of assetPlan) {
      if (net <= 0) continue;
      const monthly = method === 'double_declining'
        ? Math.round((net * (2 / life)) * 100) / 100
        : Math.round((original * (1 - residualRate) / life) * 100) / 100;
      const amount = Math.min(monthly, Math.max(0, net - original * residualRate));
      insertDep.run(uuidv4(), orgId, id, p, amount, Math.round((acc + amount) * 100) / 100, Math.round((net - amount) * 100) / 100, finance);
    }
  }

  const insertChange = db.prepare('INSERT INTO fixed_asset_changes (id, org_id, asset_id, type, change_date, from_department_id, to_department_id, amount, reason, result, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  insertChange.run(uuidv4(), 'org-hq', assetIds[4], 'transfer', daysAgo(30), dept('总经办'), dept('人力资源部'), 0, '会议室调整至 HR 培训室', '已调拨', finance);
  insertChange.run(uuidv4(), 'org-hq', assetIds[5], 'dispose', daysAgo(20), dept('生产部'), null, 13000, '设备老化报废处置', '已处置', finance);

  // ===================== 财务报表模板 =====================
  const insertReportTpl = db.prepare('INSERT OR IGNORE INTO report_templates (id, org_id, code, name, type, formula, is_system, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
  const systemTemplates = [
    ['BS', '资产负债表', 'balance_sheet', []],
    ['IS', '利润表', 'income_statement', []],
    ['CF', '现金流量表', 'cash_flow', []],
  ];
  for (const orgId of ['org-hq', 'org-east']) {
    for (const [code, name, type, formula] of systemTemplates) {
      insertReportTpl.run(uuidv4(), orgId, code, name, type, JSON.stringify(formula), 1, admin);
    }
  }
  insertReportTpl.run(uuidv4(), 'org-hq', 'EXPENSE-ANALYSIS', '费用结构分析', 'custom', JSON.stringify([
    { label: '销售费用', account_codes: ['6601'], sign: 1 },
    { label: '管理费用', account_codes: ['6602'], sign: 1 },
    { label: '财务费用', account_codes: ['6603'], sign: 1 },
  ]), 0, finance);

  // ===================== 共享任务中心 =====================
  const taskIds = [uuidv4(), uuidv4(), uuidv4(), uuidv4(), uuidv4(), uuidv4(), uuidv4(), uuidv4()];
  const insertTask = db.prepare(`INSERT INTO shared_tasks
    (id, org_id, task_no, title, type, source_module, source_id, priority, status, assignee_id, reviewer_id, amount, currency, due_at, claimed_at, completed_at, payload, notes, created_by, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const taskPlan = [
    [taskIds[0], 'org-hq', 'ST20261226001', '格力电器销售发票复核', 'invoice_review', 'finance', null, 'high', 'pending', null, null, 180000, 'CNY', daysLater(1), null, null, { attachments: ['invoice-001.pdf'] }, '重点客户发票，需核对税率与金额', sales, daysAgo(0)],
    [taskIds[1], 'org-hq', 'ST20261226002', '差旅费用报销审核', 'expense_audit', 'expense', null, 'medium', 'claimed', finance, null, 8600, 'CNY', daysLater(2), daysAgo(0), null, { attachments: ['trip-001.jpg'] }, '华东出差报销', hr, daysAgo(1)],
    [taskIds[2], 'org-hq', 'ST20261226003', '供应商付款审批', 'payment_approval', 'ap', null, 'high', 'in_review', finance, admin, 59200, 'CNY', daysAgo(-1), daysAgo(1), null, { supplier: '上海精密机械制造有限公司' }, '采购订单 PO20260402001 付款', finance, daysAgo(2)],
    [taskIds[3], 'org-hq', 'ST20261226004', '比亚迪应收催收跟进', 'ar_collection', 'ar', null, 'medium', 'approved', sales, finance, 120000, 'CNY', daysAgo(-2), daysAgo(2), daysAgo(1), { customer: '深圳比亚迪电子有限公司' }, '已与客户确认回款计划', sales, daysAgo(3)],
    [taskIds[4], 'org-hq', 'ST20261226005', '固定资产卡片审核', 'asset_card', 'assets', null, 'low', 'completed', finance, admin, 680000, 'CNY', daysAgo(-3), daysAgo(4), daysAgo(3), { asset_no: 'FA2026004' }, '研发服务器集群入账', finance, daysAgo(5)],
    [taskIds[5], 'org-hq', 'ST20261226006', '重复报销单据复核', 'expense_audit', 'expense', null, 'high', 'rejected', finance, admin, 3200, 'CNY', daysAgo(-1), daysAgo(2), daysAgo(1), {}, '发票号重复，已退回申请人', hr, daysAgo(3)],
    [taskIds[6], 'org-hq', 'ST20261226007', '苏宁易购应收对账', 'ar_reconciliation', 'ar', null, 'medium', 'pending', null, null, 86000, 'CNY', daysLater(3), null, null, {}, '月度对账单确认', sales, daysAgo(0)],
    [taskIds[7], 'org-hq', 'ST20261226008', '采购发票三单匹配', 'invoice_review', 'ap', null, 'medium', 'pending', null, null, 41400, 'CNY', daysLater(2), null, null, {}, '采购单 / 入库单 / 发票匹配', finance, daysAgo(0)],
  ];
  for (const t of taskPlan) insertTask.run(...t.map((v, i) => (i === 16 ? JSON.stringify(v) : v)));
  const eastTaskId = uuidv4();
  insertTask.run(eastTaskId, 'org-east', 'ST20261226901', '华东分公司美元发票复核', 'invoice_review', 'finance', null, 'high', 'pending', null, null, 11300, 'USD', daysLater(1), null, null, '{}', '美元发票核对汇率', sales, daysAgo(0));

  const insertTaskLog = db.prepare('INSERT INTO shared_task_logs (id, task_id, action, from_status, to_status, operator_id, comment, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
  insertTaskLog.run(uuidv4(), taskIds[0], 'create', null, 'pending', sales, '提交共享任务池', daysAgo(0));
  insertTaskLog.run(uuidv4(), taskIds[1], 'claim', 'pending', 'claimed', finance, '认领任务', daysAgo(0));
  insertTaskLog.run(uuidv4(), taskIds[2], 'assign', 'pending', 'in_review', admin, '分配至财务经理复核', daysAgo(1));
  insertTaskLog.run(uuidv4(), taskIds[3], 'approve', 'in_review', 'approved', finance, '同意催收方案', daysAgo(1));
  insertTaskLog.run(uuidv4(), taskIds[4], 'complete', 'in_review', 'completed', finance, '卡片审核通过', daysAgo(3));
  insertTaskLog.run(uuidv4(), taskIds[5], 'reject', 'in_review', 'rejected', admin, '发票重复', daysAgo(1));

  const insertCatalog = db.prepare('INSERT INTO shared_service_catalog (id, org_id, code, name, category, sla_hours, description) VALUES (?, ?, ?, ?, ?, ?, ?)');
  insertCatalog.run(uuidv4(), 'org-hq', 'SVC-INV', '销售发票复核', '应收', 8, '核对发票金额、税率与客户信息');
  insertCatalog.run(uuidv4(), 'org-hq', 'SVC-EXP', '费用报销审核', '费用', 24, '审核报销单据、发票与预算');
  insertCatalog.run(uuidv4(), 'org-hq', 'SVC-PAY', '付款审批', '应付', 12, '核对采购订单、入库单与发票');
  insertCatalog.run(uuidv4(), 'org-hq', 'SVC-AR', '应收核销与催收', '应收', 24, '收款核销、账龄跟进与催收');
  insertCatalog.run(uuidv4(), 'org-hq', 'SVC-ASSET', '资产卡片审核', '资产', 16, '固定资产入账、调拨与处置审核');
  insertCatalog.run(uuidv4(), 'org-east', 'SVC-INV', '销售发票复核', '应收', 8, '华东分公司发票复核');

  const insertKnowledge = db.prepare('INSERT INTO shared_knowledge (id, org_id, title, category, content, tags, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)');
  insertKnowledge.run(uuidv4(), 'org-hq', '发票复核要点清单', '应收', '1. 核对购买方名称与税号；2. 核对金额与税率；3. 检查发票号码是否重复；4. 关联销售订单与出库单。', JSON.stringify(['发票', '复核']), finance);
  insertKnowledge.run(uuidv4(), 'org-hq', '费用报销常见退回原因', '费用', '缺少发票、超预算、发票抬头错误、重复报销、行程与日期不匹配。', JSON.stringify(['报销', '预算']), finance);
  insertKnowledge.run(uuidv4(), 'org-hq', '固定资产折旧政策', '资产', '房屋建筑物 20 年，机器设备 10 年，运输工具 5 年（双倍余额递减），电子设备 3 年，残值率 5%。', JSON.stringify(['固定资产', '折旧']), finance);

  const insertQuality = db.prepare('INSERT INTO shared_quality_checks (id, org_id, task_id, checker_id, score, result, issues, checked_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
  insertQuality.run(uuidv4(), 'org-hq', taskIds[4], admin, 98, 'pass', null, daysAgo(3));
  insertQuality.run(uuidv4(), 'org-hq', taskIds[5], admin, 72, 'issue', '发票号码重复，需退回申请人', daysAgo(1));

  const insertRule = db.prepare('INSERT INTO shared_routing_rules (id, org_id, name, condition, target_role, priority, enabled) VALUES (?, ?, ?, ?, ?, ?, ?)');
  insertRule.run(uuidv4(), 'org-hq', '高优先级付款审批路由', JSON.stringify({ type: 'payment_approval', priority: 'high' }), '财务经理', 1, 1);
  insertRule.run(uuidv4(), 'org-hq', '费用报销默认路由', JSON.stringify({ type: 'expense_audit' }), '财务经理', 10, 1);

  // ===================== 数字员工 =====================
  const empIds = [uuidv4(), uuidv4(), uuidv4(), uuidv4()];
  const insertDigital = db.prepare('INSERT INTO digital_employees (id, org_id, code, name, type, role, skills, status, schedule, description, tasks_completed, success_rate, last_heartbeat) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  insertDigital.run(empIds[0], 'org-hq', 'DE-001', '发票审核机器人', 'rpa', '应收会计', JSON.stringify(['发票识别', '三单匹配', '重复校验']), 'online', '7×24', '自动复核销售发票与采购发票，识别异常并转人工', 128, 98.5, daysAgo(0));
  insertDigital.run(empIds[1], 'org-hq', 'DE-002', '费用稽核助手', 'ai_agent', '费用会计', JSON.stringify(['报销审核', '预算校验', '发票验真']), 'online', '工作日 9:00-18:00', '审核费用报销单，检查预算与发票合规性', 86, 96.2, daysAgo(0));
  insertDigital.run(empIds[2], 'org-hq', 'DE-003', '应收催收助手', 'ai_agent', '应收会计', JSON.stringify(['账龄分析', '催收话术', '回款预测']), 'busy', '每日 10:00', '按账龄生成催收清单并发送提醒', 54, 94.8, daysAgo(0));
  insertDigital.run(empIds[3], 'org-hq', 'DE-004', '报表生成助手', 'assistant', '财务分析', JSON.stringify(['报表生成', '趋势分析', '异常检测']), 'offline', '每月 1 日', '自动生成月度财务报表与经营分析摘要', 23, 100, daysAgo(2));
  const eastDigitalId = uuidv4();
  insertDigital.run(eastDigitalId, 'org-east', 'DE-E01', '华东共享审核助手', 'ai_agent', '共享会计', JSON.stringify(['发票审核', '费用审核']), 'online', '工作日', '华东分公司共享任务初审', 32, 97.1, daysAgo(0));

  const deTaskIds = [uuidv4(), uuidv4(), uuidv4(), uuidv4(), uuidv4()];
  const insertDeTask = db.prepare('INSERT INTO digital_employee_tasks (id, org_id, employee_id, title, type, status, input, output, duration_ms, started_at, finished_at, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  insertDeTask.run(deTaskIds[0], 'org-hq', empIds[0], '复核 12 张销售发票', 'invoice_review', 'success', JSON.stringify({ count: 12 }), JSON.stringify({ passed: 11, flagged: 1 }), 820, daysAgo(0), daysAgo(0), finance, daysAgo(0));
  insertDeTask.run(deTaskIds[1], 'org-hq', empIds[1], '审核 5 笔费用报销', 'expense_audit', 'success', JSON.stringify({ count: 5 }), JSON.stringify({ approved: 4, rejected: 1 }), 640, daysAgo(1), daysAgo(1), finance, daysAgo(1));
  insertDeTask.run(deTaskIds[2], 'org-hq', empIds[2], '生成逾期应收催收清单', 'ar_collection', 'success', JSON.stringify({ bucket: '90_plus' }), JSON.stringify({ customers: 3, amount: 64000 }), 510, daysAgo(1), daysAgo(1), finance, daysAgo(1));
  insertDeTask.run(deTaskIds[3], 'org-hq', empIds[3], '生成 11 月财务报表', 'report', 'success', JSON.stringify({ period: periodOf(-1) }), JSON.stringify({ reports: ['资产负债表', '利润表', '现金流量表'] }), 1200, daysAgo(5), daysAgo(5), finance, daysAgo(5));
  insertDeTask.run(deTaskIds[4], 'org-hq', empIds[0], '采购发票三单匹配', 'invoice_review', 'failed', JSON.stringify({ count: 3 }), JSON.stringify({ reason: '缺少入库单' }), 430, daysAgo(2), daysAgo(2), finance, daysAgo(2));

  const insertDeLog = db.prepare('INSERT INTO digital_employee_logs (id, org_id, employee_id, task_id, level, message, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)');
  insertDeLog.run(uuidv4(), 'org-hq', empIds[0], deTaskIds[0], 'info', '开始复核销售发票批次', daysAgo(0));
  insertDeLog.run(uuidv4(), 'org-hq', empIds[0], deTaskIds[0], 'warn', '发现 1 张发票税率异常，已转人工', daysAgo(0));
  insertDeLog.run(uuidv4(), 'org-hq', empIds[1], deTaskIds[1], 'info', '费用报销审核完成', daysAgo(1));
  insertDeLog.run(uuidv4(), 'org-hq', empIds[2], deTaskIds[2], 'info', '生成催收清单 3 条', daysAgo(1));
  insertDeLog.run(uuidv4(), 'org-hq', empIds[3], deTaskIds[3], 'info', '月度报表生成完成', daysAgo(5));
  insertDeLog.run(uuidv4(), 'org-hq', empIds[0], deTaskIds[4], 'error', '三单匹配失败：缺少入库单', daysAgo(2));

  // ===================== 存货核算 =====================
  const insertCost = db.prepare(`INSERT OR IGNORE INTO inventory_cost_records
    (id, org_id, product_id, period, method, opening_qty, opening_cost, in_qty, in_cost, out_qty, out_cost, closing_qty, closing_cost, unit_cost)
    VALUES (?, ?, ?, ?, 'moving_average', ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  products.slice(0, 4).forEach((p, idx) => {
    const qty = Number(p.stock_qty) || 0;
    const unit = Number(p.cost_price) || 0;
    const inQty = 20 + idx * 10;
    const outQty = 10 + idx * 5;
    const openingQty = Math.max(0, qty - inQty + outQty);
    const openingCost = openingQty * unit;
    const inCost = inQty * unit;
    const avg = openingQty + inQty > 0 ? (openingCost + inCost) / (openingQty + inQty) : unit;
    const outCost = Math.round(outQty * avg * 100) / 100;
    insertCost.run(uuidv4(), 'org-hq', p.id, currentPeriod, openingQty, openingCost, inQty, inCost, outQty, outCost, qty, Math.round((openingCost + inCost - outCost) * 100) / 100, Math.round(avg * 100) / 100);
  });

  const insertAdjust = db.prepare('INSERT INTO inventory_cost_adjustments (id, org_id, product_id, period, type, amount, reason, status, created_by, approved_by, approved_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  if (products[2]) insertAdjust.run(uuidv4(), 'org-hq', products[2].id, currentPeriod, 'impairment', 12000, '化工原料市场价格下跌，计提跌价准备', 'approved', finance, admin, daysAgo(2));
  if (products[5]) insertAdjust.run(uuidv4(), 'org-hq', products[5].id, currentPeriod, 'adjust', 3200, '运费差异调整', 'pending', finance, null, null);

  // ===================== 费用核算 =====================
  const claimIds = [uuidv4(), uuidv4(), uuidv4(), uuidv4(), uuidv4()];
  const insertClaim = db.prepare(`INSERT INTO expense_claims
    (id, org_id, claim_no, title, category, applicant_id, department_id, amount, currency, exchange_rate, base_amount, expense_date, status, approver_id, approved_at, paid_at, payment_method, cost_center, project_id, description, created_by, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const claimPlan = [
    [claimIds[0], 'org-hq', 'EXP20261226001', '12 月客户拜访差旅费', 'travel', sales, dept('销售部'), 6800, 'CNY', 1, 6800, daysAgo(3), 'submitted', null, null, null, null, '销售部', projects[0]?.id || null, '格力电器现场拜访', sales, daysAgo(2)],
    [claimIds[1], 'org-hq', 'EXP20261226002', '办公用品采购', 'office', hr, dept('人力资源部'), 2350, 'CNY', 1, 2350, daysAgo(5), 'approved', finance, daysAgo(4), null, null, '人力资源部', null, '打印纸、文具', hr, daysAgo(5)],
    [claimIds[2], 'org-hq', 'EXP20261226003', '团队建设活动', 'entertainment', hr, dept('人力资源部'), 12800, 'CNY', 1, 12800, daysAgo(8), 'paid', finance, daysAgo(7), daysAgo(6), 'bank', '人力资源部', null, 'Q4 团建', hr, daysAgo(8)],
    [claimIds[3], 'org-hq', 'EXP20261226004', '云服务器续费', 'it', dev, dept('信息技术部'), 36000, 'CNY', 1, 36000, daysAgo(10), 'approved', finance, daysAgo(9), null, null, '信息技术部', null, '生产环境云资源年费', dev, daysAgo(10)],
    [claimIds[4], 'org-hq', 'EXP20261226005', '重复报销测试单', 'office', sales, dept('销售部'), 3200, 'CNY', 1, 3200, daysAgo(4), 'rejected', finance, daysAgo(3), null, null, '销售部', null, '发票重复', sales, daysAgo(4)],
  ];
  for (const c of claimPlan) insertClaim.run(...c);
  const eastClaimId = uuidv4();
  insertClaim.run(eastClaimId, 'org-east', 'EXP20261226901', '华东客户拜访差旅', 'travel', sales, dept('销售部'), 4200, 'CNY', 1, 4200, daysAgo(1), 'submitted', null, null, null, null, '销售部', null, '南京客户拜访', sales, daysAgo(1));

  const insertClaimItem = db.prepare('INSERT INTO expense_claim_items (id, claim_id, category, description, amount, tax_rate, invoice_no, expense_date) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
  insertClaimItem.run(uuidv4(), claimIds[0], 'transport', '高铁票往返', 1200, 0.09, 'TR20261201', daysAgo(3));
  insertClaimItem.run(uuidv4(), claimIds[0], 'hotel', '酒店住宿 2 晚', 3600, 0.06, 'HT20261202', daysAgo(3));
  insertClaimItem.run(uuidv4(), claimIds[0], 'meal', '餐饮', 2000, 0.06, 'ME20261203', daysAgo(3));
  insertClaimItem.run(uuidv4(), claimIds[1], 'office', '办公用品', 2350, 0.13, 'OF20261204', daysAgo(5));
  insertClaimItem.run(uuidv4(), claimIds[2], 'entertainment', '团建活动', 12800, 0.06, 'EN20261205', daysAgo(8));
  insertClaimItem.run(uuidv4(), claimIds[3], 'it', '云服务器', 36000, 0.06, 'IT20261206', daysAgo(10));
  insertClaimItem.run(uuidv4(), claimIds[4], 'office', '办公用品', 3200, 0.13, 'OF20261204', daysAgo(4));

  const insertBudget = db.prepare('INSERT OR IGNORE INTO expense_budgets (id, org_id, department_id, category, period, budget_amount, used_amount) VALUES (?, ?, ?, ?, ?, ?, ?)');
  insertBudget.run(uuidv4(), 'org-hq', dept('销售部'), 'travel', currentPeriod, 50000, 6800);
  insertBudget.run(uuidv4(), 'org-hq', dept('人力资源部'), 'office', currentPeriod, 20000, 2350);
  insertBudget.run(uuidv4(), 'org-hq', dept('信息技术部'), 'it', currentPeriod, 80000, 36000);
  insertBudget.run(uuidv4(), 'org-hq', dept('人力资源部'), 'entertainment', currentPeriod, 30000, 12800);

  const insertAlloc = db.prepare('INSERT INTO expense_allocations (id, claim_id, cost_center, project_id, ratio, amount) VALUES (?, ?, ?, ?, ?, ?)');
  insertAlloc.run(uuidv4(), claimIds[0], '销售部', projects[0]?.id || null, 1, 6800);
  insertAlloc.run(uuidv4(), claimIds[3], '信息技术部', null, 1, 36000);

  // ===================== 应付管理 =====================
  const apDocIds = [uuidv4(), uuidv4(), uuidv4(), uuidv4(), uuidv4()];
  const insertApDoc = db.prepare(`INSERT INTO ap_documents
    (id, org_id, doc_no, supplier_id, type, invoice_no, amount, tax, total, currency, exchange_rate, base_total, paid_amount, issue_date, due_date, status, notes, created_by, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const apPlan = [
    [apDocIds[0], 'org-hq', 'AP20261226001', suppliers[0]?.id, 'invoice', 'FP20261201', 41592.92, 5407.08, 47000, 'CNY', 1, 47000, 47000, daysAgo(20), daysAgo(5), 'paid', '电子元器件采购', finance, daysAgo(20)],
    [apDocIds[1], 'org-hq', 'AP20261226002', suppliers[1]?.id, 'invoice', 'FP20261202', 52389.38, 6810.62, 59200, 'CNY', 1, 59200, 20000, daysAgo(15), daysLater(5), 'partial', '精密轴承采购', finance, daysAgo(15)],
    [apDocIds[2], 'org-hq', 'AP20261226003', suppliers[2]?.id, 'invoice', 'FP20261203', 36637.17, 4762.83, 41400, 'CNY', 1, 41400, 0, daysAgo(10), daysLater(10), 'open', '化工原料采购', finance, daysAgo(10)],
    [apDocIds[3], 'org-hq', 'AP20261226004', suppliers[3]?.id, 'invoice', 'FP20261204', 88495.58, 11504.42, 100000, 'CNY', 1, 100000, 0, daysAgo(40), daysAgo(10), 'open', '软件授权采购', finance, daysAgo(40)],
    [apDocIds[4], 'org-hq', 'AP20261226005', suppliers[4]?.id, 'invoice', 'FP20261205', 26548.67, 3451.33, 30000, 'CNY', 1, 30000, 0, daysAgo(5), daysLater(25), 'open', '包装材料采购', finance, daysAgo(5)],
  ];
  for (const d of apPlan) insertApDoc.run(...d);
  const eastApDocId = uuidv4();
  insertApDoc.run(eastApDocId, 'org-east', 'APE20261226001', eastSupplier, 'invoice', 'FPE20261201', 10000, 1300, 11300, 'USD', 7.2, 81360, 0, daysAgo(2), daysLater(28), 'open', '华东电子元件采购', finance, daysAgo(2));

  const apPayIds = [uuidv4(), uuidv4()];
  const insertApPay = db.prepare('INSERT INTO ap_payments (id, org_id, payment_no, supplier_id, amount, currency, exchange_rate, base_amount, payment_date, method, bank_account, status, notes, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  insertApPay.run(apPayIds[0], 'org-hq', 'PAY20261226001', suppliers[0]?.id, 47000, 'CNY', 1, 47000, daysAgo(18), 'bank', '工商银行基本户', 'posted', '支付电子元器件货款', finance);
  insertApPay.run(apPayIds[1], 'org-hq', 'PAY20261226002', suppliers[1]?.id, 20000, 'CNY', 1, 20000, daysAgo(8), 'bank', '工商银行基本户', 'posted', '支付精密轴承部分货款', finance);
  const insertApAlloc = db.prepare('INSERT INTO ap_payment_allocations (id, payment_id, document_id, amount) VALUES (?, ?, ?, ?)');
  insertApAlloc.run(uuidv4(), apPayIds[0], apDocIds[0], 47000);
  insertApAlloc.run(uuidv4(), apPayIds[1], apDocIds[1], 20000);

  const insertApRec = db.prepare('INSERT INTO ap_reconciliations (id, org_id, supplier_id, period, statement_amount, book_amount, difference, status, notes, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  insertApRec.run(uuidv4(), 'org-hq', suppliers[1]?.id, currentPeriod, 59200, 59200, 0, 'confirmed', '对账一致', finance);

  // ===================== 应收管理 =====================
  const arDocIds = [uuidv4(), uuidv4(), uuidv4(), uuidv4(), uuidv4()];
  const insertArDoc = db.prepare(`INSERT INTO ar_documents
    (id, org_id, doc_no, customer_id, type, invoice_no, amount, tax, total, currency, exchange_rate, base_total, received_amount, issue_date, due_date, status, notes, created_by, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const arPlan = [
    [arDocIds[0], 'org-hq', 'AR20261226001', customers[0]?.id, 'invoice', 'AR20261201', 159292.04, 20707.96, 180000, 'CNY', 1, 180000, 180000, daysAgo(25), daysAgo(5), 'paid', '格力智能工厂项目', sales, daysAgo(25)],
    [arDocIds[1], 'org-hq', 'AR20261226002', customers[1]?.id, 'invoice', 'AR20261202', 84955.75, 11044.25, 96000, 'CNY', 1, 96000, 48000, daysAgo(20), daysAgo(2), 'partial', '华润置地系统升级', sales, daysAgo(20)],
    [arDocIds[2], 'org-hq', 'AR20261226003', customers[2]?.id, 'invoice', 'AR20261203', 185840.71, 24159.29, 210000, 'CNY', 1, 210000, 0, daysAgo(45), daysAgo(15), 'open', '比亚迪供应链集成', sales, daysAgo(45)],
    [arDocIds[3], 'org-hq', 'AR20261226004', customers[3]?.id, 'invoice', 'AR20261204', 113274.34, 14725.66, 128000, 'CNY', 1, 128000, 64000, daysAgo(35), daysAgo(5), 'partial', '武钢 MES 升级', sales, daysAgo(35)],
    [arDocIds[4], 'org-hq', 'AR20261226005', customers[4]?.id, 'invoice', 'AR20261205', 76106.19, 9893.81, 86000, 'CNY', 1, 86000, 0, daysAgo(12), daysLater(8), 'open', '苏宁年度软件服务', sales, daysAgo(12)],
  ];
  for (const d of arPlan) insertArDoc.run(...d);
  const eastArDocId = uuidv4();
  insertArDoc.run(eastArDocId, 'org-east', 'ARE20261226001', eastCustomer, 'invoice', 'ARE20261201', 10000, 1300, 11300, 'USD', 7.2, 81360, 0, daysAgo(2), daysLater(28), 'open', '华东美元销售发票', sales, daysAgo(2));

  const arRecIds = [uuidv4(), uuidv4()];
  const insertArRec = db.prepare('INSERT INTO ar_receipts (id, org_id, receipt_no, customer_id, amount, currency, exchange_rate, base_amount, receipt_date, method, bank_account, status, notes, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  insertArRec.run(arRecIds[0], 'org-hq', 'REC20261226001', customers[0]?.id, 180000, 'CNY', 1, 180000, daysAgo(22), 'bank', '工商银行基本户', 'posted', '收到格力项目款', sales);
  insertArRec.run(arRecIds[1], 'org-hq', 'REC20261226002', customers[1]?.id, 48000, 'CNY', 1, 48000, daysAgo(18), 'bank', '工商银行基本户', 'posted', '收到华润部分回款', sales);
  const insertArAlloc = db.prepare('INSERT INTO ar_receipt_allocations (id, receipt_id, document_id, amount) VALUES (?, ?, ?, ?)');
  insertArAlloc.run(uuidv4(), arRecIds[0], arDocIds[0], 180000);
  insertArAlloc.run(uuidv4(), arRecIds[1], arDocIds[1], 48000);

  const insertArAction = db.prepare('INSERT INTO ar_collection_actions (id, org_id, document_id, customer_id, action_type, result, promised_date, promised_amount, notes, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  insertArAction.run(uuidv4(), 'org-hq', arDocIds[2], customers[2]?.id, 'call', '客户确认本周付款', daysLater(3), 100000, '已发送对账单', sales);
  insertArAction.run(uuidv4(), 'org-hq', arDocIds[3], customers[3]?.id, 'email', '等待客户财务审批', daysLater(7), 64000, '已发送催款函', sales);

  const insertArRecDoc = db.prepare('INSERT INTO ar_reconciliations (id, org_id, customer_id, period, statement_amount, book_amount, difference, status, notes, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  insertArRecDoc.run(uuidv4(), 'org-hq', customers[1]?.id, currentPeriod, 96000, 96000, 0, 'confirmed', '对账一致', sales);

  const insertWriteOff = db.prepare('INSERT INTO ar_write_offs (id, org_id, document_id, customer_id, amount, reason, approved_by) VALUES (?, ?, ?, ?, ?, ?, ?)');
  insertWriteOff.run(uuidv4(), 'org-hq', arDocIds[4], customers[4]?.id, 5000, '小额尾差核销', admin);

  // ===================== 出纳 =====================
  const cashAcctIds = [uuidv4(), uuidv4(), uuidv4()];
  const insertCashAcct = db.prepare('INSERT INTO cash_accounts (id, org_id, name, account_no, bank_name, type, currency, balance, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
  insertCashAcct.run(cashAcctIds[0], 'org-hq', '库存现金', null, null, 'cash', 'CNY', 85000, 'active');
  insertCashAcct.run(cashAcctIds[1], 'org-hq', '工商银行基本户', '6222021001001234567', '中国工商银行', 'bank', 'CNY', 3280000, 'active');
  insertCashAcct.run(cashAcctIds[2], 'org-hq', '招商银行一般户', '6225881001007654321', '招商银行', 'bank', 'CNY', 1250000, 'active');
  const eastCashAcctId = uuidv4();
  insertCashAcct.run(eastCashAcctId, 'org-east', '华东分公司基本户', '6222021001009998888', '中国工商银行', 'bank', 'CNY', 680000, 'active');

  const insertCashTxn = db.prepare('INSERT INTO cash_transactions (id, org_id, txn_no, account_id, type, amount, currency, exchange_rate, base_amount, txn_date, counterparty, method, reference_type, reference_id, status, notes, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  insertCashTxn.run(uuidv4(), 'org-hq', 'CT20261226001', cashAcctIds[1], 'receipt', 180000, 'CNY', 1, 180000, daysAgo(22), '格力电器股份有限公司', 'bank', 'ar_receipt', arRecIds[0], 'posted', '收到格力项目款', finance);
  insertCashTxn.run(uuidv4(), 'org-hq', 'CT20261226002', cashAcctIds[1], 'payment', 47000, 'CNY', 1, 47000, daysAgo(18), '深圳华强电子有限公司', 'bank', 'ap_payment', apPayIds[0], 'posted', '支付电子元器件货款', finance);
  insertCashTxn.run(uuidv4(), 'org-hq', 'CT20261226003', cashAcctIds[1], 'receipt', 48000, 'CNY', 1, 48000, daysAgo(18), '华润置地（北京）有限公司', 'bank', 'ar_receipt', arRecIds[1], 'posted', '收到华润部分回款', finance);
  insertCashTxn.run(uuidv4(), 'org-hq', 'CT20261226004', cashAcctIds[1], 'payment', 20000, 'CNY', 1, 20000, daysAgo(8), '上海精密机械制造有限公司', 'bank', 'ap_payment', apPayIds[1], 'posted', '支付精密轴承部分货款', finance);
  insertCashTxn.run(uuidv4(), 'org-hq', 'CT20261226005', cashAcctIds[0], 'payment', 12800, 'CNY', 1, 12800, daysAgo(6), '员工团建', 'cash', 'expense_claim', claimIds[2], 'posted', '支付团建费用', finance);
  insertCashTxn.run(uuidv4(), 'org-hq', 'CT20261226006', cashAcctIds[2], 'receipt', 50000, 'CNY', 1, 50000, daysAgo(3), '苏州包装材料有限公司', 'bank', 'other', null, 'posted', '收到往来款', finance);

  const bankRecId = uuidv4();
  db.prepare('INSERT INTO bank_reconciliations (id, org_id, account_id, period, bank_statement_balance, book_balance, difference, status, notes, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(bankRecId, 'org-hq', cashAcctIds[1], currentPeriod, 3280000, 3280000, 0, 'draft', '月末银行对账', finance);
  const insertBankItem = db.prepare('INSERT INTO bank_reconciliation_items (id, reconciliation_id, transaction_id, bank_ref, amount, matched) VALUES (?, ?, ?, ?, ?, ?)');
  insertBankItem.run(uuidv4(), bankRecId, null, 'BANK-202612-001', 180000, 1);
  insertBankItem.run(uuidv4(), bankRecId, null, 'BANK-202612-002', 47000, 1);

  const insertNote = db.prepare('INSERT INTO cash_notes (id, org_id, note_no, type, account_id, amount, currency, issue_date, due_date, drawer, payee, status, notes, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  insertNote.run(uuidv4(), 'org-hq', 'NOTE20261226001', 'receipt', cashAcctIds[1], 120000, 'CNY', daysAgo(10), daysLater(50), '格力电器股份有限公司', 'ERPPlus 科技有限公司', 'received', '银行承兑汇票', finance);
  insertNote.run(uuidv4(), 'org-hq', 'NOTE20261226002', 'payment', cashAcctIds[1], 59200, 'CNY', daysAgo(5), daysLater(85), 'ERPPlus 科技有限公司', '上海精密机械制造有限公司', 'issued', '商业承兑汇票', finance);
  insertNote.run(uuidv4(), 'org-hq', 'NOTE20261226003', 'receipt', cashAcctIds[2], 50000, 'CNY', daysAgo(2), daysLater(178), '苏宁易购集团股份有限公司', 'ERPPlus 科技有限公司', 'endorsed', '已背书转让', finance);
}

module.exports = { seedFinanceSuite };
