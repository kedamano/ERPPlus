import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import FinanceSuitePage, { FINANCE_MODULES } from '@/pages/FinanceSuite'
import { AuthContext } from '@/App'
import api from '@/utils/api'

const CAPS = Array.from({ length: 22 }, (_, i) => ({ key: 'cap' + i, name: '能力' + (i + 1), description: '共享能力描述', count: i === 0 ? 8 : null }))

vi.mock('@/utils/api', () => ({
  default: {
    get: vi.fn((url) => {
      if (url === '/finance/gl/summary') return Promise.resolve({ current_period: '2026-12', current_period_status: 'open', vouchers_total: 2, vouchers_posted: 1, vouchers_draft: 1, total_debit: 1000, templates_count: 2 })
      if (url === '/finance/gl/periods') return Promise.resolve([{ id: 'p1', period: '2026-12', status: 'open' }])
      if (url === '/finance/gl/trial-balance') return Promise.resolve({ period: '2026-12', rows: [{ account_id: 'a1', code: '1002', name: '银行存款', debit: 1000, credit: 0, balance: 1000 }], total_debit: 1000, total_credit: 1000, balanced: true })
      if (url === '/finance/gl/vouchers') return Promise.resolve({ data: [{ id: 'v1', voucher_no: 'V001', date: '2026-12-01', description: '收款', total_debit: 1000, status: 'posted' }], total: 1 })
      if (url === '/finance/gl/templates') return Promise.resolve([{ id: 'tpl1', name: '收到货款', type: 'receipt', description: '模板', entries: [{}, {}] }])
      if (url === '/finance/assets/summary') return Promise.resolve({ count: 6, original_value: 100000, accumulated_depreciation: 10000, net_value: 90000, categories_count: 5, period_depreciation_count: 2 })
      if (url === '/finance/assets/assets') return Promise.resolve({ data: [{ id: 'asset1', asset_no: 'FA001', name: '总部办公楼', category_name: '房屋建筑物', department_name: '总经办', original_value: 100000, accumulated_depreciation: 10000, net_value: 90000, status: 'in_use' }], total: 1 })
      if (url === '/finance/assets/categories') return Promise.resolve([{ id: 'cat1', code: 'FA-HOUSE', name: '房屋建筑物', useful_life_months: 240, residual_rate: 0.05, depreciation_method: 'straight_line', account_code: '1601' }])
      if (url === '/finance/assets/depreciations') return Promise.resolve({ data: [], total: 0 })
      if (url === '/finance/assets/changes') return Promise.resolve({ data: [], total: 0 })
      if (url === '/finance/shared-center/stats') return Promise.resolve({ total: 8, completion_rate: 50, overdue: 1, avg_completion_hours: 2.5, sla_compliance_rate: 90, quality_avg_score: 95, quality_checks: 2, capabilities_count: 22 })
      if (url === '/finance/shared-center/capabilities') return Promise.resolve({ total: 22, items: CAPS })
      if (url === '/finance/shared-center/tasks') return Promise.resolve({ data: [{ id: 'task1', task_no: 'ST001', title: '格力发票复核', type: 'invoice_review', priority: 'high', status: 'pending', amount: 1000, currency: 'CNY' }], total: 1 })
      if (url === '/finance/shared-center/catalog') return Promise.resolve([])
      if (url === '/finance/shared-center/knowledge') return Promise.resolve([])
      if (url === '/finance/shared-center/quality-checks') return Promise.resolve({ data: [], total: 0 })
      if (url === '/finance/shared-center/routing-rules') return Promise.resolve([])
      if (url === '/finance/shared-center/workload') return Promise.resolve({ data: [] })
      if (url === '/finance/shared-center/overdue') return Promise.resolve({ data: [] })
      if (url === '/finance/expenses/summary') return Promise.resolve({ total_amount: 1000, total_count: 1, pending_amount: 500, pending_count: 1, paid_amount: 500, paid_count: 1, budget_usage_rate: 20, budget_total: 5000, budget_used: 1000 })
      if (url === '/finance/expenses/claims') return Promise.resolve({ data: [{ id: 'claim1', claim_no: 'EXP001', title: '差旅费', category: 'travel', applicant_name: '陈军', department_name: '销售部', amount: 100, currency: 'USD', base_amount: 720, status: 'submitted' }], total: 1 })
      if (url === '/finance/expenses/budgets') return Promise.resolve([{ id: 'b1', period: '2026-12', department_name: '销售部', category: 'travel', budget_amount: 5000, used_amount: 1000, usage_rate: 20 }])
      if (url === '/finance/cash/summary') return Promise.resolve({ total_balance: 100000, cash_balance: 1000, bank_balance: 99000, accounts_count: 1, today_receipts: 0, today_payments: 0, notes_amount: 0, notes_count: 0, unreconciled_count: 0 })
      if (url === '/finance/cash/accounts') return Promise.resolve([{ id: 'acc1', name: '工商银行基本户', type: 'bank', bank_name: '工商银行', balance: 100000, currency: 'CNY', status: 'active' }])
      if (url === '/finance/cash/transactions') return Promise.resolve({ data: [], total: 0 })
      if (url === '/finance/cash/reconciliations') return Promise.resolve({ data: [], total: 0 })
      if (url === '/finance/cash/notes') return Promise.resolve({ data: [], total: 0 })
      if (url === '/users/departments/list') return Promise.resolve([{ id: 'dept1', name: '销售部' }])
      if (url === '/users') return Promise.resolve({ data: [{ id: 'u1', full_name: '王芳' }] })
      if (url === '/currencies') return Promise.resolve([{ code: 'CNY', name: '人民币' }, { code: 'USD', name: '美元' }])
      return Promise.resolve({ data: [], total: 0 })
    }),
    post: vi.fn(() => Promise.resolve({ id: 'new-id', message: '操作成功' })),
    put: vi.fn(() => Promise.resolve({ message: 'ok' })),
    delete: vi.fn(() => Promise.resolve({ message: 'ok' })),
    patch: vi.fn(() => Promise.resolve({ message: 'ok' })),
    interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } },
  },
}))

