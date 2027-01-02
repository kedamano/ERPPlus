import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, fireEvent, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import OrgDevelopmentPage, { ORG_MODULES } from '@/pages/OrgDevelopment'
import { AuthContext } from '@/App'
import api from '@/utils/api'

const unit = {
  id: 'u1', code: 'DEPT-FIN', name: '财务部', unit_type: 'department', parent_id: 'u0', parent_name: 'ERPPlus 集团总部',
  leader_id: 'user1', leader_name: '王芳', cost_center: 'CC-FIN', status: 'active', level: 3, path: '/HQ/SH/DEPT-FIN',
  used_headcount: 3, approved_headcount: 10, positions_count: 2, children_count: 0, over_limit: false,
  description: '财务核算与资金管理',
}

const treeUnit = {
  ...unit, id: 'u0', code: 'HQ-GROUP', name: 'ERPPlus 集团总部', unit_type: 'group',
  children: [{ ...unit, id: 'u2', code: 'TEAM-FIN', name: '财务共享工作组', unit_type: 'team', children: [] }],
}

const historyRow = {
  id: 'h1', entity_type: 'org_unit', entity_id: 'u1', entity_name: '财务部', action: 'update',
  comment: '调整负责人', operator_name: '管理员', created_at: '2026-12-20 10:00:00', before: { name: '财务部' }, after: { name: '财务部' },
}

const assignment = {
  id: 'a1', user_id: 'user1', user_name: '王芳', username: 'wangfang', employee_no: 'E001',
  org_unit_id: 'u1', org_unit_name: '财务部', org_unit_type: 'department', position_id: 'p1', position_name: '财务经理',
  assignment_type: 'admin', role: 'leader', reporting_to_user_id: 'user0', reporting_to_name: '张伟',
  is_primary: 1, allocation_pct: 100, counts_headcount: 1, status: 'active', matrix_line: 'solid',
}

const relation = {
  id: 'r1', user_id: 'user1', user_name: '王芳', manager_user_id: 'user0', manager_name: '张伟',
  relation_type: 'solid', org_unit_id: 'u1', org_unit_name: '财务部', status: 'active', notes: '实线汇报',
}

const template = {
  id: 'tpl1', code: 'TPL-ORG-RD', name: '研发中心组织模板', type: 'org', description: '标准研发组织',
  status: 'active', usage_count: 2, payload: { units: [{ code: 'RD', name: '研发中心' }], positions: [{ code: 'RD-MGR', name: '研发总监' }] },
}

const plan = {
  id: 'plan1', org_unit_id: 'u1', org_unit_name: '财务部', org_unit_code: 'DEPT-FIN', year: 2026,
  planned_headcount: 12, approved_headcount: 10, used_headcount: 3, available_headcount: 7, usage_rate: 30, status: 'draft', over_limit: false,
}

const rule = {
  id: 'rule1', name: '集团编制总量控制策略', rule_type: 'control_strategy', org_unit_name: 'ERPPlus 集团总部',
  max_occupancy: 120, enabled: 1, description: '年度总量控制', condition: { max_total: 120 },
}

const position = {
  id: 'p1', code: 'POS-FIN-MGR', name: '财务经理', org_unit_id: 'u1', org_unit_name: '财务部',
  job_position_id: 'jp1', job_position_name: '财务经理', job_level: 'M3', reports_to_position_id: null,
  reports_to_name: null, headcount_limit: 1, headcount_used: 1, status: 'active', description: '财务部负责人',
}

const jobSystem = { id: 'js1', code: 'JS-MGMT', name: '管理序列', description: '管理通道', positions_count: 2, is_default: 1, status: 'active' }
const jobPosition = { id: 'jp1', code: 'JP-FIN-MGR', name: '财务经理', job_system_id: 'js1', job_system_name: '管理序列', level: 'M3', positions_count: 1, status: 'active', description: '财务团队负责人' }
const standardPosition = { id: 'sp1', code: 'STD-FIN-MGR', name: '标准财务经理', category: '财务', level: 'M3', description: '标准画像' }

const user = { id: 'user1', username: 'wangfang', full_name: '王芳', email: 'wangfang@example.com' }

