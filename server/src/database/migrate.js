/**
 * 数据库迁移脚本
 * 在服务器启动时自动运行，全部幂等。
 *
 * 注意：角色授权（permissions/menus/data_scope/fields）只在"缺失默认值"时回填，
 * 不再每次启动强制覆盖——否则管理员在界面上的配置会在重启后丢失。
 */
const { getDb } = require('./db');

// 各内置角色的默认授权配置（仅用于首次初始化/缺列回填）
const DEFAULT_ROLE_AUTHZ = {
  '超级管理员': {
    permissions: ['*'],
    menus: ['*'],
    data_scope: 'all',
    fields: { employees: ['salary', 'id_card', 'birth_date'] },
  },
  '财务经理': {
    permissions: ['dashboard', 'finance', 'inventory', 'ai', 'self'],
    menus: ['dashboard', 'analytics', 'announcements', 'finance', 'inventory', 'ai'],
    data_scope: 'all',
    fields: { employees: ['salary'] },
  },
  '人事经理': {
    permissions: ['dashboard', 'hr', 'ai', 'self'],
    menus: ['dashboard', 'analytics', 'announcements', 'hr', 'ai'],
    data_scope: 'dept_and_child',
    fields: { employees: ['salary', 'id_card', 'birth_date'] },
  },
  '销售经理': {
    permissions: ['dashboard', 'crm', 'projects', 'ai', 'self'],
    menus: ['dashboard', 'analytics', 'announcements', 'crm', 'projects', 'ai'],
    data_scope: 'dept_and_child',
    fields: {},
  },
  '普通员工': {
    permissions: ['dashboard', 'ai', 'self'],
    menus: ['dashboard', 'announcements', 'ai'],
    data_scope: 'self',
    fields: {},
  },
};

function tableColumns(db, table) {
  try {
    return db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name);
  } catch {
    return [];
  }
}

function tableExists(db, table) {
  return !!db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(table);
}

/**
 * 授权体系迁移：补列、补表、回填默认值（幂等，不覆盖已有配置）
 */