function renderPage(user = { permissions: '["*"]' }, entry = '/finance-suite') {
  return render(
    <AuthContext.Provider value={{ user, login: vi.fn(), logout: vi.fn() }}>
      <MemoryRouter initialEntries={[entry]}><FinanceSuitePage /></MemoryRouter>
    </AuthContext.Provider>
  )
}

describe('FinanceSuite page', () => {
  beforeEach(() => vi.clearAllMocks())

  it('renders 10 finance modules on the navigation page', async () => {
    renderPage()
    expect(screen.getByText('财务云')).toBeInTheDocument()
    expect(FINANCE_MODULES).toHaveLength(10)
    for (const mod of FINANCE_MODULES) {
      expect(screen.getAllByText(mod.name).length).toBeGreaterThan(0)
    }
    expect(document.querySelector('.cloud-nav')).toBeNull()
    expect(api.get).not.toHaveBeenCalledWith('/finance/gl/summary')
  })

  it('renders the general ledger module page', async () => {
    renderPage({ permissions: '["*"]' }, '/finance-suite/gl')
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/finance/gl/summary'), { timeout: 5000 })
    expect(await screen.findByText('试算平衡表', {}, { timeout: 5000 })).toBeInTheDocument()
    expect(await screen.findByText('借贷平衡', {}, { timeout: 5000 })).toBeInTheDocument()
  })

  it('shows only authorized finance modules for fine-grained users', async () => {
    renderPage({ permissions: '["finance.gl"]' })
    expect(screen.getByText('财务云')).toBeInTheDocument()
    expect(screen.getAllByText('总账').length).toBeGreaterThan(0)
    expect(screen.queryByText('固定资产')).not.toBeInTheDocument()
    fireEvent.click(screen.getAllByRole('button', { name: /总账/ })[0])
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/finance/gl/summary'))
  })

  it('switches to fixed assets module and loads asset data', async () => {
    renderPage()
    fireEvent.click(screen.getByRole('button', { name: /固定资产/ }))
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/finance/assets/summary'), { timeout: 5000 })
    expect(await screen.findByText('总部办公楼', {}, { timeout: 5000 })).toBeInTheDocument()
    expect(screen.getByText('固定资产卡片')).toBeInTheDocument()
    expect(screen.getByText('计提本期折旧')).toBeInTheDocument()
  })

  it('shows task pool first, then 22 shared service capabilities, and claims a task', async () => {
    renderPage()
    fireEvent.click(screen.getByRole('button', { name: /共享任务中心/ }))
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/finance/shared-center/capabilities'), { timeout: 5000 })
    expect(await screen.findByText('格力发票复核', {}, { timeout: 5000 })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '认领' }))
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/finance/shared-center/tasks/task1/claim', {}))
    fireEvent.click(screen.getByRole('tab', { name: /能力目录/ }))
    expect(await screen.findByText('共享运营 22 项能力', {}, { timeout: 5000 })).toBeInTheDocument()
    expect(await screen.findByText('能力22', {}, { timeout: 5000 })).toBeInTheDocument()
  })

  it('creates an expense claim from the expenses module', async () => {
    renderPage()
    fireEvent.click(screen.getByRole('button', { name: /费用核算/ }))
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/finance/expenses/summary'), { timeout: 5000 })
    fireEvent.click(await screen.findByRole('button', { name: /新建报销/ }, { timeout: 5000 }))
    fireEvent.change(screen.getByLabelText('报销事由 *'), { target: { value: '客户拜访差旅' } })
    fireEvent.change(screen.getByLabelText('报销金额 *'), { target: { value: '880' } })
    fireEvent.click(screen.getByRole('button', { name: '保存' }))
    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith('/finance/expenses/claims', expect.objectContaining({ title: '客户拜访差旅', amount: 880 }))
    })
  })

  it('registers a cash transaction and updates the account list', async () => {
    renderPage()
    fireEvent.click(screen.getByRole('button', { name: /出纳/ }))
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/finance/cash/summary'), { timeout: 5000 })
    expect(await screen.findByText('工商银行基本户', {}, { timeout: 5000 })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /登记收支/ }))
    fireEvent.change(screen.getByLabelText('出纳账户 *'), { target: { value: 'acc1' } })
    fireEvent.change(screen.getByLabelText('金额 *'), { target: { value: '500' } })
    fireEvent.click(screen.getByRole('button', { name: '保存' }))
    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith('/finance/cash/transactions', expect.objectContaining({ account_id: 'acc1', amount: 500, type: 'receipt' }))
    })
  })
})
