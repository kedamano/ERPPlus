const express = require('express');
const { authenticate } = require('../../middleware/auth');
const { getDb } = require('../../database/db');
const { scopeFilter } = require('../../utils/scope');
const { orgContext } = require('../../middleware/org');
const { currentOrgId } = require('../../utils/org');

const MAX_LIMIT = 10;

/** 转义 LIKE 通配符，避免用户输入 % / _ 变成全表匹配 */
function likeParam(q) {
  return `%${String(q).replace(/[\\%_]/g, ch => `\\${ch}`)}%`;
}

function canAccess(authz, perm) {
  if (!authz) return false;
  if (authz.isSuperAdmin) return true;
  return (authz.permissions || []).some(p => p === '*' || p === perm || p === `${perm}.*`);
}

function createSearchRouter() {
  const router = express.Router();
  router.use(authenticate, orgContext);

  /**
   * GET /api/search?q=关键词&limit=5
   * 跨模块全局搜索：按模块权限与数据范围过滤，只返回调用者可见的记录。
   */
  router.get('/', (req, res) => {
    try {
      const q = String(req.query.q || '').trim().slice(0, 100);
      const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 5, 1), MAX_LIMIT);
      if (!q) return res.json({ query: '', total: 0, groups: [] });

      const db = getDb();
      const authz = req.authz;
      const orgId = currentOrgId(req);
      const like = likeParam(q);
      const groups = [];
      const addGroup = (type, label, icon, items) => {
        if (items.length > 0) groups.push({ type, label, icon, items });
      };

      // ===== CRM =====
      if (canAccess(authz, 'crm')) {
        const s = scopeFilter(req, { ownerColumns: 'c.owner_id', orgColumn: 'c.org_id' });
        const customers = db.prepare(
          `SELECT c.id, c.name, c.contact_person, c.credit_level, c.city
           FROM customers c
           WHERE (c.name LIKE ? ESCAPE '\\' OR c.contact_person LIKE ? ESCAPE '\\' OR c.contact_phone LIKE ? ESCAPE '\\' OR c.contact_email LIKE ? ESCAPE '\\')${s.sql}
           ORDER BY c.annual_value DESC LIMIT ?`
        ).all(like, like, like, like, ...s.params, limit);
        addGroup('customers', '客户', 'fa-solid fa-handshake', customers.map(c => ({
          id: c.id,
          title: c.name,
          subtitle: [c.contact_person, c.city].filter(Boolean).join(' · ') || '客户档案',
          meta: `信用 ${c.credit_level || '-'}`,
          path: `/crm?tab=customers&q=${encodeURIComponent(c.name)}`,
        })));

        const leadScope = scopeFilter(req, { ownerColumns: 'l.owner_id', orgColumn: 'l.org_id' });
        const leads = db.prepare(
          `SELECT l.id, l.title, l.customer_name, l.stage, l.amount
           FROM sales_leads l
           WHERE (l.title LIKE ? ESCAPE '\\' OR l.customer_name LIKE ? ESCAPE '\\')${leadScope.sql}
           ORDER BY l.amount DESC LIMIT ?`
        ).all(like, like, ...leadScope.params, limit);
        addGroup('leads', '销售线索', 'fa-solid fa-bullseye', leads.map(l => ({
          id: l.id,
          title: l.title,
          subtitle: l.customer_name || '未关联客户',
          meta: `¥${Number(l.amount || 0).toLocaleString()}`,
          path: `/crm?tab=leads&q=${encodeURIComponent(l.title)}`,
        })));

        const orderScope = scopeFilter(req, { ownerColumns: 'so.created_by', orgColumn: 'so.org_id' });
        const orders = db.prepare(
          `SELECT so.id, so.order_no, so.status, so.total_amount, so.base_total, so.currency, c.name AS customer_name
           FROM sales_orders so LEFT JOIN customers c ON c.id = so.customer_id
           WHERE (so.order_no LIKE ? ESCAPE '\\' OR c.name LIKE ? ESCAPE '\\')${orderScope.sql}
           ORDER BY so.created_at DESC LIMIT ?`
        ).all(like, like, ...orderScope.params, limit);
        addGroup('sales_orders', '销售订单', 'fa-solid fa-file-invoice-dollar', orders.map(o => ({
          id: o.id,
          title: o.order_no,
          subtitle: o.customer_name || '未关联客户',
          meta: `¥${Number(o.base_total || o.total_amount || 0).toLocaleString()}`,
          path: `/sales?q=${encodeURIComponent(o.order_no)}`,
        })));
      }

      // ===== 供应链 =====
      if (canAccess(authz, 'inventory')) {
        const products = db.prepare(
          `SELECT p.id, p.code, p.name, p.category, p.stock_qty, p.unit
           FROM products p
           WHERE (p.code LIKE ? ESCAPE '\\' OR p.name LIKE ? ESCAPE '\\' OR p.category LIKE ? ESCAPE '\\')
             AND p.org_id = ?
           ORDER BY p.code LIMIT ?`
        ).all(like, like, like, orgId, limit);
        addGroup('products', '产品', 'fa-solid fa-box', products.map(p => ({
          id: p.id,
          title: p.name,
          subtitle: `${p.code} · ${p.category || '未分类'}`,
          meta: `库存 ${p.stock_qty} ${p.unit || ''}`.trim(),
          path: `/inventory?tab=products&q=${encodeURIComponent(p.code)}`,
        })));

        const suppliers = db.prepare(
          `SELECT s.id, s.name, s.contact_person, s.category
           FROM suppliers s
           WHERE (s.name LIKE ? ESCAPE '\\' OR s.contact_person LIKE ? ESCAPE '\\' OR s.category LIKE ? ESCAPE '\\')
             AND s.org_id = ?
           ORDER BY s.name LIMIT ?`
        ).all(like, like, like, orgId, limit);
        addGroup('suppliers', '供应商', 'fa-solid fa-truck-field', suppliers.map(s => ({
          id: s.id,
          title: s.name,
          subtitle: [s.contact_person, s.category].filter(Boolean).join(' · ') || '供应商档案',
          meta: '供应商',
          path: `/inventory?tab=suppliers&q=${encodeURIComponent(s.name)}`,
        })));

        const poScope = scopeFilter(req, { ownerColumns: 'po.created_by', orgColumn: 'po.org_id' });
        const purchaseOrders = db.prepare(
          `SELECT po.id, po.order_no, po.status, po.total_amount, po.base_total, po.currency, s.name AS supplier_name
           FROM purchase_orders po LEFT JOIN suppliers s ON s.id = po.supplier_id
           WHERE (po.order_no LIKE ? ESCAPE '\\' OR s.name LIKE ? ESCAPE '\\')${poScope.sql}
           ORDER BY po.created_at DESC LIMIT ?`
        ).all(like, like, ...poScope.params, limit);
        addGroup('purchase_orders', '采购订单', 'fa-solid fa-cart-flatbed', purchaseOrders.map(o => ({
          id: o.id,
          title: o.order_no,
          subtitle: o.supplier_name || '未关联供应商',
          meta: `¥${Number(o.base_total || o.total_amount || 0).toLocaleString()}`,
          path: `/inventory?tab=orders&q=${encodeURIComponent(o.order_no)}`,
        })));
      }

      // ===== 财务 =====
      if (canAccess(authz, 'finance')) {
        const invScope = scopeFilter(req, { ownerColumns: 'i.created_by', orgColumn: 'i.org_id' });
        const invoices = db.prepare(
          `SELECT i.id, i.invoice_no, i.type, i.total, i.base_total, i.currency, i.status,
                  c.name AS customer_name, s.name AS supplier_name
           FROM invoices i
           LEFT JOIN customers c ON c.id = i.customer_id
           LEFT JOIN suppliers s ON s.id = i.supplier_id
           WHERE (i.invoice_no LIKE ? ESCAPE '\\' OR c.name LIKE ? ESCAPE '\\' OR s.name LIKE ? ESCAPE '\\')${invScope.sql}
           ORDER BY i.created_at DESC LIMIT ?`
        ).all(like, like, like, ...invScope.params, limit);
        addGroup('invoices', '发票', 'fa-solid fa-receipt', invoices.map(i => ({
          id: i.id,
          title: i.invoice_no,
          subtitle: i.type === 'sales' ? (i.customer_name || '应收发票') : (i.supplier_name || '应付发票'),
          meta: `¥${Number(i.base_total || i.total || 0).toLocaleString()}`,
          path: i.type === 'sales' ? '/finance?tab=sales' : '/finance?tab=purchase',
        })));
      }

      // ===== 项目 =====
      if (canAccess(authz, 'projects')) {
        const pScope = scopeFilter(req, { ownerColumns: 'p.manager_id', orgColumn: 'p.org_id' });
        const projects = db.prepare(
          `SELECT p.id, p.name, p.code, p.status, p.progress
           FROM projects p
           WHERE (p.name LIKE ? ESCAPE '\\' OR p.code LIKE ? ESCAPE '\\')${pScope.sql}
           ORDER BY p.created_at DESC LIMIT ?`
        ).all(like, like, ...pScope.params, limit);
        addGroup('projects', '项目', 'fa-solid fa-diagram-project', projects.map(p => ({
          id: p.id,
          title: p.name,
          subtitle: `${p.code || '项目'} · 进度 ${p.progress || 0}%`,
          meta: p.status === 'in_progress' ? '进行中' : p.status === 'planning' ? '规划中' : p.status,
          path: '/projects',
        })));

        const tScope = scopeFilter(req, { ownerColumns: 't.assignee_id' });
        const tasks = db.prepare(
          `SELECT t.id, t.title, t.status, t.due_date, p.name AS project_name
           FROM tasks t LEFT JOIN projects p ON p.id = t.project_id
           WHERE t.title LIKE ? ESCAPE '\\' AND p.org_id = ?${tScope.sql}
           ORDER BY t.due_date ASC LIMIT ?`
        ).all(like, orgId, ...tScope.params, limit);
        addGroup('tasks', '任务', 'fa-solid fa-list-check', tasks.map(t => ({
          id: t.id,
          title: t.title,
          subtitle: t.project_name || '未关联项目',
          meta: t.due_date ? `截止 ${t.due_date}` : '任务',
          path: '/projects',
        })));
      }

      // ===== 人力资源 =====
      if (canAccess(authz, 'hr')) {
        const eScope = scopeFilter(req, { deptColumn: 'e.department_id' });
        const employees = db.prepare(
          `SELECT e.id, e.full_name, e.employee_no, e.position, d.name AS department_name
           FROM employees e LEFT JOIN departments d ON d.id = e.department_id
           WHERE (e.full_name LIKE ? ESCAPE '\\' OR e.employee_no LIKE ? ESCAPE '\\' OR e.position LIKE ? ESCAPE '\\')${eScope.sql}
           ORDER BY e.employee_no LIMIT ?`
        ).all(like, like, like, ...eScope.params, limit);
        addGroup('employees', '员工', 'fa-solid fa-user', employees.map(e => ({
          id: e.id,
          title: e.full_name,
          subtitle: [e.employee_no, e.position, e.department_name].filter(Boolean).join(' · '),
          meta: '员工档案',
          path: '/hr?tab=employees',
        })));
      }

      const total = groups.reduce((a, g) => a + g.items.length, 0);
      res.json({ query: q, total, groups });
    } catch (e) {
      res.status(500).json({ error: '全局搜索失败: ' + e.message });
    }
  });

  return router;
}

module.exports = { createSearchRouter };