function migratePermissions() {
  const db = getDb();

  // 1. roles 补授权列
  const roleCols = tableColumns(db, 'roles');
  if (roleCols.length > 0) {
    if (!roleCols.includes('menus')) db.exec("ALTER TABLE roles ADD COLUMN menus TEXT DEFAULT '[]'");
    if (!roleCols.includes('data_scope')) db.exec("ALTER TABLE roles ADD COLUMN data_scope TEXT DEFAULT 'self'");
    if (!roleCols.includes('fields')) db.exec("ALTER TABLE roles ADD COLUMN fields TEXT DEFAULT '{}'");
  }

  // 2. user_roles 补表（旧库兜底；新库由 schema.js 创建）
  if (!tableExists(db, 'user_roles')) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS user_roles (
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        role_id TEXT NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
        created_at TEXT DEFAULT (datetime('now')),
        PRIMARY KEY (user_id, role_id)
      );
      CREATE INDEX IF NOT EXISTS idx_user_roles_user ON user_roles(user_id);
      CREATE INDEX IF NOT EXISTS idx_user_roles_role ON user_roles(role_id);
    `);
    console.log('✅ 迁移：创建 user_roles 表');
  }

  // 3. 从 users.role_id 回填 user_roles（仅补没有角色记录的用户）
  const backfilled = db.prepare(`
    INSERT OR IGNORE INTO user_roles (user_id, role_id)
    SELECT u.id, u.role_id FROM users u
    WHERE u.role_id IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id = u.id)
  `).run();
  if (backfilled.changes > 0) {
    console.log(`✅ 迁移：为 ${backfilled.changes} 个用户回填角色关联`);
  }

  // 4. 内置角色缺省授权回填（仅在列为空时写入，不覆盖管理员配置）
  const isEmpty = (v, emptyVal) => v === null || v === undefined || v === '' || v === emptyVal;
  const updateStmt = db.prepare('UPDATE roles SET menus = ?, data_scope = ?, fields = ? WHERE id = ?');
  let touched = 0;
  for (const [roleName, cfg] of Object.entries(DEFAULT_ROLE_AUTHZ)) {
    const role = db.prepare('SELECT id, menus, data_scope, fields FROM roles WHERE name = ?').get(roleName);
    if (!role) continue;
    const needMenus = isEmpty(role.menus, '[]');
    const needScope = isEmpty(role.data_scope, 'self') || !role.data_scope;
    const needFields = isEmpty(role.fields, '{}');
    if (needMenus || needScope || needFields) {
      updateStmt.run(
        needMenus ? JSON.stringify(cfg.menus) : role.menus,
        needScope ? cfg.data_scope : role.data_scope,
        needFields ? JSON.stringify(cfg.fields) : role.fields,
        role.id
      );
      touched++;
    }
  }
  if (touched > 0) console.log(`✅ 迁移：为 ${touched} 个内置角色回填默认菜单/数据范围/字段授权`);

  // 5. 运营协同云内置角色（幂等）：覆盖生产、物流、协同工作流、开放集成、合规风控
  const opsRole = db.prepare("SELECT id FROM roles WHERE name = '运营协同管理员'").get();
  if (!opsRole) {
    const { v4: uuidv4 } = require('uuid');
    db.prepare(`INSERT INTO roles (id, name, description, permissions, menus, data_scope, fields)
      VALUES (?, '运营协同管理员', '生产、物流、协同工作流、开放集成与合规风控全权限', ?, ?, 'all', '{}')`).run(
      uuidv4(),
      JSON.stringify(['dashboard', 'production', 'logistics', 'collaboration', 'integration', 'compliance', 'ai', 'self']),
      JSON.stringify(['dashboard', 'operations.production', 'operations.logistics', 'operations.collaboration', 'operations.integration', 'operations.compliance', 'ai'])
    );
    console.log('✅ 迁移：创建运营协同管理员角色');
  }
}

function migrateDatabase() {
  const db = getDb();

  // service_requests 补列
  const srCols = tableColumns(db, 'service_requests');
  if (srCols.length > 0) {
    if (!srCols.includes('created_by')) {
      db.exec("ALTER TABLE service_requests ADD COLUMN created_by TEXT REFERENCES users(id)");
      console.log('✅ 迁移：service_requests 表添加 created_by 列');
    }
    if (!srCols.includes('updated_at')) {
      db.exec("ALTER TABLE service_requests ADD COLUMN updated_at TEXT DEFAULT (datetime('now'))");
      console.log('✅ 迁移：service_requests 表添加 updated_at 列');
    }
  }

  // invoices 补 created_by（数据权限"仅本人"需要归属列）
  const invCols = tableColumns(db, 'invoices');
  if (invCols.length > 0 && !invCols.includes('created_by')) {
    db.exec("ALTER TABLE invoices ADD COLUMN created_by TEXT REFERENCES users(id)");
    console.log('✅ 迁移：invoices 表添加 created_by 列');
  }
  // invoices 补 order_ref_id（销售订单开票回指订单，用于防重复开票）
  if (invCols.length > 0 && !invCols.includes('order_ref_id')) {
    db.exec('ALTER TABLE invoices ADD COLUMN order_ref_id TEXT');
    console.log('✅ 迁移：invoices 表添加 order_ref_id 列');
  }

  // sales_orders 补 shipped_at（出库时间，用于履约时效统计）
  const soCols = tableColumns(db, 'sales_orders');
  if (soCols.length > 0 && !soCols.includes('shipped_at')) {
    db.exec('ALTER TABLE sales_orders ADD COLUMN shipped_at TEXT');
    console.log('✅ 迁移：sales_orders 表添加 shipped_at 列');
  }
}

module.exports = { migratePermissions, migrateDatabase, DEFAULT_ROLE_AUTHZ };
