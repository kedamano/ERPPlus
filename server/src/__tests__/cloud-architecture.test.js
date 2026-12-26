/**
 * 云业务架构测试
 * 覆盖：分库分表策略 helper、权限/菜单层级语义、写操作事务回滚、分片键落库
 */
const request = require('supertest');
const express = require('express');
const app = require('../app');
const { getDb } = require('../database/db');
const { wrap } = require('../features/core-hr/common');
const {
  SHARD_POLICY,
  buildShardKey,
  parseShardKey,
  resolveShard,
  hashTenant,
  shardTableName,
} = require('../database/sharding');
const {
  buildAuthz,
  hasPermission,
  hasAnyPermission,
  hasMenu,
} = require('../../../services/shared/src/middleware/authz');

const login = async (username) => {
  const res = await request(app).post('/api/auth/login').send({ username, password: 'Admin@123' });
  return res.body.token;
};

const auth = (token, orgId) => {
  const headers = { Authorization: `Bearer ${token}` };
  if (orgId) headers['X-Org-Id'] = orgId;
  return headers;
};

let seq = 0;
const uniq = (prefix) => `${prefix}-${Date.now()}-${++seq}`;

describe('云业务架构', () => {
  describe('分库分表策略', () => {
    it('按租户与月份生成、解析分片键', () => {
      expect(buildShardKey('org-hq', '2026-03-15')).toBe('org-hq:2026-03');
      expect(buildShardKey('', new Date(2026, 2, 15))).toBe('org-hq:2026-03');
      expect(parseShardKey('org-hq:2026-03')).toEqual({ orgId: 'org-hq', month: '2026-03' });
      expect(parseShardKey('org-hq')).toBeNull();
      expect(parseShardKey('org-hq:2026')).toBeNull();
    });

    it('解析租户分桶并生成物理表名', () => {
      const shard = resolveShard('org-east', '2026-12-01');
      expect(shard.shardKey).toBe('org-east:2026-12');
      expect(shard.month).toBe('2026-12');
      expect(shard.tenantBucket).toBe(hashTenant('org-east'));
      expect(shard.tenantBucket).toBeGreaterThanOrEqual(0);
      expect(shard.tenantBucket).toBeLessThan(16);
      expect(shardTableName('hr_employment_changes', 'org-hq:2026-03')).toBe('hr_employment_changes__org_hq_2026_03');
      expect(SHARD_POLICY.highVolumeTables).toContain('hr_employment_changes');
      expect(SHARD_POLICY.highVolumeTables).toContain('org_change_logs');
    });
  });

  describe('权限与菜单层级', () => {
    it('父级权限覆盖子级，子级权限不反向覆盖父级', () => {
      const child = buildAuthz([{ permissions: ['finance.gl'], menus: ['finance.gl'], data_scope: 'all', fields: {} }]);
      expect(hasPermission(child, 'finance.gl')).toBe(true);
      expect(hasPermission(child, 'finance')).toBe(false);
      expect(hasPermission(child, 'finance.assets')).toBe(false);
      expect(hasAnyPermission(child, ['finance.assets', 'finance.gl'])).toBe(true);

      const parent = buildAuthz([{ permissions: ['finance'], menus: ['finance'], data_scope: 'all', fields: {} }]);
      expect(hasPermission(parent, 'finance.gl')).toBe(true);
      expect(hasPermission(parent, 'finance.assets')).toBe(true);
    });

    it('菜单父级覆盖子级，子级不反向覆盖父级', () => {
      const child = buildAuthz([{ permissions: ['finance.gl'], menus: ['finance.gl'], data_scope: 'all', fields: {} }]);
      expect(hasMenu(child, 'finance.gl')).toBe(true);
      expect(hasMenu(child, 'finance')).toBe(false);

      const parent = buildAuthz([{ permissions: ['finance'], menus: ['finance'], data_scope: 'all', fields: {} }]);
      expect(hasMenu(parent, 'finance.gl')).toBe(true);
      expect(hasMenu(parent, 'finance')).toBe(true);
    });
  });

  describe('写操作事务边界', () => {
    it('处理函数抛错时回滚同一请求内的写入', async () => {
      const txApp = express();
      txApp.use(express.json());
      txApp.post('/tx-test', wrap(() => {
        const db = getDb();
        db.prepare('INSERT INTO departments (id, name) VALUES (?, ?)').run('tx-rollback-dept', '事务回滚测试部');
        throw new Error('forced rollback');
      }));

      const res = await request(txApp).post('/tx-test').send({});
      expect(res.status).toBe(500);
      expect(getDb().prepare('SELECT 1 FROM departments WHERE id = ?').get('tx-rollback-dept')).toBeUndefined();
    });
  });

  describe('分片键落库', () => {
    let adminToken;
    beforeAll(async () => {
      adminToken = await login('admin');
    });

    it('核心人力变动日志写入租户 + 月份分片键', async () => {
      const name = uniq('分片入职');
      const res = await request(app)
        .post('/api/core-hr/onboarding')
        .set(auth(adminToken))
        .send({ name, planned_hire_date: '2026-03-15' });
      expect(res.status).toBe(200);
      const row = getDb().prepare('SELECT shard_key FROM hr_employment_changes WHERE source_id = ?').get(res.body.id);
      expect(row.shard_key).toBe('org-hq:2026-03');
      getDb().prepare('DELETE FROM hr_employment_changes WHERE source_id = ?').run(res.body.id);
      getDb().prepare('DELETE FROM hr_onboarding WHERE id = ?').run(res.body.id);
    });

    it('组织发展变更日志写入租户 + 月份分片键', async () => {
      const code = uniq('SHARD').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 20);
      const res = await request(app)
        .post('/api/org-dev/units')
        .set(auth(adminToken))
        .send({ code, name: uniq('分片组织') });
      expect(res.status).toBe(200);
      const now = new Date();
      const expected = `org-hq:${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
      const row = getDb().prepare('SELECT shard_key FROM org_change_logs WHERE entity_id = ?').get(res.body.id);
      expect(row.shard_key).toBe(expected);
      getDb().prepare('DELETE FROM org_change_logs WHERE entity_id = ?').run(res.body.id);
      getDb().prepare('DELETE FROM org_units WHERE id = ?').run(res.body.id);
    });
  });
});
