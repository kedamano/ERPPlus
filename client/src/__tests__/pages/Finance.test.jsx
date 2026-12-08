import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, fireEvent, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import FinancePage from '@/pages/Finance'
import { AuthContext } from '@/App'
import api from '@/utils/api'

const CUSTOMERS = [
  { id: 'cust-1', name: '格力电器股份有限公司' },
  { id: 'cust-2', name: '中国建筑第三工程局' },
]
const SUPPLIERS = [{ id: 'supp-1', name: '深圳华强电子有限公司' }]

vi.mock('@/utils/api', () => ({
  default: {
    get: vi.fn((url) => {
      if (url === '/finance/stats') return Promise.resolve({ cashBalance: 85000, bankBalance: 3280000, receivables: 5675191, payables: 4028525, overdueReceivables: 20, monthlyIncome: [], monthlyExpense: [], totalAssets: 9040191, taxPayable: 0 })
      if (url === '/finance/accounts') return Promise.resolve([])
      if (url === '/crm/customers') return Promise.resolve({ data: CUSTOMERS, total: 2, totalPages: 1 })
      if (url === '/inventory/suppliers') return Promise.resolve({ data: SUPPLIERS, total: 1, totalPages: 1 })
      return Promise.resolve({ data: [], total: 0, totalPages: 1 })
    }),
    post: vi.fn(() => Promise.resolve({ id: 'new-id' })),
    put: vi.fn(() => Promise.resolve({ message: 'ok' })),
    delete: vi.fn(() => Promise.resolve({ message: 'ok' })),
    patch: vi.fn(() => Promise.resolve({ message: 'ok' })),
    interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } },
  }
}))

function renderFinance() {
  return render(
    <AuthContext.Provider value={{ user: { permissions: '["*"]' }, login: vi.fn(), logout: vi.fn() }}>
      <MemoryRouter><FinancePage /></MemoryRouter>
    </AuthContext.Provider>
  )
}

/** 打开应收账款的新增发票弹窗 */
async function openSalesInvoiceModal() {
  // 标签页使用 role="tab"
  fireEvent.click(screen.getByRole('tab', { name: /应收账款/ }))
  await waitFor(() => expect(screen.getByText('新增应收发票')).toBeInTheDocument())
  fireEvent.click(screen.getByText('新增应收发票'))
  await waitFor(() => expect(screen.getByLabelText('关联客户')).toBeInTheDocument())
}

