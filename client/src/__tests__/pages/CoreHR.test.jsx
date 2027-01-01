import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import CoreHRPage, { CORE_HR_MODULES } from '@/pages/CoreHR'
import { AuthContext } from '@/App'
import api from '@/utils/api'

const person = {
  id: 'p1', employee_no: 'EMP001', full_name: '张伟', gender: '男', phone: '13800000002', email: 'zhangwei@erp.com',
  department_id: 'd1', dept_name: '人力资源部', position: 'HR 经理', hire_date: '2020-01-01',
  employment_type: 'employee', employment_status: 'active', assignment_type: 'primary', assignment_status: 'active',
  work_location: '上海', education: '本科', marital_status: '已婚', bank_account: '6222000011112222',
  status: 'active', contracts: [], employment_changes: [], info_changes: [],
}

const onboarding = {
  id: 'ob1', name: '林晓', phone: '13900001111', email: 'linxiao@erp.com', department_id: 'd1', dept_name: '人力资源部',
  position: 'HR 专员', planned_hire_date: '2026-12-30', status: 'pending_appointment', info_status: 'pending',
  info: {}, guide_sent: 0, created_at: '2026-12-20 10:00:00',
}

const probation = {
  id: 'pr1', employee_id: 'p1', employee_name: '张伟', employee_no: 'EMP001', position: 'HR 经理', dept_name: '人力资源部',
  probation_start: '2026-10-01', probation_end: '2027-01-01', probation_months: 3, status: 'probation', inquiry_status: 'pending',
  days_to_end: 20, evaluation_score: null, evaluation_notes: '',
}

const transfer = {
  id: 'tr1', employee_id: 'p1', employee_name: '张伟', employee_no: 'EMP001', transfer_type: 'internal',
  from_department_id: 'd1', from_dept_name: '人力资源部', to_department_id: 'd2', to_dept_name: '销售部',
  from_position: 'HR 经理', to_position: '销售经理', effective_date: '2027-01-15', status: 'pending', reason: '业务需要',
}

const secondment = {
  id: 'se1', employee_id: 'p1', employee_name: '张伟', employee_no: 'EMP001', position: 'HR 经理',
  secondment_type: 'dispatch', host_unit: '华东分公司', host_department: '交付部', host_location: '南京',
  start_date: '2026-12-01', end_date: '2027-03-01', status: 'draft', allowance: 3000, notes: '项目支持',
}

const contract = {
  id: 'ct1', employee_id: 'p1', employee_name: '张伟', employee_no: 'EMP001', contract_type: 'employee_labor',
  contract_no: 'HT-2026-001', template_id: 'tpl1', template_name: '标准劳动合同', start_date: '2026-01-01',
  end_date: '2026-12-31', status: 'draft', electronic_signed: 0, days_to_end: 5, notes: '',
}

const template = { id: 'tpl1', code: 'TPL-LABOR-FULL', name: '标准劳动合同', contract_type: 'employee_labor', content: '合同内容', status: 'active' }

const offboarding = {
  id: 'of1', employee_id: 'p1', employee_name: '张伟', employee_no: 'EMP001', position: 'HR 经理', dept_name: '人力资源部',
  last_working_date: '2027-01-31', leave_type: 'voluntary', reason: '个人发展', status: 'pending',
  handover_status: 'pending', exit_interview_status: 'pending', certificate_issued: 0, guide_sent: 0,
}

const infoChange = {
  id: 'ic1', employee_id: 'p1', employee_name: '张伟', employee_no: 'EMP001', change_fields: { phone: '13800009999' },
  reason: '换号', status: 'pending', created_at: '2026-12-20 10:00:00',
}

const requestRow = {
  id: 'rq1', request_type: 'info_change', title: '更新手机号', payload: { phone: '13800009999' },
  status: 'pending', employee_name: '张伟', user_name: '张伟', approver_name: null, created_at: '2026-12-20 10:00:00',
}

