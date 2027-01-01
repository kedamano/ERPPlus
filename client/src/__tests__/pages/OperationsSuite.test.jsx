import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import OperationsSuitePage, { OPERATIONS_MODULES } from '@/pages/OperationsSuite'
import { AuthContext } from '@/App'
import api from '@/utils/api'

const product = { id: 'p1', code: 'PRD001', name: '智能传感器模块A型' }
const user = { id: 'u1', username: 'admin', full_name: '系统管理员' }
const customer = { id: 'c1', name: '格力电器股份有限公司' }

vi.mock('@/utils/api', () => ({
  default: {
    get: vi.fn((url) => {
      if (url === '/operations/production/summary') return Promise.resolve({
        plans: { total: 3, in_progress: 1, completed: 1, planned_qty: 850, completed_qty: 520 },
        orders: { total: 4, pending: 1, in_progress: 1, completed: 1, paused: 1, overdue: 1 },
        quality: { total: 3, passed: 2, failed: 1, sample_qty: 160, qualified_qty: 154, pass_rate: 96.25 },
        workshops: [{ workshop: '一号装配车间', orders: 2, quantity: 350, completed_qty: 120 }],
        recent_orders: [{ id: 'w1', order_no: 'WO2026001', product_name: product.name, workshop: '一号装配车间', status: 'in_progress', quantity: 200, completed_qty: 120, due_date: '2027-01-10' }],
      })
      if (url === '/operations/production/plans?limit=100') return Promise.resolve({ data: [{ id: 'pl1', plan_no: 'PP2026001', product_name: product.name, workshop: '一号装配车间', planned_qty: 500, completed_qty: 320, progress: 64, status: 'in_progress', end_date: '2027-01-20' }], total: 1 })
      if (url === '/operations/production/work-orders?limit=100') return Promise.resolve({ data: [{ id: 'w1', order_no: 'WO2026001', product_name: product.name, plan_no: 'PP2026001', workshop: '一号装配车间', assignee_name: '赵明', quantity: 200, completed_qty: 120, progress: 60, status: 'in_progress', priority: 'high', due_date: '2027-01-10' }], total: 1 })
      if (url === '/operations/production/quality?limit=100') return Promise.resolve({ data: [{ id: 'q1', inspection_no: 'QI2026001', product_name: product.name, order_no: 'WO2026001', batch_no: 'B001', inspection_type: 'process', sample_qty: 50, qualified_qty: 48, pass_rate: 96, result: 'pass', inspected_at: '2027-01-01' }], total: 1 })
      if (url === '/operations/logistics/summary') return Promise.resolve({ total: 3, pending: 1, in_transit: 1, delivered: 1, exception: 0, freight_cost: 5290, on_time_rate: 100, carriers: [{ carrier: '顺丰速运', shipments: 1, freight_cost: 1860 }], recent: [{ id: 's1', shipment_no: 'SH2026001', customer_name: customer.name, origin: '上海仓', destination: '珠海', status: 'in_transit', carrier: '顺丰速运' }] })
      if (url === '/operations/logistics/shipments?limit=100') return Promise.resolve({ data: [{ id: 's1', shipment_no: 'SH2026001', customer_name: customer.name, carrier: '顺丰速运', tracking_no: 'SF001', destination: '珠海', ship_date: '2027-01-01', expected_date: '2027-01-05', status: 'in_transit', freight_cost: 1860 }], total: 1 })
      if (url === '/operations/collaboration/summary') return Promise.resolve({ tasks: { total: 4, todo: 1, in_progress: 1, done: 1, blocked: 1, overdue: 1 }, documents: { total: 3, published: 2, draft: 1 }, workflows: { total: 3, pending: 2, approved: 1, rejected: 0 }, recent_tasks: [{ id: 't1', title: '完成工艺文件评审', status: 'in_progress', priority: 'high', assignee_name: '赵明', project_name: '智能工厂', due_date: '2027-01-05' }], pending_approvals: [{ id: 'i1', title: '差旅费报销', definition_name: '费用报销审批', applicant_name: '陈军' }] })
      if (url === '/operations/collaboration/tasks?limit=100') return Promise.resolve({ data: [{ id: 't1', title: '完成工艺文件评审', status: 'in_progress', priority: 'high', assignee_name: '赵明', project_name: '智能工厂', due_date: '2027-01-05' }], total: 1 })
      if (url === '/operations/collaboration/documents?limit=100') return Promise.resolve({ data: [{ id: 'd1', title: '生产异常处理SOP', category: 'process', content: '异常处理流程', version: 2, status: 'published', owner_name: '张伟', updated_at: '2027-01-01 10:00:00' }], total: 1 })
      if (url === '/operations/collaboration/workflows') return Promise.resolve({ data: [{ id: 'wf1', name: '费用报销审批', module: 'finance', steps: [{ name: '部门负责人审批' }], instance_count: 2, pending_count: 1, status: 'active' }], total: 1 })
      if (url === '/operations/collaboration/workflow-instances?limit=100') return Promise.resolve({ data: [{ id: 'i1', title: '差旅费报销', definition_name: '费用报销审批', applicant_name: '陈军', status: 'pending', current_step: 0, total_steps: 2, current_step_name: '部门负责人审批', created_at: '2027-01-01 09:00:00' }], total: 1 })
      if (url === '/operations/integration/summary') return Promise.resolve({ api_clients: { total: 3, active: 2 }, connectors: { total: 3, active: 2, error: 1 }, custom_fields: { total: 5, enabled: 5 }, custom_forms: { total: 2, published: 1 }, webhooks: { total: 1, active: 1 }, recent_logs: [{ id: 'l1', method: 'GET', path: '/api/sales/sales-orders', status_code: 200, duration_ms: 18, created_at: '2027-01-01 10:00:00', user_name: '系统管理员' }], recent_connectors: [{ id: 'cn1', name: '钉钉审批同步', provider: '钉钉开放平台', endpoint: 'https://oapi.dingtalk.com', status: 'active', last_sync_at: '2027-01-01 09:30:00' }] })
      if (url === '/operations/integration/api-clients?limit=100') return Promise.resolve({ data: [{ id: 'ac1', name: 'WMS 仓储系统对接', client_id: 'erp_wms_prod', secret_prefix: 'sk_live_abc...', scopes: ['inventory:read'], rate_limit: 120, status: 'active', last_used_at: '2027-01-01 08:15:00' }], total: 1 })
      if (url === '/operations/integration/connectors?limit=100') return Promise.resolve({ data: [{ id: 'cn1', name: '钉钉审批同步', type: 'oa', provider: '钉钉开放平台', endpoint: 'https://oapi.dingtalk.com', auth_type: 'app_secret', status: 'active', last_sync_at: '2027-01-01 09:30:00', config: {} }], total: 1 })
      if (url === '/operations/integration/custom-fields?limit=100') return Promise.resolve({ data: [{ id: 'cf1', entity_type: 'customer', field_key: 'industry_segment', label: '细分行业', field_type: 'select', options: ['电子制造'], required: 0, enabled: 1 }], total: 1 })
      if (url === '/operations/integration/custom-forms?limit=100') return Promise.resolve({ data: [{ id: 'fm1', name: '客户准入登记表', entity_type: 'customer', fields: [{ key: 'company_name', label: '客户名称' }], status: 'published', updated_at: '2027-01-01 10:00:00' }], total: 1 })
      if (url === '/operations/integration/webhooks') return Promise.resolve({ data: [{ id: 'wh1', url: 'https://example.com/hook', events: ['sales.order.created'], description: '订单推送', delivery_count: 5, failed_count: 0, active: 1 }], total: 1 })
      if (url === '/operations/compliance/summary') return Promise.resolve({ policies: { total: 4, active: 3, draft: 1, due_review: 1 }, risks: { total: 4, critical: 0, high: 2, medium: 2, low: 0, open: 4 }, checks: { total: 3, passed: 1, failed: 1, pending: 1, open: 2, pass_rate: 33.33 }, high_risks: [{ id: 'r1', title: '核心供应商单一来源风险', level: 'high', risk_score: 16, department_name: '总经办', owner_name: '张伟', mitigation: '开发第二供应商' }], upcoming_reviews: [{ id: 'po1', title: '反商业贿赂规定', category: 'anti_bribery', owner_name: '系统管理员', review_date: '2027-01-30' }] })
      if (url === '/operations/compliance/policies?limit=100') return Promise.resolve({ data: [{ id: 'po1', title: '数据安全管理办法', category: 'data', regulation: '个人信息保护法', owner_name: '王芳', effective_date: '2026-09-01', review_date: '2027-03-01', risk_level: 'high', status: 'active' }], total: 1 })
      if (url === '/operations/compliance/risks?limit=100') return Promise.resolve({ data: [{ id: 'r1', title: '核心供应商单一来源风险', department_name: '总经办', category: 'supply_chain', likelihood: 4, impact: 4, risk_score: 16, level: 'high', owner_name: '张伟', status: 'mitigating' }], total: 1 })
      if (url === '/operations/compliance/checks?limit=100') return Promise.resolve({ data: [{ id: 'ck1', title: '采购合同廉洁条款抽查', policy_title: '反商业贿赂规定', check_date: '2026-12-28', result: 'fail', findings: '缺少廉洁承诺附件', rectification: '7 日内补齐', status: 'rectifying', inspector_name: '系统管理员' }], total: 1 })
      if (url === '/inventory/products?limit=100') return Promise.resolve({ data: [product], total: 1 })
      if (url === '/users?limit=100') return Promise.resolve({ data: [user], total: 1 })
      if (url === '/users/departments/list') return Promise.resolve({ data: [{ id: 'dept1', name: '总经办' }], total: 1 })
      if (url === '/crm/customers?limit=100') return Promise.resolve({ data: [customer], total: 1 })
      if (url === '/sales/sales-orders?limit=100') return Promise.resolve({ data: [{ id: 'so1', order_no: 'SO2026001', customer_name: customer.name }], total: 1 })
      if (url === '/projects?limit=100') return Promise.resolve({ data: [{ id: 'prj1', name: '智能工厂项目' }], total: 1 })
      return Promise.resolve({ data: [], total: 0 })
    }),
    post: vi.fn(() => Promise.resolve({ id: 'new-id', message: '操作成功', client_id: 'erp_new', client_secret: 'sk_live_test' })),
    put: vi.fn(() => Promise.resolve({ message: 'ok' })),
    delete: vi.fn(() => Promise.resolve({ message: 'ok' })),
    patch: vi.fn(() => Promise.resolve({ message: 'ok' })),
    interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } },
  },
}))

