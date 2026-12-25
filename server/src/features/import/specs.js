/**
 * 批量导入 —— 实体规格表
 *
 * 每个实体声明：权限、业务唯一键、列定义、逐行校验、写入/更新语句。
 * 新增可导入实体只需在这里加一项，路由与前端自动获得模板、预览、导入能力。
 *
 * 约定：
 *  - key 是模板/接口里稳定的列标识，label 是表头中文与界面显示
 *  - 校验函数返回错误文案数组，空数组表示通过
 *  - 业务唯一键（dedupeKey）决定"是否已存在"，也是覆盖更新的定位依据
 */

/** 手机号：允许国内 11 位手机或带区号的座机 */
const PHONE_RE = /^(1[3-9]\d{9}|0\d{2,3}-?\d{7,8})$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const str = (v) => (v === undefined || v === null ? '' : String(v).trim());
const num = (v) => {
  if (v === undefined || v === null || v === '') return null;
  const n = Number(String(v).replace(/[,，\s]/g, ''));
  return Number.isFinite(n) ? n : NaN;
};

/** 通用数值校验：必填/非负/整数 */
function checkNumber(value, label, { required = false, min = 0, integer = false } = {}) {
  if (value === '' || value === null || value === undefined) {
    return required ? [`${label}不能为空`] : [];
  }
  const n = num(value);
  if (Number.isNaN(n)) return [`${label}必须是数字`];
  if (n < min) return [`${label}不能小于 ${min}`];
  if (integer && !Number.isInteger(n)) return [`${label}必须是整数`];
  return [];
}