const riskRow = {
  id: 'rk1', risk_type: 'compliance', severity: 'high', title: '劳动合同即将到期', detail: '请及时续签',
  employee_name: '张伟', status: 'open', created_at: '2026-12-20 10:00:00',
}

const blackRow = { id: 'bl1', name: '王某', phone: '13600004444', reason: '严重违纪', source: '手工录入', created_at: '2026-12-20 10:00:00' }

const configRow = {
  id: 'cf1', config_type: 'employment_type', code: 'EMPLOYEE', name: '雇员', description: '正式员工', enabled: 1, sort_order: 1,
}

const mockState = { transferStatus: 'pending', offboardingStatus: 'pending', secondmentStatus: 'draft' }

const mockGet = (url) => {
  if (url === '/core-hr/workbench') return Promise.resolve({
    stats: { total_employees: 11, active_employees: 9, probation_employees: 2, intern_employees: 1, non_employees: 1, new_hires_30d: 2, pending_onboarding: 2, pending_probation: 2, expiring_contracts: 1, pending_requests: 3, open_risks: 2, pending_offboarding: 2 },
    team_members: [{ id: 'p1', full_name: '张伟', employee_no: 'EMP001', position: 'HR 经理', dept_name: '人力资源部', employment_status: 'active' }],
    department_reports: [{ ...onboarding, status: 'approved' }],
    todos: [
      { key: 'onboarding', label: '待办理入职', count: 2, route: '/hr-suite?module=onboarding', icon: 'fa-solid fa-user-plus' },
      { key: 'probation', label: '试用期待转正', count: 2, route: '/hr-suite?module=probation', icon: 'fa-solid fa-hourglass-half' },
      { key: 'contract', label: '合同即将到期', count: 1, route: '/hr-suite?module=contracts', icon: 'fa-solid fa-file-signature' },
      { key: 'request', label: '自助申请待审批', count: 3, route: '/hr-suite?module=self-service', icon: 'fa-solid fa-inbox' },
      { key: 'offboarding', label: '离职待办理', count: 2, route: '/hr-suite?module=offboarding', icon: 'fa-solid fa-user-minus' },
      { key: 'risk', label: '用工风险待处理', count: 2, route: '/hr-suite?module=risk', icon: 'fa-solid fa-shield-halved' },
    ],
    recent_changes: [{ id: 'ch1', employee_name: '张伟', change_type: 'transfer', effective_date: '2026-12-20', status: 'completed', notes: '调配完成', created_at: '2026-12-20 10:00:00' }],
  })
  if (url === '/core-hr/onboarding') return Promise.resolve({ data: [onboarding], total: 1, candidates: [] })
  if (url.startsWith('/core-hr/onboarding/')) return Promise.resolve({ ...onboarding, info: { gender: '女' } })
  if (url === '/core-hr/probation') return Promise.resolve({ data: [probation], total: 1 })
  if (url === '/core-hr/transfers') return Promise.resolve({ data: [{ ...transfer, status: mockState.transferStatus }], total: 1 })
  if (url === '/core-hr/secondments') return Promise.resolve({ data: [{ ...secondment, status: mockState.secondmentStatus }], total: 1 })
  if (url.startsWith('/core-hr/secondments/')) return Promise.resolve({ ...secondment, logs: [{ id: 'l1', event_type: 'create', effective_date: '2026-12-01', notes: '创建外派计划', operator_name: '管理员', created_at: '2026-12-01 09:00:00' }] })
  if (url === '/core-hr/contracts') return Promise.resolve({ data: [contract], total: 1 })
  if (url === '/core-hr/contract-templates') return Promise.resolve({ data: [template], total: 1 })
  if (url === '/core-hr/offboarding') return Promise.resolve({ data: [{ ...offboarding, status: mockState.offboardingStatus }], total: 1 })
  if (url === '/core-hr/people') return Promise.resolve({ data: [person], total: 1, page: 1, limit: 10, totalPages: 1 })
  if (url === '/core-hr/people/roster') return Promise.resolve({
    data: [person], total: 1,
    summary: { total: 1, by_type: { employee: 1 }, by_status: { active: 1 }, by_dept: { 人力资源部: 1 } },
    views: [{ id: 'v1', name: '全员视图', description: '展示全部人员信息' }],
  })
  if (url.startsWith('/core-hr/people/')) return Promise.resolve({ ...person, contracts: [contract], employment_changes: [], info_changes: [] })
  if (url === '/core-hr/info-changes') return Promise.resolve({ data: [infoChange], total: 1 })
  if (url === '/core-hr/self-service/summary') return Promise.resolve({
    employee: person, counts: { pending: 1, approved: 1, rejected: 0, cancelled: 0 },
    request_types: [{ type: 'regularization', label: '转正申请' }, { type: 'transfer', label: '调动申请' }, { type: 'resignation', label: '离职申请' }, { type: 'info_change', label: '信息变更申请' }],
  })
  if (url === '/core-hr/self-service/requests') return Promise.resolve({ data: [requestRow], total: 1 })
  if (url === '/core-hr/analytics/structure') return Promise.resolve({
    total: 11, active: 9, by_dept: { 人力资源部: 3, 销售部: 4 }, by_employment_type: { employee: 9, intern: 1, non_employee: 1 },
    by_employment_status: { active: 7, probation: 2, terminated: 2 }, by_gender: { 男: 6, 女: 5 }, by_employee_group: { PROF: 8, MGMT: 3 },
    by_tenure: { '1年以内': 2, '1-3年': 3, '3-5年': 2, '5年以上': 4 }, by_age: { '25岁以下': 1, '25-30岁': 4, '31-40岁': 5, '40岁以上': 1, 未知: 0 },
  })
  if (url === '/core-hr/analytics/flow') return Promise.resolve({
    months: ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12'],
    series: [{ month: '2026-12', hire: 1, onboarding: 2, regularization: 1, transfer: 1, secondment: 0, offboarding: 1, info_change: 1, contract_sign: 2 }],
    totals: { hire: 2, onboarding: 3, regularization: 2, transfer: 2, secondment: 1, offboarding: 1, info_change: 2, contract_sign: 4 },
    total_changes: 17,
  })
  if (url === '/core-hr/analytics/attrition') return Promise.resolve({
    total_employees: 11, active_employees: 9, terminated_employees: 2, recent_terminated: 2, turnover_rate: 18.18,
    by_dept: [{ dept: '销售部', terminated: 1, total: 4, rate: 25 }], by_reason: [{ reason: '个人发展', count: 2 }],
    risk_list: [{ type: 'contract_due', employee_name: '张伟', employee_no: 'EMP001', date: '2026-12-31', detail: '劳动合同即将到期' }],
  })
  if (url === '/core-hr/risk') return Promise.resolve({
    data: [riskRow], total: 1,
    summary: { total: 1, open: 1, high: 1, medium: 0, low: 0, by_type: { compliance: 1 }, blacklist_count: 1 },
    blacklist: [blackRow],
  })
  if (url === '/core-hr/basic/configs') return Promise.resolve({
    data: [configRow], total: 1, summary: { employment_type: 1, view_scheme: 2 },
    types: { employment_type: '用工关系类型', legal_entity: '法律实体', view_scheme: '多视图方案' },
  })
  if (url === '/core-hr/basic/outputs') return Promise.resolve({
    modules: [{ key: 'attendance', name: '工时假勤', count: 9, description: '在职员工考勤、排班与假勤管理', route: '/hr' }],
    total: 1, templates_count: 5, configs_count: 39,
  })
  if (url === '/users/departments/list') return Promise.resolve([{ id: 'd1', name: '人力资源部' }, { id: 'd2', name: '销售部' }])
  return Promise.resolve({ data: [], total: 0 })
}

