/**
 * 运营协同云数据表：生产、物流、协同工作流、开放集成、合规风控。
 * 全部使用 IF NOT EXISTS，保证旧库启动时幂等补表。
 */
function initOperationsSchema(db) {
  db.exec(`
    -- ===================== 生产管理 =====================
    CREATE TABLE IF NOT EXISTS production_plans (
      id TEXT PRIMARY KEY,
      org_id TEXT DEFAULT 'org-hq',
      plan_no TEXT NOT NULL,
      product_id TEXT REFERENCES products(id),
      product_name TEXT,
      planned_qty REAL DEFAULT 0,
      completed_qty REAL DEFAULT 0,
      workshop TEXT,
      start_date TEXT,
      end_date TEXT,
      status TEXT DEFAULT 'planned',
      notes TEXT,
      created_by TEXT REFERENCES users(id),
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      UNIQUE(org_id, plan_no)
    );
    CREATE TABLE IF NOT EXISTS work_orders (
      id TEXT PRIMARY KEY,
      org_id TEXT DEFAULT 'org-hq',
      order_no TEXT NOT NULL,
      plan_id TEXT REFERENCES production_plans(id),
      product_id TEXT REFERENCES products(id),
      product_name TEXT,
      quantity REAL DEFAULT 0,
      completed_qty REAL DEFAULT 0,
      workshop TEXT,
      assignee_id TEXT REFERENCES users(id),
      priority TEXT DEFAULT 'normal',
      status TEXT DEFAULT 'pending',
      start_date TEXT,
      due_date TEXT,
      completed_at TEXT,
      notes TEXT,
      created_by TEXT REFERENCES users(id),
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      UNIQUE(org_id, order_no)
    );
    CREATE TABLE IF NOT EXISTS quality_inspections (
      id TEXT PRIMARY KEY,
      org_id TEXT DEFAULT 'org-hq',
      inspection_no TEXT NOT NULL,
      work_order_id TEXT REFERENCES work_orders(id),
      product_id TEXT REFERENCES products(id),
      product_name TEXT,
      batch_no TEXT,
      inspection_type TEXT DEFAULT 'process',
      sample_qty REAL DEFAULT 0,
      qualified_qty REAL DEFAULT 0,
      defect_qty REAL DEFAULT 0,
      result TEXT DEFAULT 'pending',
      inspector_id TEXT REFERENCES users(id),
      inspected_at TEXT,
      notes TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      UNIQUE(org_id, inspection_no)
    );

    -- ===================== 物流管理 =====================
    CREATE TABLE IF NOT EXISTS logistics_shipments (
      id TEXT PRIMARY KEY,
      org_id TEXT DEFAULT 'org-hq',
      shipment_no TEXT NOT NULL,
      sales_order_id TEXT REFERENCES sales_orders(id),
      customer_id TEXT REFERENCES customers(id),
      customer_name TEXT,
      carrier TEXT,
      tracking_no TEXT,
      origin TEXT,
      destination TEXT,
      ship_date TEXT,
      expected_date TEXT,
      delivered_at TEXT,
      status TEXT DEFAULT 'pending',
      freight_cost REAL DEFAULT 0,
      notes TEXT,
      created_by TEXT REFERENCES users(id),
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      UNIQUE(org_id, shipment_no)
    );
    CREATE TABLE IF NOT EXISTS logistics_shipment_items (
      id TEXT PRIMARY KEY,
      shipment_id TEXT REFERENCES logistics_shipments(id) ON DELETE CASCADE,
      product_id TEXT REFERENCES products(id),
      product_name TEXT,
      quantity REAL DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS logistics_tracking_events (
      id TEXT PRIMARY KEY,
      shipment_id TEXT REFERENCES logistics_shipments(id) ON DELETE CASCADE,
      event_time TEXT,
      location TEXT,
      status TEXT,
      description TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );

    -- ===================== 协同与工作流 =====================
    CREATE TABLE IF NOT EXISTS collab_tasks (
      id TEXT PRIMARY KEY,
      org_id TEXT DEFAULT 'org-hq',
      title TEXT NOT NULL,
      description TEXT,
      project_id TEXT REFERENCES projects(id),
      assignee_id TEXT REFERENCES users(id),
      creator_id TEXT REFERENCES users(id),
      priority TEXT DEFAULT 'normal',
      status TEXT DEFAULT 'todo',
      due_date TEXT,
      completed_at TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS collab_documents (
      id TEXT PRIMARY KEY,
      org_id TEXT DEFAULT 'org-hq',
      title TEXT NOT NULL,
      category TEXT DEFAULT 'general',
      content TEXT,
      version INTEGER DEFAULT 1,
      status TEXT DEFAULT 'draft',
      owner_id TEXT REFERENCES users(id),
      shared_with TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS workflow_definitions (
      id TEXT PRIMARY KEY,
      org_id TEXT DEFAULT 'org-hq',
      name TEXT NOT NULL,
      module TEXT,
      description TEXT,
      steps_json TEXT DEFAULT '[]',
      status TEXT DEFAULT 'active',
      created_by TEXT REFERENCES users(id),
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS workflow_instances (
      id TEXT PRIMARY KEY,
      org_id TEXT DEFAULT 'org-hq',
      definition_id TEXT REFERENCES workflow_definitions(id),
      title TEXT NOT NULL,
      business_type TEXT,
      business_id TEXT,
      applicant_id TEXT REFERENCES users(id),
      current_step INTEGER DEFAULT 0,
      status TEXT DEFAULT 'pending',
      payload_json TEXT DEFAULT '{}',
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS workflow_actions (
      id TEXT PRIMARY KEY,
      instance_id TEXT REFERENCES workflow_instances(id) ON DELETE CASCADE,
      step_index INTEGER DEFAULT 0,
      step_name TEXT,
      action TEXT,
      actor_id TEXT REFERENCES users(id),
      comment TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );

    -- ===================== 集成与开放平台 =====================
    CREATE TABLE IF NOT EXISTS api_clients (
      id TEXT PRIMARY KEY,
      org_id TEXT DEFAULT 'org-hq',
      name TEXT NOT NULL,
      client_id TEXT NOT NULL UNIQUE,
      secret_hash TEXT NOT NULL,
      secret_prefix TEXT,
      scopes TEXT DEFAULT '[]',
      rate_limit INTEGER DEFAULT 60,
      status TEXT DEFAULT 'active',
      last_used_at TEXT,
      expires_at TEXT,
      created_by TEXT REFERENCES users(id),
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS integration_connectors (
      id TEXT PRIMARY KEY,
      org_id TEXT DEFAULT 'org-hq',
      name TEXT NOT NULL,
      type TEXT DEFAULT 'erp',
      provider TEXT,
      endpoint TEXT,
      auth_type TEXT DEFAULT 'api_key',
      config_json TEXT DEFAULT '{}',
      status TEXT DEFAULT 'active',
      last_sync_at TEXT,
      created_by TEXT REFERENCES users(id),
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS custom_fields (
      id TEXT PRIMARY KEY,
      org_id TEXT DEFAULT 'org-hq',
      entity_type TEXT NOT NULL,
      field_key TEXT NOT NULL,
      label TEXT NOT NULL,
      field_type TEXT DEFAULT 'text',
      options_json TEXT DEFAULT '[]',
      required INTEGER DEFAULT 0,
      enabled INTEGER DEFAULT 1,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      UNIQUE(org_id, entity_type, field_key)
    );
    CREATE TABLE IF NOT EXISTS custom_forms (
      id TEXT PRIMARY KEY,
      org_id TEXT DEFAULT 'org-hq',
      name TEXT NOT NULL,
      entity_type TEXT,
      fields_json TEXT DEFAULT '[]',
      status TEXT DEFAULT 'draft',
      created_by TEXT REFERENCES users(id),
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );

    -- ===================== 合规与风控 =====================
    CREATE TABLE IF NOT EXISTS compliance_policies (
      id TEXT PRIMARY KEY,
      org_id TEXT DEFAULT 'org-hq',
      title TEXT NOT NULL,
      category TEXT DEFAULT 'internal',
      regulation TEXT,
      description TEXT,
      owner_id TEXT REFERENCES users(id),
      effective_date TEXT,
      review_date TEXT,
      status TEXT DEFAULT 'active',
      risk_level TEXT DEFAULT 'medium',
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS risk_assessments (
      id TEXT PRIMARY KEY,
      org_id TEXT DEFAULT 'org-hq',
      title TEXT NOT NULL,
      department_id TEXT REFERENCES departments(id),
      category TEXT,
      likelihood INTEGER DEFAULT 3,
      impact INTEGER DEFAULT 3,
      risk_score INTEGER DEFAULT 9,
      level TEXT DEFAULT 'medium',
      owner_id TEXT REFERENCES users(id),
      mitigation TEXT,
      status TEXT DEFAULT 'open',
      assessed_at TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS compliance_checks (
      id TEXT PRIMARY KEY,
      org_id TEXT DEFAULT 'org-hq',
      policy_id TEXT REFERENCES compliance_policies(id),
      title TEXT NOT NULL,
      check_date TEXT,
      result TEXT DEFAULT 'pending',
      findings TEXT,
      rectification TEXT,
      status TEXT DEFAULT 'open',
      inspector_id TEXT REFERENCES users(id),
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_production_plans_org_status ON production_plans(org_id, status);
    CREATE INDEX IF NOT EXISTS idx_work_orders_org_status_due ON work_orders(org_id, status, due_date);
    CREATE INDEX IF NOT EXISTS idx_quality_inspections_org_result ON quality_inspections(org_id, result);
    CREATE INDEX IF NOT EXISTS idx_logistics_shipments_org_status ON logistics_shipments(org_id, status);
    CREATE INDEX IF NOT EXISTS idx_logistics_items_shipment ON logistics_shipment_items(shipment_id);
    CREATE INDEX IF NOT EXISTS idx_logistics_events_shipment ON logistics_tracking_events(shipment_id, event_time);
    CREATE INDEX IF NOT EXISTS idx_collab_tasks_org_status ON collab_tasks(org_id, status, due_date);
    CREATE INDEX IF NOT EXISTS idx_collab_docs_org_status ON collab_documents(org_id, status);
    CREATE INDEX IF NOT EXISTS idx_workflow_instances_org_status ON workflow_instances(org_id, status);
    CREATE INDEX IF NOT EXISTS idx_workflow_actions_instance ON workflow_actions(instance_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_api_clients_org_status ON api_clients(org_id, status);
    CREATE INDEX IF NOT EXISTS idx_integration_connectors_org_status ON integration_connectors(org_id, status);
    CREATE INDEX IF NOT EXISTS idx_custom_fields_org_entity ON custom_fields(org_id, entity_type);
    CREATE INDEX IF NOT EXISTS idx_compliance_policies_org_status ON compliance_policies(org_id, status);
    CREATE INDEX IF NOT EXISTS idx_risk_assessments_org_level ON risk_assessments(org_id, level, status);
    CREATE INDEX IF NOT EXISTS idx_compliance_checks_org_status ON compliance_checks(org_id, status);
  `);
}

module.exports = { initOperationsSchema };