function renderPage(user = { permissions: '["*"]', menus: '["*"]' }) {
  return render(
    <AuthContext.Provider value={{ user, login: vi.fn(), logout: vi.fn() }}>
      <MemoryRouter initialEntries={['/operations']}><OperationsSuitePage /></MemoryRouter>
    </AuthContext.Provider>
  )
}

describe('OperationsSuite page', () => {
  beforeEach(() => vi.clearAllMocks())

  it('renders all five operations modules on the navigation page', async () => {
    renderPage()
    expect(screen.getByText('运营协同云')).toBeInTheDocument()
    expect(OPERATIONS_MODULES).toHaveLength(5)
    for (const mod of OPERATIONS_MODULES) {
      expect(screen.getAllByText(mod.name).length).toBeGreaterThan(0)
    }
    expect(document.querySelector('.cloud-nav')).toBeNull()
    fireEvent.click(screen.getAllByRole('button', { name: /生产管理/ })[0])
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/operations/production/summary'))
    expect(await screen.findByText('车间生产负荷')).toBeInTheDocument()
    expect(await screen.findByText('WO2026001')).toBeInTheDocument()
  })

  it('shows only authorized modules for fine-grained users', async () => {
    renderPage({ permissions: '["production"]', menus: '["operations.production"]' })
    expect(screen.getByText('运营协同云')).toBeInTheDocument()
    expect(screen.getAllByText('生产管理').length).toBeGreaterThan(0)
    expect(screen.queryByText('物流管理')).not.toBeInTheDocument()
    expect(screen.queryByText('合规风控')).not.toBeInTheDocument()
    fireEvent.click(screen.getAllByRole('button', { name: /生产管理/ })[0])
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/operations/production/summary'))
  })

  it('switches between logistics, collaboration, integration and compliance modules', async () => {
    renderPage()

    fireEvent.click(screen.getAllByRole('button', { name: /物流管理/ })[0])
    expect(await screen.findByText('承运商分布')).toBeInTheDocument()
    expect(await screen.findByText('SH2026001')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('link', { name: /返回导航/ }))
    fireEvent.click(await screen.findByRole('button', { name: /协同工作流/ }))
    expect(await screen.findByText('最近协同任务')).toBeInTheDocument()
    expect(await screen.findByText('完成工艺文件评审')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('link', { name: /返回导航/ }))
    fireEvent.click(await screen.findByRole('button', { name: /开放集成/ }))
    expect(await screen.findByText('最近 API 调用')).toBeInTheDocument()
    expect(await screen.findByText('钉钉审批同步')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('link', { name: /返回导航/ }))
    fireEvent.click(await screen.findByRole('button', { name: /合规风控/ }))
    expect(await screen.findByText('高风险事项')).toBeInTheDocument()
    expect(await screen.findByText('核心供应商单一来源风险')).toBeInTheDocument()
  })
})