vi.mock('@/utils/api', () => ({
  default: {
    get: vi.fn((url) => mockGet(url)),
    post: vi.fn((url) => {
      if (url === '/core-hr/transfers/tr1/approve') mockState.transferStatus = 'approved'
      if (url === '/core-hr/transfers/tr1/complete') mockState.transferStatus = 'completed'
      if (url === '/core-hr/offboarding/of1/approve') mockState.offboardingStatus = 'approved'
      if (url === '/core-hr/offboarding/of1/complete') mockState.offboardingStatus = 'completed'
      if (url === '/core-hr/secondments/se1/dispatch') mockState.secondmentStatus = 'dispatched'
      if (url === '/core-hr/secondments/se1/return') mockState.secondmentStatus = 'returned'
      return Promise.resolve({ id: 'new-id', message: '操作成功' })
    }),
    put: vi.fn(() => Promise.resolve({ message: 'ok' })),
    delete: vi.fn(() => Promise.resolve({ message: 'ok' })),
    interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } },
  },
}))

function renderPage(user = { permissions: '["*"]' }, entry = '/hr-suite') {
  return render(
    <AuthContext.Provider value={{ user, login: vi.fn(), logout: vi.fn() }}>
      <MemoryRouter initialEntries={[entry]}><CoreHRPage /></MemoryRouter>
    </AuthContext.Provider>
  )
}