describe('Finance page', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it(' renders page title ', async () => {
    renderFinance()
    expect(screen.getByText('财务管理')).toBeInTheDocument()
  })

  it(' displays KPI stats ', async () => {
    renderFinance()
    await waitFor(() => {
      expect(api.get).toHaveBeenCalledWith('/finance/stats')
    })
  })

  it(' renders all tabs ', async () => {
    renderFinance()
    await waitFor(() => {
      expect(screen.getAllByText('会计科目').length).toBeGreaterThan(0)
    })
    expect(screen.getByText('凭证管理')).toBeInTheDocument()
    expect(screen.getAllByText('应收账款').length).toBeGreaterThan(0)
    expect(screen.getAllByText('应付账款').length).toBeGreaterThan(0)
  })

  it(' loads accounts on mount ', async () => {
    renderFinance()
    await waitFor(() => {
      expect(api.get).toHaveBeenCalledWith('/finance/accounts')
    })
  })

  describe('发票关联', () => {
    it('应收发票弹窗用下拉选择客户，选项来自 CRM 接口', async () => {
      renderFinance()
      await openSalesInvoiceModal()

      expect(api.get).toHaveBeenCalledWith('/crm/customers', { params: { limit: 100 } })
      const select = screen.getByLabelText('关联客户')
      expect(select.tagName).toBe('SELECT')
      for (const c of CUSTOMERS) {
        expect(within(select).getByRole('option', { name: c.name })).toBeInTheDocument()
      }
    })

    it('提交时发送 customer_id 而不是 party_name', async () => {
      renderFinance()
      await openSalesInvoiceModal()

      fireEvent.change(screen.getByLabelText('关联客户'), { target: { value: 'cust-1' } })
      fireEvent.change(screen.getByLabelText('发票金额 *'), { target: { value: '1000' } })
      fireEvent.click(screen.getByText('保存'))

      await waitFor(() => expect(api.post).toHaveBeenCalled())
      const [url, payload] = api.post.mock.calls.find(c => c[0] === '/finance/invoices')
      expect(url).toBe('/finance/invoices')
      expect(payload.type).toBe('sales')
      expect(payload.customer_id).toBe('cust-1')
      expect(payload.supplier_id).toBeNull()
      expect(payload.amount).toBe(1000)
      expect(payload).not.toHaveProperty('party_name')
    })

    it('未选择客户时不提交，并提示', async () => {
      renderFinance()
      await openSalesInvoiceModal()

      fireEvent.change(screen.getByLabelText('发票金额 *'), { target: { value: '1000' } })
      fireEvent.click(screen.getByText('保存'))

      expect(screen.getByRole('alert')).toHaveTextContent('请选择关联客户')
      expect(api.post).not.toHaveBeenCalledWith('/finance/invoices', expect.anything())
    })

    it('金额为 0 时不提交', async () => {
      renderFinance()
      await openSalesInvoiceModal()

      fireEvent.change(screen.getByLabelText('关联客户'), { target: { value: 'cust-1' } })
      fireEvent.change(screen.getByLabelText('发票金额 *'), { target: { value: '0' } })
      fireEvent.click(screen.getByText('保存'))

      expect(screen.getByRole('alert')).toHaveTextContent('发票金额必须大于 0')
      expect(api.post).not.toHaveBeenCalledWith('/finance/invoices', expect.anything())
    })

    it('应付发票弹窗改为供应商下拉并提交 supplier_id', async () => {
      renderFinance()
      fireEvent.click(screen.getByRole('tab', { name: /应付账款/ }))
      await waitFor(() => expect(screen.getByText('新增应付发票')).toBeInTheDocument())
      fireEvent.click(screen.getByText('新增应付发票'))
      await waitFor(() => expect(screen.getByLabelText('关联供应商')).toBeInTheDocument())

      expect(api.get).toHaveBeenCalledWith('/inventory/suppliers', { params: { limit: 100 } })
      fireEvent.change(screen.getByLabelText('关联供应商'), { target: { value: 'supp-1' } })
      fireEvent.change(screen.getByLabelText('发票金额 *'), { target: { value: '200' } })
      fireEvent.click(screen.getByText('保存'))

      await waitFor(() => expect(api.post).toHaveBeenCalled())
      const [, payload] = api.post.mock.calls.find(c => c[0] === '/finance/invoices')
      expect(payload.type).toBe('purchase')
      expect(payload.supplier_id).toBe('supp-1')
      expect(payload.customer_id).toBeNull()
      expect(payload).not.toHaveProperty('party_name')
    })
  })

  describe('列表加载', () => {
    it('凭证页签请求凭证接口', async () => {
      renderFinance()
      fireEvent.click(screen.getByRole('tab', { name: /凭证管理/ }))
      await waitFor(() => {
        expect(api.get).toHaveBeenCalledWith('/finance/vouchers', { params: { page: 1, limit: 20 } })
      })
    })

    it('应收页签以 type=sales 请求发票接口（回归：此前页签与接口键不一致，列表永远为空）', async () => {
      renderFinance()
      fireEvent.click(screen.getByRole('tab', { name: /应收账款/ }))
      await waitFor(() => {
        expect(api.get).toHaveBeenCalledWith('/finance/invoices', { params: { page: 1, limit: 20, type: 'sales' } })
      })
    })

    it('状态筛选写入请求参数并回到第一页', async () => {
      renderFinance()
      fireEvent.click(screen.getByRole('tab', { name: /应付账款/ }))
      fireEvent.change(screen.getByLabelText('按发票状态筛选'), { target: { value: 'unpaid' } })
      await waitFor(() => {
        expect(api.get).toHaveBeenCalledWith('/finance/invoices', { params: { page: 1, limit: 20, type: 'purchase', status: 'unpaid' } })
      })
    })
  })

  describe('发票付款', () => {
    it('弹窗校验超付金额，合法后提交 patch', async () => {
      renderFinance()
      // 等首屏 stats/accounts 请求出队后，再为发票列表排队一个一次性返回
      await waitFor(() => expect(api.get).toHaveBeenCalledWith('/finance/stats'))
      api.get.mockImplementationOnce(() => Promise.resolve({
        data: [{ id: 'inv-1', invoice_no: 'INV-001', amount: 800, tax: 0, total: 1000, paid_amount: 200, status: 'unpaid', due_date: '2026-01-01' }],
        total: 1,
        totalPages: 1,
      }))
      fireEvent.click(screen.getByRole('tab', { name: /应收账款/ }))
      fireEvent.click(await screen.findByLabelText('付款 INV-001'))

      const input = await screen.findByLabelText(/本次付款金额/)
      fireEvent.change(input, { target: { value: '2000' } })
      fireEvent.click(screen.getByText('确认付款'))
      expect(screen.getByRole('alert')).toHaveTextContent('付款金额不能超过未付金额')
      expect(api.patch).not.toHaveBeenCalled()

      fireEvent.change(input, { target: { value: '300' } })
      fireEvent.click(screen.getByText('确认付款'))
      await waitFor(() => {
        expect(api.patch).toHaveBeenCalledWith('/finance/invoices/inv-1/pay', { amount: 300 })
      })
    })
  })
})
