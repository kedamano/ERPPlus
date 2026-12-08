/**
 * 核心列表接口性能压测
 *
 * 用途：造十万级数据，对核心列表接口做多轮请求，统计 P50/P95，验证是否达标。
 * 对应 docs/roadmap.md 的 P2 数据层性能核验与验收标准（十万级数据下 P95 < 200ms）。
 *
 * 用法：
 *   node scripts/perf-test.js                 # 默认每表 10 万行
 *   PERF_ROWS=200000 node scripts/perf-test.js # 自定义行数
 *   PERF_ITER=100 node scripts/perf-test.js    # 每接口请求轮数
 *
 * 说明：
 * - 在独立的临时库上运行（默认 /tmp/erp-perf.db），不会污染开发库。
 * - 测试环境默认放开限流（app.js 中 NODE_ENV=test 时不再挂 120 次/分钟的全局限流）。
 * - 退出码：全部接口 P95 < 200ms 且均返回 200 时为 0，否则为 1，可用于 CI 门禁。
 */
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'perf-test-secret-key-at-least-32-characters-long';
process.env.DB_PATH = process.env.PERF_DB_PATH || '/tmp/erp-perf.db';
process.env.LOG_LEVEL = 'error';

const path = require('path');
const fs = require('fs');

const ROWS = Number(process.env.PERF_ROWS) || 100000;
const ITER = Number(process.env.PERF_ITER) || 50;
const P95_BUDGET_MS = Number(process.env.PERF_P95_BUDGET) || 200;

// 每次从干净的库开始，避免历史数据干扰
for (const suffix of ['', '-wal', '-shm']) {
  const f = process.env.DB_PATH + suffix;
  if (fs.existsSync(f)) fs.unlinkSync(f);
}

const { bootstrapDatabase } = require('../src/bootstrap');
const { getDb } = require('../src/database/db');
const request = require('supertest');

function pad(s, n) { return String(s).padStart(n); }

function seed(db) {
  const N = ROWS;
  const t0 = Date.now();

  db.exec('PRAGMA foreign_keys = OFF; PRAGMA journal_mode = WAL; PRAGMA synchronous = OFF;');
  db.exec(`DELETE FROM sales_order_items; DELETE FROM invoices; DELETE FROM sales_orders;
           DELETE FROM purchase_order_items; DELETE FROM purchase_orders;
           DELETE FROM inventory_transactions; DELETE FROM sales_leads;
           DELETE FROM service_requests; DELETE FROM projects; DELETE FROM tasks;
           DELETE FROM job_postings; DELETE FROM candidates;
           DELETE FROM products; DELETE FROM customers; DELETE FROM employees;`);

  // 时间分散到过去三年，让 created_at 排序/筛选更接近真实分布
  const tsOf = (i, y, h) => {
    const year = 2023 + (i % 3);
    return `${year}-${pad((i % 12) + 1, 2)}-${pad((i % 27) + 1, 2)} ${pad(i % 24, 2)}:${pad(h, 2)}:00`;
  };

  const insCustomer = db.prepare('INSERT INTO customers (id,name,type,industry,status,annual_value,city,province,created_at) VALUES (?,?,?,?,?,?,?,?,?)');
  db.exec('BEGIN');
  for (let i = 0; i < N; i++) {
    insCustomer.run('C' + i, '客户' + i, i % 2 ? 'enterprise' : 'personal', '行业' + (i % 8), 'active', Math.round(Math.random() * 100000), '城市' + (i % 10), '省份' + (i % 5), tsOf(i, 0));
  }
  db.exec('COMMIT');

  const insProduct = db.prepare('INSERT INTO products (id,code,name,category,stock_qty,min_stock,cost_price,sale_price,status,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)');
  db.exec('BEGIN');
  for (let i = 0; i < N; i++) {
    insProduct.run('P' + i, 'SKU' + i, '产品' + i, '品类' + (i % 12), Math.round(Math.random() * 500), 10, Math.round(Math.random() * 1000), Math.round(Math.random() * 1500), 'active', tsOf(i, 0));
  }
  db.exec('COMMIT');

  const insSO = db.prepare('INSERT INTO sales_orders (id,order_no,customer_id,total_amount,status,order_date,created_by,created_at) VALUES (?,?,?,?,?,?,?,?)');
  const insSOI = db.prepare('INSERT INTO sales_order_items (id,order_id,product_id,quantity,unit_price,amount) VALUES (?,?,?,?,?,?)');
  db.exec('BEGIN');
  for (let i = 0; i < N; i++) {
    const ts = tsOf(i, 30);
    insSO.run('SO' + i, 'SO' + i, 'C' + (i % N), Math.round(Math.random() * 5000), ['draft', 'pending', 'confirmed', 'shipped', 'completed'][i % 5], ts.slice(0, 10), 'admin', ts);
    insSOI.run('SOI' + i + 'a', 'SO' + i, 'P' + (i % N), Math.round(Math.random() * 10), Math.round(Math.random() * 500), 0);
    insSOI.run('SOI' + i + 'b', 'SO' + i, 'P' + ((i + 1) % N), Math.round(Math.random() * 10), Math.round(Math.random() * 500), 0);
  }
  db.exec('COMMIT');

  const insInv = db.prepare('INSERT INTO invoices (id,invoice_no,type,customer_id,amount,total,status,created_by,created_at) VALUES (?,?,?,?,?,?,?,?,?)');
  db.exec('BEGIN');
  for (let i = 0; i < N; i++) {
    insInv.run('INV' + i, 'INV' + i, i % 2 ? 'sales' : 'purchase', 'C' + (i % N), Math.round(Math.random() * 5000), Math.round(Math.random() * 5000), ['unpaid', 'paid', 'overdue', 'partial'][i % 4], 'admin', tsOf(i, 45));
  }
  db.exec('COMMIT');

  const insEmp = db.prepare('INSERT INTO employees (id,employee_no,full_name,department_id,status,hire_date,salary,created_at) VALUES (?,?,?,?,?,?,?,?)');
  db.exec('BEGIN');
  for (let i = 0; i < N; i++) {
    insEmp.run('E' + i, 'EMP' + i, '员工' + i, 'D' + (i % 20), 'active', tsOf(i, 0).slice(0, 10), Math.round(Math.random() * 15000), tsOf(i, 0));
  }
  db.exec('COMMIT');

  return Date.now() - t0;
}

