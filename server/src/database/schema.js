const { getDb } = require('./db');

function initDatabase() {
  const db = getDb();

  // 用户与权限
  db.exec(`
    CREATE TABLE IF NOT EXISTS roles (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      description TEXT,
      permissions TEXT DEFAULT '[]',
      menus TEXT DEFAULT '[]',
      data_scope TEXT DEFAULT 'self',
      fields TEXT DEFAULT '{}',
      created_at TEXT DEFAULT (datetime('now'))
    );

    -- 用户-角色多对多（多角色模型，权限取并集、数据范围取最宽）
    CREATE TABLE IF NOT EXISTS user_roles (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role_id TEXT NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
      created_at TEXT DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, role_id)
    );
    CREATE INDEX IF NOT EXISTS idx_user_roles_user ON user_roles(user_id);
    CREATE INDEX IF NOT EXISTS idx_user_roles_role ON user_roles(role_id);

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL UNIQUE,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      full_name TEXT NOT NULL,
      phone TEXT,
      avatar TEXT,
      role_id TEXT REFERENCES roles(id),
      department_id TEXT,
      status TEXT DEFAULT 'active',
      last_login TEXT,
      failed_login_attempts INTEGER DEFAULT 0,
      locked_until TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS departments (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      parent_id TEXT REFERENCES departments(id),
      manager_id TEXT REFERENCES users(id),
      description TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );

    -- 员工档案
    CREATE TABLE IF NOT EXISTS employees (
      id TEXT PRIMARY KEY,
      user_id TEXT REFERENCES users(id),
      employee_no TEXT UNIQUE NOT NULL,
      full_name TEXT NOT NULL,
      gender TEXT,
      birth_date TEXT,
      id_card TEXT,
      phone TEXT,
      email TEXT,
      department_id TEXT REFERENCES departments(id),
      position TEXT,
      hire_date TEXT,
      contract_type TEXT,
      contract_end TEXT,
      salary REAL DEFAULT 0,
      status TEXT DEFAULT 'active',
      address TEXT,
      emergency_contact TEXT,
      notes TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );

    -- 招聘
    CREATE TABLE IF NOT EXISTS job_postings (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      department_id TEXT REFERENCES departments(id),
      headcount INTEGER DEFAULT 1,
      salary_min REAL,
      salary_max REAL,
      requirements TEXT,
      description TEXT,
      status TEXT DEFAULT 'open',
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS candidates (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT,
      phone TEXT,
      resume TEXT,
      job_id TEXT REFERENCES job_postings(id),
      stage TEXT DEFAULT 'applied',
      score INTEGER,
      notes TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );

    -- 客户管理
    CREATE TABLE IF NOT EXISTS customers (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      type TEXT DEFAULT 'enterprise',
      industry TEXT,
      contact_person TEXT,
      contact_phone TEXT,
      contact_email TEXT,
      address TEXT,
      city TEXT,
      province TEXT,
      credit_level TEXT DEFAULT 'A',
      tags TEXT DEFAULT '[]',
      source TEXT,
      owner_id TEXT REFERENCES users(id),
      status TEXT DEFAULT 'active',
      annual_value REAL DEFAULT 0,
      notes TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sales_leads (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      customer_id TEXT REFERENCES customers(id),
      customer_name TEXT,
      contact TEXT,
      amount REAL DEFAULT 0,
      stage TEXT DEFAULT 'lead',
      probability INTEGER DEFAULT 20,
      expected_close TEXT,
      owner_id TEXT REFERENCES users(id),
      notes TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS service_requests (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      customer_id TEXT REFERENCES customers(id),
      type TEXT DEFAULT 'support',
      priority TEXT DEFAULT 'medium',
      status TEXT DEFAULT 'open',
      description TEXT,
      assignee_id TEXT REFERENCES users(id),
      created_by TEXT REFERENCES users(id),
      resolved_at TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );

    -- 供应链
    CREATE TABLE IF NOT EXISTS suppliers (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      contact_person TEXT,
      contact_phone TEXT,
      contact_email TEXT,
      address TEXT,
      category TEXT,
      credit_rating TEXT DEFAULT 'B',
      payment_terms TEXT DEFAULT 'net30',
      status TEXT DEFAULT 'active',
      notes TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS products (
      id TEXT PRIMARY KEY,
      code TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      category TEXT,
      unit TEXT DEFAULT '件',
      cost_price REAL DEFAULT 0,
      sale_price REAL DEFAULT 0,
      stock_qty REAL DEFAULT 0,
      min_stock REAL DEFAULT 10,
      max_stock REAL DEFAULT 1000,
      supplier_id TEXT REFERENCES suppliers(id),
      description TEXT,
      status TEXT DEFAULT 'active',
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS purchase_orders (
      id TEXT PRIMARY KEY,
      order_no TEXT UNIQUE NOT NULL,
      supplier_id TEXT REFERENCES suppliers(id),
      total_amount REAL DEFAULT 0,
      status TEXT DEFAULT 'draft',
      order_date TEXT DEFAULT (date('now')),
      expected_date TEXT,
      created_by TEXT REFERENCES users(id),
      notes TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS purchase_order_items (
      id TEXT PRIMARY KEY,
      order_id TEXT REFERENCES purchase_orders(id),
      product_id TEXT REFERENCES products(id),
      quantity REAL NOT NULL,
      unit_price REAL NOT NULL,
      amount REAL NOT NULL
    );

    -- 销售订单：采购侧的对称实现，补齐销售业务闭环
    CREATE TABLE IF NOT EXISTS sales_orders (
      id TEXT PRIMARY KEY,
      order_no TEXT UNIQUE NOT NULL,
      customer_id TEXT REFERENCES customers(id),
      total_amount REAL DEFAULT 0,
      status TEXT DEFAULT 'draft',
      order_date TEXT DEFAULT (date('now')),
      expected_date TEXT,
      shipped_at TEXT,
      created_by TEXT REFERENCES users(id),
      notes TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sales_order_items (
      id TEXT PRIMARY KEY,
      order_id TEXT REFERENCES sales_orders(id),
      product_id TEXT REFERENCES products(id),
      quantity REAL NOT NULL,
      unit_price REAL NOT NULL,
      amount REAL NOT NULL
    );

    CREATE TABLE IF NOT EXISTS inventory_transactions (
      id TEXT PRIMARY KEY,
      product_id TEXT REFERENCES products(id),
      type TEXT NOT NULL,
      quantity REAL NOT NULL,
      before_qty REAL,
      after_qty REAL,
      reference_id TEXT,
      reference_type TEXT,
      operator_id TEXT REFERENCES users(id),
      notes TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );

    -- 财务
    CREATE TABLE IF NOT EXISTS accounts (
      id TEXT PRIMARY KEY,
      code TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      type TEXT NOT NULL,
      parent_id TEXT REFERENCES accounts(id),
      balance REAL DEFAULT 0,
      description TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS vouchers (
      id TEXT PRIMARY KEY,
      voucher_no TEXT UNIQUE NOT NULL,
      date TEXT NOT NULL,
      type TEXT DEFAULT 'general',
      description TEXT,
      total_debit REAL DEFAULT 0,
      total_credit REAL DEFAULT 0,
      status TEXT DEFAULT 'draft',
      created_by TEXT REFERENCES users(id),
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS voucher_items (
      id TEXT PRIMARY KEY,
      voucher_id TEXT REFERENCES vouchers(id),
      account_id TEXT REFERENCES accounts(id),
      description TEXT,
      debit REAL DEFAULT 0,
      credit REAL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS invoices (
      id TEXT PRIMARY KEY,
      invoice_no TEXT UNIQUE NOT NULL,
      type TEXT NOT NULL,
      customer_id TEXT REFERENCES customers(id),
      supplier_id TEXT REFERENCES suppliers(id),
      amount REAL DEFAULT 0,
      tax REAL DEFAULT 0,
      total REAL DEFAULT 0,
      due_date TEXT,
      status TEXT DEFAULT 'unpaid',
      paid_amount REAL DEFAULT 0,
      notes TEXT,
      -- 来源单据关联：销售订单开票后回指订单，用于防重复开票与业务追溯
      order_ref_id TEXT,
      created_by TEXT REFERENCES users(id),
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );

    -- 项目管理
    CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      code TEXT UNIQUE,
      customer_id TEXT REFERENCES customers(id),
      manager_id TEXT REFERENCES users(id),
      budget REAL DEFAULT 0,
      actual_cost REAL DEFAULT 0,
      start_date TEXT,
      end_date TEXT,
      status TEXT DEFAULT 'planning',
      priority TEXT DEFAULT 'medium',
      progress INTEGER DEFAULT 0,
      description TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS tasks (
      id TEXT PRIMARY KEY,
      project_id TEXT REFERENCES projects(id),
      title TEXT NOT NULL,
      description TEXT,
      assignee_id TEXT REFERENCES users(id),
      priority TEXT DEFAULT 'medium',
      status TEXT DEFAULT 'todo',
      start_date TEXT,
      due_date TEXT,
      completed_at TEXT,
      progress INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now'))
    );

    -- 系统日志
    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      request_id TEXT,
      user_id TEXT REFERENCES users(id),
      action TEXT NOT NULL,
      module TEXT NOT NULL,
      target_id TEXT,
      detail TEXT,
      ip TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );

    -- 通知
    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      user_id TEXT REFERENCES users(id),
      title TEXT NOT NULL,
      content TEXT,
      type TEXT DEFAULT 'info',
      is_read INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now'))
    );

    -- 绩效考核
    CREATE TABLE IF NOT EXISTS performance_reviews (
      id TEXT PRIMARY KEY,
      employee_id TEXT REFERENCES employees(id),
      reviewer_id TEXT REFERENCES users(id),
      period TEXT NOT NULL,
      score REAL,
      grade TEXT,
      work_quality REAL,
      work_efficiency REAL,
      team_cooperation REAL,
      innovation REAL,
      attendance REAL,
      comments TEXT,
      status TEXT DEFAULT 'draft',
      created_at TEXT DEFAULT (datetime('now'))
    );

    -- 培训
    CREATE TABLE IF NOT EXISTS trainings (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      type TEXT,
      trainer TEXT,
      start_date TEXT,
      end_date TEXT,
      location TEXT,
      max_participants INTEGER,
      actual_participants INTEGER DEFAULT 0,
      cost REAL DEFAULT 0,
      status TEXT DEFAULT 'planned',
      description TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );

    -- API 请求日志
    CREATE TABLE IF NOT EXISTS api_logs (
      id TEXT PRIMARY KEY,
      request_id TEXT,
      user_id TEXT REFERENCES users(id),
      method TEXT NOT NULL,
      path TEXT NOT NULL,
      status_code INTEGER,
      duration_ms INTEGER,
      ip TEXT,
      user_agent TEXT,
      error TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );

    -- 登录日志
    CREATE TABLE IF NOT EXISTS login_logs (
      id TEXT PRIMARY KEY,
      request_id TEXT,
      user_id TEXT REFERENCES users(id),
      username TEXT NOT NULL,
      ip TEXT,
      user_agent TEXT,
      status TEXT NOT NULL,
      fail_reason TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );

    -- 通知公告
    CREATE TABLE IF NOT EXISTS announcements (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      content TEXT,
      type TEXT DEFAULT 'notice',
      priority TEXT DEFAULT 'normal',
      status TEXT DEFAULT 'draft',
      publish_at TEXT,
      expire_at TEXT,
      created_by TEXT REFERENCES users(id),
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );

    -- Webhook 订阅与投递记录
    CREATE TABLE IF NOT EXISTS webhook_subscriptions (
      id TEXT PRIMARY KEY,
      url TEXT NOT NULL,
      secret TEXT NOT NULL,
      events TEXT DEFAULT '[]',
      active INTEGER DEFAULT 1,
      description TEXT,
      created_by TEXT REFERENCES users(id),
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS webhook_deliveries (
      id TEXT PRIMARY KEY,
      subscription_id TEXT REFERENCES webhook_subscriptions(id) ON DELETE CASCADE,
      event_type TEXT NOT NULL,
      payload TEXT NOT NULL,
      status TEXT DEFAULT 'pending',
      http_status INTEGER,
      attempts INTEGER DEFAULT 0,
      response TEXT,
      next_retry_at TEXT,
      last_error TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      delivered_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_sub ON webhook_deliveries(subscription_id);
    CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_status ON webhook_deliveries(status);

    -- 系统配置（字典管理）
    CREATE TABLE IF NOT EXISTS system_configs (
      id TEXT PRIMARY KEY,
      config_key TEXT UNIQUE NOT NULL,
      config_value TEXT,
      config_type TEXT DEFAULT 'text',
      description TEXT,
      is_public INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );

    -- AI 经营洞察每日快照（按用户隔离，用于健康度趋势与风险关闭率）
    CREATE TABLE IF NOT EXISTS insight_snapshots (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      snapshot_date TEXT NOT NULL,
      health_score INTEGER NOT NULL,
      grade TEXT,
      dimensions TEXT DEFAULT '[]',
      counts TEXT DEFAULT '{}',
      insight_ids TEXT DEFAULT '[]',
      created_at TEXT DEFAULT (datetime('now')),
      UNIQUE (user_id, snapshot_date)
    );
    CREATE INDEX IF NOT EXISTS idx_insight_snapshots_user_date ON insight_snapshots(user_id, snapshot_date);

    -- AI 行动提案与审批（补货、催收、订单跟进等）
    CREATE TABLE IF NOT EXISTS ai_actions (
      id TEXT PRIMARY KEY,
      type TEXT NOT NULL,
      module TEXT NOT NULL,
      title TEXT NOT NULL,
      summary TEXT,
      payload TEXT DEFAULT '{}',
      status TEXT DEFAULT 'pending',
      requested_by TEXT REFERENCES users(id),
      decided_by TEXT REFERENCES users(id),
      decided_at TEXT,
      decision_note TEXT,
      result TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_ai_actions_status ON ai_actions(status);
    CREATE INDEX IF NOT EXISTS idx_ai_actions_created ON ai_actions(created_at);

    -- 洞察订阅：用户可订阅经营洞察提醒（站内通知 + Webhook 事件）
    CREATE TABLE IF NOT EXISTS insight_subscriptions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL UNIQUE REFERENCES users(id),
      enabled INTEGER DEFAULT 0,
      min_severity TEXT DEFAULT 'warning',
      channels TEXT DEFAULT '["in_app"]',
      last_insight_ids TEXT,
      last_notified_at TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_insight_subscriptions_enabled ON insight_subscriptions(enabled);

    -- 多组织：集团/分公司，业务数据按 org_id 隔离
    CREATE TABLE IF NOT EXISTS organizations (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      short_name TEXT,
      tax_no TEXT,
      address TEXT,
      phone TEXT,
      base_currency TEXT DEFAULT 'CNY',
      status TEXT DEFAULT 'active',
      parent_id TEXT REFERENCES organizations(id),
      org_type TEXT DEFAULT 'company',
      level INTEGER DEFAULT 1,
      path TEXT,
      leader_id TEXT REFERENCES users(id),
      effective_from TEXT,
      effective_to TEXT,
      sort_order INTEGER DEFAULT 0,
      description TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS user_organizations (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      is_default INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, org_id)
    );
    CREATE INDEX IF NOT EXISTS idx_user_organizations_org ON user_organizations(org_id);

    -- 多币种：rate_to_base 为 1 单位该币种折算为本位币（组织 base_currency）的金额
    CREATE TABLE IF NOT EXISTS currencies (
      code TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      symbol TEXT DEFAULT '¥',
      rate_to_base REAL NOT NULL DEFAULT 1,
      is_base INTEGER DEFAULT 0,
      updated_at TEXT DEFAULT (datetime('now'))
    );


    -- ===================== 组织发展云：集团组织与矩阵管理 =====================
    CREATE TABLE IF NOT EXISTS org_units (
      id TEXT PRIMARY KEY,
      org_id TEXT DEFAULT 'org-hq',
      parent_id TEXT REFERENCES org_units(id),
      code TEXT NOT NULL,
      name TEXT NOT NULL,
      unit_type TEXT DEFAULT 'department',
      legal_entity_id TEXT REFERENCES organizations(id),
      department_id TEXT REFERENCES departments(id),
      leader_id TEXT REFERENCES users(id),
      cost_center TEXT,
      status TEXT DEFAULT 'active',
      effective_from TEXT,
      effective_to TEXT,
      sort_order INTEGER DEFAULT 0,
      level INTEGER DEFAULT 1,
      path TEXT,
      description TEXT,
      created_by TEXT REFERENCES users(id),
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      UNIQUE(org_id, code)
    );
    CREATE INDEX IF NOT EXISTS idx_org_units_org ON org_units(org_id);
    CREATE INDEX IF NOT EXISTS idx_org_units_parent ON org_units(parent_id);
    CREATE INDEX IF NOT EXISTS idx_org_units_type ON org_units(unit_type);

    CREATE TABLE IF NOT EXISTS job_systems (
      id TEXT PRIMARY KEY,
      org_id TEXT DEFAULT 'org-hq',
      code TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT,
      is_default INTEGER DEFAULT 0,
      status TEXT DEFAULT 'active',
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      UNIQUE(org_id, code)
    );

    CREATE TABLE IF NOT EXISTS job_positions (
      id TEXT PRIMARY KEY,
      org_id TEXT DEFAULT 'org-hq',
      job_system_id TEXT REFERENCES job_systems(id),
      code TEXT NOT NULL,
      name TEXT NOT NULL,
      level TEXT,
      description TEXT,
      status TEXT DEFAULT 'active',
      effective_from TEXT,
      effective_to TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      UNIQUE(org_id, code)
    );
    CREATE INDEX IF NOT EXISTS idx_job_positions_org ON job_positions(org_id);

    CREATE TABLE IF NOT EXISTS standard_positions (
      id TEXT PRIMARY KEY,
      org_id TEXT DEFAULT 'org-hq',
      code TEXT NOT NULL,
      name TEXT NOT NULL,
      category TEXT,
      level TEXT,
      description TEXT,
      status TEXT DEFAULT 'active',
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      UNIQUE(org_id, code)
    );

    CREATE TABLE IF NOT EXISTS positions (
      id TEXT PRIMARY KEY,
      org_id TEXT DEFAULT 'org-hq',
      org_unit_id TEXT REFERENCES org_units(id),
      job_position_id TEXT REFERENCES job_positions(id),
      code TEXT NOT NULL,
      name TEXT NOT NULL,
      reports_to_position_id TEXT REFERENCES positions(id),
      headcount_limit INTEGER DEFAULT 0,
      status TEXT DEFAULT 'active',
      effective_from TEXT,
      effective_to TEXT,
      description TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      UNIQUE(org_id, code)
    );
    CREATE INDEX IF NOT EXISTS idx_positions_org ON positions(org_id);
    CREATE INDEX IF NOT EXISTS idx_positions_unit ON positions(org_unit_id);

    CREATE TABLE IF NOT EXISTS headcount_plans (
      id TEXT PRIMARY KEY,
      org_id TEXT DEFAULT 'org-hq',
      org_unit_id TEXT REFERENCES org_units(id),
      year INTEGER NOT NULL,
      planned_headcount INTEGER DEFAULT 0,
      approved_headcount INTEGER DEFAULT 0,
      status TEXT DEFAULT 'draft',
      notes TEXT,
      created_by TEXT REFERENCES users(id),
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      UNIQUE(org_id, org_unit_id, year)
    );
    CREATE INDEX IF NOT EXISTS idx_headcount_plans_org ON headcount_plans(org_id, year);

    CREATE TABLE IF NOT EXISTS headcount_rules (
      id TEXT PRIMARY KEY,
      org_id TEXT DEFAULT 'org-hq',
      name TEXT NOT NULL,
      rule_type TEXT DEFAULT 'control_strategy',
      org_unit_id TEXT REFERENCES org_units(id),
      position_id TEXT REFERENCES positions(id),
      condition_json TEXT DEFAULT '{}',
      max_occupancy REAL DEFAULT 0,
      enabled INTEGER DEFAULT 1,
      description TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS employee_org_assignments (
      id TEXT PRIMARY KEY,
      org_id TEXT DEFAULT 'org-hq',
      user_id TEXT REFERENCES users(id),
      employee_id TEXT REFERENCES employees(id),
      org_unit_id TEXT REFERENCES org_units(id),
      position_id TEXT REFERENCES positions(id),
      assignment_type TEXT DEFAULT 'admin',
      role TEXT DEFAULT 'member',
      reporting_to_user_id TEXT REFERENCES users(id),
      is_primary INTEGER DEFAULT 0,
      allocation_pct REAL DEFAULT 100,
      counts_headcount INTEGER DEFAULT 1,
      start_date TEXT,
      end_date TEXT,
      status TEXT DEFAULT 'active',
      matrix_line TEXT,
      notes TEXT,
      created_by TEXT REFERENCES users(id),
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_assignments_org ON employee_org_assignments(org_id);
    CREATE INDEX IF NOT EXISTS idx_assignments_user ON employee_org_assignments(user_id);
    CREATE INDEX IF NOT EXISTS idx_assignments_unit ON employee_org_assignments(org_unit_id);

    CREATE TABLE IF NOT EXISTS matrix_relations (
      id TEXT PRIMARY KEY,
      org_id TEXT DEFAULT 'org-hq',
      user_id TEXT REFERENCES users(id),
      manager_user_id TEXT REFERENCES users(id),
      relation_type TEXT DEFAULT 'dotted',
      org_unit_id TEXT REFERENCES org_units(id),
      start_date TEXT,
      end_date TEXT,
      status TEXT DEFAULT 'active',
      notes TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_matrix_relations_org ON matrix_relations(org_id);

    CREATE TABLE IF NOT EXISTS org_templates (
      id TEXT PRIMARY KEY,
      org_id TEXT DEFAULT 'org-hq',
      code TEXT NOT NULL,
      name TEXT NOT NULL,
      type TEXT DEFAULT 'org',
      description TEXT,
      payload_json TEXT DEFAULT '{}',
      status TEXT DEFAULT 'active',
      usage_count INTEGER DEFAULT 0,
      created_by TEXT REFERENCES users(id),
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      UNIQUE(org_id, code)
    );

    CREATE TABLE IF NOT EXISTS org_template_usages (
      id TEXT PRIMARY KEY,
      template_id TEXT REFERENCES org_templates(id) ON DELETE CASCADE,
      org_id TEXT DEFAULT 'org-hq',
      applied_by TEXT REFERENCES users(id),
      created_units INTEGER DEFAULT 0,
      created_positions INTEGER DEFAULT 0,
      notes TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS org_change_logs (
      id TEXT PRIMARY KEY,
      org_id TEXT DEFAULT 'org-hq',
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      entity_name TEXT,
      action TEXT NOT NULL,
      before_json TEXT,
      after_json TEXT,
      effective_date TEXT,
      operator_id TEXT REFERENCES users(id),
      comment TEXT,
      shard_key TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_org_change_logs_org ON org_change_logs(org_id);
    CREATE INDEX IF NOT EXISTS idx_org_change_logs_entity ON org_change_logs(entity_type, entity_id);
    CREATE INDEX IF NOT EXISTS idx_org_change_logs_shard ON org_change_logs(org_id, shard_key, created_at);

    -- ===================== 核心人力云 =====================
    CREATE TABLE IF NOT EXISTS hr_onboarding (
      id TEXT PRIMARY KEY,
      org_id TEXT DEFAULT 'org-hq',
      candidate_id TEXT,
      employee_id TEXT REFERENCES employees(id),
      name TEXT NOT NULL,
      phone TEXT,
      email TEXT,
      department_id TEXT REFERENCES departments(id),
      position TEXT,
      planned_hire_date TEXT,
      appointment_date TEXT,
      appointment_time TEXT,
      appointment_location TEXT,
      status TEXT DEFAULT 'pending_appointment',
      info_status TEXT DEFAULT 'pending',
      info_json TEXT DEFAULT '{}',
      guide_sent INTEGER DEFAULT 0,
      guide_sent_at TEXT,
      buddy_id TEXT REFERENCES users(id),
      mentor_id TEXT REFERENCES users(id),
      notes TEXT,
      created_by TEXT REFERENCES users(id),
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_hr_onboarding_org ON hr_onboarding(org_id, status);

    CREATE TABLE IF NOT EXISTS hr_probation (
      id TEXT PRIMARY KEY,
      org_id TEXT DEFAULT 'org-hq',
      employee_id TEXT REFERENCES employees(id),
      probation_start TEXT,
      probation_end TEXT,
      probation_months INTEGER DEFAULT 3,
      status TEXT DEFAULT 'probation',
      regularization_date TEXT,
      evaluation_score REAL,
      evaluation_notes TEXT,
      inquiry_status TEXT DEFAULT 'pending',
      inquiry_response TEXT,
      manager_id TEXT REFERENCES users(id),
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_hr_probation_org ON hr_probation(org_id, status);

    CREATE TABLE IF NOT EXISTS hr_transfers (
      id TEXT PRIMARY KEY,
      org_id TEXT DEFAULT 'org-hq',
      employee_id TEXT REFERENCES employees(id),
      transfer_type TEXT DEFAULT 'internal',
      from_department_id TEXT REFERENCES departments(id),
      to_department_id TEXT REFERENCES departments(id),
      from_legal_entity_id TEXT,
      to_legal_entity_id TEXT,
      from_position TEXT,
      to_position TEXT,
      effective_date TEXT,
      status TEXT DEFAULT 'pending',
      reason TEXT,
      notes TEXT,
      created_by TEXT REFERENCES users(id),
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_hr_transfers_org ON hr_transfers(org_id, status);

    CREATE TABLE IF NOT EXISTS hr_secondments (
      id TEXT PRIMARY KEY,
      org_id TEXT DEFAULT 'org-hq',
      employee_id TEXT REFERENCES employees(id),
      secondment_type TEXT DEFAULT 'dispatch',
      host_unit TEXT,
      host_department TEXT,
      host_location TEXT,
      start_date TEXT,
      end_date TEXT,
      status TEXT DEFAULT 'draft',
      allowance REAL DEFAULT 0,
      notes TEXT,
      created_by TEXT REFERENCES users(id),
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_hr_secondments_org ON hr_secondments(org_id, status);

    CREATE TABLE IF NOT EXISTS hr_secondment_logs (
      id TEXT PRIMARY KEY,
      org_id TEXT DEFAULT 'org-hq',
      secondment_id TEXT REFERENCES hr_secondments(id),
      event_type TEXT NOT NULL,
      effective_date TEXT,
      detail_json TEXT DEFAULT '{}',
      notes TEXT,
      operator_id TEXT REFERENCES users(id),
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_hr_secondment_logs_org ON hr_secondment_logs(org_id, secondment_id);

    CREATE TABLE IF NOT EXISTS hr_contract_templates (
      id TEXT PRIMARY KEY,
      org_id TEXT DEFAULT 'org-hq',
      code TEXT NOT NULL,
      name TEXT NOT NULL,
      contract_type TEXT DEFAULT 'employee_labor',
      content TEXT,
      status TEXT DEFAULT 'active',
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      UNIQUE(org_id, code)
    );

    CREATE TABLE IF NOT EXISTS hr_contracts (
      id TEXT PRIMARY KEY,
      org_id TEXT DEFAULT 'org-hq',
      employee_id TEXT REFERENCES employees(id),
      contract_type TEXT DEFAULT 'employee_labor',
      contract_no TEXT,
      employer_unit_id TEXT,
      legal_entity_id TEXT,
      template_id TEXT REFERENCES hr_contract_templates(id),
      start_date TEXT,
      end_date TEXT,
      sign_date TEXT,
      status TEXT DEFAULT 'draft',
      electronic_signed INTEGER DEFAULT 0,
      signed_at TEXT,
      notes TEXT,
      created_by TEXT REFERENCES users(id),
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_hr_contracts_org ON hr_contracts(org_id, status);

    CREATE TABLE IF NOT EXISTS hr_offboarding (
      id TEXT PRIMARY KEY,
      org_id TEXT DEFAULT 'org-hq',
      employee_id TEXT REFERENCES employees(id),
      apply_date TEXT,
      last_working_date TEXT,
      leave_type TEXT DEFAULT 'voluntary',
      reason TEXT,
      status TEXT DEFAULT 'pending',
      handover_status TEXT DEFAULT 'pending',
      exit_interview_status TEXT DEFAULT 'pending',
      exit_interview_notes TEXT,
      certificate_issued INTEGER DEFAULT 0,
      certificate_no TEXT,
      guide_sent INTEGER DEFAULT 0,
      notes TEXT,
      created_by TEXT REFERENCES users(id),
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_hr_offboarding_org ON hr_offboarding(org_id, status);

    CREATE TABLE IF NOT EXISTS hr_self_service_requests (
      id TEXT PRIMARY KEY,
      org_id TEXT DEFAULT 'org-hq',
      user_id TEXT REFERENCES users(id),
      employee_id TEXT REFERENCES employees(id),
      request_type TEXT NOT NULL,
      title TEXT,
      payload_json TEXT DEFAULT '{}',
      status TEXT DEFAULT 'pending',
      approver_id TEXT REFERENCES users(id),
      approved_at TEXT,
      approval_notes TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_hr_self_service_org ON hr_self_service_requests(org_id, status);

    CREATE TABLE IF NOT EXISTS hr_blacklist (
      id TEXT PRIMARY KEY,
      org_id TEXT DEFAULT 'org-hq',
      name TEXT NOT NULL,
      id_card TEXT,
      phone TEXT,
      reason TEXT,
      source TEXT,
      status TEXT DEFAULT 'active',
      created_by TEXT REFERENCES users(id),
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_hr_blacklist_org ON hr_blacklist(org_id);

    CREATE TABLE IF NOT EXISTS hr_risk_events (
      id TEXT PRIMARY KEY,
      org_id TEXT DEFAULT 'org-hq',
      risk_type TEXT DEFAULT 'compliance',
      severity TEXT DEFAULT 'medium',
      title TEXT NOT NULL,
      detail TEXT,
      related_employee_id TEXT REFERENCES employees(id),
      status TEXT DEFAULT 'open',
      resolved_at TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_hr_risk_events_org ON hr_risk_events(org_id, status);

    CREATE TABLE IF NOT EXISTS hr_basic_configs (
      id TEXT PRIMARY KEY,
      org_id TEXT DEFAULT 'org-hq',
      config_type TEXT NOT NULL,
      code TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT,
      extra_json TEXT DEFAULT '{}',
      enabled INTEGER DEFAULT 1,
      sort_order INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      UNIQUE(org_id, config_type, code)
    );
    CREATE INDEX IF NOT EXISTS idx_hr_basic_configs_org ON hr_basic_configs(org_id, config_type);

    CREATE TABLE IF NOT EXISTS hr_employee_info_changes (
      id TEXT PRIMARY KEY,
      org_id TEXT DEFAULT 'org-hq',
      employee_id TEXT REFERENCES employees(id),
      change_fields_json TEXT DEFAULT '{}',
      reason TEXT,
      status TEXT DEFAULT 'pending',
      applicant_id TEXT REFERENCES users(id),
      approver_id TEXT REFERENCES users(id),
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_hr_info_changes_org ON hr_employee_info_changes(org_id, status);

    CREATE TABLE IF NOT EXISTS hr_employment_changes (
      id TEXT PRIMARY KEY,
      org_id TEXT DEFAULT 'org-hq',
      employee_id TEXT REFERENCES employees(id),
      change_type TEXT NOT NULL,
      effective_date TEXT,
      from_json TEXT,
      to_json TEXT,
      status TEXT DEFAULT 'completed',
      source_type TEXT,
      source_id TEXT,
      operator_id TEXT REFERENCES users(id),
      notes TEXT,
      shard_key TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_hr_employment_changes_org ON hr_employment_changes(org_id, change_type);
    CREATE INDEX IF NOT EXISTS idx_hr_employment_changes_shard ON hr_employment_changes(org_id, shard_key, created_at);
    CREATE INDEX IF NOT EXISTS idx_hr_employment_changes_emp ON hr_employment_changes(org_id, employee_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_hr_employment_changes_date ON hr_employment_changes(org_id, effective_date);

    -- ===================== 财务云：总账 =====================
    CREATE TABLE IF NOT EXISTS gl_periods (
      id TEXT PRIMARY KEY,
      org_id TEXT DEFAULT 'org-hq',
      period TEXT NOT NULL,
      status TEXT DEFAULT 'open',
      closed_at TEXT,
      closed_by TEXT REFERENCES users(id),
      created_at TEXT DEFAULT (datetime('now')),
      UNIQUE(org_id, period)
    );
    CREATE TABLE IF NOT EXISTS gl_voucher_templates (
      id TEXT PRIMARY KEY,
      org_id TEXT DEFAULT 'org-hq',
      name TEXT NOT NULL,
      type TEXT DEFAULT 'general',
      description TEXT,
      entries TEXT DEFAULT '[]',
      created_by TEXT REFERENCES users(id),
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );

    -- ===================== 财务云：固定资产 =====================
    CREATE TABLE IF NOT EXISTS fixed_asset_categories (
      id TEXT PRIMARY KEY,
      org_id TEXT DEFAULT 'org-hq',
      code TEXT NOT NULL,
      name TEXT NOT NULL,
      useful_life_months INTEGER DEFAULT 60,
      residual_rate REAL DEFAULT 0.05,
      depreciation_method TEXT DEFAULT 'straight_line',
      account_code TEXT DEFAULT '1601',
      created_at TEXT DEFAULT (datetime('now')),
      UNIQUE(org_id, code)
    );
    CREATE TABLE IF NOT EXISTS fixed_assets (
      id TEXT PRIMARY KEY,
      org_id TEXT DEFAULT 'org-hq',
      asset_no TEXT NOT NULL,
      name TEXT NOT NULL,
      category_id TEXT REFERENCES fixed_asset_categories(id),
      department_id TEXT REFERENCES departments(id),
      custodian TEXT,
      location TEXT,
      purchase_date TEXT,
      original_value REAL DEFAULT 0,
      residual_rate REAL DEFAULT 0.05,
      useful_life_months INTEGER DEFAULT 60,
      depreciation_method TEXT DEFAULT 'straight_line',
      accumulated_depreciation REAL DEFAULT 0,
      net_value REAL DEFAULT 0,
      status TEXT DEFAULT 'in_use',
      currency TEXT DEFAULT 'CNY',
      notes TEXT,
      created_by TEXT REFERENCES users(id),
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      UNIQUE(org_id, asset_no)
    );
    CREATE TABLE IF NOT EXISTS fixed_asset_depreciations (
      id TEXT PRIMARY KEY,
      org_id TEXT DEFAULT 'org-hq',
      asset_id TEXT REFERENCES fixed_assets(id),
      period TEXT NOT NULL,
      amount REAL DEFAULT 0,
      accumulated_after REAL DEFAULT 0,
      net_value_after REAL DEFAULT 0,
      status TEXT DEFAULT 'posted',
      created_by TEXT REFERENCES users(id),
      created_at TEXT DEFAULT (datetime('now')),
      UNIQUE(asset_id, period)
    );
    CREATE TABLE IF NOT EXISTS fixed_asset_changes (
      id TEXT PRIMARY KEY,
      org_id TEXT DEFAULT 'org-hq',
      asset_id TEXT REFERENCES fixed_assets(id),
      type TEXT NOT NULL,
      change_date TEXT,
      from_department_id TEXT,
      to_department_id TEXT,
      amount REAL DEFAULT 0,
      reason TEXT,
      result TEXT,
      created_by TEXT REFERENCES users(id),
      created_at TEXT DEFAULT (datetime('now'))
    );

    -- ===================== 财务云：财务报表模板 =====================
    CREATE TABLE IF NOT EXISTS report_templates (
      id TEXT PRIMARY KEY,
      org_id TEXT DEFAULT 'org-hq',
      code TEXT NOT NULL,
      name TEXT NOT NULL,
      type TEXT DEFAULT 'custom',
      formula TEXT DEFAULT '[]',
      is_system INTEGER DEFAULT 0,
      created_by TEXT REFERENCES users(id),
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      UNIQUE(org_id, code)
    );

    -- ===================== 财务云：共享任务中心 & 运营 =====================
    CREATE TABLE IF NOT EXISTS shared_tasks (
      id TEXT PRIMARY KEY,
      org_id TEXT DEFAULT 'org-hq',
      task_no TEXT NOT NULL,
      title TEXT NOT NULL,
      type TEXT DEFAULT 'general',
      source_module TEXT,
      source_id TEXT,
      priority TEXT DEFAULT 'medium',
      status TEXT DEFAULT 'pending',
      assignee_id TEXT REFERENCES users(id),
      reviewer_id TEXT REFERENCES users(id),
      amount REAL DEFAULT 0,
      currency TEXT DEFAULT 'CNY',
      due_at TEXT,
      claimed_at TEXT,
      completed_at TEXT,
      payload TEXT DEFAULT '{}',
      notes TEXT,
      created_by TEXT REFERENCES users(id),
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS shared_task_logs (
      id TEXT PRIMARY KEY,
      task_id TEXT REFERENCES shared_tasks(id) ON DELETE CASCADE,
      action TEXT NOT NULL,
      from_status TEXT,
      to_status TEXT,
      operator_id TEXT REFERENCES users(id),
      comment TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS shared_service_catalog (
      id TEXT PRIMARY KEY,
      org_id TEXT DEFAULT 'org-hq',
      code TEXT NOT NULL,
      name TEXT NOT NULL,
      category TEXT,
      sla_hours INTEGER DEFAULT 24,
      description TEXT,
      status TEXT DEFAULT 'active',
      created_at TEXT DEFAULT (datetime('now')),
      UNIQUE(org_id, code)
    );
    CREATE TABLE IF NOT EXISTS shared_knowledge (
      id TEXT PRIMARY KEY,
      org_id TEXT DEFAULT 'org-hq',
      title TEXT NOT NULL,
      category TEXT,
      content TEXT,
      tags TEXT DEFAULT '[]',
      status TEXT DEFAULT 'published',
      created_by TEXT REFERENCES users(id),
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS shared_quality_checks (
      id TEXT PRIMARY KEY,
      org_id TEXT DEFAULT 'org-hq',
      task_id TEXT REFERENCES shared_tasks(id),
      checker_id TEXT REFERENCES users(id),
      score REAL DEFAULT 100,
      result TEXT DEFAULT 'pass',
      issues TEXT,
      checked_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS shared_routing_rules (
      id TEXT PRIMARY KEY,
      org_id TEXT DEFAULT 'org-hq',
      name TEXT NOT NULL,
      condition TEXT DEFAULT '{}',
      target_role TEXT,
      priority INTEGER DEFAULT 10,
      enabled INTEGER DEFAULT 1,
      created_at TEXT DEFAULT (datetime('now'))
    );

    -- ===================== 财务云：数字员工 =====================
    CREATE TABLE IF NOT EXISTS digital_employees (
      id TEXT PRIMARY KEY,
      org_id TEXT DEFAULT 'org-hq',
      code TEXT NOT NULL,
      name TEXT NOT NULL,
      type TEXT DEFAULT 'ai_agent',
      role TEXT,
      skills TEXT DEFAULT '[]',
      status TEXT DEFAULT 'online',
      schedule TEXT,
      description TEXT,
      tasks_completed INTEGER DEFAULT 0,
      success_rate REAL DEFAULT 100,
      last_heartbeat TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      UNIQUE(org_id, code)
    );
    CREATE TABLE IF NOT EXISTS digital_employee_tasks (
      id TEXT PRIMARY KEY,
      org_id TEXT DEFAULT 'org-hq',
      employee_id TEXT REFERENCES digital_employees(id),
      title TEXT NOT NULL,
      type TEXT DEFAULT 'manual',
      status TEXT DEFAULT 'queued',
      input TEXT DEFAULT '{}',
      output TEXT DEFAULT '{}',
      duration_ms INTEGER DEFAULT 0,
      error TEXT,
      started_at TEXT,
      finished_at TEXT,
      created_by TEXT REFERENCES users(id),
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS digital_employee_logs (
      id TEXT PRIMARY KEY,
      org_id TEXT DEFAULT 'org-hq',
      employee_id TEXT REFERENCES digital_employees(id),
      task_id TEXT REFERENCES digital_employee_tasks(id),
      level TEXT DEFAULT 'info',
      message TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );

    -- ===================== 财务云：存货核算 =====================
    CREATE TABLE IF NOT EXISTS inventory_cost_records (
      id TEXT PRIMARY KEY,
      org_id TEXT DEFAULT 'org-hq',
      product_id TEXT REFERENCES products(id),
      period TEXT NOT NULL,
      method TEXT DEFAULT 'moving_average',
      opening_qty REAL DEFAULT 0,
      opening_cost REAL DEFAULT 0,
      in_qty REAL DEFAULT 0,
      in_cost REAL DEFAULT 0,
      out_qty REAL DEFAULT 0,
      out_cost REAL DEFAULT 0,
      closing_qty REAL DEFAULT 0,
      closing_cost REAL DEFAULT 0,
      unit_cost REAL DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now')),
      UNIQUE(org_id, product_id, period)
    );
    CREATE TABLE IF NOT EXISTS inventory_cost_adjustments (
      id TEXT PRIMARY KEY,
      org_id TEXT DEFAULT 'org-hq',
      product_id TEXT REFERENCES products(id),
      period TEXT NOT NULL,
      type TEXT DEFAULT 'adjust',
      amount REAL DEFAULT 0,
      reason TEXT,
      status TEXT DEFAULT 'pending',
      created_by TEXT REFERENCES users(id),
      approved_by TEXT REFERENCES users(id),
      approved_at TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );

    -- ===================== 财务云：费用核算 =====================
    CREATE TABLE IF NOT EXISTS expense_claims (
      id TEXT PRIMARY KEY,
      org_id TEXT DEFAULT 'org-hq',
      claim_no TEXT NOT NULL,
      title TEXT NOT NULL,
      category TEXT DEFAULT 'office',
      applicant_id TEXT REFERENCES users(id),
      department_id TEXT REFERENCES departments(id),
      amount REAL DEFAULT 0,
      currency TEXT DEFAULT 'CNY',
      exchange_rate REAL DEFAULT 1,
      base_amount REAL DEFAULT 0,
      expense_date TEXT,
      status TEXT DEFAULT 'draft',
      approver_id TEXT REFERENCES users(id),
      approved_at TEXT,
      paid_at TEXT,
      payment_method TEXT,
      cost_center TEXT,
      project_id TEXT REFERENCES projects(id),
      description TEXT,
      attachments TEXT DEFAULT '[]',
      created_by TEXT REFERENCES users(id),
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      UNIQUE(org_id, claim_no)
    );
    CREATE TABLE IF NOT EXISTS expense_claim_items (
      id TEXT PRIMARY KEY,
      claim_id TEXT REFERENCES expense_claims(id) ON DELETE CASCADE,
      category TEXT,
      description TEXT,
      amount REAL DEFAULT 0,
      tax_rate REAL DEFAULT 0,
      invoice_no TEXT,
      expense_date TEXT
    );
    CREATE TABLE IF NOT EXISTS expense_budgets (
      id TEXT PRIMARY KEY,
      org_id TEXT DEFAULT 'org-hq',
      department_id TEXT REFERENCES departments(id),
      category TEXT,
      period TEXT NOT NULL,
      budget_amount REAL DEFAULT 0,
      used_amount REAL DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now')),
      UNIQUE(org_id, department_id, category, period)
    );
    CREATE TABLE IF NOT EXISTS expense_allocations (
      id TEXT PRIMARY KEY,
      claim_id TEXT REFERENCES expense_claims(id) ON DELETE CASCADE,
      cost_center TEXT,
      project_id TEXT REFERENCES projects(id),
      ratio REAL DEFAULT 1,
      amount REAL DEFAULT 0
    );

    -- ===================== 财务云：应付管理 =====================
    CREATE TABLE IF NOT EXISTS ap_documents (
      id TEXT PRIMARY KEY,
      org_id TEXT DEFAULT 'org-hq',
      doc_no TEXT NOT NULL,
      supplier_id TEXT REFERENCES suppliers(id),
      type TEXT DEFAULT 'invoice',
      invoice_no TEXT,
      amount REAL DEFAULT 0,
      tax REAL DEFAULT 0,
      total REAL DEFAULT 0,
      currency TEXT DEFAULT 'CNY',
      exchange_rate REAL DEFAULT 1,
      base_total REAL DEFAULT 0,
      paid_amount REAL DEFAULT 0,
      issue_date TEXT,
      due_date TEXT,
      status TEXT DEFAULT 'open',
      notes TEXT,
      created_by TEXT REFERENCES users(id),
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      UNIQUE(org_id, doc_no)
    );
    CREATE TABLE IF NOT EXISTS ap_payments (
      id TEXT PRIMARY KEY,
      org_id TEXT DEFAULT 'org-hq',
      payment_no TEXT NOT NULL,
      supplier_id TEXT REFERENCES suppliers(id),
      amount REAL DEFAULT 0,
      currency TEXT DEFAULT 'CNY',
      exchange_rate REAL DEFAULT 1,
      base_amount REAL DEFAULT 0,
      payment_date TEXT,
      method TEXT DEFAULT 'bank',
      bank_account TEXT,
      status TEXT DEFAULT 'posted',
      notes TEXT,
      created_by TEXT REFERENCES users(id),
      created_at TEXT DEFAULT (datetime('now')),
      UNIQUE(org_id, payment_no)
    );
    CREATE TABLE IF NOT EXISTS ap_payment_allocations (
      id TEXT PRIMARY KEY,
      payment_id TEXT REFERENCES ap_payments(id) ON DELETE CASCADE,
      document_id TEXT REFERENCES ap_documents(id),
      amount REAL DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS ap_reconciliations (
      id TEXT PRIMARY KEY,
      org_id TEXT DEFAULT 'org-hq',
      supplier_id TEXT REFERENCES suppliers(id),
      period TEXT NOT NULL,
      statement_amount REAL DEFAULT 0,
      book_amount REAL DEFAULT 0,
      difference REAL DEFAULT 0,
      status TEXT DEFAULT 'draft',
      notes TEXT,
      created_by TEXT REFERENCES users(id),
      created_at TEXT DEFAULT (datetime('now'))
    );

    -- ===================== 财务云：应收管理 =====================
    CREATE TABLE IF NOT EXISTS ar_documents (
      id TEXT PRIMARY KEY,
      org_id TEXT DEFAULT 'org-hq',
      doc_no TEXT NOT NULL,
      customer_id TEXT REFERENCES customers(id),
      type TEXT DEFAULT 'invoice',
      invoice_no TEXT,
      amount REAL DEFAULT 0,
      tax REAL DEFAULT 0,
      total REAL DEFAULT 0,
      currency TEXT DEFAULT 'CNY',
      exchange_rate REAL DEFAULT 1,
      base_total REAL DEFAULT 0,
      received_amount REAL DEFAULT 0,
      issue_date TEXT,
      due_date TEXT,
      status TEXT DEFAULT 'open',
      notes TEXT,
      created_by TEXT REFERENCES users(id),
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      UNIQUE(org_id, doc_no)
    );
    CREATE TABLE IF NOT EXISTS ar_receipts (
      id TEXT PRIMARY KEY,
      org_id TEXT DEFAULT 'org-hq',
      receipt_no TEXT NOT NULL,
      customer_id TEXT REFERENCES customers(id),
      amount REAL DEFAULT 0,
      currency TEXT DEFAULT 'CNY',
      exchange_rate REAL DEFAULT 1,
      base_amount REAL DEFAULT 0,
      receipt_date TEXT,
      method TEXT DEFAULT 'bank',
      bank_account TEXT,
      status TEXT DEFAULT 'posted',
      notes TEXT,
      created_by TEXT REFERENCES users(id),
      created_at TEXT DEFAULT (datetime('now')),
      UNIQUE(org_id, receipt_no)
    );
    CREATE TABLE IF NOT EXISTS ar_receipt_allocations (
      id TEXT PRIMARY KEY,
      receipt_id TEXT REFERENCES ar_receipts(id) ON DELETE CASCADE,
      document_id TEXT REFERENCES ar_documents(id),
      amount REAL DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS ar_collection_actions (
      id TEXT PRIMARY KEY,
      org_id TEXT DEFAULT 'org-hq',
      document_id TEXT REFERENCES ar_documents(id),
      customer_id TEXT REFERENCES customers(id),
      action_type TEXT DEFAULT 'call',
      result TEXT,
      promised_date TEXT,
      promised_amount REAL DEFAULT 0,
      notes TEXT,
      created_by TEXT REFERENCES users(id),
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS ar_reconciliations (
      id TEXT PRIMARY KEY,
      org_id TEXT DEFAULT 'org-hq',
      customer_id TEXT REFERENCES customers(id),
      period TEXT NOT NULL,
      statement_amount REAL DEFAULT 0,
      book_amount REAL DEFAULT 0,
      difference REAL DEFAULT 0,
      status TEXT DEFAULT 'draft',
      notes TEXT,
      created_by TEXT REFERENCES users(id),
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS ar_write_offs (
      id TEXT PRIMARY KEY,
      org_id TEXT DEFAULT 'org-hq',
      document_id TEXT REFERENCES ar_documents(id),
      customer_id TEXT REFERENCES customers(id),
      amount REAL DEFAULT 0,
      reason TEXT,
      approved_by TEXT REFERENCES users(id),
      created_at TEXT DEFAULT (datetime('now'))
    );

    -- ===================== 财务云：出纳 =====================
    CREATE TABLE IF NOT EXISTS cash_accounts (
      id TEXT PRIMARY KEY,
      org_id TEXT DEFAULT 'org-hq',
      name TEXT NOT NULL,
      account_no TEXT,
      bank_name TEXT,
      type TEXT DEFAULT 'bank',
      currency TEXT DEFAULT 'CNY',
      balance REAL DEFAULT 0,
      status TEXT DEFAULT 'active',
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS cash_transactions (
      id TEXT PRIMARY KEY,
      org_id TEXT DEFAULT 'org-hq',
      txn_no TEXT NOT NULL,
      account_id TEXT REFERENCES cash_accounts(id),
      type TEXT DEFAULT 'receipt',
      amount REAL DEFAULT 0,
      currency TEXT DEFAULT 'CNY',
      exchange_rate REAL DEFAULT 1,
      base_amount REAL DEFAULT 0,
      txn_date TEXT,
      counterparty TEXT,
      method TEXT DEFAULT 'bank',
      reference_type TEXT,
      reference_id TEXT,
      status TEXT DEFAULT 'posted',
      notes TEXT,
      created_by TEXT REFERENCES users(id),
      created_at TEXT DEFAULT (datetime('now')),
      UNIQUE(org_id, txn_no)
    );
    CREATE TABLE IF NOT EXISTS bank_reconciliations (
      id TEXT PRIMARY KEY,
      org_id TEXT DEFAULT 'org-hq',
      account_id TEXT REFERENCES cash_accounts(id),
      period TEXT NOT NULL,
      bank_statement_balance REAL DEFAULT 0,
      book_balance REAL DEFAULT 0,
      difference REAL DEFAULT 0,
      status TEXT DEFAULT 'draft',
      notes TEXT,
      created_by TEXT REFERENCES users(id),
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS bank_reconciliation_items (
      id TEXT PRIMARY KEY,
      reconciliation_id TEXT REFERENCES bank_reconciliations(id) ON DELETE CASCADE,
      transaction_id TEXT REFERENCES cash_transactions(id),
      bank_ref TEXT,
      amount REAL DEFAULT 0,
      matched INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS cash_notes (
      id TEXT PRIMARY KEY,
      org_id TEXT DEFAULT 'org-hq',
      note_no TEXT NOT NULL,
      type TEXT DEFAULT 'receipt',
      account_id TEXT REFERENCES cash_accounts(id),
      amount REAL DEFAULT 0,
      currency TEXT DEFAULT 'CNY',
      issue_date TEXT,
      due_date TEXT,
      drawer TEXT,
      payee TEXT,
      status TEXT DEFAULT 'received',
      notes TEXT,
      created_by TEXT REFERENCES users(id),
      created_at TEXT DEFAULT (datetime('now')),
      UNIQUE(org_id, note_no)
    );
  `);

  // 默认组织与币种（幂等，兼容已有库）
  db.exec(`
    INSERT OR IGNORE INTO organizations (id, code, name, short_name, tax_no, address, phone, base_currency)
    VALUES ('org-hq', 'HQ', 'ERPPlus 科技有限公司', '总部', '91310000MA1FL0001X', '上海市浦东新区张江高科技园区', '021-58880001', 'CNY');
    INSERT OR IGNORE INTO organizations (id, code, name, short_name, tax_no, address, phone, base_currency)
    VALUES ('org-east', 'EAST', 'ERPPlus 华东分公司', '华东分公司', '91320100MA1FL0002Y', '江苏省南京市建邺区江东中路', '025-86660002', 'CNY');
    INSERT OR IGNORE INTO currencies (code, name, symbol, rate_to_base, is_base) VALUES
      ('CNY', '人民币', '¥', 1, 1),
      ('USD', '美元', '$', 7.20, 0),
      ('EUR', '欧元', '€', 7.80, 0),
      ('HKD', '港币', 'HK$', 0.92, 0),
      ('JPY', '日元', '¥', 0.048, 0);
  `);

  // 添加高频查询索引（IF NOT EXISTS 保证幂等）
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_users_username ON users(username);
    CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
    CREATE INDEX IF NOT EXISTS idx_users_role_id ON users(role_id);
    CREATE INDEX IF NOT EXISTS idx_users_department_id ON users(department_id);
    CREATE INDEX IF NOT EXISTS idx_users_status ON users(status);
    CREATE INDEX IF NOT EXISTS idx_employees_employee_no ON employees(employee_no);
    CREATE INDEX IF NOT EXISTS idx_employees_department_id ON employees(department_id);
    CREATE INDEX IF NOT EXISTS idx_employees_status ON employees(status);
    -- 复合索引：列表按"部门筛选 + 工号排序"，用 (department_id, employee_no) 一条索引
    -- 同时覆盖 WHERE 与 ORDER BY，消除排序所需的临时 B-tree
    CREATE INDEX IF NOT EXISTS idx_employees_department_no ON employees(department_id, employee_no);
    CREATE INDEX IF NOT EXISTS idx_sales_leads_stage ON sales_leads(stage);
    CREATE INDEX IF NOT EXISTS idx_sales_leads_customer_id ON sales_leads(customer_id);
    CREATE INDEX IF NOT EXISTS idx_sales_leads_owner_id ON sales_leads(owner_id);
    CREATE INDEX IF NOT EXISTS idx_service_requests_status ON service_requests(status);
    CREATE INDEX IF NOT EXISTS idx_service_requests_customer_id ON service_requests(customer_id);
    CREATE INDEX IF NOT EXISTS idx_customers_status ON customers(status);
    -- 复合索引：客户列表与"Top 客户"均按 annual_value 排序，补 (annual_value DESC)
    -- 覆盖无筛选时 ORDER BY annual_value DESC 的纯表扫描 + 临时 B-tree
    CREATE INDEX IF NOT EXISTS idx_customers_annual_value ON customers(annual_value DESC);
    CREATE INDEX IF NOT EXISTS idx_products_status ON products(status);
    CREATE INDEX IF NOT EXISTS idx_products_category ON products(category);
    -- 复合索引：产品列表按 category 筛选 + code 排序
    CREATE INDEX IF NOT EXISTS idx_products_category_code ON products(category, code);
    CREATE INDEX IF NOT EXISTS idx_purchase_orders_status ON purchase_orders(status);
    -- 销售订单索引：列表按状态+创建时间排序，详情按订单查明细
    CREATE INDEX IF NOT EXISTS idx_sales_orders_status ON sales_orders(status);
    CREATE INDEX IF NOT EXISTS idx_sales_orders_customer ON sales_orders(customer_id);
    CREATE INDEX IF NOT EXISTS idx_sales_orders_created ON sales_orders(created_at);
    CREATE INDEX IF NOT EXISTS idx_sales_orders_created_by ON sales_orders(created_by);
    -- 复合索引：销售单列表按状态筛选 + 创建时间倒序，一条索引覆盖 WHERE 与 ORDER BY
    CREATE INDEX IF NOT EXISTS idx_sales_orders_status_created ON sales_orders(status, created_at);
    CREATE INDEX IF NOT EXISTS idx_sales_order_items_order ON sales_order_items(order_id);
    CREATE INDEX IF NOT EXISTS idx_sales_order_items_product ON sales_order_items(product_id);
    CREATE INDEX IF NOT EXISTS idx_invoices_status ON invoices(status);
    CREATE INDEX IF NOT EXISTS idx_invoices_type ON invoices(type);
    CREATE INDEX IF NOT EXISTS idx_invoices_due_date ON invoices(due_date);
    -- 复合索引：发票列表无筛选时按 created_at 倒序，补单列 created_at 消除纯表扫描
    CREATE INDEX IF NOT EXISTS idx_invoices_created ON invoices(created_at);
    -- 复合索引：发票列表按 type 筛选 + created_at 排序。
    -- 注意列顺序为 (type, created_at) 而非 (type, status, created_at)：
    -- status!='paid' 是不等值条件，在复合索引中会截断其后列的排序能力，
    -- 导致 ORDER BY 仍需临时 B-tree。改为 (type, created_at) 后 type 等值匹配
    -- 后 created_at 自然有序，配合 LIMIT 可提前终止，消除排序开销。
    CREATE INDEX IF NOT EXISTS idx_invoices_type_created ON invoices(type, created_at);
    CREATE INDEX IF NOT EXISTS idx_tasks_project_id ON tasks(project_id);
    CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status);
    CREATE INDEX IF NOT EXISTS idx_tasks_assignee_id ON tasks(assignee_id);
    CREATE INDEX IF NOT EXISTS idx_notifications_user_id ON notifications(user_id);
    CREATE INDEX IF NOT EXISTS idx_notifications_is_read ON notifications(is_read);
    CREATE INDEX IF NOT EXISTS idx_vouchers_status ON vouchers(status);
    CREATE INDEX IF NOT EXISTS idx_vouchers_date ON vouchers(date);
    CREATE INDEX IF NOT EXISTS idx_job_postings_status ON job_postings(status);
    CREATE INDEX IF NOT EXISTS idx_projects_status ON projects(status);
    CREATE INDEX IF NOT EXISTS idx_inventory_tx_product_id ON inventory_transactions(product_id);
    CREATE INDEX IF NOT EXISTS idx_audit_logs_user_id ON audit_logs(user_id);
    CREATE INDEX IF NOT EXISTS idx_audit_logs_module ON audit_logs(module);
    CREATE INDEX IF NOT EXISTS idx_api_logs_user_id ON api_logs(user_id);
    CREATE INDEX IF NOT EXISTS idx_api_logs_path ON api_logs(path);
    CREATE INDEX IF NOT EXISTS idx_api_logs_created_at ON api_logs(created_at);
    CREATE INDEX IF NOT EXISTS idx_login_logs_user_id ON login_logs(user_id);
    CREATE INDEX IF NOT EXISTS idx_login_logs_username ON login_logs(username);
    CREATE INDEX IF NOT EXISTS idx_login_logs_status ON login_logs(status);
    CREATE INDEX IF NOT EXISTS idx_announcements_status ON announcements(status);
    CREATE INDEX IF NOT EXISTS idx_system_configs_key ON system_configs(config_key);
    CREATE INDEX IF NOT EXISTS idx_gl_periods_org ON gl_periods(org_id, period);
    CREATE INDEX IF NOT EXISTS idx_fixed_assets_org ON fixed_assets(org_id, status);
    CREATE INDEX IF NOT EXISTS idx_fixed_asset_dep_asset ON fixed_asset_depreciations(asset_id, period);
    CREATE INDEX IF NOT EXISTS idx_shared_tasks_org_status ON shared_tasks(org_id, status);
    CREATE INDEX IF NOT EXISTS idx_shared_tasks_assignee ON shared_tasks(assignee_id);
    CREATE INDEX IF NOT EXISTS idx_shared_task_logs_task ON shared_task_logs(task_id);
    CREATE INDEX IF NOT EXISTS idx_digital_employees_org ON digital_employees(org_id, status);
    CREATE INDEX IF NOT EXISTS idx_digital_employee_tasks_emp ON digital_employee_tasks(employee_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_inventory_cost_org_period ON inventory_cost_records(org_id, period);
    CREATE INDEX IF NOT EXISTS idx_expense_claims_org_status ON expense_claims(org_id, status);
    CREATE INDEX IF NOT EXISTS idx_ap_documents_org_status ON ap_documents(org_id, status);
    CREATE INDEX IF NOT EXISTS idx_ar_documents_org_status ON ar_documents(org_id, status);
    CREATE INDEX IF NOT EXISTS idx_cash_accounts_org ON cash_accounts(org_id, status);
    CREATE INDEX IF NOT EXISTS idx_cash_transactions_org_date ON cash_transactions(org_id, txn_date);
  `)
  console.log('索引创建完成');

  // 数据库迁移：为已有表补缺失的列
  const tableInfo = (table) => {
    try { return db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name); } catch { return []; }
  };
  const addColIfMissing = (table, col) => {
    // 白名单验证表名和列名，防止SQL注入
    const validTables = ['suppliers', 'job_postings', 'invoices', 'customers', 'products', 
                         'users', 'employees', 'departments', 'roles', 'projects', 'tasks',
                         'purchase_orders', 'purchase_order_items', 'inventory_transactions',
                         'sales_orders', 'sales_order_items',
                         'accounts', 'vouchers', 'voucher_items', 'sales_leads', 'service_requests',
                         'candidates', 'job_postings', 'audit_logs', 'notifications', 
                         'performance_reviews', 'trainings'];
    const validCols = ['updated_at', 'created_at', 'deleted_at', 'status', 'version'];
    
    if (!validTables.includes(table)) {
      console.error(`  迁移失败: 无效的表名 ${table}`);
      return;
    }
    if (!validCols.includes(col) && !/^[a-z_][a-z0-9_]*$/i.test(col)) {
      console.error(`  迁移失败: 无效的列名 ${col}`);
      return;
    }
    
    if (!tableInfo(table).includes(col)) {
      db.prepare(`ALTER TABLE "${table}" ADD COLUMN "${col}" TEXT DEFAULT ''`).run();
      console.log(`  迁移: ${table} 添加 ${col} 列`);
    }
  };
  addColIfMissing('suppliers', 'updated_at');
  addColIfMissing('job_postings', 'updated_at');
  addColIfMissing('invoices', 'updated_at');

  // 多组织 / 多币种迁移：新增列均带默认值，兼容旧库与测试直接插入
  const addColumn = (table, col, ddl) => {
    if (!/^[a-z_][a-z0-9_]*$/i.test(table) || !/^[a-z_][a-z0-9_]*$/i.test(col)) return;
    if (!tableInfo(table).includes(col)) {
      db.prepare(`ALTER TABLE "${table}" ADD COLUMN "${col}" ${ddl}`).run();
      console.log(`  迁移: ${table} 添加 ${col} 列`);
    }
  };
  const orgTables = ['users', 'customers', 'suppliers', 'products', 'sales_orders', 'purchase_orders',
    'invoices', 'vouchers', 'projects', 'sales_leads', 'service_requests'];
  for (const table of orgTables) addColumn(table, 'org_id', "TEXT DEFAULT 'org-hq'");
  // 组织发展云：集团组织层级字段（幂等迁移）
  addColumn('organizations', 'parent_id', 'TEXT');
  addColumn('organizations', 'org_type', "TEXT DEFAULT 'company'");
  addColumn('organizations', 'level', 'INTEGER DEFAULT 1');
  addColumn('organizations', 'path', 'TEXT');
  addColumn('organizations', 'leader_id', 'TEXT');
  addColumn('organizations', 'effective_from', 'TEXT');
  addColumn('organizations', 'effective_to', 'TEXT');
  addColumn('organizations', 'sort_order', 'INTEGER DEFAULT 0');
  addColumn('organizations', 'description', 'TEXT');
  // 核心人力云：员工扩展字段（幂等迁移）
  addColumn('employees', 'org_id', "TEXT DEFAULT 'org-hq'");
  addColumn('employees', 'employment_type', "TEXT DEFAULT 'employee'");
  addColumn('employees', 'employment_status', "TEXT DEFAULT 'active'");
  addColumn('employees', 'assignment_type', "TEXT DEFAULT 'primary'");
  addColumn('employees', 'assignment_status', "TEXT DEFAULT 'active'");
  addColumn('employees', 'legal_entity_id', 'TEXT');
  addColumn('employees', 'employer_unit_id', 'TEXT');
  addColumn('employees', 'employee_group', 'TEXT');
  addColumn('employees', 'nationality', "TEXT DEFAULT '中国'");
  addColumn('employees', 'work_location', 'TEXT');
  addColumn('employees', 'probation_end_date', 'TEXT');
  addColumn('employees', 'regularization_date', 'TEXT');
  addColumn('employees', 'leave_date', 'TEXT');
  addColumn('employees', 'leave_reason', 'TEXT');
  addColumn('employees', 'contract_start', 'TEXT');
  addColumn('employees', 'contract_no', 'TEXT');
  addColumn('employees', 'contract_status', 'TEXT');
  addColumn('employees', 'education', 'TEXT');
  addColumn('employees', 'marital_status', 'TEXT');
  addColumn('employees', 'bank_account', 'TEXT');
  addColumn('employees', 'emergency_contact_phone', 'TEXT');
  // 生产加固：登录失败锁定、请求追踪、Webhook 重试队列（幂等迁移）
  addColumn('users', 'failed_login_attempts', 'INTEGER DEFAULT 0');
  addColumn('users', 'locked_until', 'TEXT');
  addColumn('audit_logs', 'request_id', 'TEXT');
  addColumn('api_logs', 'request_id', 'TEXT');
  addColumn('login_logs', 'request_id', 'TEXT');
  addColumn('webhook_deliveries', 'next_retry_at', 'TEXT');
  addColumn('webhook_deliveries', 'last_error', 'TEXT');
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_audit_logs_request_id ON audit_logs(request_id);
    CREATE INDEX IF NOT EXISTS idx_api_logs_request_id ON api_logs(request_id);
    CREATE INDEX IF NOT EXISTS idx_login_logs_request_id ON login_logs(request_id);
    CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_retry ON webhook_deliveries(status, next_retry_at);
  `);
  // 分库分表：高频日志表写入租户 + 月份分片键（幂等迁移）
  addColumn('org_change_logs', 'shard_key', 'TEXT');
  addColumn('hr_employment_changes', 'shard_key', 'TEXT');
  db.prepare("UPDATE org_change_logs SET shard_key = COALESCE(org_id, 'org-hq') || ':' || substr(COALESCE(effective_date, created_at, datetime('now')), 1, 7) WHERE shard_key IS NULL OR shard_key = ''").run();
  db.prepare("UPDATE hr_employment_changes SET shard_key = COALESCE(org_id, 'org-hq') || ':' || substr(COALESCE(effective_date, created_at, datetime('now')), 1, 7) WHERE shard_key IS NULL OR shard_key = ''").run();
  for (const table of ['invoices', 'sales_orders', 'purchase_orders']) {
    addColumn(table, 'currency', "TEXT DEFAULT 'CNY'");
    addColumn(table, 'exchange_rate', 'REAL DEFAULT 1');
    addColumn(table, 'base_total', 'REAL DEFAULT 0');
  }
  db.prepare("UPDATE invoices SET base_total = total WHERE base_total IS NULL OR base_total = 0").run();
  db.prepare("UPDATE sales_orders SET base_total = total_amount WHERE base_total IS NULL OR base_total = 0").run();
  db.prepare("UPDATE purchase_orders SET base_total = total_amount WHERE base_total IS NULL OR base_total = 0").run();

  // 为已有用户补默认组织成员关系；管理员与张伟同时具备华东分公司权限
  db.prepare(`INSERT OR IGNORE INTO user_organizations (user_id, org_id, is_default)
    SELECT id, COALESCE(org_id, 'org-hq'), 1 FROM users`).run();
  db.prepare(`INSERT OR IGNORE INTO user_organizations (user_id, org_id, is_default)
    SELECT id, 'org-east', 0 FROM users WHERE username IN ('admin', 'zhangwei')`).run();

  db.exec(`
    -- 客户/供应商/产品表不建单独 org_id 索引：小表全表扫描足够快，
    -- 且避免 SQLite 对无 ORDER BY 的 LIMIT 1 查询走 org_id 索引时优先返回非默认组织数据
    DROP INDEX IF EXISTS idx_customers_org;
    DROP INDEX IF EXISTS idx_suppliers_org;
    DROP INDEX IF EXISTS idx_products_org;
    CREATE INDEX IF NOT EXISTS idx_sales_orders_org ON sales_orders(org_id);
    CREATE INDEX IF NOT EXISTS idx_purchase_orders_org ON purchase_orders(org_id);
    CREATE INDEX IF NOT EXISTS idx_invoices_org ON invoices(org_id);
    CREATE INDEX IF NOT EXISTS idx_vouchers_org ON vouchers(org_id);
    CREATE INDEX IF NOT EXISTS idx_projects_org ON projects(org_id);
    CREATE INDEX IF NOT EXISTS idx_sales_leads_org ON sales_leads(org_id);
    CREATE INDEX IF NOT EXISTS idx_service_requests_org ON service_requests(org_id);

    -- 云业务高频查询复合索引（租户 + 状态 + 时间/到期日）
    CREATE INDEX IF NOT EXISTS idx_hr_onboarding_org_status_date ON hr_onboarding(org_id, status, planned_hire_date);
    CREATE INDEX IF NOT EXISTS idx_hr_probation_org_status_end ON hr_probation(org_id, status, probation_end);
    CREATE INDEX IF NOT EXISTS idx_hr_transfers_org_status_date ON hr_transfers(org_id, status, effective_date);
    CREATE INDEX IF NOT EXISTS idx_hr_secondments_org_status_start ON hr_secondments(org_id, status, start_date);
    CREATE INDEX IF NOT EXISTS idx_hr_contracts_org_status_end ON hr_contracts(org_id, status, end_date);
    CREATE INDEX IF NOT EXISTS idx_hr_offboarding_org_status_date ON hr_offboarding(org_id, status, last_working_date);
    CREATE INDEX IF NOT EXISTS idx_hr_self_service_org_user_status ON hr_self_service_requests(org_id, user_id, status);
    CREATE INDEX IF NOT EXISTS idx_hr_self_service_org_status_created ON hr_self_service_requests(org_id, status, created_at);
    CREATE INDEX IF NOT EXISTS idx_hr_info_changes_org_emp_status ON hr_employee_info_changes(org_id, employee_id, status);
    CREATE INDEX IF NOT EXISTS idx_hr_risk_events_org_status_severity ON hr_risk_events(org_id, status, severity);
    CREATE INDEX IF NOT EXISTS idx_vouchers_org_status_date ON vouchers(org_id, status, date);
    CREATE INDEX IF NOT EXISTS idx_fixed_assets_org_category ON fixed_assets(org_id, category_id, status);
    CREATE INDEX IF NOT EXISTS idx_shared_tasks_org_priority ON shared_tasks(org_id, status, priority, created_at);
    CREATE INDEX IF NOT EXISTS idx_expense_claims_org_created ON expense_claims(org_id, status, created_at);
    CREATE INDEX IF NOT EXISTS idx_ap_documents_org_due ON ap_documents(org_id, status, due_date);
    CREATE INDEX IF NOT EXISTS idx_ar_documents_org_due ON ar_documents(org_id, status, due_date);
    CREATE INDEX IF NOT EXISTS idx_cash_transactions_org_account_date ON cash_transactions(org_id, account_id, txn_date);
    CREATE INDEX IF NOT EXISTS idx_org_units_org_type_status ON org_units(org_id, unit_type, status);
    CREATE INDEX IF NOT EXISTS idx_assignments_org_user_status ON employee_org_assignments(org_id, user_id, status);
    CREATE INDEX IF NOT EXISTS idx_matrix_relations_org_user_status ON matrix_relations(org_id, user_id, status);
    CREATE INDEX IF NOT EXISTS idx_headcount_plans_org_year_unit ON headcount_plans(org_id, year, org_unit_id);
    CREATE INDEX IF NOT EXISTS idx_org_change_logs_org_created ON org_change_logs(org_id, created_at);
  `);

  // 运营协同云：生产、物流、协同工作流、开放集成、合规风控（幂等补表）
  require('./schema-operations').initOperationsSchema(db);

  console.log('数据库初始化完成');
}

module.exports = { initDatabase };
