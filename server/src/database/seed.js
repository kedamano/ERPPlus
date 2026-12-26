const bcrypt = require('bcryptjs');
const { v4: uuidv4 } = require('uuid');
const { getDb } = require('./db');

function seedDatabase() {
  const db = getDb();

  // 检查是否已有数据
  const existing = db.prepare('SELECT COUNT(*) as cnt FROM users').get();
  if (existing.cnt > 0) {
    console.log('数据库已有数据，跳过种子数据');
    return;
  }

  console.log('开始插入种子数据...');

  // 角色 —— 权限采用模块名格式，* 代表全部；菜单/数据范围/字段授权随角色配置
  const roles = [
    { id: uuidv4(), name: '超级管理员', description: '系统最高权限，可访问所有模块与全部数据',
      permissions: JSON.stringify(['*']), menus: JSON.stringify(['*']), data_scope: 'all',
      fields: JSON.stringify({ employees: ['salary', 'id_card', 'birth_date'] }) },
    { id: uuidv4(), name: '财务经理', description: '财务与供应链全权限，公司级数据范围',
      permissions: JSON.stringify(['dashboard', 'finance', 'inventory', 'ai', 'self']),
      menus: JSON.stringify(['dashboard', 'analytics', 'announcements', 'finance', 'inventory', 'ai']),
      data_scope: 'all', fields: JSON.stringify({ employees: ['salary'] }) },
    { id: uuidv4(), name: '人事经理', description: '人力资源与组织发展全权限，本部门及下级数据',
      permissions: JSON.stringify(['dashboard', 'hr', 'org_dev', 'ai', 'self']),
      menus: JSON.stringify(['dashboard', 'analytics', 'announcements', 'hr', 'org_dev', 'ai']),
      data_scope: 'dept_and_child', fields: JSON.stringify({ employees: ['salary', 'id_card', 'birth_date'] }) },
    { id: uuidv4(), name: '销售经理', description: '客户关系与项目全权限，本部门及下级数据',
      permissions: JSON.stringify(['dashboard', 'crm', 'projects', 'ai', 'self']),
      menus: JSON.stringify(['dashboard', 'analytics', 'announcements', 'crm', 'projects', 'ai']),
      data_scope: 'dept_and_child', fields: JSON.stringify({}) },
    { id: uuidv4(), name: '普通员工', description: '仅工作台、公告与 AI 助手，数据限本人',
      permissions: JSON.stringify(['dashboard', 'ai', 'self']),
      menus: JSON.stringify(['dashboard', 'announcements', 'ai']),
      data_scope: 'self', fields: JSON.stringify({}) },
    { id: uuidv4(), name: '财务总账专员', description: '仅总账模块权限，用于演示二级菜单与模块级授权',
      permissions: JSON.stringify(['dashboard', 'finance.gl', 'ai', 'self']),
      menus: JSON.stringify(['dashboard', 'finance.gl', 'ai']),
      data_scope: 'all', fields: JSON.stringify({}) },
    { id: uuidv4(), name: '核心人力专员', description: '仅入职、试用转正与人员信息模块权限',
      permissions: JSON.stringify(['dashboard', 'hr.onboarding', 'hr.probation', 'hr.people', 'ai', 'self']),
      menus: JSON.stringify(['dashboard', 'hr.onboarding', 'hr.probation', 'hr.people', 'ai']),
      data_scope: 'dept_and_child', fields: JSON.stringify({}) },
    { id: uuidv4(), name: '组织发展管理员', description: '组织发展云读写权限，不含系统管理权限',
      permissions: JSON.stringify(['dashboard', 'org_dev', 'ai', 'self']),
      menus: JSON.stringify(['dashboard', 'org_dev', 'ai']),
      data_scope: 'all', fields: JSON.stringify({}) },
  ];
  const insertRole = db.prepare('INSERT INTO roles (id, name, description, permissions, menus, data_scope, fields) VALUES (?, ?, ?, ?, ?, ?, ?)');
  for (const r of roles) insertRole.run(r.id, r.name, r.description, r.permissions, r.menus, r.data_scope, r.fields);

  // 部门
  const deptIds = { zb: uuidv4(), hr: uuidv4(), cw: uuidv4(), xs: uuidv4(), it: uuidv4(), sc: uuidv4() };
  const insertDept = db.prepare('INSERT INTO departments (id, name, description) VALUES (?, ?, ?)');
  insertDept.run(deptIds.zb, '总经办', '公司总经理办公室');
  insertDept.run(deptIds.hr, '人力资源部', '负责招聘、培训、绩效管理');
  insertDept.run(deptIds.cw, '财务部', '负责财务核算、预算管理');
  insertDept.run(deptIds.xs, '销售部', '负责市场开拓和客户维护');
  insertDept.run(deptIds.it, '信息技术部', '负责IT系统维护和开发');
  insertDept.run(deptIds.sc, '生产部', '负责产品生产和质量管理');

  // 用户
  const hash = bcrypt.hashSync('Admin@123', 10);
  const userIds = {
    admin: uuidv4(), manager: uuidv4(), hr: uuidv4(), finance: uuidv4(), sales: uuidv4(), dev: uuidv4()
  };
  const insertUser = db.prepare(`
    INSERT INTO users (id, username, email, password_hash, full_name, phone, role_id, department_id, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  insertUser.run(userIds.admin, 'admin', 'admin@erp.com', hash, '系统管理员', '13800000001', roles[0].id, deptIds.zb, 'active');
  insertUser.run(userIds.manager, 'zhangwei', 'zhangwei@erp.com', hash, '张伟', '13800000002', roles[0].id, deptIds.zb, 'active');
  insertUser.run(userIds.hr, 'lihua', 'lihua@erp.com', hash, '李华', '13800000003', roles[2].id, deptIds.hr, 'active');
  insertUser.run(userIds.finance, 'wangfang', 'wangfang@erp.com', hash, '王芳', '13800000004', roles[1].id, deptIds.cw, 'active');
  insertUser.run(userIds.sales, 'chenjun', 'chenjun@erp.com', hash, '陈军', '13800000005', roles[3].id, deptIds.xs, 'active');
  insertUser.run(userIds.dev, 'zhaoming', 'zhaoming@erp.com', hash, '赵明', '13800000006', roles[4].id, deptIds.it, 'active');

  // 用户-角色关联（多角色模型；界面可为同一用户追加更多角色，权限取并集）
  const insertUserRole = db.prepare('INSERT OR IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)');
  insertUserRole.run(userIds.admin, roles[0].id);
  insertUserRole.run(userIds.manager, roles[0].id);
  insertUserRole.run(userIds.hr, roles[2].id);
  insertUserRole.run(userIds.finance, roles[1].id);
  insertUserRole.run(userIds.sales, roles[3].id);
  insertUserRole.run(userIds.dev, roles[4].id);

  // 用户-组织成员关系：默认总部；管理员与张伟可切换到华东分公司
  const insertUserOrg = db.prepare('INSERT OR IGNORE INTO user_organizations (user_id, org_id, is_default) VALUES (?, ?, ?)');
  for (const uid of Object.values(userIds)) insertUserOrg.run(uid, 'org-hq', 1);
  insertUserOrg.run(userIds.admin, 'org-east', 0);
  insertUserOrg.run(userIds.manager, 'org-east', 0);

  // 员工档案
  const empIds = Array.from({ length: 8 }, () => uuidv4());
  const insertEmp = db.prepare(`
    INSERT INTO employees (id, employee_no, full_name, gender, phone, email, department_id, position, hire_date, contract_type, salary, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const empData = [
    [empIds[0], 'EMP001', '张伟', '男', '13800000002', 'zhangwei@erp.com', deptIds.zb, '总经理', '2020-01-01', 'fulltime', 50000, 'active'],
    [empIds[1], 'EMP002', '李华', '女', '13800000003', 'lihua@erp.com', deptIds.hr, 'HR经理', '2020-03-01', 'fulltime', 18000, 'active'],
    [empIds[2], 'EMP003', '王芳', '女', '13800000004', 'wangfang@erp.com', deptIds.cw, '财务经理', '2020-03-15', 'fulltime', 20000, 'active'],
    [empIds[3], 'EMP004', '陈军', '男', '13800000005', 'chenjun@erp.com', deptIds.xs, '销售经理', '2020-05-01', 'fulltime', 15000, 'active'],
    [empIds[4], 'EMP005', '赵明', '男', '13800000006', 'zhaoming@erp.com', deptIds.it, '技术总监', '2021-01-01', 'fulltime', 30000, 'active'],
    [empIds[5], 'EMP006', '刘洋', '男', '13800000007', 'liuyang@erp.com', deptIds.xs, '销售代表', '2021-06-01', 'fulltime', 8000, 'active'],
    [empIds[6], 'EMP007', '孙静', '女', '13800000008', 'sunjing@erp.com', deptIds.hr, 'HR专员', '2022-03-01', 'fulltime', 8000, 'active'],
    [empIds[7], 'EMP008', '周强', '男', '13800000009', 'zhouqiang@erp.com', deptIds.sc, '生产主管', '2021-09-01', 'fulltime', 12000, 'active'],
  ];
  for (const e of empData) insertEmp.run(...e);

  // 供应商
  const supIds = Array.from({ length: 5 }, () => uuidv4());
  const insertSup = db.prepare(`
    INSERT INTO suppliers (id, name, contact_person, contact_phone, contact_email, address, category, credit_rating)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  insertSup.run(supIds[0], '深圳华强电子有限公司', '李强', '0755-12345678', 'liqiang@huaqiang.com', '深圳市福田区华强北路', '电子元器件', 'A');
  insertSup.run(supIds[1], '上海精密机械制造有限公司', '王建国', '021-87654321', 'wjg@shprecision.com', '上海市浦东新区张江高科', '机械设备', 'A');
  insertSup.run(supIds[2], '广州化工原料有限公司', '陈大明', '020-55556666', 'cdm@gzchemical.com', '广州市番禺区工业大道', '化工原料', 'B');
  insertSup.run(supIds[3], '北京软件科技有限公司', '刘冰', '010-66667777', 'liubing@bjsoft.com', '北京市海淀区中关村', '软件服务', 'A');
  insertSup.run(supIds[4], '苏州包装材料有限公司', '张丽', '0512-88889999', 'zhangli@szpkg.com', '苏州市工业园区', '包装材料', 'B');

  // 产品
  const prodIds = Array.from({ length: 8 }, () => uuidv4());
  const insertProd = db.prepare(`
    INSERT INTO products (id, code, name, category, unit, cost_price, sale_price, stock_qty, min_stock, supplier_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const prodData = [
    [prodIds[0], 'PRD001', '智能传感器模块A型', '电子产品', '个', 85, 180, 450, 50, supIds[0]],
    [prodIds[1], 'PRD002', '精密轴承组件', '机械零件', '套', 120, 280, 200, 30, supIds[1]],
    [prodIds[2], 'PRD003', '环保溶剂FL-500', '化工材料', '桶', 250, 420, 12, 20, supIds[2]],
    [prodIds[3], 'PRD004', '企业管理软件授权', '软件产品', '套', 5000, 15000, 50, 5, supIds[3]],
    [prodIds[4], 'PRD005', '定制包装盒（大）', '包装材料', '个', 3.5, 8, 2000, 500, supIds[4]],
    [prodIds[5], 'PRD006', '工业控制板XK-200', '电子产品', '块', 320, 680, 180, 40, supIds[0]],
    [prodIds[6], 'PRD007', '液压油缸组件', '机械零件', '套', 580, 1200, 8, 15, supIds[1]],
    [prodIds[7], 'PRD008', '防腐涂料HG-01', '化工材料', '桶', 180, 380, 0, 25, supIds[2]],
  ];
  for (const p of prodData) insertProd.run(...p);

  // 客户
  const custIds = Array.from({ length: 8 }, () => uuidv4());
  const insertCust = db.prepare(`
    INSERT INTO customers (id, name, type, industry, contact_person, contact_phone, contact_email, city, province, credit_level, owner_id, annual_value)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const custData = [
    [custIds[0], '中国建筑第三工程局', '大型企业', '建筑业', '马建华', '13901000001', 'majh@cscec3.com', '北京', '北京市', 'A', userIds.sales, 2800000],
    [custIds[1], '华润置地（北京）有限公司', '大型企业', '房地产', '周晓峰', '13901000002', 'zhouxf@chrl.com.cn', '北京', '北京市', 'A', userIds.sales, 1560000],
    [custIds[2], '格力电器股份有限公司', '大型企业', '制造业', '吴志远', '13901000003', 'wuzy@gree.com', '珠海', '广东省', 'A', userIds.sales, 4200000],
    [custIds[3], '深圳比亚迪电子有限公司', '大型企业', '汽车电子', '林海龙', '13901000004', 'linhl@byd.com', '深圳', '广东省', 'A', userIds.sales, 3500000],
    [custIds[4], '苏宁易购集团股份有限公司', '大型企业', '零售业', '郑建国', '13901000005', 'zhengjg@suning.com', '南京', '江苏省', 'B', userIds.sales, 890000],
    [custIds[5], '杭州新能源科技有限公司', '中型企业', '新能源', '徐明亮', '13901000006', 'xumingl@hzne.com', '杭州', '浙江省', 'B', userIds.sales, 650000],
    [custIds[6], '成都川仪自动化股份有限公司', '中型企业', '自动化', '罗大为', '13901000007', 'luodw@cqauto.com', '成都', '四川省', 'B', userIds.sales, 420000],
    [custIds[7], '武汉钢铁集团有限公司', '大型企业', '钢铁冶金', '黄志强', '13901000008', 'huangzq@wisco.com.cn', '武汉', '湖北省', 'A', userIds.sales, 5100000],
  ];
  for (const c of custData) insertCust.run(...c);

  // 销售线索
  const insertLead = db.prepare(`
    INSERT INTO sales_leads (id, title, customer_id, customer_name, amount, stage, probability, expected_close, owner_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const leadData = [
    [uuidv4(), '格力空调智能控制系统采购', custIds[2], '格力电器股份有限公司', 580000, 'negotiation', 75, '2026-05-30', userIds.sales],
    [uuidv4(), '比亚迪车载控制板批量订单', custIds[3], '深圳比亚迪电子有限公司', 1200000, 'proposal', 60, '2026-06-15', userIds.sales],
    [uuidv4(), '中建三局工程物资采购', custIds[0], '中国建筑第三工程局', 320000, 'qualified', 40, '2026-07-01', userIds.sales],
    [uuidv4(), '苏宁年度软件服务续约', custIds[4], '苏宁易购集团股份有限公司', 180000, 'won', 100, '2026-04-30', userIds.sales],
    [uuidv4(), '新能源储能系统集成项目', custIds[5], '杭州新能源科技有限公司', 860000, 'lead', 20, '2026-08-30', userIds.sales],
    [uuidv4(), '武钢自动化升级改造', custIds[7], '武汉钢铁集团有限公司', 2300000, 'proposal', 55, '2026-09-15', userIds.sales],
    [uuidv4(), '川仪自动化仪表年度采购', custIds[6], '成都川仪自动化股份有限公司', 260000, 'won', 100, '2026-11-30', userIds.sales],
  ];
  for (const l of leadData) insertLead.run(...l);

  // 采购订单
  const poIds = [uuidv4(), uuidv4(), uuidv4()];
  const insertPO = db.prepare(`
    INSERT INTO purchase_orders (id, order_no, supplier_id, total_amount, status, order_date, expected_date, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertPOItem = db.prepare(`
    INSERT INTO purchase_order_items (id, order_id, product_id, quantity, unit_price, amount)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  insertPO.run(poIds[0], 'PO20260401001', supIds[0], 47000, 'approved', '2026-04-01', '2026-04-15', userIds.finance);
  insertPOItem.run(uuidv4(), poIds[0], prodIds[0], 200, 85, 17000);
  insertPOItem.run(uuidv4(), poIds[0], prodIds[5], 60, 320, 19200);
  insertPO.run(poIds[1], 'PO20260402001', supIds[1], 59200, 'received', '2026-03-20', '2026-04-05', userIds.finance);
  insertPOItem.run(uuidv4(), poIds[1], prodIds[1], 120, 120, 14400);
  insertPOItem.run(uuidv4(), poIds[1], prodIds[6], 40, 580, 23200);
  insertPO.run(poIds[2], 'PO20260403001', supIds[2], 41400, 'draft', '2026-04-03', '2026-04-20', userIds.finance);
  insertPOItem.run(uuidv4(), poIds[2], prodIds[2], 60, 250, 15000);
  insertPOItem.run(uuidv4(), poIds[2], prodIds[7], 80, 180, 14400);

  // 财务科目
  const acctIds = {
    cash: uuidv4(), bank: uuidv4(), ar: uuidv4(), prepay: uuidv4(),
    ap: uuidv4(), tax: uuidv4(), income: uuidv4(), cost: uuidv4(), expense: uuidv4()
  };
  const insertAcct = db.prepare('INSERT INTO accounts (id, code, name, type, balance) VALUES (?, ?, ?, ?, ?)');
  insertAcct.run(acctIds.cash, '1001', '库存现金', 'asset', 85000);
  insertAcct.run(acctIds.bank, '1002', '银行存款', 'asset', 3280000);
  insertAcct.run(acctIds.ar, '1122', '应收账款', 'asset', 890000);
  insertAcct.run(acctIds.prepay, '1123', '预付账款', 'asset', 120000);
  insertAcct.run(acctIds.ap, '2202', '应付账款', 'liability', 560000);
  insertAcct.run(acctIds.tax, '2221', '应交税费', 'liability', 180000);
  insertAcct.run(acctIds.income, '6001', '主营业务收入', 'revenue', 0);
  insertAcct.run(acctIds.cost, '6401', '主营业务成本', 'expense', 0);
  insertAcct.run(acctIds.expense, '6601', '销售费用', 'expense', 0);

  // 发票（近 6 个月，覆盖已付/部分付款/逾期，供经营洞察与趋势分析使用）
  const pad = n => String(n).padStart(2, '0');
  const dateOf = (monthOffset, day) => {
    const now = new Date();
    const dt = new Date(now.getFullYear(), now.getMonth() + monthOffset, day);
    return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
  };
  const daysAgo = (n) => {
    const dt = new Date(Date.now() - n * 86400000);
    return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
  };
  const insertInvoice = db.prepare(`
    INSERT INTO invoices (id, invoice_no, type, customer_id, supplier_id, amount, tax, total, due_date, status, paid_amount, notes, created_by, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const invoicePlan = [
    [-5, 'sales', 180000, 1], [-5, 'sales', 96000, 1], [-5, 'purchase', 72000, 1],
    [-4, 'sales', 210000, 1], [-4, 'sales', 128000, 0.5], [-4, 'purchase', 88000, 1],
    [-3, 'sales', 165000, 1], [-3, 'sales', 142000, 1], [-3, 'purchase', 95000, 0.5],
    [-2, 'sales', 235000, 1], [-2, 'sales', 118000, 0.4], [-2, 'purchase', 104000, 1],
    [-1, 'sales', 198000, 1], [-1, 'sales', 86000, 0.5], [-1, 'purchase', 76000, 0],
    [0, 'sales', 152000, 0.5], [0, 'sales', 64000, 0], [0, 'purchase', 58000, 0],
  ];
  invoicePlan.forEach(([offset, type, total, paidRatio], idx) => {
    const createdDate = dateOf(offset, 8);
    const dueDate = dateOf(offset + 1, 8);
    const amount = Math.round((total / 1.13) * 100) / 100;
    const tax = Math.round((total - amount) * 100) / 100;
    const paidAmount = paidRatio === 1 ? total : Math.round(total * paidRatio * 100) / 100;
    const status = paidRatio === 1 ? 'paid' : paidRatio > 0 ? 'partial' : 'unpaid';
    const invoiceNo = `INV${type === 'sales' ? 'S' : 'P'}${createdDate.replace(/-/g, '')}${pad(idx + 1)}`;
    insertInvoice.run(
      uuidv4(), invoiceNo, type,
      type === 'sales' ? custIds[idx % custIds.length] : null,
      type === 'purchase' ? supIds[idx % supIds.length] : null,
      amount, tax, total, dueDate, status, paidAmount,
      type === 'sales' ? '销售开票' : '采购发票',
      type === 'sales' ? userIds.sales : userIds.finance,
      `${createdDate} 10:00:00`
    );
  });

  // 销售订单（覆盖已关闭/已发货/已确认/草稿，含超过 7 天未推进的订单）
  const insertSO = db.prepare(`
    INSERT INTO sales_orders (id, order_no, customer_id, total_amount, status, order_date, expected_date, shipped_at, created_by, notes, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertSOItem = db.prepare(`
    INSERT INTO sales_order_items (id, order_id, product_id, quantity, unit_price, amount)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  const soPlan = [
    { createdDaysAgo: 60, status: 'closed', customer: 2, items: [[0, 20], [5, 10]] },
    { createdDaysAgo: 30, status: 'shipped', customer: 3, items: [[1, 15], [6, 5]] },
    { createdDaysAgo: 12, status: 'confirmed', customer: 0, items: [[0, 30], [2, 10]] },
    { createdDaysAgo: 10, status: 'draft', customer: 4, items: [[4, 200]] },
    { createdDaysAgo: 2, status: 'draft', customer: 5, items: [[7, 12]] },
  ];
  soPlan.forEach((so, idx) => {
    const orderDate = daysAgo(so.createdDaysAgo);
    const expectedDate = daysAgo(so.createdDaysAgo - 14);
    const shippedAt = ['shipped', 'closed'].includes(so.status) ? `${daysAgo(so.createdDaysAgo - 5)} 15:30:00` : null;
    const items = so.items.map(([pi, qty]) => {
      const unitPrice = prodData[pi][6];
      return { productId: prodIds[pi], qty, unitPrice, amount: qty * unitPrice };
    });
    const totalAmount = items.reduce((a, it) => a + it.amount, 0);
    const orderId = uuidv4();
    insertSO.run(
      orderId, `SO${orderDate.replace(/-/g, '')}${pad(idx + 1)}`, custIds[so.customer], totalAmount,
      so.status, orderDate, expectedDate, shippedAt, userIds.sales, null, `${orderDate} 09:30:00`
    );
    for (const it of items) {
      insertSOItem.run(uuidv4(), orderId, it.productId, it.qty, it.unitPrice, it.amount);
    }
  });

  // 库存流水（与已发货销售单、已收货采购单对应）
  const insertTx = db.prepare(`
    INSERT INTO inventory_transactions (id, product_id, type, quantity, before_qty, after_qty, reference_id, reference_type, operator_id, notes, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  insertTx.run(uuidv4(), prodIds[1], 'in', 120, 80, 200, poIds[1], 'purchase_order', userIds.finance, '采购收货入库', `${daysAgo(20)} 11:00:00`);
  insertTx.run(uuidv4(), prodIds[6], 'in', 40, 20, 60, poIds[1], 'purchase_order', userIds.finance, '采购收货入库', `${daysAgo(20)} 11:00:00`);
  insertTx.run(uuidv4(), prodIds[0], 'out', 20, 470, 450, null, 'sales_order', userIds.sales, '销售发货出库', `${daysAgo(55)} 15:30:00`);
  insertTx.run(uuidv4(), prodIds[5], 'out', 10, 190, 180, null, 'sales_order', userIds.sales, '销售发货出库', `${daysAgo(55)} 15:30:00`);
  insertTx.run(uuidv4(), prodIds[1], 'out', 15, 215, 200, null, 'sales_order', userIds.sales, '销售发货出库', `${daysAgo(25)} 15:30:00`);
  insertTx.run(uuidv4(), prodIds[6], 'out', 5, 65, 60, null, 'sales_order', userIds.sales, '销售发货出库', `${daysAgo(25)} 15:30:00`);

  // 记账凭证（借贷平衡）
  const insertVoucher = db.prepare(`
    INSERT INTO vouchers (id, voucher_no, date, type, description, total_debit, total_credit, status, created_by, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertVoucherItem = db.prepare(`
    INSERT INTO voucher_items (id, voucher_id, account_id, description, debit, credit)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  const v1 = uuidv4();
  insertVoucher.run(v1, `VCH${daysAgo(18).replace(/-/g, '')}001`, daysAgo(18), 'receipt', '收到客户货款', 100000, 100000, 'posted', userIds.finance, `${daysAgo(18)} 14:00:00`);
  insertVoucherItem.run(uuidv4(), v1, acctIds.bank, '银行存款增加', 100000, 0);
  insertVoucherItem.run(uuidv4(), v1, acctIds.ar, '应收账款减少', 0, 100000);
  const v2 = uuidv4();
  insertVoucher.run(v2, `VCH${daysAgo(9).replace(/-/g, '')}001`, daysAgo(9), 'purchase', '采购入库', 50000, 50000, 'posted', userIds.finance, `${daysAgo(9)} 10:30:00`);
  insertVoucherItem.run(uuidv4(), v2, acctIds.cost, '主营业务成本', 50000, 0);
  insertVoucherItem.run(uuidv4(), v2, acctIds.ap, '应付账款增加', 0, 50000);

  // 项目
  const projIds = [uuidv4(), uuidv4(), uuidv4(), uuidv4()];
  const insertProj = db.prepare(`
    INSERT INTO projects (id, name, code, customer_id, manager_id, budget, actual_cost, start_date, end_date, status, priority, progress)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  insertProj.run(projIds[0], '格力智能工厂自动化改造项目', 'PRJ2026001', custIds[2], userIds.admin, 2500000, 860000, daysAgo(150), daysAgo(-60), 'in_progress', 'high', 35);
  insertProj.run(projIds[1], '比亚迪供应链系统集成', 'PRJ2026002', custIds[3], userIds.admin, 1800000, 420000, daysAgo(100), daysAgo(-50), 'in_progress', 'high', 70);
  insertProj.run(projIds[2], '武钢MES系统升级', 'PRJ2026003', custIds[7], userIds.admin, 3600000, 0, daysAgo(-10), daysAgo(-180), 'planning', 'medium', 5);
  insertProj.run(projIds[3], '内部ERP系统实施', 'PRJ2026004', null, userIds.admin, 500000, 380000, daysAgo(140), daysAgo(-25), 'in_progress', 'high', 82);

  // 项目任务
  const insertTask = db.prepare(`
    INSERT INTO tasks (id, project_id, title, assignee_id, priority, status, due_date, progress)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  insertTask.run(uuidv4(), projIds[0], '需求调研与方案设计', userIds.dev, 'high', 'done', daysAgo(120), 100);
  insertTask.run(uuidv4(), projIds[0], '系统架构搭建', userIds.dev, 'high', 'done', daysAgo(90), 100);
  insertTask.run(uuidv4(), projIds[0], '自动化模块开发', userIds.dev, 'high', 'in_progress', daysAgo(3), 40);
  insertTask.run(uuidv4(), projIds[0], '联调测试', userIds.dev, 'medium', 'todo', daysAgo(-45), 0);
  insertTask.run(uuidv4(), projIds[1], '接口设计与对接', userIds.dev, 'high', 'in_progress', daysAgo(-10), 60);
  insertTask.run(uuidv4(), projIds[3], '数据库设计', userIds.dev, 'high', 'done', daysAgo(100), 100);
  insertTask.run(uuidv4(), projIds[3], '前端界面开发', userIds.dev, 'high', 'in_progress', daysAgo(-5), 80);
  insertTask.run(uuidv4(), projIds[3], '用户培训', userIds.hr, 'medium', 'todo', daysAgo(-20), 0);

  // 绩效考核
  const insertPerf = db.prepare(`
    INSERT INTO performance_reviews (id, employee_id, reviewer_id, period, score, grade, work_quality, work_efficiency, team_cooperation, innovation, attendance, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  insertPerf.run(uuidv4(), empIds[0], userIds.hr, '2025年度', 92, 'A', 95, 90, 92, 88, 100, 'approved');
  insertPerf.run(uuidv4(), empIds[1], userIds.hr, '2025年度', 88, 'B+', 90, 85, 92, 82, 98, 'approved');
  insertPerf.run(uuidv4(), empIds[2], userIds.hr, '2025年度', 95, 'A+', 96, 94, 95, 90, 100, 'approved');
  insertPerf.run(uuidv4(), empIds[3], userIds.hr, '2025年度', 85, 'B+', 88, 86, 80, 78, 96, 'approved');

  // 招聘职位与候选人
  const insertJob = db.prepare(`
    INSERT INTO job_postings (id, title, department_id, headcount, salary_min, salary_max, requirements, description, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const jobIds = [uuidv4(), uuidv4()];
  insertJob.run(jobIds[0], '高级前端工程师', deptIds.it, 2, 20000, 35000, '5 年以上 React 经验，熟悉数据可视化与工程化', '负责 ERPPlus 前端架构与 AI 交互体验优化', 'open');
  insertJob.run(jobIds[1], '销售经理', deptIds.xs, 1, 15000, 25000, '3 年以上 B2B 软件销售经验', '负责重点行业客户开拓与商机转化', 'open');
  const insertCandidate = db.prepare(`
    INSERT INTO candidates (id, name, email, phone, job_id, stage, score, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  insertCandidate.run(uuidv4(), '林晓峰', 'linxf@example.com', '13800001001', jobIds[0], 'interview', 86, 'React 与可视化经验丰富');
  insertCandidate.run(uuidv4(), '陈思雨', 'chensy@example.com', '13800001002', jobIds[0], 'screening', 78, '工程化背景扎实');
  insertCandidate.run(uuidv4(), '王浩然', 'wanghr@example.com', '13800001003', jobIds[1], 'offer', 90, '制造业客户资源丰富');

  // 通知
  const insertNotif = db.prepare(`
    INSERT INTO notifications (id, user_id, title, content, type)
    VALUES (?, ?, ?, ?, ?)
  `);
  insertNotif.run(uuidv4(), userIds.admin, '系统初始化完成', 'ERP系统已成功完成初始化，所有模块已就绪', 'success');
  insertNotif.run(uuidv4(), userIds.admin, '采购订单待审批', '供应商深圳华强电子提交的采购申请需要您审批', 'warning');
  insertNotif.run(uuidv4(), userIds.admin, '季度报表已生成', '2026年Q1财务报表已自动生成，请查阅', 'info');
  insertNotif.run(uuidv4(), userIds.finance, '发票处理提醒', '有3张应付发票即将到期，请及时处理', 'warning');
  insertNotif.run(uuidv4(), userIds.sales, '新商机提醒', '客户比亚迪电子提交了新的合作意向，请跟进', 'info');

  // 服务请求（工单）
  const insertSR = db.prepare(`
    INSERT INTO service_requests (id, title, customer_id, type, priority, status, description, assignee_id, created_by, resolved_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  insertSR.run(uuidv4(), '格力空调智能控制系统报修', custIds[2], 'support', 'high', 'in_progress', '客户反馈智能温控系统出现间歇性故障，影响正常生产。需要技术人员现场排查硬件连接和固件版本。', userIds.dev, userIds.sales, null);
  insertSR.run(uuidv4(), '比亚迪车载控制板质量投诉', custIds[3], 'complaint', 'high', 'open', '客户投诉最近一批次车载控制板存在焊接不良问题，良品率低于合同约定的99.5%，要求紧急处理并给出整改方案。', userIds.dev, userIds.sales, null);
  insertSR.run(uuidv4(), '华润置地系统升级咨询', custIds[1], 'consult', 'medium', 'resolved', '客户咨询现有楼宇管理系统的升级方案，包括云部署方案、数据迁移策略和培训计划。已提供初步方案文档。', userIds.admin, userIds.sales, '2026-04-02 14:30:00');
  insertSR.run(uuidv4(), '苏宁易购软件授权延期处理', custIds[4], 'support', 'low', 'resolved', '客户软件授权即将到期，需要协助完成续费流程和新的授权文件发放。', userIds.admin, userIds.sales, '2026-04-01 10:15:00');
  insertSR.run(uuidv4(), '新能源科技储能系统调试', custIds[5], 'support', 'medium', 'open', '新安装的储能系统需要进行现场调试和参数优化，客户要求安排技术团队本周内到达现场。', userIds.dev, userIds.sales, null);
  insertSR.run(uuidv4(), '川仪自动化仪表标定服务', custIds[6], 'support', 'low', 'in_progress', '客户购买的精密仪表需要年度标定服务，已安排技术人员远程指导。', userIds.dev, userIds.sales, null);

  // 系统配置
  const insertConfig = db.prepare(`
    INSERT INTO system_configs (id, config_key, config_value, config_type, description, is_public)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  insertConfig.run(uuidv4(), 'system.name', 'ERPPlus', 'text', '系统名称', 1);
  insertConfig.run(uuidv4(), 'system.version', '1.0.0', 'text', '系统版本', 1);
  insertConfig.run(uuidv4(), 'system.copyright', '© 2026 ERPPlus', 'text', '版权信息', 1);
  insertConfig.run(uuidv4(), 'theme.default', 'light', 'select', '默认主题', 1);
  insertConfig.run(uuidv4(), 'pagination.page_size', '20', 'number', '默认分页大小', 0);
  insertConfig.run(uuidv4(), 'security.max_login_attempts', '5', 'number', '最大登录失败次数', 0);
  insertConfig.run(uuidv4(), 'security.session_timeout', '1440', 'number', '会话超时时间（分钟）', 0);
  insertConfig.run(uuidv4(), 'inventory.low_stock_alert', 'true', 'boolean', '库存不足时发送告警', 1);

  // 审计日志（演示操作日志页；真实使用中由 audit 中间件自动写入）
  const insertAudit = db.prepare(`
    INSERT INTO audit_logs (id, user_id, action, module, target_id, detail, ip, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const auditPlan = [
    [0, userIds.admin, '更新客户资料', 'crm', custIds[0], '更新武汉钢铁集团有限公司联系人信息', '192.168.1.10', '09:42:00'],
    [0, userIds.sales, '创建销售订单', 'sales', 'SO2026122305', '新建销售订单，金额 ¥4,560', '192.168.1.21', '09:15:00'],
    [0, userIds.finance, '确认收款', 'finance', 'INV-2026-001', '核销应收账款 ¥180,000', '192.168.1.32', '08:50:00'],
    [1, userIds.admin, '新增产品', 'inventory', 'PRD008', '新增产品 防腐涂料HG-01', '192.168.1.10', '16:20:00'],
    [1, userIds.hr, '发布招聘岗位', 'hr', 'JOB001', '发布高级前端工程师岗位', '192.168.1.44', '14:05:00'],
    [2, userIds.admin, '审批采购订单', 'inventory', 'PO2026120101', '审批通过采购订单，金额 ¥12,000', '192.168.1.10', '11:30:00'],
    [2, userIds.sales, '更新销售线索', 'crm', 'LEAD001', '线索阶段更新为商务谈判', '192.168.1.21', '10:10:00'],
    [3, userIds.admin, '修改系统配置', 'system', 'pagination.page_size', '默认分页大小调整为 20', '192.168.1.10', '15:45:00'],
    [4, userIds.finance, '开具销售发票', 'finance', 'INV-2026-002', '开具销售发票 ¥96,000', '192.168.1.32', '13:25:00'],
    [5, userIds.admin, '创建项目', 'projects', 'PRJ2026004', '创建内部 ERP 系统实施项目', '192.168.1.10', '09:05:00'],
  ];
  for (const [ago, uid, action, module, targetId, detail, ip, time] of auditPlan) {
    insertAudit.run(uuidv4(), uid, action, module, targetId, detail, ip, `${daysAgo(ago)} ${time}`);
  }

  // 洞察历史快照（演示健康度趋势与风险关闭率；真实使用中由每日访问自动累积）
  const insertSnapshot = db.prepare(`
    INSERT INTO insight_snapshots (id, user_id, snapshot_date, health_score, grade, dimensions, counts, insight_ids)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const historyScores = [64, 65, 65, 66, 67, 66, 68, 69, 69, 70, 70, 71, 71];
  historyScores.forEach((score, idx) => {
    const daysBack = historyScores.length - idx;
    const grade = score >= 85 ? '优秀' : score >= 70 ? '良好' : score >= 55 ? '关注' : '风险';
    const dims = [
      { key: 'cashflow', label: '现金流', score: Math.min(100, score + 14) },
      { key: 'receivables', label: '应收健康', score: Math.max(30, score - 16) },
      { key: 'profit', label: '盈利质量', score: 100 },
      { key: 'inventory', label: '库存健康', score: Math.max(40, score - 10) },
      { key: 'sales', label: '销售动能', score: Math.max(35, score - 10) },
      { key: 'projects', label: '项目交付', score: Math.min(100, score + 4) },
    ];
    const ids = ['finance-overdue-receivables', 'inventory-out-of-stock', 'inventory-low-stock', 'projects-at-risk', 'crm-stale-orders'];
    if (daysBack >= 7) ids.push('finance-revenue-drop');
    insertSnapshot.run(
      uuidv4(), userIds.admin, daysAgo(daysBack), score, grade,
      JSON.stringify(dims),
      JSON.stringify({ critical: 3, warning: 4, opportunity: 1, info: 2 }),
      JSON.stringify(ids)
    );
  });

  // 通知公告
  const insertAnnouncement = db.prepare(`
    INSERT INTO announcements (id, title, content, type, priority, status, created_by, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))
  `);
  insertAnnouncement.run(uuidv4(), 'ERP系统正式上线通知', '各位同事：\n\n企业资源计划（ERP）系统已正式上线运行。系统集成了人力资源、客户关系、供应链、财务、项目管理和商业智能等核心模块。\n\n请各部门积极配合使用，如有问题请联系信息技术部。\n\n祝大家使用愉快！', 'notice', 'high', 'published', userIds.admin);
  insertAnnouncement.run(uuidv4(), '2026年Q2绩效考核安排', '根据公司绩效考核管理规定，2026年Q2绩效考核将于6月中旬启动。\n\n请各部门负责人按时完成员工评价，具体安排请关注HR部门通知。', 'notice', 'normal', 'published', userIds.admin);
  insertAnnouncement.run(uuidv4(), '系统维护通知', '系统将于本周六凌晨2:00-4:00进行例行维护升级，期间可能会有短暂的服务中断，请提前保存工作内容。', 'maintenance', 'normal', 'published', userIds.admin);

  // 华东分公司示例数据（多组织隔离 + 多币种演示；不影响总部默认视图的既有统计）
  // 使用 z 前缀固定 ID：保证按主键索引做无 ORDER BY 的 LIMIT 1 查询时不会优先返回华东数据
  const eastId = (n) => 'zzzz0000-0000-4000-8000-' + String(n).padStart(12, '0');
  const eastCustIds = [eastId(1), eastId(2)];
  const insertEastCust = db.prepare(`
    INSERT INTO customers (id, name, type, industry, contact_person, contact_phone, contact_email, city, province, credit_level, owner_id, annual_value, org_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'org-east')
  `);
  insertEastCust.run(eastCustIds[0], '南京紫金电子有限公司', '大型企业', '电子制造', '顾明远', '13902000001', 'gumy@zijin-e.com', '南京', '江苏省', 'A', userIds.sales, 1200000);
  insertEastCust.run(eastCustIds[1], '苏州工业园区精密科技有限公司', '中型企业', '精密制造', '陆晓雯', '13902000002', 'luxw@sip-precision.com', '苏州', '江苏省', 'B', userIds.sales, 680000);

  const eastSupId = eastId(3);
  db.prepare(`
    INSERT INTO suppliers (id, name, contact_person, contact_phone, contact_email, address, category, credit_rating, org_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'org-east')
  `).run(eastSupId, '杭州华东电子供应有限公司', '沈国华', '0571-88880001', 'shengh@hd-supply.com', '杭州市滨江区江南大道', '电子元器件', 'A');

  const eastProdIds = [eastId(4), eastId(5)];
  const insertEastProd = db.prepare(`
    INSERT INTO products (id, code, name, category, unit, cost_price, sale_price, stock_qty, min_stock, supplier_id, org_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'org-east')
  `);
  insertEastProd.run(eastProdIds[0], 'PRD-E01', '华东定制传感器模块', '电子产品', '个', 92, 198, 260, 40, eastSupId);
  insertEastProd.run(eastProdIds[1], 'PRD-E02', '华东精密连接器', '机械零件', '套', 46, 108, 520, 80, eastSupId);

  const eastProjId = eastId(6);
  db.prepare(`
    INSERT INTO projects (id, name, code, customer_id, manager_id, budget, actual_cost, start_date, end_date, status, priority, progress, org_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'org-east')
  `).run(eastProjId, '华东分公司数字化升级项目', 'PRJ2026005', eastCustIds[0], userIds.manager, 980000, 260000, daysAgo(60), daysAgo(-90), 'in_progress', 'high', 42);

  // 华东分公司一张美元应收发票（本位币折算 7.2）
  const eastInvoiceTotal = 11300;
  db.prepare(`
    INSERT INTO invoices (id, invoice_no, type, customer_id, amount, tax, total, due_date, status, paid_amount, notes, created_by, created_at, org_id, currency, exchange_rate, base_total)
    VALUES (?, ?, 'sales', ?, ?, ?, ?, ?, 'unpaid', 0, ?, ?, ?, 'org-east', 'USD', 7.2, ?)
  `).run(
    eastId(7), 'INVSE' + daysAgo(2).replace(/-/g, '') + '01', eastCustIds[0],
    10000, 1300, eastInvoiceTotal, daysAgo(-28), '华东分公司美元销售发票',
    userIds.sales, `${daysAgo(2)} 10:30:00`, Math.round(eastInvoiceTotal * 7.2 * 100) / 100
  );

  // 华东分公司一张美元销售订单（草稿）
  const eastSoId = eastId(8);
  db.prepare(`
    INSERT INTO sales_orders (id, order_no, customer_id, total_amount, status, order_date, expected_date, created_by, notes, created_at, org_id, currency, exchange_rate, base_total)
    VALUES (?, ?, ?, ?, 'draft', ?, ?, ?, ?, ?, 'org-east', 'USD', 7.2, ?)
  `).run(
    eastSoId, 'SOE' + daysAgo(1).replace(/-/g, '') + '01', eastCustIds[1], 5400,
    daysAgo(1), daysAgo(-13), userIds.sales, '华东分公司美元销售订单', `${daysAgo(1)} 09:20:00`,
    Math.round(5400 * 7.2 * 100) / 100
  );
  db.prepare(`
    INSERT INTO sales_order_items (id, order_id, product_id, quantity, unit_price, amount)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(eastId(9), eastSoId, eastProdIds[1], 50, 108, 5400);

  // 财务云 10 大模块演示数据（总账、固定资产、报表、共享中心、数字员工、存货、费用、应付、应收、出纳）
  require('./seed-finance-suite').seedFinanceSuite(db);
  // 组织发展云：集团组织、岗位职位、编制、矩阵任职与样板间演示数据
  require('./seed-org-dev').seedOrgDev(db);
  require('./seed-core-hr').seedCoreHr(db);

  console.log('种子数据插入完成！');
  console.log('管理员账号: admin / Admin@123');
}

module.exports = { seedDatabase };
