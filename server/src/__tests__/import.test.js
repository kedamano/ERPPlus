/**
 * 批量导入测试
 *
 * 覆盖：模板下载（xlsx/csv）、预览不落库、逐行校验与行号定位、文件内重复、
 *       已存在数据的 skip / update 策略、提交落库、幂等重放、越权与非法输入。
 */
const request = require('supertest');
const XLSX = require('xlsx');

process.env.JWT_SECRET = 'test-jwt-secret-key-at-least-32-characters-long';

const app = require('../app');
const { getDb } = require('../database/db');

const TAG = 'IMP' + Date.now();

/** 用二维数组造一个 xlsx Buffer，模拟用户上传的文件 */
function xlsxBuffer(rows, sheetName = 'Sheet1') {
  const ws = XLSX.utils.aoa_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName);
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
}

describe('批量导入', () => {
  const db = () => getDb();
  let authToken;

  beforeAll(async () => {
    const login = await request(app).post('/api/auth/login').send({ username: 'admin', password: 'Admin@123' });
    authToken = login.body.token;
  });

  afterAll(() => {
    const cleanup = [
      () => db().prepare('DELETE FROM products WHERE code LIKE ?').run(`${TAG}%`),
      () => db().prepare('DELETE FROM suppliers WHERE name LIKE ?').run(`${TAG}%`),
      () => db().prepare('DELETE FROM customers WHERE name LIKE ?').run(`${TAG}%`),
      () => db().prepare('DELETE FROM employees WHERE employee_no LIKE ?').run(`${TAG}%`),
      () => db().prepare('DELETE FROM audit_logs WHERE action = ? AND target_id LIKE ?').run('batch_import_commit', 'products'),
    ];
    for (const step of cleanup) { try { step(); } catch { /* 清理失败不阻断 */ } }
  });

  const auth = (r) => r.set('Authorization', `Bearer ${authToken}`);
  const analyze = (entity, buffer, query = '') =>
    auth(request(app).post(`/api/import/${entity}/analyze${query}`))
      .attach('file', buffer, 'data.xlsx');
  const commit = (entity, body) => auth(request(app).post(`/api/import/${entity}/commit`)).send(body);

  describe('模板下载', () => {
    it('产品模板为可解析的 xlsx，表头等于列定义', async () => {
      const res = await auth(request(app).get('/api/import/products/template'))
        .buffer(true)
        .parse((r, cb) => {
          const chunks = [];
          r.on('data', (c) => chunks.push(c));
          r.on('end', () => cb(null, Buffer.concat(chunks)));
        });
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toMatch(/spreadsheetml/);
      expect(res.headers['content-disposition']).toMatch(/attachment/);

      const wb = XLSX.read(res.body, { type: 'buffer' });
      const header = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1 })[0];
      expect(header).toEqual([
        '产品编码', '产品名称', '分类', '单位', '成本价', '销售价',
        '初始库存', '最低库存', '最高库存', '供应商名称', '备注',
      ]);
    });

    it('CSV 模板带 UTF-8 BOM，避免 Excel 打开乱码', async () => {
      const res = await auth(request(app).get('/api/import/customers/template?format=csv'));
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toMatch(/text\/csv/);
      expect(res.text.charCodeAt(0)).toBe(0xfeff);
      expect(res.text).toContain('客户名称');
    });

    it('未登记的实体返回 404', async () => {
      const res = await auth(request(app).get('/api/import/users/template'));
      expect(res.status).toBe(404);
      expect(res.body.code).toBe(1009000001);
    });
  });

  describe('预览（不落库）', () => {
    it('解析出待新增行且数据库无变化', async () => {
      const code = `${TAG}-P1`;
      const buf = xlsxBuffer([
        ['产品编码', '产品名称', '成本价', '销售价', '初始库存'],
        [code, '导入测试产品', '10', '20', '50'],
      ]);
      const res = await analyze('products', buf);

      expect(res.status).toBe(200);
      expect(res.body.summary).toMatchObject({ total: 1, valid: 1, invalid: 0, willCreate: 1 });
      expect(res.body.rows[0]).toMatchObject({ rowNo: 2, action: 'create', errors: [] });
      expect(res.body.rows[0].data.code).toBe(code);

      // 关键：预览绝不能落库
      expect(db().prepare('SELECT id FROM products WHERE code = ?').get(code)).toBeUndefined();
    });

    it('错误行带行号与原因，合法行不受牵连', async () => {
      const buf = xlsxBuffer([
        ['产品编码', '产品名称', '销售价'],
        [`${TAG}-OK`, '正常产品', '15'],
        [`${TAG}-BAD`, '', '-5'],       // 名称缺失 + 价格负数
      ]);
      const res = await analyze('products', buf);

      expect(res.status).toBe(200);
      expect(res.body.summary).toMatchObject({ total: 2, valid: 1, invalid: 1 });

      const bad = res.body.rows.find(r => r.rowNo === 3);
      expect(bad.errors).toContain('产品名称不能为空');
      expect(bad.errors.some(e => e.includes('不能小于'))).toBe(true);
      expect(bad.action).toBe('create');   // 有错的行不会被标记为可写入
    });

    it('文件内业务键重复会被拦下', async () => {
      const code = `${TAG}-DUP`;
      const buf = xlsxBuffer([
        ['产品编码', '产品名称'],
        [code, '重复产品A'],
        [code, '重复产品B'],
      ]);
      const res = await analyze('products', buf);
      const second = res.body.rows.find(r => r.rowNo === 3);
      expect(second.errors.some(e => e.includes('在文件内重复'))).toBe(true);
    });

    it('缺少必填列时整体拒绝并列出缺哪一列', async () => {
      const buf = xlsxBuffer([['产品编码'], [`${TAG}-X`]]);
      const res = await analyze('products', buf);
      expect(res.status).toBe(400);
      expect(res.body.code).toBe(1009000007);
      expect(res.body.missing).toContain('产品名称');
      expect(res.body.error).toContain('产品名称');
    });

    it('空文件、只有表头的文件都返回明确错误', async () => {
      const empty = await analyze('products', xlsxBuffer([[]]));
      expect([400]).toContain(empty.status);

      const headerOnly = await analyze('products', xlsxBuffer([['产品编码', '产品名称']]));
      expect(headerOnly.status).toBe(400);
      expect(headerOnly.body.code).toBe(1009000004);
    });

    it('不支持的扩展名直接拒绝', async () => {
      const res = await auth(request(app).post('/api/import/products/analyze'))
        .attach('file', Buffer.from('a,b'), 'data.txt');
      expect(res.status).toBe(400);
      expect(res.body.code).toBe(1009000003);
    });

    it('没有上传文件时返回 MISSING_FILE', async () => {
      const res = await auth(request(app).post('/api/import/products/analyze'));
      expect(res.status).toBe(400);
      expect(res.body.code).toBe(1009000002);
    });

    it('损坏的 xlsx 返回解析失败而不是 500', async () => {
      const res = await auth(request(app).post('/api/import/products/analyze'))
        .attach('file', Buffer.from('not a real workbook'), 'broken.xlsx');
      expect(res.status).toBe(400);
      expect(res.body.code).toBe(1009000006);
    });
  });

  describe('去重策略', () => {
    const code = `${TAG}-EXIST`;

    beforeAll(() => {
      db().prepare('INSERT INTO products (id, code, name, sale_price) VALUES (?, ?, ?, ?)')
        .run(`${TAG}-pid`, code, '已存在的产品', 99);
    });

    it('默认 skip：已存在的业务键标记为跳过', async () => {
      const res = await analyze('products', xlsxBuffer([
        ['产品编码', '产品名称', '销售价'],
        [code, '改了名字', '123'],
      ]));
      expect(res.status).toBe(200);
      expect(res.body.rows[0].action).toBe('skip');
      expect(res.body.summary.willSkip).toBe(1);
    });

    it('strategy=update：已存在的业务键标记为覆盖', async () => {
      const res = await analyze('products', xlsxBuffer([
        ['产品编码', '产品名称', '销售价'],
        [code, '改了名字', '123'],
      ]), '?strategy=update');
      expect(res.status).toBe(200);
      expect(res.body.rows[0].action).toBe('update');
      expect(res.body.summary.willUpdate).toBe(1);
    });
  });

  describe('提交落库', () => {
    it('预览→确认两步把产品写进库，字段正确', async () => {
      const code = `${TAG}-C1`;
      const buf = xlsxBuffer([
        ['产品编码', '产品名称', '单位', '成本价', '销售价', '初始库存', '最低库存'],
        [code, '落库测试产品', '台', '12.5', '30', '80', '5'],
      ]);

      const preview = await analyze('products', buf);
      expect(preview.status).toBe(200);

      const res = await commit('products', { rows: preview.body.rows, strategy: preview.body.strategy });
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ created: 1, updated: 0, skipped: 0 });

      const row = db().prepare('SELECT * FROM products WHERE code = ?').get(code);
      expect(row).toMatchObject({ name: '落库测试产品', unit: '台', cost_price: 12.5, sale_price: 30, stock_qty: 80, min_stock: 5 });
    });

    it('同一份预览提交两次：第二次全部跳过（幂等）', async () => {
      const code = `${TAG}-C2`;
      const buf = xlsxBuffer([['产品编码', '产品名称', '销售价'], [code, '幂等测试', '10']]);
      const preview = await analyze('products', buf);

      const first = await commit('products', { rows: preview.body.rows });
      expect(first.body.created).toBe(1);

      const second = await commit('products', { rows: preview.body.rows });
      expect(second.status).toBe(200);
      expect(second.body).toMatchObject({ created: 0, skipped: 1 });
      expect(db().prepare('SELECT COUNT(*) c FROM products WHERE code = ?').get(code).c).toBe(1);
    });

    it('strategy=update 覆盖字段但不新增记录', async () => {
      const code = `${TAG}-C3`;
      const create = await analyze('products', xlsxBuffer([['产品编码', '产品名称', '销售价'], [code, '原名', '10']]));
      await commit('products', { rows: create.body.rows });

      const update = await analyze('products', xlsxBuffer([['产品编码', '产品名称', '销售价'], [code, '新名', '88']]), '?strategy=update');
      const res = await commit('products', { rows: update.body.rows, strategy: 'update' });

      expect(res.body).toMatchObject({ created: 0, updated: 1 });
      const rows = db().prepare('SELECT name, sale_price FROM products WHERE code = ?').all(code);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ name: '新名', sale_price: 88 });
    });

    it('客户端塞入额外字段被忽略，无效行被剔除', async () => {
      const code = `${TAG}-C4`;
      const res = await commit('products', {
        rows: [
          { rowNo: 2, data: { code, name: '防注入产品', sale_price: '10', status: 'deleted', id: 'hijack' }, errors: [] },
          { rowNo: 3, data: { code: `${TAG}-C5`, name: '' }, errors: [] },        // 校验不过 → 丢弃
          { rowNo: 4, data: { code: `${TAG}-C6`, name: '预览已报错' }, errors: ['产品编码不能为空'] }, // 前端标记有错 → 丢弃
        ],
      });
      expect(res.status).toBe(200);
      expect(res.body.created).toBe(1);

      const row = db().prepare('SELECT * FROM products WHERE code = ?').get(code);
      expect(row.status).toBe('active');    // 默认值，未被 body 覆盖
      expect(row.id).not.toBe('hijack');
      // 被剔除的两行确实没落库
      for (const dropped of [`${TAG}-C5`, `${TAG}-C6`]) {
        expect(db().prepare('SELECT id FROM products WHERE code = ?').get(dropped)).toBeUndefined();
      }
    });

    it('没有任何有效行时返回 NO_VALID_ROWS', async () => {
      const res = await commit('products', { rows: [{ rowNo: 2, data: { code: '', name: '' }, errors: [] }] });
      expect(res.status).toBe(400);
      expect(res.body.code).toBe(1009000009);
    });

    it('rows 不是数组返回明确错误', async () => {
      const res = await commit('products', { rows: 'oops' });
      expect(res.status).toBe(400);
      expect(res.body.code).toBe(1009000010);
    });

    it('提交写入审计日志，且不把整批数据写进 detail', async () => {
      const code = `${TAG}-AUDIT`;
      const preview = await analyze('products', xlsxBuffer([['产品编码', '产品名称'], [code, '审计测试产品']]));
      await commit('products', { rows: preview.body.rows });

      const log = db().prepare('SELECT * FROM audit_logs WHERE action = ? ORDER BY created_at DESC LIMIT 1').get('batch_import_commit');
      expect(log).toBeTruthy();
      expect(log.module).toBe('import');
      expect(log.target_id).toBe('products');
      const detail = JSON.parse(log.detail);
      expect(detail).toMatchObject({ entity: 'products', created: 1 });
      expect(JSON.stringify(detail).length).toBeLessThan(500);
    });
  });

  describe('供应商 / 客户 / 员工', () => {
    it('供应商可导入，关联不存在时保留空值', async () => {
      const name = `${TAG}-供应商甲`;
      const preview = await analyze('suppliers', xlsxBuffer([
        ['供应商名称', '联系人', '联系电话', '信用评级'],
        [name, '张伟', '13800138000', 'A'],
      ]));
      expect(preview.status).toBe(200);

      const res = await commit('suppliers', { rows: preview.body.rows });
      expect(res.body.created).toBe(1);
      expect(db().prepare('SELECT * FROM suppliers WHERE name = ?').get(name))
        .toMatchObject({ contact_person: '张伟', credit_rating: 'A' });
    });

    it('供应商电话格式错误会被拦下', async () => {
      const res = await analyze('suppliers', xlsxBuffer([
        ['供应商名称', '联系电话'],
        [`${TAG}-供应商乙`, '12345'],
      ]));
      expect(res.body.rows[0].errors).toContain('联系电话格式不正确');
    });

    it('客户导入后归属到操作人，且数据范围可查', async () => {
      const name = `${TAG}-客户甲`;
      const preview = await analyze('customers', xlsxBuffer([
        ['客户名称', '客户类型', '联系人', '年度价值'],
        [name, 'enterprise', '李娜', '50000'],
      ]));
      expect(preview.status).toBe(200);

      await commit('customers', { rows: preview.body.rows });
      const row = db().prepare('SELECT * FROM customers WHERE name = ?').get(name);
      expect(row).toMatchObject({ type: 'enterprise', annual_value: 50000 });
      // 归属为空会让 self 范围用户导入完看不到自己的数据
      expect(row.owner_id).toBeTruthy();
    });

    it('客户类型非法时报错', async () => {
      const res = await analyze('customers', xlsxBuffer([
        ['客户名称', '客户类型'],
        [`${TAG}-客户乙`, 'government'],
      ]));
      expect(res.body.rows[0].errors.some(e => e.includes('客户类型'))).toBe(true);
    });

    it('员工可导入，部门按名称解析', async () => {
      const dept = db().prepare('SELECT name FROM departments LIMIT 1').get();
      const no = `${TAG}-E1`;
      const preview = await analyze('employees', xlsxBuffer([
        ['工号', '姓名', '部门', '薪资', '入职日期'],
        [no, '王强', dept?.name || '', '15000', '2026-01-05'],
      ]));
      expect(preview.status).toBe(200);

      await commit('employees', { rows: preview.body.rows });
      const row = db().prepare('SELECT * FROM employees WHERE employee_no = ?').get(no);
      expect(row).toMatchObject({ full_name: '王强', salary: 15000, hire_date: '2026-01-05' });
      if (dept) expect(row.department_id).toBeTruthy();
    });

    it('不存在的部门与非法日期都会被定位到行', async () => {
      const res = await analyze('employees', xlsxBuffer([
        ['工号', '姓名', '部门', '入职日期'],
        [`${TAG}-E2`, '赵六', '不存在的部门XYZ', '2026/01/05'],
      ]));
      const errors = res.body.rows[0].errors;
      expect(errors.some(e => e.includes('不存在'))).toBe(true);
      expect(errors.some(e => e.includes('YYYY-MM-DD'))).toBe(true);
    });
  });

  describe('鉴权', () => {
    it('匿名请求 401', async () => {
      expect((await request(app).get('/api/import/products/template')).status).toBe(401);
      expect((await request(app).post('/api/import/products/analyze')).status).toBe(401);
      expect((await request(app).post('/api/import/products/commit').send({ rows: [] })).status).toBe(401);
    });

    it('缺少对应模块权限返回 403（客户需要 crm，不是登录即可）', async () => {
      const jwt = require('jsonwebtoken');
      const token = jwt.sign({ id: 'imp-no-perm', username: 'x', permissions: JSON.stringify(['dashboard']) }, process.env.JWT_SECRET);

      const res = await request(app).get('/api/import/customers/template').set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(403);

      const commitRes = await request(app).post('/api/import/customers/commit')
        .set('Authorization', `Bearer ${token}`).send({ rows: [{ data: { name: 'x' } }] });
      expect(commitRes.status).toBe(403);
    });

    it('持有 inventory 权限可导入产品，但不能导入员工', async () => {
      const jwt = require('jsonwebtoken');
      const token = jwt.sign({ id: 'imp-inv', username: 'x', permissions: JSON.stringify(['inventory']) }, process.env.JWT_SECRET);

      expect((await request(app).get('/api/import/products/template').set('Authorization', `Bearer ${token}`)).status).toBe(200);
      expect((await request(app).get('/api/import/employees/template').set('Authorization', `Bearer ${token}`)).status).toBe(403);
    });
  });

  describe('v1 路径兼容', () => {
    it('/api/v1/import/... 与 /api/import/... 行为一致', async () => {
      const res = await auth(request(app).get('/api/v1/import/products/template?format=csv'));
      expect(res.status).toBe(200);
      expect(res.text).toContain('产品编码');
    });
  });
});