(async () => {
  const app = require('../src/app');
  bootstrapDatabase();
  const db = getDb();

  console.log(`=== 造数据（每表 ${ROWS.toLocaleString()} 行）===`);
  const seedMs = seed(db);
  console.log(`造数耗时: ${seedMs}ms`);
  console.log('行数:', JSON.stringify({
    customers: db.prepare('SELECT COUNT(*) c FROM customers').get().c,
    products: db.prepare('SELECT COUNT(*) c FROM products').get().c,
    sales_orders: db.prepare('SELECT COUNT(*) c FROM sales_orders').get().c,
    sales_order_items: db.prepare('SELECT COUNT(*) c FROM sales_order_items').get().c,
    invoices: db.prepare('SELECT COUNT(*) c FROM invoices').get().c,
    employees: db.prepare('SELECT COUNT(*) c FROM employees').get().c,
  }));

  const login = await request(app).post('/api/v1/auth/login').send({ username: 'admin', password: 'Admin@123' });
  const token = login.body.token;
  if (!token) {
    console.error('登录失败，无法获取 token（请确认种子数据中的 admin/Admin@123）');
    process.exit(2);
  }
  const H = { Authorization: `Bearer ${token}` };

  const endpoints = [
    ['产品列表', '/api/v1/inventory/products?limit=20', H],
    ['产品列表(按分类)', '/api/v1/inventory/products?category=品类3&limit=20', H],
    ['产品列表(低库存)', '/api/v1/inventory/products?low_stock=1&limit=20', H],
    ['采购单列表', '/api/v1/inventory/purchase-orders?limit=20', H],
    ['客户列表', '/api/v1/crm/customers?limit=20', H],
    ['销售单列表', '/api/v1/sales/sales-orders?limit=20', H],
    ['销售单列表(按状态)', '/api/v1/sales/sales-orders?status=confirmed&limit=20', H],
    ['发票列表', '/api/v1/finance/invoices?limit=20', H],
    ['发票列表(按类型)', '/api/v1/finance/invoices?type=sales&limit=20', H],
    ['凭证列表', '/api/v1/finance/vouchers?limit=20', H],
    ['员工列表', '/api/v1/hr/employees?limit=20', H],
    ['员工列表(按部门)', '/api/v1/hr/employees?department_id=D5&limit=20', H],
    ['公告列表(匿名)', '/api/v1/system/announcements?limit=20', {}],
  ];

  console.log(`\n=== 压测（每接口 ${ITER} 次，P95 预算 ${P95_BUDGET_MS}ms）===`);
  const results = [];
  for (const [name, url, headers] of endpoints) {
    const times = [];
    let ok = 0;
    for (let i = 0; i < ITER; i++) {
      const t = Date.now();
      const r = await request(app).get(url).set(headers);
      times.push(Date.now() - t);
      if (r.status === 200) ok++;
    }
    times.sort((a, b) => a - b);
    const p50 = times[Math.floor(times.length * 0.5) - 1];
    const p95 = times[Math.floor(times.length * 0.95) - 1];
    const max = times[times.length - 1];
    const pass = p95 < P95_BUDGET_MS && ok === ITER;
    results.push({ name, p50, p95, max, ok, pass });
    console.log(`${pass ? '✅' : '❌'} ${name.padEnd(16)} p50=${pad(p50, 4)}ms  p95=${pad(p95, 4)}ms  max=${pad(max, 4)}ms  ok=${ok}/${ITER}`);
  }

  const failed = results.filter(r => !r.pass);
  console.log('\n=== 汇总 ===');
  if (failed.length) {
    console.log(`❌ 未达标: ${failed.map(r => `${r.name}(p95=${r.p95}ms)`).join(', ')}`);
  } else {
    console.log(`✅ 全部核心列表接口 P95 < ${P95_BUDGET_MS}ms，且全部返回 200`);
  }

  db.close();
  process.exit(failed.length ? 1 : 0);
})();