vi.mock('@/utils/api', () => ({
  default: {
    get: vi.fn((url) => {
      if (url === '/org-dev/insights') return Promise.resolve({
        year: 2026, total_units: 21, active_units: 21, admin_units: 10, project_teams: 3, work_groups: 3,
        org_depth: 4, unit_distribution: { group: 1, company: 1, branch: 2, department: 6, project: 3, team: 3 },
        headcount: { planned: 120, approved: 100, used: 60, available: 40, utilization: 60, over_limit_units: 0 },
        positions: { total: 11, active: 11, vacant: 2, open: 3, job_systems: 3, job_positions: 11, standard_positions: 5 },
        matrix: { assignments: 14, primary_assignments: 6, matrix_assignments: 8, matrix_ratio: 57, relations: 8, dual_reporting_users: 2, active_users: 6, avg_span_of_control: 3.2, max_span_of_control: 5, manager_ratio: 50 },
        templates: { count: 4, usages: 7 },
        alerts: [{ type: 'vacant_positions', severity: 'medium', title: '2 个岗位空缺', detail: '财务经理、HRBP' }],
        headcount_by_unit: [{ org_unit_id: 'u1', name: '财务部', unit_type: 'department', approved: 10, used: 3, usage_rate: 30, over_limit: false }],
      })
      if (url === '/org-dev/org-chart') return Promise.resolve({ data: [{ ...treeUnit, positions: [{ id: 'p1', name: '财务经理', headcount_limit: 1 }] }], total: 2 })
      if (url === '/org-dev/history') return Promise.resolve({ data: [historyRow], total: 1 })
      if (url === '/org-dev/units') return Promise.resolve({ data: [unit, { ...unit, id: 'u2', code: 'PRJ-ERP', name: 'ERP 实施项目组', unit_type: 'project' }], total: 2 })
      if (url === '/org-dev/units/u0') return Promise.resolve({ ...treeUnit, positions: [position], assignments: [assignment], headcount: { used_headcount: 3, approved_headcount: 10, usage_rate: 30 }, history: [historyRow] })
      if (url === '/org-dev/units/u1') return Promise.resolve({ ...unit, children: [], positions: [position], assignments: [assignment], headcount: { used_headcount: 3, approved_headcount: 10, usage_rate: 30 }, history: [historyRow] })
      if (url === '/org-dev/units/u2') return Promise.resolve({ ...treeUnit.children[0], positions: [], assignments: [], headcount: { used_headcount: 0, approved_headcount: 0, usage_rate: 0 }, history: [] })
      if (url === '/users') return Promise.resolve({ data: [user], total: 1 })
      if (url === '/org-dev/headcount/overview') return Promise.resolve({
        year: 2026, totals: { planned_headcount: 120, approved_headcount: 100, used_headcount: 60, available_headcount: 40, usage_rate: 60, over_limit_units: 0 },
        rows: [
          { org_unit_id: 'u1', org_unit_name: '财务部', code: 'DEPT-FIN', unit_type: 'department', planned_headcount: 12, approved_headcount: 10, used_headcount: 3, available_headcount: 7, usage_rate: 30, over_limit: false, rules: [rule] },
          { org_unit_id: 'u3', org_unit_name: '未制定部', code: 'DEPT-NONE', unit_type: 'department', planned_headcount: 0, approved_headcount: 0, used_headcount: 0, available_headcount: 0, usage_rate: 0, over_limit: false, rules: [] },
          { org_unit_id: 'u4', org_unit_name: '待批部', code: 'DEPT-DRAFT', unit_type: 'department', planned_headcount: 8, approved_headcount: 6, used_headcount: 0, available_headcount: 6, usage_rate: 0, over_limit: false, plan_status: 'draft', plan_id: 'plan-draft', rules: [] },
          { org_unit_id: 'u5', org_unit_name: '零批准部', code: 'DEPT-ZERO', unit_type: 'department', planned_headcount: 5, approved_headcount: 0, used_headcount: 0, available_headcount: 0, usage_rate: 0, over_limit: false, plan_status: 'approved', plan_id: 'plan-zero', rules: [] },
          { org_unit_id: 'u6', org_unit_name: '正常部', code: 'DEPT-OK', unit_type: 'department', planned_headcount: 12, approved_headcount: 10, used_headcount: 3, available_headcount: 7, usage_rate: 30, over_limit: false, plan_status: 'approved', plan_id: 'plan-ok', rules: [] },
          { org_unit_id: 'u7', org_unit_name: '超编部', code: 'DEPT-OVER', unit_type: 'department', planned_headcount: 2, approved_headcount: 1, used_headcount: 2, available_headcount: -1, usage_rate: 200, over_limit: true, plan_status: 'approved', plan_id: 'plan-over', rules: [] },
        ],
        rules_count: 1, top_usage: [],
      })
      if (url === '/org-dev/headcount/plans') return Promise.resolve({ year: 2026, data: [plan], total: 1, totals: { planned_headcount: 120, approved_headcount: 100, used_headcount: 60, available_headcount: 40, usage_rate: 60, over_limit_units: 0 } })
      if (url === '/org-dev/headcount/rules') return Promise.resolve({ data: [rule], total: 1 })
      if (url === '/org-dev/positions') return Promise.resolve({ data: [position], total: 1 })
      if (url === '/org-dev/positions/reporting-tree') return Promise.resolve({ data: [{ ...position, children: [] }], total: 1 })
      if (url === '/org-dev/job-systems') return Promise.resolve({ data: [jobSystem], total: 1 })
      if (url === '/org-dev/job-positions') return Promise.resolve({ data: [jobPosition], total: 1 })
      if (url === '/org-dev/standard-positions') return Promise.resolve({ data: [standardPosition], total: 1 })
      if (url === '/org-dev/templates') return Promise.resolve({ data: [template], total: 1 })
      if (url === '/org-dev/templates/usage') return Promise.resolve({
        templates: [{ id: 'tpl1', code: 'TPL-ORG-RD', name: '研发中心组织模板', type: 'org', usage_count: 2, usage_records: 2, total_units_created: 4, total_positions_created: 2 }],
        usages: [{ id: 'use1', template_id: 'tpl1', template_name: '研发中心组织模板', template_code: 'TPL-ORG-RD', applied_by_name: '管理员', created_units: 2, created_positions: 1, notes: '新组织', created_at: '2026-12-20 10:00:00' }],
        total: 1,
      })
      if (url === '/org-dev/matrix/assignments') return Promise.resolve({ data: [assignment], total: 1 })
      if (url === '/org-dev/matrix/relations') return Promise.resolve({ data: [relation], total: 1 })
      if (url === '/org-dev/matrix/overview') return Promise.resolve({ data: [{ id: 'user1', full_name: '王芳', username: 'wangfang', department_name: '财务部', primary_unit_name: '财务部', total_allocation_pct: 100, assignment_count: 1, solid_managers: ['张伟'], dotted_managers: [], assignments: [assignment], relations: [relation] }], total: 1 })
      if (url === '/org-dev/matrix/conflicts') return Promise.resolve({ data: [{ type: 'over_allocation', severity: 'high', user_id: 'user1', user_name: '王芳', message: '王芳 任职分配比例合计 120%，超过 100%', detail: ['财务部 100%', '项目组 20%'] }], total: 1, by_severity: { high: 1, medium: 0 } })
      if (url === '/org-dev/matrix/graph') return Promise.resolve({ nodes: [{ id: 'unit:u1', type: 'unit', label: '财务部' }, { id: 'user:user1', type: 'user', label: '王芳' }], edges: [{ source: 'user:user1', target: 'unit:u1', type: 'admin', label: 'leader · 100%', is_primary: true }] })
      if (url === '/org-dev/external/benchmarks') return Promise.resolve({ industry: 'manufacturing', rows: [{ key: 'span_of_control', label: '平均管理幅度', value: 3.2, benchmark: 6.5, unit: '人', gap: -3.3, rating: 'below', suggestion: '管理幅度低于 5 时考虑合并团队' }], summary: { above: 0, within: 1, total: 1, score: 0 } })
      if (url === '/org-dev/external/diagnostics') return Promise.resolve({ score: 88, grade: 'B', total: 1, findings: [{ severity: 'medium', code: 'vacant_positions', title: '存在空缺岗位', detail: '2 个岗位尚无在岗人员', suggestion: '优先通过内部调配补齐' }] })
      if (url === '/org-dev/collaboration') return Promise.resolve({ modules: [{ key: 'payroll', name: '薪酬管理', count: 6, route: '/hr', description: '薪资档案与薪酬核算协同' }], total: 1, linked_modules: ['hr', 'projects', 'finance'] })
      if (url === '/org-dev/services') return Promise.resolve({ data_services: [{ key: 'admin_org', name: '行政组织服务', method: 'GET', endpoint: '/api/org-dev/units?unit_type=admin', description: '查询行政组织树' }], external_services: [{ key: 'industry_benchmark', name: '行业对标接入', method: 'GET', endpoint: '/api/org-dev/external/benchmarks', description: '行业对标', status: 'connected' }], total: 2 })
      if (url === '/org-dev/workspace/hrbp') return Promise.resolve({ role: 'hrbp', year: 2026, team_operations: { units: 21, headcount_used: 60, headcount_approved: 100, open_positions: 2, alerts: 1 }, team_units: [{ org_unit_id: 'u1', org_unit_name: '财务部', code: 'DEPT-FIN', used_headcount: 3, approved_headcount: 10, usage_rate: 30, over_limit: false }], open_positions: [{ id: 'p1', code: 'POS-FIN-MGR', name: '财务经理', headcount_limit: 1, used: 0, org_unit_name: '财务部' }], recent_changes: [historyRow], matrix_assignments: [assignment] })
      if (url === '/org-dev/workspace/manager') return Promise.resolve({ role: 'manager', user, my_assignments: [assignment], my_relations: [relation], led_units: [unit], team_operations: { team_members: 4, team_assignments: 5, led_units: 1, open_positions: 1, headcount_used: 3, headcount_approved: 10 }, team_members: [{ ...assignment, user_name: '李华' }], team_relations: [{ ...relation, user_name: '李华' }], led_headcount: [], open_positions: [{ id: 'p1', code: 'POS-FIN-MGR', name: '财务经理', headcount_limit: 1, used: 0, org_unit_name: '财务部' }], team_enablement: { trainings: 3, performance_reviews: 2 } })
      if (url === '/org-dev/search') return Promise.resolve({ query: '财务', total: 2, groups: { units: [{ id: 'u1', code: 'DEPT-FIN', name: '财务部', unit_type: 'department', status: 'active' }], positions: [{ id: 'p1', code: 'POS-FIN-MGR', name: '财务经理', status: 'active' }], job_positions: [], standard_positions: [], users: [], templates: [] } })
      return Promise.resolve({ data: [], total: 0 })
    }),
    post: vi.fn(() => Promise.resolve({ id: 'new-id', message: '操作成功' })),
    put: vi.fn(() => Promise.resolve({ message: 'ok' })),
    delete: vi.fn(() => Promise.resolve({ message: 'ok' })),
    patch: vi.fn(() => Promise.resolve({ message: 'ok' })),
    interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } },
  },
}))

