/**
 * 种子数据 — 所有微服务共享
 */
const { requireSharedDep } = require('../utils/deps')
const bcrypt = requireSharedDep('bcryptjs')
const { v4: uuidv4 } = requireSharedDep('uuid')
const { getDb } = require('./db')

function seedDatabase() {
  const db = getDb()
  const existing = db.prepare('SELECT COUNT(*) as cnt FROM users').get()
  if (existing.cnt > 0) return

  console.log('插入种子数据...')

  const roles = [
    { id: uuidv4(), name: '超级管理员', description: '系统最高权限，可访问所有模块与全部数据',
      permissions: JSON.stringify(['*']), menus: JSON.stringify(['*']), data_scope: 'all',
      fields: JSON.stringify({ employees: ['salary', 'id_card', 'birth_date'] }) },
    { id: uuidv4(), name: '财务经理', description: '财务与供应链全权限，公司级数据范围',
      permissions: JSON.stringify(['dashboard', 'finance', 'inventory', 'ai', 'self']),
      menus: JSON.stringify(['dashboard', 'analytics', 'announcements', 'finance', 'inventory', 'ai']),
      data_scope: 'all', fields: JSON.stringify({ employees: ['salary'] }) },
    { id: uuidv4(), name: '人事经理', description: '人力资源全权限，本部门及下级数据',
      permissions: JSON.stringify(['dashboard', 'hr', 'ai', 'self']),
      menus: JSON.stringify(['dashboard', 'analytics', 'announcements', 'hr', 'ai']),
      data_scope: 'dept_and_child', fields: JSON.stringify({ employees: ['salary', 'id_card', 'birth_date'] }) },
    { id: uuidv4(), name: '销售经理', description: '客户关系与项目全权限，本部门及下级数据',
      permissions: JSON.stringify(['dashboard', 'crm', 'projects', 'ai', 'self']),
      menus: JSON.stringify(['dashboard', 'analytics', 'announcements', 'crm', 'projects', 'ai']),
      data_scope: 'dept_and_child', fields: JSON.stringify({}) },
    { id: uuidv4(), name: '普通员工', description: '仅工作台、公告与 AI 助手，数据限本人',
      permissions: JSON.stringify(['dashboard', 'ai', 'self']),
      menus: JSON.stringify(['dashboard', 'announcements', 'ai']),
      data_scope: 'self', fields: JSON.stringify({}) },
  ]
  const insertRole = db.prepare('INSERT INTO roles (id, name, description, permissions, menus, data_scope, fields) VALUES (?, ?, ?, ?, ?, ?, ?)')
  for (const r of roles) insertRole.run(r.id, r.name, r.description, r.permissions, r.menus, r.data_scope, r.fields)

  const deptIds = { zb: uuidv4(), hr: uuidv4(), cw: uuidv4(), xs: uuidv4(), it: uuidv4(), sc: uuidv4() }
  const insertDept = db.prepare('INSERT INTO departments (id, name, description) VALUES (?, ?, ?)')
  insertDept.run(deptIds.zb, '总经办', '公司总经理办公室')
  insertDept.run(deptIds.hr, '人力资源部', '负责招聘、培训、绩效管理')
  insertDept.run(deptIds.cw, '财务部', '负责财务核算、预算管理')
  insertDept.run(deptIds.xs, '销售部', '负责市场开拓和客户维护')
  insertDept.run(deptIds.it, '信息技术部', '负责IT系统维护和开发')
  insertDept.run(deptIds.sc, '生产部', '负责产品生产和质量管理')

  const hash = bcrypt.hashSync('Admin@123', 10)
  const insertUser = db.prepare('INSERT INTO users (id, username, email, password_hash, full_name, phone, role_id, department_id, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
  const adminId = uuidv4()
  insertUser.run(adminId, 'admin', 'admin@erp.com', hash, '系统管理员', '13800000001', roles[0].id, deptIds.zb, 'active')
  insertUser.run(uuidv4(), 'zhangwei', 'zhangwei@erp.com', hash, '张伟', '13800000002', roles[0].id, deptIds.zb, 'active')
  insertUser.run(uuidv4(), 'lihua', 'lihua@erp.com', hash, '李华', '13800000003', roles[2].id, deptIds.hr, 'active')
  insertUser.run(uuidv4(), 'wangfang', 'wangfang@erp.com', hash, '王芳', '13800000004', roles[1].id, deptIds.cw, 'active')
  const zhaoleiId = uuidv4()
  insertUser.run(zhaoleiId, 'zhaolei', 'zhaolei@erp.com', hash, '赵磊', '13800000005', roles[3].id, deptIds.xs, 'active')

  // 用户-角色关联（多角色模型）
  const insertUserRole = db.prepare('INSERT OR IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)')
  const userRolePairs = [
    [adminId, roles[0].id],
    [db.prepare("SELECT id FROM users WHERE username='zhangwei'").get()?.id, roles[0].id],
    [db.prepare("SELECT id FROM users WHERE username='lihua'").get()?.id, roles[2].id],
    [db.prepare("SELECT id FROM users WHERE username='wangfang'").get()?.id, roles[1].id],
    [zhaoleiId, roles[3].id],
  ]
  for (const [uid, rid] of userRolePairs) if (uid) insertUserRole.run(uid, rid)

  const insertConfig = db.prepare('INSERT INTO system_configs (id, config_key, config_value, config_type, description, is_public) VALUES (?, ?, ?, ?, ?, ?)')
  insertConfig.run(uuidv4(), 'system.name', 'ERPPlus', 'text', '系统名称', 1)
  insertConfig.run(uuidv4(), 'system.version', '2.0.0', 'text', '系统版本', 1)
  insertConfig.run(uuidv4(), 'system.copyright', 'Copyright 2026 ERPPlus', 'text', '版权信息', 1)
  insertConfig.run(uuidv4(), 'pagination.page_size', '20', 'number', '默认分页大小', 0)
  insertConfig.run(uuidv4(), 'security.max_login_attempts', '10', 'number', '最大登录尝试次数', 0)

  const insertAnn = db.prepare('INSERT INTO announcements (id, title, content, type, priority, status, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)')
  insertAnn.run(uuidv4(), 'ERPPlus 2.0 全新上线', '微服务架构全新升级，性能大幅提升，欢迎使用！', 'notice', 'high', 'published', adminId)
  insertAnn.run(uuidv4(), '系统维护通知', '本周日凌晨 2:00-4:00 进行系统维护，请提前保存数据。', 'maintenance', 'normal', 'published', adminId)

  // 业务负责人（销售经理 zhaolei），用于外键引用
  const salesMgrRow = db.prepare("SELECT id FROM users WHERE username = 'zhaolei'").get()
  const salesMgrId = salesMgrRow ? salesMgrRow.id : adminId

  // ========== 供应商 ==========
  const insertSupplier = db.prepare('INSERT INTO suppliers (id, name, contact_person, contact_phone, category, credit_rating, status) VALUES (?, ?, ?, ?, ?, ?, ?)')
  const supplierIds = {}
  const suppliers = [
    ['华为技术', '王采购', '13900000010', '电子设备', 'A', 'active'],
    ['比亚迪', '李采购', '13900000011', '汽车零部件', 'A', 'active'],
    ['富士康', '陈采购', '13900000012', '代工制造', 'B', 'active'],
    ['京东物流', '赵采购', '13900000013', '物流服务', 'A', 'active'],
    ['中芯国际', '孙采购', '13900000014', '半导体', 'B', 'active'],
  ]
  for (const [name, contact, phone, category, rating, status] of suppliers) {
    const id = uuidv4(); supplierIds[name] = id
    insertSupplier.run(id, name, contact, phone, category, rating, status)
  }

  // ========== 产品 ==========
  const insertProduct = db.prepare('INSERT INTO products (id, code, name, category, unit, cost_price, sale_price, stock_qty, min_stock, supplier_id, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
  const productIds = {}
  const products = [
    ['P001', '智能终端 X1', '电子设备', '台', 1200, 1899, 120, 30, supplierIds['华为技术'], 'active'],
    ['P002', '车载模组 M3', '汽车零部件', '件', 320, 520, 80, 20, supplierIds['比亚迪'], 'active'],
    ['P003', '工业主板 B5', '电子设备', '块', 540, 880, 60, 15, supplierIds['富士康'], 'active'],
    ['P004', '物流服务包 L1', '服务', '次', 200, 360, 200, 50, supplierIds['京东物流'], 'active'],
    ['P005', '芯片组 C9', '半导体', '颗', 80, 150, 500, 100, supplierIds['中芯国际'], 'active'],
    ['P006', '智能终端 X2', '电子设备', '台', 1500, 2399, 40, 20, supplierIds['华为技术'], 'active'],
    ['P007', '车载模组 M4', '汽车零部件', '件', 360, 580, 0, 10, supplierIds['比亚迪'], 'active'],
    ['P008', '边缘服务器 S1', '服务器', '台', 6000, 8999, 25, 5, supplierIds['富士康'], 'active'],
  ]
  for (const [code, name, category, unit, cost, sale, stock, min, supplierId, status] of products) {
    const id = uuidv4(); productIds[code] = id
    insertProduct.run(id, code, name, category, unit, cost, sale, stock, min, supplierId, status)
  }

  // ========== 客户 ==========
  const insertCustomer = db.prepare('INSERT INTO customers (id, name, industry, contact_person, contact_phone, province, credit_level, owner_id, status, annual_value) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
  const customerIds = {}
  const customers = [
    ['中国移动', '通信', '周经理', '13700000021', '北京', 'A', 5000000],
    ['国家电网', '能源', '吴经理', '13700000022', '北京', 'A', 8000000],
    ['招商银行', '金融', '郑经理', '13700000023', '深圳', 'A', 6000000],
    ['万科集团', '房地产', '冯经理', '13700000024', '深圳', 'B', 3000000],
    ['海尔智家', '家电', '蒋经理', '13700000025', '青岛', 'A', 4000000],
    ['比亚迪汽车', '汽车', '韩经理', '13700000026', '深圳', 'A', 7000000],
    ['小米科技', '电子', '杨经理', '13700000027', '北京', 'A', 5500000],
    ['顺丰速运', '物流', '朱经理', '13700000028', '深圳', 'B', 3500000],
  ]
  for (const [name, industry, contact, phone, province, level, annual] of customers) {
    const id = uuidv4(); customerIds[name] = id
    insertCustomer.run(id, name, industry, contact, phone, province, level, salesMgrId, 'active', annual)
  }

  // ========== 销售线索 ==========
  const insertLead = db.prepare('INSERT INTO sales_leads (id, title, customer_id, customer_name, amount, stage, probability, expected_close, owner_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
  const leads = [
    ['中国移动 5G 终端集采', customerIds['中国移动'], '中国移动', 1200000, 'won', 100, '2026-03-15'],
    ['国家电网 智能电表项目', customerIds['国家电网'], '国家电网', 2000000, 'negotiation', 60, '2026-05-20'],
    ['招商银行数据中心设备', customerIds['招商银行'], '招商银行', 1500000, 'proposal', 50, '2026-06-30'],
    ['海尔智家智能终端采购', customerIds['海尔智家'], '海尔智家', 800000, 'qualified', 40, '2026-04-10'],
    ['小米科技边缘服务器', customerIds['小米科技'], '小米科技', 950000, 'lead', 20, '2026-07-01'],
    ['顺丰速运物流系统', customerIds['顺丰速运'], '顺丰速运', 600000, 'lost', 0, '2026-02-28'],
  ]
  for (const [title, customerId, customerName, amount, stage, prob, close] of leads) {
    insertLead.run(uuidv4(), title, customerId, customerName, amount, stage, prob, close, salesMgrId)
  }

  // ========== 采购订单 + 明细 ==========
  const insertPO = db.prepare('INSERT INTO purchase_orders (id, order_no, supplier_id, total_amount, status, order_date, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)')
  const insertPOItem = db.prepare('INSERT INTO purchase_order_items (id, order_id, product_id, quantity, unit_price, amount) VALUES (?, ?, ?, ?, ?, ?)')
  const pos = [
    ['PO2026001', supplierIds['华为技术'], 228000, 'approved', '2026-01-10'],
    ['PO2026002', supplierIds['比亚迪'], 41600, 'pending', '2026-02-12'],
    ['PO2026003', supplierIds['中芯国际'], 75000, 'draft', '2026-03-05'],
  ]
  const poItems = {
    'PO2026001': [[productIds['P001'], 120, 1200], [productIds['P006'], 40, 1500]],
    'PO2026002': [[productIds['P002'], 80, 320]],
    'PO2026003': [[productIds['P005'], 500, 80]],
  }
  for (const [orderNo, supplierId, total, status, date] of pos) {
    const id = uuidv4()
    insertPO.run(id, orderNo, supplierId, total, status, date, adminId)
    for (const [productId, qty, price] of poItems[orderNo]) {
      insertPOItem.run(uuidv4(), id, productId, qty, price, qty * price)
    }
  }

  // ========== 发票（应收 / 应付） ==========
  const insertInvoice = db.prepare('INSERT INTO invoices (id, invoice_no, type, customer_id, supplier_id, amount, tax, total, due_date, status, paid_amount) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
  const invoices = [
    ['INV-R-0001', 'sales', customerIds['中国移动'], null, 1200000, 156000, 1356000, '2026-04-15', 'paid', 1356000],
    ['INV-R-0002', 'sales', customerIds['国家电网'], null, 2000000, 260000, 2260000, '2026-06-20', 'unpaid', 0],
    ['INV-R-0003', 'sales', customerIds['招商银行'], null, 1500000, 195000, 1695000, '2026-07-30', 'partial', 800000],
    ['INV-P-0001', 'purchase', null, supplierIds['华为技术'], 228000, 29640, 257640, '2026-02-10', 'paid', 257640],
    ['INV-P-0002', 'purchase', null, supplierIds['比亚迪'], 41600, 5408, 47008, '2026-03-12', 'unpaid', 0],
  ]
  for (const [no, type, custId, suppId, amount, tax, total, due, status, paid] of invoices) {
    insertInvoice.run(uuidv4(), no, type, custId, suppId, amount, tax, total, due, status, paid)
  }

  // ========== 会计科目 ==========
  const insertAccount = db.prepare('INSERT INTO accounts (id, code, name, type, balance) VALUES (?, ?, ?, ?, ?)')
  const accountIds = {}
  const accounts = [
    ['1001', '库存现金', 'asset', 50000],
    ['1002', '银行存款', 'asset', 2000000],
    ['1122', '应收账款', 'asset', 3155000],
    ['2202', '应付账款', 'liability', 304648],
    ['6001', '主营业务收入', 'revenue', 0],
    ['5001', '主营业务成本', 'expense', 0],
    ['2221', '应交税费', 'liability', 651048],
  ]
  for (const [code, name, type, balance] of accounts) {
    const id = uuidv4(); accountIds[code] = id
    insertAccount.run(id, code, name, type, balance)
  }

  // ========== 凭证 + 分录 ==========
  const insertVoucher = db.prepare('INSERT INTO vouchers (id, voucher_no, date, type, total_debit, total_credit, status, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
  const insertVItem = db.prepare('INSERT INTO voucher_items (id, voucher_id, account_id, description, debit, credit) VALUES (?, ?, ?, ?, ?, ?)')
  const voucherRows = [
    ['V0001', '2026-01-31', 'receivable', 1356000, [[accountIds['1122'], 1356000, 0], [accountIds['6001'], 0, 1356000]]],
    ['V0002', '2026-02-10', 'payable', 257640, [[accountIds['5001'], 257640, 0], [accountIds['2202'], 0, 257640]]],
  ]
  for (const [no, date, type, total, items] of voucherRows) {
    const id = uuidv4()
    insertVoucher.run(id, no, date, type, total, total, 'approved', adminId)
    for (const [accId, debit, credit] of items) {
      insertVItem.run(uuidv4(), id, accId, '', debit, credit)
    }
  }

  // ========== 项目 + 任务 ==========
  const insertProject = db.prepare('INSERT INTO projects (id, name, code, customer_id, manager_id, budget, actual_cost, start_date, end_date, status, priority, progress) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
  const insertTask = db.prepare('INSERT INTO tasks (id, project_id, title, assignee_id, priority, status, due_date, progress) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
  const projects = [
    ['中国移动 5G 终端交付', 'PRJ-001', customerIds['中国移动'], 1500000, 900000, '2026-01-01', '2026-06-30', 'in_progress', 'high', 70],
    ['国家电网智能电表', 'PRJ-002', customerIds['国家电网'], 2200000, 600000, '2026-02-01', '2026-09-30', 'in_progress', 'medium', 40],
    ['招商银行数据中心', 'PRJ-003', customerIds['招商银行'], 1800000, 200000, '2026-03-01', '2026-12-31', 'planning', 'medium', 10],
    ['海尔智家智能终端', 'PRJ-004', customerIds['海尔智家'], 1000000, 0, '2026-04-01', '2026-10-31', 'planning', 'low', 0],
  ]
  const tasks = {
    'PRJ-001': [['需求调研', 'high', 'done', '2026-01-15', 100], ['硬件选型', 'high', 'done', '2026-02-15', 100], ['系统对接', 'medium', 'in_progress', '2026-04-30', 60], ['试运行', 'medium', 'todo', '2026-06-15', 0]],
    'PRJ-002': [['方案设计', 'medium', 'done', '2026-02-28', 100], ['样机开发', 'high', 'in_progress', '2026-05-30', 50]],
    'PRJ-003': [['立项评审', 'low', 'todo', '2026-03-31', 0]],
    'PRJ-004': [['商务谈判', 'low', 'todo', '2026-04-30', 0]],
  }
  for (const [name, code, custId, budget, cost, start, end, status, prio, progress] of projects) {
    const id = uuidv4()
    insertProject.run(id, name, code, custId, salesMgrId, budget, cost, start, end, status, prio, progress)
    for (const [title, tprio, tstatus, due, tprog] of tasks[code]) {
      insertTask.run(uuidv4(), id, title, salesMgrId, tprio, tstatus, due, tprog)
    }
  }

  // ========== 员工 ==========
  const insertEmployee = db.prepare('INSERT INTO employees (id, employee_no, full_name, gender, phone, email, department_id, position, hire_date, salary, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
  const employees = [
    ['E0001', '张伟', '男', '13800000002', 'zhangwei@erp.com', deptIds.zb, '总经理', '2023-01-10', 30000, 'active'],
    ['E0002', '李华', '女', '13800000003', 'lihua@erp.com', deptIds.hr, 'HR经理', '2023-02-15', 18000, 'active'],
    ['E0003', '王芳', '女', '13800000004', 'wangfang@erp.com', deptIds.cw, '财务经理', '2023-03-20', 20000, 'active'],
    ['E0004', '赵磊', '男', '13800000005', 'zhaolei@erp.com', deptIds.xs, '销售经理', '2023-04-01', 19000, 'active'],
    ['E0005', '钱多', '男', '13800000006', 'qianduo@erp.com', deptIds.it, '研发工程师', '2023-05-10', 16000, 'active'],
    ['E0006', '孙莉', '女', '13800000007', 'sunli@erp.com', deptIds.sc, '生产主管', '2023-06-15', 15000, 'active'],
    ['E0007', '周强', '男', '13800000008', 'zhouqiang@erp.com', deptIds.xs, '销售代表', '2023-07-20', 12000, 'active'],
    ['E0008', '吴敏', '女', '13800000009', 'wumin@erp.com', deptIds.hr, '招聘专员', '2023-08-25', 11000, 'active'],
  ]
  for (const [no, name, gender, phone, email, deptId, position, hire, salary, status] of employees) {
    insertEmployee.run(uuidv4(), no, name, gender, phone, email, deptId, position, hire, salary, status)
  }

  // ========== 绩效考核 / 培训 / 工单 / 通知 ==========
  const empIdByNo = {}
  for (const r of db.prepare('SELECT id, employee_no FROM employees').all()) empIdByNo[r.employee_no] = r.id
  const insertReview = db.prepare('INSERT INTO performance_reviews (id, employee_id, reviewer_id, period, score, grade, status) VALUES (?, ?, ?, ?, ?, ?, ?)')
  if (empIdByNo['E0002']) insertReview.run(uuidv4(), empIdByNo['E0002'], adminId, '2026-Q1', 92, 'A', 'approved')
  if (empIdByNo['E0004']) insertReview.run(uuidv4(), empIdByNo['E0004'], adminId, '2026-Q1', 88, 'B', 'approved')

  const insertTraining = db.prepare('INSERT INTO trainings (id, title, type, start_date, end_date, status) VALUES (?, ?, ?, ?, ?, ?)')
  insertTraining.run(uuidv4(), '新员工入职培训', 'onboarding', '2026-01-20', '2026-01-22', 'completed')
  insertTraining.run(uuidv4(), '销售技巧提升', 'skill', '2026-03-10', '2026-03-11', 'planned')

  const insertSR = db.prepare('INSERT INTO service_requests (id, title, customer_id, type, priority, status, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)')
  const srs = [
    ['中国移动终端故障', customerIds['中国移动'], 'support', 'high', 'open'],
    ['国家电网系统咨询', customerIds['国家电网'], 'consult', 'medium', 'in_progress'],
    ['海尔智家退货申请', customerIds['海尔智家'], 'return', 'low', 'resolved'],
  ]
  for (const [title, custId, type, prio, status] of srs) {
    insertSR.run(uuidv4(), title, custId, type, prio, status, adminId)
  }

  const insertNotif = db.prepare('INSERT INTO notifications (id, user_id, title, content, type, is_read) VALUES (?, ?, ?, ?, ?, ?)')
  insertNotif.run(uuidv4(), adminId, '系统上线通知', 'ERPPlus 2.0 微服务版本已上线', 'info', 0)
  insertNotif.run(uuidv4(), salesMgrId, '新销售线索', '您有一条新的销售线索待跟进', 'warning', 0)

  console.log('种子数据插入完成')
}

module.exports = { seedDatabase }
