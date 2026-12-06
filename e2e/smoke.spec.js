// @ts-check
const { test, expect } = require('@playwright/test');

const API = 'http://localhost:3001';

/** API 登录取 token */
async function apiLogin(request, username = 'admin') {
  const res = await request.post(`${API}/api/auth/login`, {
    data: { username, password: 'Admin@123' },
  });
  expect(res.ok()).toBe(true);
  const body = await res.json();
  return body.token;
}

test.describe('ERPPlus 冒烟流', () => {
  test('1. UI 登录并渲染工作台 KPI', async ({ page }) => {
    await page.goto('/');
    await page.getByPlaceholder('请输入用户名').fill('admin');
    await page.getByPlaceholder('请输入密码').fill('Admin@123');
    await page.getByRole('button', { name: '登录系统' }).click();

    // 工作台 KPI 卡片出现
    await expect(page.getByText('银行余额').first()).toBeVisible({ timeout: 15000 });
    await expect(page.getByText('在职员工').first()).toBeVisible();
    // 侧边栏导航可见
    await expect(page.getByRole('link', { name: '财务管理' })).toBeVisible();
  });

  test('2. 菜单按角色权限过滤（HR 经理看不到财务）', async ({ page }) => {
    await page.goto('/');
    await page.getByPlaceholder('请输入用户名').fill('lihua');
    await page.getByPlaceholder('请输入密码').fill('Admin@123');
    await page.getByRole('button', { name: '登录系统' }).click();

    await expect(page.getByText('在职员工').first()).toBeVisible({ timeout: 15000 });
    await expect(page.getByRole('link', { name: '人力资源' })).toBeVisible();
    await expect(page.getByRole('link', { name: '财务管理' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: '客户关系' })).toHaveCount(0);
  });

  test('3. 采购下单→审批→收货：库存增加且幂等重放不翻倍', async ({ request }) => {
    const token = await apiLogin(request);
    const auth = { Authorization: `Bearer ${token}` };

    // 取一个产品与供应商
    const products = await (await request.get(`${API}/api/inventory/products?limit=1`, { headers: auth })).json();
    const suppliers = await (await request.get(`${API}/api/inventory/suppliers?limit=1`, { headers: auth })).json();
    const product = products.data[0];
    const supplier = suppliers.data[0];
    const before = product.stock_qty;

    // 下单
    const order = await request.post(`${API}/api/inventory/purchase-orders`, {
      headers: { ...auth, 'Idempotency-Key': 'e2e-po-' + Date.now() },
      data: { supplier_id: supplier.id, items: [{ product_id: product.id, quantity: 7, unit_price: product.cost_price }] },
    });
    expect(order.ok()).toBe(true);
    const orderId = (await order.json()).id;

    // 审批
    const approve = await request.put(`${API}/api/inventory/purchase-orders/${orderId}/status`, {
      headers: auth, data: { status: 'approved' },
    });
    expect(approve.ok()).toBe(true);

    // 收货（带幂等键）
    const key = 'e2e-receive-' + orderId;
    const receive = await request.put(`${API}/api/inventory/purchase-orders/${orderId}/status`, {
      headers: { ...auth, 'Idempotency-Key': key }, data: { status: 'received' },
    });
    expect(receive.ok()).toBe(true);

    // 同键重放：返回相同结果
    const replay = await request.put(`${API}/api/inventory/purchase-orders/${orderId}/status`, {
      headers: { ...auth, 'Idempotency-Key': key }, data: { status: 'received' },
    });
    expect(replay.status()).toBe(200);

    // 库存只增加一次
    const after = await (await request.get(`${API}/api/inventory/products?limit=100`, { headers: auth })).json();
    const row = after.data.find(p => p.id === product.id);
    expect(row.stock_qty).toBe(before + 7);
  });

  test('4. 发票部分付款与幂等重放', async ({ request }) => {
    const token = await apiLogin(request);
    const auth = { Authorization: `Bearer ${token}` };
    const customers = await (await request.get(`${API}/api/crm/customers?limit=1`, { headers: auth })).json();

    const created = await request.post(`${API}/api/finance/invoices`, {
      headers: { ...auth, 'Idempotency-Key': 'e2e-inv-' + Date.now() },
      data: { type: 'sales', amount: 300, tax_rate: 0, customer_id: customers.data[0].id },
    });
    expect(created.ok()).toBe(true);
    const invId = (await created.json()).id;

    const key = 'e2e-pay-' + invId;
    const pay = await request.patch(`${API}/api/finance/invoices/${invId}/pay`, {
      headers: { ...auth, 'Idempotency-Key': key }, data: { amount: 100 },
    });
    expect(pay.ok()).toBe(true);
    expect((await pay.json()).paid_amount).toBe(100);

    const replay = await request.patch(`${API}/api/finance/invoices/${invId}/pay`, {
      headers: { ...auth, 'Idempotency-Key': key }, data: { amount: 100 },
    });
    expect(replay.status()).toBe(200);
    expect((await replay.json()).paid_amount).toBe(100); // 未重复扣款

    const list = await (await request.get(`${API}/api/finance/invoices?limit=100`, { headers: auth })).json();
    const row = list.data.find(i => i.id === invId);
    expect(row.paid_amount).toBe(100);
    expect(row.status).toBe('partial');
  });

  test('5. 导出鉴权：匿名 401、越权 403、有权 200 CSV', async ({ request }) => {
    const anon = await request.get(`${API}/api/export/employees.csv`);
    expect(anon.status()).toBe(401);

    const hrToken = await apiLogin(request, 'lihua');
    const forbidden = await request.get(`${API}/api/export/employees.csv`, {
      headers: { Authorization: `Bearer ${hrToken}` },
    });
    // lihua 有人事权限，员工导出应成功；改用财务凭证验证越权
    expect(forbidden.status()).toBe(200);
    const denied = await request.get(`${API}/api/export/vouchers.csv`, {
      headers: { Authorization: `Bearer ${hrToken}` },
    });
    expect(denied.status()).toBe(403);

    const adminToken = await apiLogin(request);
    const ok = await request.get(`${API}/api/export/employees.csv`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(ok.status()).toBe(200);
    expect(ok.headers()['content-type']).toContain('text/csv');
  });

  test('6. 版本化路径 /api/v1 与别名 /api 行为一致', async ({ request }) => {
    const token = await apiLogin(request);
    const auth = { Authorization: `Bearer ${token}` };
    const v1 = await request.get(`${API}/api/v1/finance/stats`, { headers: auth });
    const alias = await request.get(`${API}/api/finance/stats`, { headers: auth });
    expect(v1.status()).toBe(200);
    expect(alias.status()).toBe(200);
    const a = await v1.json();
    const b = await alias.json();
    expect(Object.keys(a).sort()).toEqual(Object.keys(b).sort());
  });
});