function renderPage(user = { permissions: '["*"]' }, entry = '/org-dev') {
  return render(
    <AuthContext.Provider value={{ user, login: vi.fn(), logout: vi.fn() }}>
      <MemoryRouter initialEntries={[entry]}><OrgDevelopmentPage /></MemoryRouter>
    </AuthContext.Provider>
  )
}

describe('OrgDevelopment page', () => {
  beforeEach(() => vi.clearAllMocks())

  it('shows only authorized org modules for fine-grained users', async () => {
    renderPage({ permissions: '["org_dev.overview"]' })
    expect(screen.getByText('组织发展云')).toBeInTheDocument()
    expect(screen.getAllByText('组织架构').length).toBeGreaterThan(0)
    expect(screen.queryByText('编制管控')).not.toBeInTheDocument()
    fireEvent.click(screen.getAllByRole('button', { name: /组织架构/ })[0])
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/org-dev/insights'), { timeout: 5000 })
  })

  it('renders 12 org development modules and the overview', async () => {
    renderPage()
    expect(screen.getByText('组织发展云')).toBeInTheDocument()
    expect(ORG_MODULES).toHaveLength(12)
    for (const mod of ORG_MODULES) {
      expect(screen.getAllByText(mod.name).length).toBeGreaterThan(0)
    }
    expect(document.querySelector('.cloud-nav')).toBeNull()
    fireEvent.click(screen.getAllByRole('button', { name: /组织架构/ })[0])
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/org-dev/insights'), { timeout: 5000 })
    expect(await screen.findByText('集团组织架构', {}, { timeout: 5000 })).toBeInTheDocument()
    expect((await screen.findAllByText('ERPPlus 集团总部', {}, { timeout: 5000 })).length).toBeGreaterThan(0)
    fireEvent.click(screen.getByRole('button', { name: /健康预警/ }))
    expect(await screen.findByText('组织健康预警', {}, { timeout: 5000 })).toBeInTheDocument()
  })

  it('filters the overview tree and opens unit detail', async () => {
    renderPage()
    fireEvent.click(screen.getAllByRole('button', { name: /组织架构/ })[0])
    expect(await screen.findByText('集团组织架构', {}, { timeout: 5000 })).toBeInTheDocument()
    const treeSearch = await screen.findByLabelText('定位组织名称或编码', {}, { timeout: 5000 })
    fireEvent.change(treeSearch, { target: { value: '财务' } })
    expect(await screen.findByText('匹配 1 个组织', {}, { timeout: 5000 })).toBeInTheDocument()
    fireEvent.change(treeSearch, { target: { value: '' } })
    await waitFor(() => expect(screen.queryByText('匹配 1 个组织')).not.toBeInTheDocument())
    fireEvent.click(screen.getAllByRole('button', { name: '财务共享工作组' })[0])
    expect(await screen.findByText('暂无下级组织', {}, { timeout: 5000 })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /查看详情/ }))
    expect(await screen.findByText('组织详情 · 财务共享工作组', {}, { timeout: 5000 })).toBeInTheDocument()
  })

  it('opens the overview create form and submits a new unit', async () => {
    renderPage()
    fireEvent.click(screen.getAllByRole('button', { name: /组织架构/ })[0])
    expect(await screen.findByText('集团组织架构', {}, { timeout: 5000 })).toBeInTheDocument()
    fireEvent.click(await screen.findByRole('button', { name: /新增组织/ }, { timeout: 5000 }))
    expect(await screen.findByRole('heading', { name: '新增组织' }, { timeout: 5000 })).toBeInTheDocument()
    const dialog = screen.getByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText(/组织编码/), { target: { value: 'DEPT-OV' } })
    fireEvent.change(within(dialog).getByLabelText(/组织名称/), { target: { value: '概览新部门' } })
    fireEvent.click(screen.getByRole('button', { name: '保存' }))
    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith('/org-dev/units', expect.objectContaining({ code: 'DEPT-OV', name: '概览新部门', parent_id: 'u0' }))
    })
  })

  it('switches to admin units and creates a new organization', async () => {
    renderPage()
    fireEvent.click(screen.getByRole('button', { name: /行政组织/ }))
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/org-dev/units', { params: { unit_type: 'admin' } }), { timeout: 5000 })
    expect(await screen.findByText('财务部', {}, { timeout: 5000 })).toBeInTheDocument()
    fireEvent.click(await screen.findByRole('button', { name: /新增组织/ }, { timeout: 5000 }))
    fireEvent.change(screen.getByLabelText('组织编码 *'), { target: { value: 'DEPT-NEW' } })
    fireEvent.change(screen.getByLabelText('组织名称 *'), { target: { value: '新业务部' } })
    fireEvent.click(screen.getByRole('button', { name: '保存' }))
    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith('/org-dev/units', expect.objectContaining({ code: 'DEPT-NEW', name: '新业务部' }))
    })
  })

  it('renders all headcount usage states in the overview table', async () => {
    renderPage()
    fireEvent.click(screen.getByRole('button', { name: /编制管控/ }))
    expect(await screen.findByText('编制使用情况', {}, { timeout: 5000 })).toBeInTheDocument()
    expect(await screen.findByText('未制定部', {}, { timeout: 5000 })).toBeInTheDocument()
    const table = screen.getByText('未制定部').closest('tbody')
    const text = table.textContent
    for (const label of ['未制定', '未批准', '批准为零', '正常', '超编']) {
      expect(text).toContain(label)
    }
    expect(within(table).getByText('未批准')).toBeInTheDocument()
    expect(within(table).getByText('超编')).toBeInTheDocument()
  })

  it('shows headcount plans and approves a plan', async () => {
    renderPage()
    fireEvent.click(screen.getByRole('button', { name: /编制管控/ }))
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/org-dev/headcount/overview', { params: { year: expect.any(Number) } }), { timeout: 5000 })
    expect(await screen.findByText('编制使用情况', {}, { timeout: 5000 })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('tab', { name: /编制计划/ }))
    expect(await screen.findByText('年度编制计划', {}, { timeout: 5000 })).toBeInTheDocument()
    fireEvent.click(await screen.findByRole('button', { name: '审批' }, { timeout: 5000 }))
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/org-dev/headcount/plans/plan1/approve', {}))
  })

  it('manages matrix assignments and detects conflicts', async () => {
    renderPage()
    fireEvent.click(screen.getByRole('button', { name: /矩阵管理/ }))
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/org-dev/matrix/assignments'), { timeout: 5000 })
    expect(await screen.findByText('多组织单元任职', {}, { timeout: 5000 })).toBeInTheDocument()
    fireEvent.click(await screen.findByRole('button', { name: /新增任职/ }, { timeout: 5000 }))
    fireEvent.change(screen.getByLabelText('任职人员 *'), { target: { value: 'user1' } })
    fireEvent.change(screen.getByLabelText('任职组织 *'), { target: { value: 'u1' } })
    fireEvent.click(screen.getByRole('button', { name: '保存' }))
    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith('/org-dev/matrix/assignments', expect.objectContaining({ user_id: 'user1', org_unit_id: 'u1' }))
    })
    fireEvent.click(screen.getByRole('tab', { name: /冲突检测/ }))
    expect(await screen.findByText('分配比例超 100%', {}, { timeout: 5000 })).toBeInTheDocument()
  })

  it('applies a template and shows usage statistics', async () => {
    renderPage()
    fireEvent.click(screen.getByRole('button', { name: /样板间/ }))
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/org-dev/templates'), { timeout: 5000 })
    expect(await screen.findByText('研发中心组织模板', {}, { timeout: 5000 })).toBeInTheDocument()
    fireEvent.click(await screen.findByRole('button', { name: '应用' }, { timeout: 5000 }))
    fireEvent.click(await screen.findByRole('button', { name: '确认应用' }, { timeout: 5000 }))
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/org-dev/templates/tpl1/apply', expect.objectContaining({ parent_id: null })))
  })

  it('searches the self-service portal and shows grouped results', async () => {
    renderPage()
    fireEvent.click(screen.getByRole('button', { name: /工作台/ }))
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/org-dev/workspace/hrbp'), { timeout: 5000 })
    fireEvent.click(screen.getByRole('tab', { name: /自助门户/ }))
    fireEvent.change(screen.getByLabelText('组织搜索'), { target: { value: '财务' } })
    fireEvent.click(screen.getByRole('button', { name: '搜索' }))
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/org-dev/search', { params: { q: '财务' } }))
    expect(await screen.findByText(/财务部 · DEPT-FIN/, {}, { timeout: 5000 })).toBeInTheDocument()
  })

  it('renders insights benchmarks and diagnostics', async () => {
    renderPage()
    fireEvent.click(screen.getByRole('button', { name: /洞察对标/ }))
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/org-dev/external/benchmarks'), { timeout: 5000 })
    expect((await screen.findAllByText('行业对标', {}, { timeout: 5000 })).length).toBeGreaterThan(0)
    expect((await screen.findAllByText('平均管理幅度', {}, { timeout: 5000 })).length).toBeGreaterThan(0)
    expect(await screen.findByText('存在空缺岗位', {}, { timeout: 5000 })).toBeInTheDocument()
  })

  it('renders collaboration modules and service catalog', async () => {
    renderPage()
    fireEvent.click(screen.getByRole('button', { name: /业务协同/ }))
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/org-dev/collaboration'), { timeout: 5000 })
    expect(await screen.findByText('薪酬管理', {}, { timeout: 5000 })).toBeInTheDocument()
    expect(await screen.findByText('行政组织服务', {}, { timeout: 5000 })).toBeInTheDocument()
  })

  it('shows write actions for module-scoped permissions', async () => {
    const overview = renderPage({ permissions: '["org_dev.overview"]' })
    fireEvent.click(screen.getAllByRole('button', { name: /组织架构/ })[0])
    fireEvent.click(await screen.findByRole('tab', { name: /变更记录/ }, { timeout: 5000 }))
    expect(await screen.findByRole('button', { name: /回溯到此版本/ }, { timeout: 5000 })).toBeInTheDocument()
    overview.unmount()

    const admin = renderPage({ permissions: '["org_dev.admin"]' })
    fireEvent.click(screen.getByRole('button', { name: /行政组织/ }))
    expect(await screen.findByRole('button', { name: /新增组织/ }, { timeout: 5000 })).toBeInTheDocument()
    admin.unmount()

    renderPage({ permissions: '["org_dev.headcount"]' })
    fireEvent.click(screen.getByRole('button', { name: /编制管控/ }))
    fireEvent.click(await screen.findByRole('tab', { name: /编制计划/ }, { timeout: 5000 }))
    expect(await screen.findByRole('button', { name: '审批' }, { timeout: 5000 })).toBeInTheDocument()
  })
})
