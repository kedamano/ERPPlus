/**
 * 数据导出模块
 * 提供各业务模块的 CSV 导出功能
 *
 * 安全：所有导出均需登录，且按资源映射到对应模块权限。
 * 导出的是全量业务数据，鉴权缺失会造成匿名越权数据泄露。
 */
const { getDb } = require('../../database/db');
const { authenticate, requirePermission } = require('../../middleware/auth');
const { applyFieldMask } = require('../../../../services/shared/src/middleware/authz');
const { scopeFilter } = require('../../utils/scope');
const { sendCsv } = require('../../utils/csvExport');
const { orgContext } = require('../../middleware/org');
const { currentOrgId } = require('../../utils/org');

function createExportRouter() {
  const express = require('express');
  const router = express.Router();

  // 全部导出接口都要求登录，并按当前组织隔离
  router.use(authenticate, orgContext);

  // 导出资源 -> 模块权限映射（新增导出端点必须在此登记）
  const RESOURCE_PERMISSION = {
    'customers.csv': 'crm',
    'sales_leads.csv': 'crm',
    'products.csv': 'inventory',
    'suppliers.csv': 'inventory',
    'vouchers.csv': 'finance',
    'invoices.csv': 'finance',
    'employees.csv': 'hr',
    'projects.csv': 'projects',
    'tasks.csv': 'projects',
  };

  // 统一按资源做权限校验，避免逐路由漏配
  router.use('/:resource', (req, res, next) => {
    const permission = RESOURCE_PERMISSION[req.params.resource];
    // 未登记的导出资源默认拒绝，防止新增端点忘记配权限
    if (!permission) return res.status(404).json({ error: '接口不存在' });
    return requirePermission(permission)(req, res, next);
  });

  // CRM - 客户导出
  router.get('/customers.csv', (req, res) => {
    try {
      const db = getDb();
      const scope = scopeFilter(req, { ownerColumns: 'owner_id', orgColumn: 'org_id' });
      const list = db.prepare(`SELECT * FROM customers WHERE 1=1${scope.sql} ORDER BY created_at DESC`).all(...scope.params);
      sendCsv(res, '客户列表.csv', list, [
        { key: 'name', label: '客户名称' },
        { key: 'type', label: '类型' },
        { key: 'industry', label: '行业' },
        { key: 'contact_person', label: '联系人' },
        { key: 'contact_phone', label: '联系电话' },
        { key: 'city', label: '城市' },
        { key: 'credit_level', label: '信用等级' },
        { key: 'annual_value', label: '年度价值' },
        { key: 'status', label: '状态' },
        { key: 'created_at', label: '创建时间' },
      ]);
    } catch (e) { res.status(500).json({ error: '导出失败: ' + e.message }); }
  });

  // CRM - 销售线索导出
  router.get('/sales_leads.csv', (req, res) => {
    try {
      const db = getDb();
      const scope = scopeFilter(req, { ownerColumns: 'sl.owner_id', orgColumn: 'sl.org_id' });
      const list = db.prepare(`SELECT sl.*, c.name as customer_name FROM sales_leads sl LEFT JOIN customers c ON sl.customer_id = c.id WHERE 1=1${scope.sql} ORDER BY sl.created_at DESC`).all(...scope.params);
      sendCsv(res, '销售线索列表.csv', list, [
        { key: 'title', label: '线索名称' },
        { key: 'customer_name', label: '关联客户' },
        { key: 'contact', label: '联系人' },
        { key: 'amount', label: '金额' },
        { key: 'stage', label: '阶段' },
        { key: 'probability', label: '成功率%' },
        { key: 'expected_close', label: '预计成交' },
        { key: 'created_at', label: '创建时间' },
      ]);
    } catch (e) { res.status(500).json({ error: '导出失败: ' + e.message }); }
  });

  // Inventory - 产品导出
  router.get('/products.csv', (req, res) => {
    try {
      const db = getDb();
      const list = db.prepare('SELECT p.*, s.name as supplier_name FROM products p LEFT JOIN suppliers s ON p.supplier_id = s.id WHERE p.org_id = ? ORDER BY p.created_at DESC').all(currentOrgId(req));
      sendCsv(res, '产品列表.csv', list, [
        { key: 'code', label: '产品编码' },
        { key: 'name', label: '产品名称' },
        { key: 'category', label: '分类' },
        { key: 'unit', label: '单位' },
        { key: 'cost_price', label: '成本价' },
        { key: 'sale_price', label: '销售价' },
        { key: 'stock_qty', label: '库存量' },
        { key: 'min_stock', label: '最低库存' },
        { key: 'supplier_name', label: '供应商' },
        { key: 'status', label: '状态' },
      ]);
    } catch (e) { res.status(500).json({ error: '导出失败: ' + e.message }); }
  });

  // Inventory - 供应商导出
  router.get('/suppliers.csv', (req, res) => {
    try {
      const db = getDb();
      const list = db.prepare('SELECT * FROM suppliers WHERE org_id = ? ORDER BY created_at DESC').all(currentOrgId(req));
      sendCsv(res, '供应商列表.csv', list, [
        { key: 'name', label: '供应商名称' },
        { key: 'contact_person', label: '联系人' },
        { key: 'contact_phone', label: '电话' },
        { key: 'contact_email', label: '邮箱' },
        { key: 'category', label: '分类' },
        { key: 'credit_rating', label: '信用等级' },
        { key: 'payment_terms', label: '付款条件' },
        { key: 'status', label: '状态' },
      ]);
    } catch (e) { res.status(500).json({ error: '导出失败: ' + e.message }); }
  });

  // Finance - 凭证导出
  router.get('/vouchers.csv', (req, res) => {
    try {
      const db = getDb();
      const scope = scopeFilter(req, { ownerColumns: 'v.created_by', orgColumn: 'v.org_id' });
      const list = db.prepare(`SELECT v.*, u.full_name as creator_name FROM vouchers v LEFT JOIN users u ON v.created_by = u.id WHERE 1=1${scope.sql} ORDER BY v.date DESC`).all(...scope.params);
      sendCsv(res, '凭证列表.csv', list, [
        { key: 'voucher_no', label: '凭证号' },
        { key: 'date', label: '日期' },
        { key: 'type', label: '类型' },
        { key: 'description', label: '摘要' },
        { key: 'total_debit', label: '借方金额' },
        { key: 'total_credit', label: '贷方金额' },
        { key: 'status', label: '状态' },
        { key: 'creator_name', label: '制单人' },
        { key: 'created_at', label: '创建时间' },
      ]);
    } catch (e) { res.status(500).json({ error: '导出失败: ' + e.message }); }
  });

  // Finance - 发票导出
  router.get('/invoices.csv', (req, res) => {
    try {
      const db = getDb();
      const scope = scopeFilter(req, { ownerColumns: 'i.created_by', orgColumn: 'i.org_id' });
      const list = db.prepare(`
        SELECT i.*,
          CASE WHEN i.type = 'sales' THEN c.name ELSE s.name END as counterparty_name
        FROM invoices i
        LEFT JOIN customers c ON i.customer_id = c.id
        LEFT JOIN suppliers s ON i.supplier_id = s.id
        WHERE 1=1${scope.sql}
        ORDER BY i.created_at DESC
      `).all(...scope.params);
      sendCsv(res, '发票列表.csv', list, [
        { key: 'invoice_no', label: '发票号' },
        { key: 'type', label: '类型' },
        { key: 'counterparty_name', label: '客户/供应商' },
        { key: 'amount', label: '金额' },
        { key: 'tax', label: '税额' },
        { key: 'total', label: '合计' },
        { key: 'due_date', label: '到期日' },
        { key: 'status', label: '状态' },
        { key: 'paid_amount', label: '已付金额' },
        { key: 'created_at', label: '创建时间' },
      ]);
    } catch (e) { res.status(500).json({ error: '导出失败: ' + e.message }); }
  });

  // HR - 员工导出
  router.get('/employees.csv', (req, res) => {
    try {
      const db = getDb();
      const scope = scopeFilter(req, { deptColumn: 'e.department_id' });
      const raw = db.prepare(`
        SELECT e.*, d.name as department_name
        FROM employees e LEFT JOIN departments d ON e.department_id = d.id
        WHERE 1=1${scope.sql}
        ORDER BY e.hire_date DESC
      `).all(...scope.params);
      const list = raw.map(row => applyFieldMask(req.authz, 'employees', row));
      sendCsv(res, '员工列表.csv', list, [
        { key: 'employee_no', label: '工号' },
        { key: 'full_name', label: '姓名' },
        { key: 'gender', label: '性别' },
        { key: 'department_name', label: '部门' },
        { key: 'position', label: '职位' },
        { key: 'phone', label: '电话' },
        { key: 'email', label: '邮箱' },
        { key: 'hire_date', label: '入职日期' },
        { key: 'contract_type', label: '合同类型' },
        { key: 'status', label: '状态' },
      ]);
    } catch (e) { res.status(500).json({ error: '导出失败: ' + e.message }); }
  });

  // Projects - 项目导出
  router.get('/projects.csv', (req, res) => {
    try {
      const db = getDb();
      const scope = scopeFilter(req, { ownerColumns: 'p.manager_id', orgColumn: 'p.org_id' });
      const list = db.prepare(`
        SELECT p.*, c.name as customer_name, u.full_name as manager_name
        FROM projects p
        LEFT JOIN customers c ON p.customer_id = c.id
        LEFT JOIN users u ON p.manager_id = u.id
        WHERE 1=1${scope.sql}
        ORDER BY p.created_at DESC
      `).all(...scope.params);
      sendCsv(res, '项目列表.csv', list, [
        { key: 'code', label: '项目编号' },
        { key: 'name', label: '项目名称' },
        { key: 'customer_name', label: '客户' },
        { key: 'manager_name', label: '负责人' },
        { key: 'budget', label: '预算' },
        { key: 'actual_cost', label: '实际成本' },
        { key: 'progress', label: '完成度%' },
        { key: 'status', label: '状态' },
        { key: 'priority', label: '优先级' },
        { key: 'start_date', label: '开始日期' },
        { key: 'end_date', label: '结束日期' },
      ]);
    } catch (e) { res.status(500).json({ error: '导出失败: ' + e.message }); }
  });

  // Tasks - 任务导出
  router.get('/tasks.csv', (req, res) => {
    try {
      const db = getDb();
      const scope = scopeFilter(req, { ownerColumns: 't.assignee_id' });
      const list = db.prepare(`
        SELECT t.*, p.name as project_name, u.full_name as assignee_name
        FROM tasks t
        LEFT JOIN projects p ON t.project_id = p.id
        LEFT JOIN users u ON t.assignee_id = u.id
        WHERE p.org_id = ?${scope.sql}
        ORDER BY t.created_at DESC
      `).all(currentOrgId(req), ...scope.params);
      sendCsv(res, '任务列表.csv', list, [
        { key: 'title', label: '任务名称' },
        { key: 'project_name', label: '所属项目' },
        { key: 'assignee_name', label: '负责人' },
        { key: 'priority', label: '优先级' },
        { key: 'status', label: '状态' },
        { key: 'progress', label: '完成度%' },
        { key: 'start_date', label: '开始日期' },
        { key: 'due_date', label: '截止日期' },
        { key: 'completed_at', label: '完成时间' },
      ]);
    } catch (e) { res.status(500).json({ error: '导出失败: ' + e.message }); }
  });

  return router;
}

module.exports = { createExportRouter };