const openModule = async (name) => {
  fireEvent.click(screen.getAllByRole('button', { name: new RegExp(name) })[0])
}

describe('CoreHR page', () => {
  beforeEach(() => { vi.clearAllMocks(); mockState.transferStatus = 'pending'; mockState.offboardingStatus = 'pending'; mockState.secondmentStatus = 'draft' })

  it('renders 12 core HR modules on the navigation page', async () => {
    renderPage()
    expect(screen.getByText('核心人力云')).toBeInTheDocument()
    expect(CORE_HR_MODULES).toHaveLength(12)
    for (const mod of CORE_HR_MODULES) {
      expect(screen.getAllByText(mod.name).length).toBeGreaterThan(0)
    }
    expect(document.querySelector('.cloud-nav')).toBeNull()
    expect(api.get).not.toHaveBeenCalledWith('/core-hr/workbench')
  })

  it('renders the workbench module page', async () => {
    renderPage({ permissions: '["*"]' }, '/hr-suite/workbench')
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/core-hr/workbench'))
    expect(await screen.findByText('HR 智能助手 · 待办事项')).toBeInTheDocument()
    expect((await screen.findAllByText('张伟')).length).toBeGreaterThan(0)
    expect((await screen.findAllByText('部门报到接收')).length).toBeGreaterThan(0)
  })

  it('receives a department report from the workbench', async () => {
    renderPage({ permissions: '["*"]' }, '/hr-suite/workbench')
    const btn = await screen.findByRole('button', { name: '接收报到' })
    fireEvent.click(btn)
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/core-hr/department-reports/ob1/receive', {}))
  })

  it('creates an onboarding record and runs appointment', async () => {
    renderPage()
    await openModule('入职管理')
    expect((await screen.findAllByText('入职管理')).length).toBeGreaterThan(0)
    fireEvent.click(await screen.findByRole('button', { name: /新增入职/ }))
    fireEvent.change(screen.getByLabelText('姓名 *'), { target: { value: '新员工' } })
    fireEvent.click(screen.getByRole('button', { name: '保存' }))
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/core-hr/onboarding', expect.objectContaining({ name: '新员工' })))
    fireEvent.click(await screen.findByRole('button', { name: '预约' }))
    fireEvent.click(screen.getByRole('button', { name: '确定' }))
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/core-hr/onboarding/ob1/appointment', expect.any(Object)))
  })

  it('regularizes a probation employee', async () => {
    renderPage()
    await openModule('试用与转正')
    fireEvent.click(await screen.findByRole('button', { name: '转正' }))
    fireEvent.click(screen.getByRole('button', { name: '确定' }))
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/core-hr/probation/pr1/regularize', expect.any(Object)))
  })

  it('approves and completes a transfer', async () => {
    renderPage()
    await openModule('调配管理')
    fireEvent.click(await screen.findByRole('button', { name: '审批通过' }))
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/core-hr/transfers/tr1/approve', {}))
    fireEvent.click(await screen.findByRole('button', { name: '完成调配' }))
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/core-hr/transfers/tr1/complete', {}))
  })

  it('dispatches and returns a secondment and shows logs', async () => {
    renderPage()
    await openModule('外派管理')
    fireEvent.click(await screen.findByRole('button', { name: '派出' }))
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/core-hr/secondments/se1/dispatch', {}))
    fireEvent.click(await screen.findByRole('button', { name: '日志' }))
    expect((await screen.findAllByText(/外派日志/)).length).toBeGreaterThan(0)
    fireEvent.click(screen.getAllByRole('button', { name: '关闭' })[0])
    fireEvent.click(await screen.findByRole('button', { name: '派返' }))
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/core-hr/secondments/se1/return', {}))
  })

  it('signs and renews a contract and creates a template', async () => {
    renderPage()
    await openModule('劳动合同')
    fireEvent.click(await screen.findByRole('button', { name: '签署' }))
    fireEvent.click(screen.getByRole('button', { name: '确定' }))
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/core-hr/contracts/ct1/sign', {}))
    fireEvent.click(await screen.findByRole('button', { name: '续签' }))
    fireEvent.change(screen.getByLabelText('续签结束日期 *'), { target: { value: '2028-12-31' } })
    fireEvent.click(screen.getByRole('button', { name: '确定' }))
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/core-hr/contracts/ct1/renew', expect.objectContaining({ end_date: '2028-12-31' })))
    fireEvent.click(screen.getByRole('tab', { name: /合同模板/ }))
    fireEvent.click(await screen.findByRole('button', { name: /新增模板/ }))
    fireEvent.change(screen.getByLabelText('模板编码 *'), { target: { value: 'TPL-NEW' } })
    fireEvent.change(screen.getByLabelText('模板名称 *'), { target: { value: '新模板' } })
    fireEvent.click(screen.getByRole('button', { name: '保存' }))
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/core-hr/contract-templates', expect.objectContaining({ code: 'TPL-NEW', name: '新模板' })))
  })

  it('approves and completes offboarding', async () => {
    renderPage()
    await openModule('离职管理')
    fireEvent.click(await screen.findByRole('button', { name: '审批通过' }))
    fireEvent.click(screen.getByRole('button', { name: '确定' }))
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/core-hr/offboarding/of1/approve', {}))
    fireEvent.click(await screen.findByRole('button', { name: '完成离职' }))
    fireEvent.click(screen.getByRole('button', { name: '确定' }))
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/core-hr/offboarding/of1/complete', expect.any(Object)))
  })

  it('creates a person and approves an info change', async () => {
    renderPage()
    await openModule('人员信息')
    fireEvent.click(await screen.findByRole('button', { name: /新增人员/ }))
    fireEvent.change(screen.getByLabelText('姓名 *'), { target: { value: '新员工甲' } })
    fireEvent.click(screen.getByRole('button', { name: '保存' }))
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/core-hr/people', expect.objectContaining({ full_name: '新员工甲' })))
    fireEvent.click(screen.getByRole('tab', { name: /信息变更/ }))
    fireEvent.click(await screen.findByRole('button', { name: '通过' }))
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/core-hr/info-changes/ic1/approve', {}))
  })

  it('submits and approves a self-service request', async () => {
    renderPage()
    await openModule('自助服务中心')
    fireEvent.click(await screen.findByRole('button', { name: /^信息变更申请/ }))
    fireEvent.change(screen.getByLabelText('新手机号'), { target: { value: '13800008888' } })
    fireEvent.click(screen.getByRole('button', { name: '提交申请' }))
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/core-hr/self-service/requests', expect.objectContaining({ request_type: 'info_change', payload: expect.objectContaining({ phone: '13800008888' }) })))
    fireEvent.click(await screen.findByRole('button', { name: '通过' }))
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/core-hr/self-service/requests/rq1/approve', {}))
  })

  it('shows analytics tabs', async () => {
    renderPage()
    await openModule('分析洞察')
    expect(await screen.findByText('部门分布')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('tab', { name: /人员流动分析/ }))
    expect(await screen.findByText('人员流动趋势')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('tab', { name: /人员流失分析/ }))
    expect(await screen.findByText('部门离职率')).toBeInTheDocument()
  })

  it('resolves risk events and manages blacklist', async () => {
    renderPage()
    await openModule('用工风控')
    fireEvent.click(await screen.findByRole('button', { name: '标记处理' }))
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/core-hr/risk/rk1/resolve', {}))
    fireEvent.click(screen.getByRole('tab', { name: /黑名单/ }))
    fireEvent.click(await screen.findByRole('button', { name: /添加黑名单/ }))
    fireEvent.change(screen.getByLabelText('姓名 *'), { target: { value: '黑名单甲' } })
    fireEvent.click(screen.getByRole('button', { name: '保存' }))
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/core-hr/blacklist', expect.objectContaining({ name: '黑名单甲' })))
    fireEvent.click(await screen.findByRole('button', { name: '移除' }))
    await waitFor(() => expect(api.delete).toHaveBeenCalledWith('/core-hr/blacklist/bl1'))
  })

  it('creates a basic config and shows outputs', async () => {
    renderPage()
    await openModule('基础服务')
    fireEvent.click(await screen.findByRole('button', { name: /新增配置/ }))
    fireEvent.change(screen.getByLabelText('编码 *'), { target: { value: 'INTERN' } })
    fireEvent.change(screen.getByLabelText('名称 *'), { target: { value: '实习生' } })
    fireEvent.click(screen.getByRole('button', { name: '保存' }))
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/core-hr/basic/configs', expect.objectContaining({ code: 'INTERN', name: '实习生' })))
    fireEvent.click(screen.getByRole('tab', { name: /业务输出/ }))
    expect(await screen.findByText('工时假勤')).toBeInTheDocument()
  })

  it('shows only authorized HR modules for fine-grained users', async () => {
    renderPage({ permissions: '["hr.onboarding"]' })
    expect(screen.getAllByText('入职管理').length).toBeGreaterThan(0)
    expect(screen.getAllByText('自助服务中心').length).toBeGreaterThan(0)
    expect(screen.queryByText('劳动合同')).not.toBeInTheDocument()
    fireEvent.click(screen.getAllByRole('button', { name: /入职管理/ })[0])
    expect(await screen.findByRole('button', { name: /新增入职/ })).toBeInTheDocument()
  })

  it('allows self-service approvers to see all requests', async () => {
    renderPage({ permissions: '["hr.self_service"]' })
    expect(screen.getAllByText('自助服务中心').length).toBeGreaterThan(0)
    fireEvent.click(screen.getAllByRole('button', { name: /自助服务中心/ })[0])
    expect(await screen.findByText('全部自助申请')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '通过' })).toBeInTheDocument()
  })

  it('shows only self-service for non-HR users', async () => {
    renderPage({ permissions: '["dashboard","self"]' })
    expect(screen.queryByText('人事工作台')).not.toBeInTheDocument()
    expect(screen.getAllByText('自助服务中心').length).toBeGreaterThan(0)
    fireEvent.click(screen.getAllByRole('button', { name: /自助服务中心/ })[0])
    expect(await screen.findByText('发起自助申请')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '通过' })).not.toBeInTheDocument()
  })
})