const PRODUCT = {
  key: 'products',
  label: '产品',
  permission: 'inventory',
  table: 'products',
  dedupeKey: 'code',
  orgScoped: true,
  columns: [
    { key: 'code', label: '产品编码', required: true, width: 18, example: 'P-1001' },
    { key: 'name', label: '产品名称', required: true, width: 24, example: '工业传感器 X1' },
    { key: 'category', label: '分类', width: 14, example: '电子元件' },
    { key: 'unit', label: '单位', width: 10, example: '件' },
    { key: 'cost_price', label: '成本价', width: 12, example: 120 },
    { key: 'sale_price', label: '销售价', width: 12, example: 199 },
    { key: 'stock_qty', label: '初始库存', width: 12, example: 100 },
    { key: 'min_stock', label: '最低库存', width: 12, example: 10 },
    { key: 'max_stock', label: '最高库存', width: 12, example: 1000 },
    { key: 'supplier_name', label: '供应商名称', width: 20, example: '（可留空）' },
    { key: 'description', label: '备注', width: 24, example: '' },
  ],
  validate(db, row, orgId) {
    const errors = [];
    if (!str(row.code)) errors.push('产品编码不能为空');
    else if (str(row.code).length < 2 || str(row.code).length > 50) errors.push('产品编码长度必须在 2-50 字符之间');
    if (!str(row.name)) errors.push('产品名称不能为空');
    else if (str(row.name).length < 2 || str(row.name).length > 100) errors.push('产品名称长度必须在 2-100 字符之间');
    errors.push(...checkNumber(row.cost_price, '成本价'));
    errors.push(...checkNumber(row.sale_price, '销售价'));
    errors.push(...checkNumber(row.stock_qty, '初始库存', { integer: true }));
    errors.push(...checkNumber(row.min_stock, '最低库存', { integer: true }));
    errors.push(...checkNumber(row.max_stock, '最高库存', { integer: true }));
    const minStock = num(row.min_stock);
    const maxStock = num(row.max_stock);
    if (minStock !== null && maxStock !== null && !Number.isNaN(minStock) && !Number.isNaN(maxStock) && minStock > maxStock) {
      errors.push('最低库存不能大于最高库存');
    }
    // 供应商按名称关联：填了就必须能对上，否则该行落库后 supplier_id 为空，容易埋脏数据
    const supplierName = str(row.supplier_name);
    if (supplierName) {
      const supplier = db.prepare('SELECT id FROM suppliers WHERE name = ? AND org_id = ?').get(supplierName, orgId || 'org-hq');
      if (!supplier) errors.push(`供应商「${supplierName}」不存在`);
    }
    return errors;
  },
  normalize(db, row, orgId) {
    const supplierName = str(row.supplier_name);
    const supplier = supplierName ? db.prepare('SELECT id FROM suppliers WHERE name = ? AND org_id = ?').get(supplierName, orgId || 'org-hq') : null;
    return {
      code: str(row.code),
      name: str(row.name),
      category: str(row.category) || null,
      unit: str(row.unit) || '件',
      cost_price: num(row.cost_price) ?? 0,
      sale_price: num(row.sale_price) ?? 0,
      stock_qty: num(row.stock_qty) ?? 0,
      min_stock: num(row.min_stock) ?? 10,
      max_stock: num(row.max_stock) ?? 1000,
      supplier_id: supplier?.id || null,
      description: str(row.description) || null,
    };
  },
  insert(db, id, d, actor, orgId) {
    db.prepare(`INSERT INTO products (id, code, name, category, unit, cost_price, sale_price, stock_qty, min_stock, max_stock, supplier_id, description, org_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      id, d.code, d.name, d.category, d.unit, d.cost_price, d.sale_price,
      d.stock_qty, d.min_stock, d.max_stock, d.supplier_id, d.description, orgId || 'org-hq',
    );
  },
  update(db, id, d, orgId) {
    db.prepare(`UPDATE products SET name=?, category=?, unit=?, cost_price=?, sale_price=?, stock_qty=?, min_stock=?, max_stock=?, supplier_id=?, description=?, updated_at=datetime('now')
      WHERE id=? AND org_id=?`).run(
      d.name, d.category, d.unit, d.cost_price, d.sale_price, d.stock_qty,
      d.min_stock, d.max_stock, d.supplier_id, d.description, id, orgId || 'org-hq',
    );
  },
};

const SUPPLIER = {
  key: 'suppliers',
  label: '供应商',
  permission: 'inventory',
  table: 'suppliers',
  dedupeKey: 'name',
  orgScoped: true,
  columns: [
    { key: 'name', label: '供应商名称', required: true, width: 26, example: '苏州精密制造' },
    { key: 'contact_person', label: '联系人', width: 14, example: '张伟' },
    { key: 'contact_phone', label: '联系电话', width: 16, example: '13800138000' },
    { key: 'contact_email', label: '联系邮箱', width: 22, example: 'zhang@example.com' },
    { key: 'category', label: '供货类别', width: 14, example: '电子元件' },
    { key: 'credit_rating', label: '信用评级', width: 12, example: 'B' },
    { key: 'payment_terms', label: '账期', width: 12, example: 'net30' },
    { key: 'address', label: '地址', width: 28, example: '苏州市工业园区' },
    { key: 'notes', label: '备注', width: 20, example: '' },
  ],
  validate(db, row) {
    const errors = [];
    if (!str(row.name)) errors.push('供应商名称不能为空');
    else if (str(row.name).length < 2 || str(row.name).length > 100) errors.push('供应商名称长度必须在 2-100 字符之间');
    const phone = str(row.contact_phone);
    if (phone && !PHONE_RE.test(phone)) errors.push('联系电话格式不正确');
    const email = str(row.contact_email);
    if (email && !EMAIL_RE.test(email)) errors.push('联系邮箱格式不正确');
    const rating = str(row.credit_rating);
    if (rating && !['A', 'B', 'C', 'D'].includes(rating)) errors.push('信用评级只能是 A / B / C / D');
    return errors;
  },
  normalize(db, row) {
    return {
      name: str(row.name),
      contact_person: str(row.contact_person) || null,
      contact_phone: str(row.contact_phone) || null,
      contact_email: str(row.contact_email) || null,
      category: str(row.category) || null,
      credit_rating: str(row.credit_rating) || 'B',
      payment_terms: str(row.payment_terms) || 'net30',
      address: str(row.address) || null,
      notes: str(row.notes) || null,
    };
  },
  insert(db, id, d, actor, orgId) {
    db.prepare(`INSERT INTO suppliers (id, name, contact_person, contact_phone, contact_email, category, credit_rating, payment_terms, address, notes, org_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      id, d.name, d.contact_person, d.contact_phone, d.contact_email,
      d.category, d.credit_rating, d.payment_terms, d.address, d.notes, orgId || 'org-hq',
    );
  },
  update(db, id, d, orgId) {
    db.prepare(`UPDATE suppliers SET contact_person=?, contact_phone=?, contact_email=?, category=?, credit_rating=?, payment_terms=?, address=?, notes=?, updated_at=datetime('now')
      WHERE id=? AND org_id=?`).run(
      d.contact_person, d.contact_phone, d.contact_email, d.category,
      d.credit_rating, d.payment_terms, d.address, d.notes, id, orgId || 'org-hq',
    );
  },
};

const CUSTOMER = {
  key: 'customers',
  label: '客户',
  permission: 'crm',
  table: 'customers',
  dedupeKey: 'name',
  orgScoped: true,
  columns: [
    { key: 'name', label: '客户名称', required: true, width: 26, example: '杭州云启科技' },
    { key: 'type', label: '客户类型', width: 12, example: 'enterprise' },
    { key: 'industry', label: '所属行业', width: 16, example: '制造业' },
    { key: 'contact_person', label: '联系人', width: 14, example: '李娜' },
    { key: 'contact_phone', label: '联系电话', width: 16, example: '13900139000' },
    { key: 'contact_email', label: '联系邮箱', width: 22, example: 'lina@example.com' },
    { key: 'city', label: '城市', width: 12, example: '杭州' },
    { key: 'province', label: '省份', width: 12, example: '浙江' },
    { key: 'address', label: '地址', width: 28, example: '滨江区江南大道' },
    { key: 'credit_level', label: '信用等级', width: 12, example: 'A' },
    { key: 'annual_value', label: '年度价值', width: 12, example: 500000 },
    { key: 'notes', label: '备注', width: 20, example: '' },
  ],
  validate(db, row) {
    const errors = [];
    if (!str(row.name)) errors.push('客户名称不能为空');
    else if (str(row.name).length < 2 || str(row.name).length > 100) errors.push('客户名称长度必须在 2-100 字符之间');
    const type = str(row.type);
    if (type && !['enterprise', 'individual'].includes(type)) errors.push('客户类型只能是 enterprise / individual');
    const phone = str(row.contact_phone);
    if (phone && !PHONE_RE.test(phone)) errors.push('联系电话格式不正确');
    const email = str(row.contact_email);
    if (email && !EMAIL_RE.test(email)) errors.push('联系邮箱格式不正确');
    const level = str(row.credit_level);
    if (level && !['A', 'B', 'C'].includes(level)) errors.push('信用等级只能是 A / B / C');
    errors.push(...checkNumber(row.annual_value, '年度价值'));
    return errors;
  },
  normalize(db, row) {
    return {
      name: str(row.name),
      type: str(row.type) || 'enterprise',
      industry: str(row.industry) || null,
      contact_person: str(row.contact_person) || null,
      contact_phone: str(row.contact_phone) || null,
      contact_email: str(row.contact_email) || null,
      city: str(row.city) || null,
      province: str(row.province) || null,
      address: str(row.address) || null,
      credit_level: str(row.credit_level) || 'A',
      annual_value: num(row.annual_value) ?? 0,
      notes: str(row.notes) || null,
    };
  },
  insert(db, id, d, actor, orgId) {
    // owner_id 归到操作人名下：客户列表按 owner_id 做数据范围过滤，
    // 归属留空会让"仅本人"角色的用户导入完自己都看不到
    db.prepare(`INSERT INTO customers (id, name, type, industry, contact_person, contact_phone, contact_email, city, province, address, credit_level, annual_value, owner_id, notes, org_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      id, d.name, d.type, d.industry, d.contact_person, d.contact_phone,
      d.contact_email, d.city, d.province, d.address, d.credit_level,
      d.annual_value, actor?.id || null, d.notes, orgId || 'org-hq',
    );
  },
  update(db, id, d, orgId) {
    db.prepare(`UPDATE customers SET type=?, industry=?, contact_person=?, contact_phone=?, contact_email=?, city=?, province=?, address=?, credit_level=?, annual_value=?, notes=?, updated_at=datetime('now')
      WHERE id=? AND org_id=?`).run(
      d.type, d.industry, d.contact_person, d.contact_phone, d.contact_email,
      d.city, d.province, d.address, d.credit_level, d.annual_value, d.notes, id, orgId || 'org-hq',
    );
  },
};

/**
 * 员工导入
 * 工号是必填业务键：自动生成会占用 EMP+时间前缀，批量导入必然撞号，
 * 所以要求文件里给号，并做格式与重复校验。部门按名称关联。
 */
const EMPLOYEE = {
  key: 'employees',
  label: '员工',
  permission: 'hr',
  table: 'employees',
  dedupeKey: 'employee_no',
  columns: [
    { key: 'employee_no', label: '工号', required: true, width: 14, example: 'E1001' },
    { key: 'full_name', label: '姓名', required: true, width: 14, example: '王强' },
    { key: 'gender', label: '性别', width: 8, example: '男' },
    { key: 'phone', label: '手机号', width: 16, example: '13700137000' },
    { key: 'email', label: '邮箱', width: 22, example: 'wang@example.com' },
    { key: 'department_name', label: '部门', width: 16, example: '销售部' },
    { key: 'position', label: '职位', width: 16, example: '销售经理' },
    { key: 'hire_date', label: '入职日期', width: 14, example: '2026-01-05' },
    { key: 'contract_type', label: '合同类型', width: 12, example: 'fulltime' },
    { key: 'contract_end', label: '合同到期', width: 14, example: '2029-01-04' },
    { key: 'salary', label: '薪资', width: 12, example: 15000 },
    { key: 'status', label: '状态', width: 10, example: 'active' },
    { key: 'address', label: '住址', width: 26, example: '' },
    { key: 'notes', label: '备注', width: 18, example: '' },
  ],
  validate(db, row) {
    const errors = [];
    if (!str(row.employee_no)) errors.push('工号不能为空');
    else if (!/^[A-Za-z0-9_-]{2,32}$/.test(str(row.employee_no))) errors.push('工号只能是 2-32 位字母、数字、下划线或短横线');
    if (!str(row.full_name)) errors.push('姓名不能为空');
    const gender = str(row.gender);
    if (gender && !['男', '女', 'male', 'female'].includes(gender)) errors.push('性别只能是 男 / 女');
    const phone = str(row.phone);
    if (phone && !PHONE_RE.test(phone)) errors.push('手机号格式不正确');
    const email = str(row.email);
    if (email && !EMAIL_RE.test(email)) errors.push('邮箱格式不正确');
    errors.push(...checkNumber(row.salary, '薪资'));
    for (const [field, label] of [['hire_date', '入职日期'], ['contract_end', '合同到期']]) {
      const v = str(row[field]);
      if (v && !/^\d{4}-\d{2}-\d{2}$/.test(v)) errors.push(`${label}格式应为 YYYY-MM-DD`);
    }
    const deptName = str(row.department_name);
    if (deptName) {
      const dept = db.prepare('SELECT id FROM departments WHERE name = ?').get(deptName);
      if (!dept) errors.push(`部门「${deptName}」不存在`);
    }
    return errors;
  },
  normalize(db, row) {
    const deptName = str(row.department_name);
    const dept = deptName ? db.prepare('SELECT id FROM departments WHERE name = ?').get(deptName) : null;
    const gender = str(row.gender);
    return {
      employee_no: str(row.employee_no),
      full_name: str(row.full_name),
      gender: gender === 'male' ? '男' : gender === 'female' ? '女' : (gender || null),
      phone: str(row.phone) || null,
      email: str(row.email) || null,
      department_id: dept?.id || null,
      position: str(row.position) || null,
      hire_date: str(row.hire_date) || null,
      contract_type: str(row.contract_type) || 'fulltime',
      contract_end: str(row.contract_end) || null,
      salary: num(row.salary) ?? 0,
      status: str(row.status) || 'active',
      address: str(row.address) || null,
      notes: str(row.notes) || null,
    };
  },
  insert(db, id, d) {
    db.prepare(`INSERT INTO employees (id, employee_no, full_name, gender, phone, email, department_id, position, hire_date, contract_type, contract_end, salary, status, address, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      id, d.employee_no, d.full_name, d.gender, d.phone, d.email,
      d.department_id, d.position, d.hire_date, d.contract_type,
      d.contract_end, d.salary, d.status, d.address, d.notes,
    );
  },
  update(db, id, d) {
    db.prepare(`UPDATE employees SET full_name=?, gender=?, phone=?, email=?, department_id=?, position=?, hire_date=?, contract_type=?, contract_end=?, salary=?, status=?, address=?, notes=?, updated_at=datetime('now')
      WHERE id=?`).run(
      d.full_name, d.gender, d.phone, d.email, d.department_id, d.position,
      d.hire_date, d.contract_type, d.contract_end, d.salary, d.status,
      d.address, d.notes, id,
    );
  },
};

const ENTITIES = { products: PRODUCT, suppliers: SUPPLIER, customers: CUSTOMER, employees: EMPLOYEE };

/** 单次导入行数上限：防止一次请求把 Node 堆内存打满，超出请拆分文件 */
const MAX_ROWS = 5000;

module.exports = { ENTITIES, MAX_ROWS, PHONE_RE, EMAIL_RE };
