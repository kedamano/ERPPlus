/**
 * 安全加固回归测试：权限隔离、数据范围、自审批、库存闭环
 */
const request = require('supertest');
const { v4: uuidv4 } = require('uuid');

process.env.JWT_SECRET = 'test-jwt-secret-key-at-least-32-characters-long';

const app = require('../app');
const { getDb } = require('../database/db');

async function login(username, password = 'Admin@123') {
  const res = await request(app).post('/api/auth/login').send({ username, password });
  return res.body.token;
}

const auth = (token) => ({ Authorization: `Bearer ${token}` });

describe('安全加固', () => {
  let adminToken;
  let adminId;
  let superRoleId;
  const ts = Date.now();
  const tempRoleName = `安全测试角色_${ts}`;
  const tempUsername = `security_test_${ts}`;
  const tempPassword = 'Test@12345';
  let tempRoleId;
  let tempUserId;
  let tempToken;
  let workflowDefId;
  let workflowInstId;
  let selfServiceId;
  let notificationId;
  let productId;
  let workOrderId;
  let shipmentId;
  let salesOrderId;
  let logisticsProductId;

  beforeAll(async () => {
    adminToken = await login('admin');
    const db = getDb();
    adminId = db.prepare("SELECT id FROM users WHERE username = 'admin'").get().id;
    superRoleId = db.prepare("SELECT id FROM roles WHERE permissions = ?").get(JSON.stringify(['*'])).id;
  });

  afterAll(async () => {
    const db = getDb();
    if (workflowInstId) {
      db.prepare('DELETE FROM workflow_actions WHERE instance_id = ?').run(workflowInstId);
      db.prepare('DELETE FROM workflow_instances WHERE id = ?').run(workflowInstId);
    }
    if (workflowDefId) db.prepare('DELETE FROM workflow_definitions WHERE id = ?').run(workflowDefId);
    if (selfServiceId) db.prepare('DELETE FROM hr_self_service_requests WHERE id = ?').run(selfServiceId);
    if (notificationId) db.prepare('DELETE FROM notifications WHERE id = ?').run(notificationId);
    if (workOrderId) {
      db.prepare('DELETE FROM inventory_transactions WHERE reference_id = ?').run(workOrderId);
      db.prepare('DELETE FROM work_orders WHERE id = ?').run(workOrderId);
    }
    if (productId) {
      db.prepare('DELETE FROM inventory_transactions WHERE product_id = ?').run(productId);
      db.prepare('DELETE FROM products WHERE id = ?').run(productId);
    }
    if (shipmentId) {
      db.prepare('DELETE FROM logistics_tracking_events WHERE shipment_id = ?').run(shipmentId);
      db.prepare('DELETE FROM logistics_shipment_items WHERE shipment_id = ?').run(shipmentId);
      db.prepare('DELETE FROM logistics_shipments WHERE id = ?').run(shipmentId);
    }
    if (salesOrderId) {
      db.prepare('DELETE FROM inventory_transactions WHERE reference_id = ?').run(salesOrderId);
      db.prepare('DELETE FROM sales_order_items WHERE order_id = ?').run(salesOrderId);
      db.prepare('DELETE FROM sales_orders WHERE id = ?').run(salesOrderId);
    }
    if (logisticsProductId) {
      db.prepare('DELETE FROM inventory_transactions WHERE product_id = ?').run(logisticsProductId);
      db.prepare('DELETE FROM products WHERE id = ?').run(logisticsProductId);
    }
    if (tempUserId) {
      db.prepare('DELETE FROM audit_logs WHERE user_id = ?').run(tempUserId);
      db.prepare('DELETE FROM api_logs WHERE user_id = ?').run(tempUserId);
      db.prepare('DELETE FROM login_logs WHERE user_id = ?').run(tempUserId);
      db.prepare('DELETE FROM user_organizations WHERE user_id = ?').run(tempUserId);
      db.prepare('DELETE FROM user_roles WHERE user_id = ?').run(tempUserId);
      db.prepare('DELETE FROM users WHERE id = ?').run(tempUserId);
    }
    if (tempRoleId) db.prepare('DELETE FROM roles WHERE id = ?').run(tempRoleId);
  });

  describe('AI 模块权限隔离', () => {
    it('普通员工不能通过 AI 查询财务数据', async () => {
      const token = await login('zhaoming');
      const res = await request(app).post('/api/ai/data-query').set(auth(token)).send({ module: 'finance', query_type: 'overview' });
      expect(res.status).toBe(403);
    });

    it('普通员工不能通过 AI 生成财务报表', async () => {
      const token = await login('zhaoming');
      const res = await request(app).post('/api/ai/finance-report').set(auth(token)).send({ report_type: 'summary' });
      expect(res.status).toBe(403);
    });
  });

  describe('Dashboard 与 BI 数据范围', () => {
    it('普通员工看板只返回本人通知，业务 KPI 为空', async () => {
      const token = await login('zhaoming');
      const res = await request(app).get('/api/dashboard').set(auth(token));
      expect(res.status).toBe(200);
      expect(res.body.kpis.totalRevenue).toBeNull();
      expect(res.body.kpis.totalEmployees).toBeNull();
      expect(res.body.kpis.totalCustomers).toBeNull();
      expect(res.body.kpis.activeProjects).toBeNull();
      expect(res.body.kpis.totalOrders).toBeNull();
      expect(res.body.kpis.lowStockItems).toBeNull();
      expect(res.body.kpis.bankBalance).toBeNull();
      expect(res.body.kpis.receivables).toBeNull();
      expect(res.body.revenueTrend).toEqual([]);
      expect(res.body.salesFunnel).toEqual([]);
      expect(res.body.deptDistribution).toEqual([]);
      expect(res.body.projectProgress).toEqual([]);
      expect(res.body.stockAlerts).toEqual([]);
      expect(res.body.recentTasks).toEqual([]);
      expect(res.body.customerByProvince).toEqual([]);
    });

    it('普通员工不能读取 BI 财务/HR/库存报表', async () => {
      const token = await login('zhaoming');
      for (const type of ['finance', 'hr', 'inventory', 'projects']) {
        const res = await request(app).get(`/api/bi/report/${type}`).set(auth(token));
        expect(res.status).toBe(403);
      }
      const exp = await request(app).get('/api/bi/export/finance').set(auth(token));
      expect(exp.status).toBe(403);
    });

    it('普通员工 BI 概览不返回任何业务模块数据', async () => {
      const token = await login('zhaoming');
      const res = await request(app).get('/api/bi/overview').set(auth(token));
      expect(res.status).toBe(200);
      expect(res.body.hr).toBeNull();
      expect(res.body.crm).toBeNull();
      expect(res.body.inventory).toBeNull();
      expect(res.body.finance).toBeNull();
      expect(res.body.projects).toBeNull();
    });

    it('不能标记他人的通知为已读', async () => {
      const db = getDb();
      notificationId = uuidv4();
      db.prepare('INSERT INTO notifications (id, user_id, title, content, is_read) VALUES (?, ?, ?, ?, 0)')
        .run(notificationId, adminId, '安全测试通知', '仅管理员可见');
      const token = await login('zhaoming');
      const res = await request(app).put(`/api/dashboard/notifications/${notificationId}/read`).set(auth(token));
      expect(res.status).toBe(200);
      const row = db.prepare('SELECT is_read FROM notifications WHERE id = ?').get(notificationId);
      expect(row.is_read).toBe(0);
    });
  });

  describe('组织与自审批', () => {
    it('非授权用户不能查看未授权组织详情', async () => {
      const token = await login('zhaoming');
      const res = await request(app).get('/api/organizations/org-east').set(auth(token));
      expect(res.status).toBe(403);
    });

    it('HR 不能审批本人提交的自助申请', async () => {
      const token = await login('lihua');
      const created = await request(app).post('/api/core-hr/self-service/requests').set(auth(token))
        .send({ request_type: 'info_change', payload: { phone: '13900000000' } });
      expect(created.status).toBe(200);
      selfServiceId = created.body.id;
      const res = await request(app).post(`/api/core-hr/self-service/requests/${selfServiceId}/approve`).set(auth(token)).send({});
      expect(res.status).toBe(403);
    });
  });

  describe('用户与角色提权防护', () => {
    beforeAll(async () => {
      const roleRes = await request(app).post('/api/users/roles').set(auth(adminToken))
        .send({ name: tempRoleName, permissions: ['users', 'collaboration', 'dashboard'], menus: ['*'], data_scope: 'all', fields: {} });
      expect(roleRes.status).toBe(200);
      tempRoleId = roleRes.body.id;
      const userRes = await request(app).post('/api/users').set(auth(adminToken))
        .send({ username: tempUsername, full_name: '安全测试用户', email: `${tempUsername}@example.com`, password: tempPassword, role_ids: [tempRoleId] });
      expect(userRes.status).toBe(200);
      tempUserId = userRes.body.id;
      tempToken = await login(tempUsername, tempPassword);
    });

    it('非超管不能创建超级管理员角色', async () => {
      const res = await request(app).post('/api/users/roles').set(auth(tempToken))
        .send({ name: `越权角色_${ts}`, permissions: ['*'], menus: ['*'], data_scope: 'all', fields: {} });
      expect(res.status).toBe(403);
    });

    it('非超管不能给用户分配超级管理员角色', async () => {
      const res = await request(app).put(`/api/users/${tempUserId}/roles`).set(auth(tempToken))
        .send({ role_ids: [superRoleId] });
      expect(res.status).toBe(403);
    });

    it('非超管不能修改超级管理员用户', async () => {
      const res = await request(app).put(`/api/users/${adminId}`).set(auth(tempToken))
        .send({ full_name: '被篡改' });
      expect(res.status).toBe(403);
    });

    it('非超管不能审批本人提交的协同审批', async () => {
      const def = await request(app).post('/api/operations/collaboration/workflows').set(auth(tempToken))
        .send({ name: `安全测试审批_${ts}`, steps: [{ name: '审批' }] });
      expect(def.status).toBe(200);
      workflowDefId = def.body.id;
      const inst = await request(app).post('/api/operations/collaboration/workflow-instances').set(auth(tempToken))
        .send({ definition_id: workflowDefId, title: '本人审批测试' });
      expect(inst.status).toBe(200);
      workflowInstId = inst.body.id;
      const action = await request(app).post(`/api/operations/collaboration/workflow-instances/${workflowInstId}/action`).set(auth(tempToken))
        .send({ action: 'approve' });
      expect(action.status).toBe(403);
    });
  });

  describe('生产与物流库存闭环', () => {
    it('生产工单完工入库，删除已完工工单冲回库存', async () => {
      const db = getDb();
      productId = uuidv4();
      db.prepare(`INSERT INTO products (id, code, name, category, unit, cost_price, sale_price, stock_qty, min_stock, max_stock, status, org_id)
        VALUES (?, ?, '安全测试生产产品', '测试', '件', 10, 20, 0, 0, 100, 'active', 'org-hq')`)
        .run(productId, `SEC-PROD-${ts}`);
      const created = await request(app).post('/api/operations/production/work-orders').set(auth(adminToken))
        .send({ product_id: productId, quantity: 5, status: 'completed' });
      expect(created.status).toBe(200);
      workOrderId = created.body.id;
      let stock = db.prepare('SELECT stock_qty FROM products WHERE id = ?').get(productId).stock_qty;
      expect(stock).toBe(5);
      const tx = db.prepare("SELECT * FROM inventory_transactions WHERE reference_id = ? AND reference_type = 'work_order'").all(workOrderId);
      expect(tx.length).toBe(1);
      expect(tx[0].type).toBe('in');
      const deleted = await request(app).delete(`/api/operations/production/work-orders/${workOrderId}`).set(auth(adminToken));
      expect(deleted.status).toBe(200);
      stock = db.prepare('SELECT stock_qty FROM products WHERE id = ?').get(productId).stock_qty;
      expect(stock).toBe(0);
      workOrderId = null;
    });

    it('物流单发运驱动销售订单出库并扣减库存', async () => {
      const db = getDb();
      const customer = db.prepare("SELECT id FROM customers WHERE status = 'active' LIMIT 1").get();
      expect(customer).toBeTruthy();
      logisticsProductId = uuidv4();
      db.prepare(`INSERT INTO products (id, code, name, category, unit, cost_price, sale_price, stock_qty, min_stock, max_stock, status, org_id)
        VALUES (?, ?, '安全测试物流产品', '测试', '件', 10, 20, 10, 0, 100, 'active', 'org-hq')`)
        .run(logisticsProductId, `SEC-LOG-${ts}`);
      salesOrderId = uuidv4();
      db.prepare(`INSERT INTO sales_orders (id, order_no, customer_id, total_amount, status, order_date, created_by, org_id)
        VALUES (?, ?, ?, 60, 'confirmed', date('now'), ?, 'org-hq')`)
        .run(salesOrderId, `SEC-SO-${ts}`, customer.id, adminId);
      db.prepare('INSERT INTO sales_order_items (id, order_id, product_id, quantity, unit_price, amount) VALUES (?, ?, ?, 3, 20, 60)')
        .run(uuidv4(), salesOrderId, logisticsProductId);
      const created = await request(app).post('/api/operations/logistics/shipments').set(auth(adminToken))
        .send({
          customer_id: customer.id,
          destination: '测试地址',
          sales_order_id: salesOrderId,
          status: 'in_transit',
          items: [{ product_id: logisticsProductId, quantity: 3 }],
        });
      expect(created.status).toBe(200);
      shipmentId = created.body.id;
      const order = db.prepare('SELECT status FROM sales_orders WHERE id = ?').get(salesOrderId);
      expect(order.status).toBe('shipped');
      const stock = db.prepare('SELECT stock_qty FROM products WHERE id = ?').get(logisticsProductId).stock_qty;
      expect(stock).toBe(7);
      const tx = db.prepare("SELECT * FROM inventory_transactions WHERE reference_id = ? AND reference_type = 'sales_order'").all(salesOrderId);
      expect(tx.length).toBe(1);
      expect(tx[0].type).toBe('out');
    });
  });
});
