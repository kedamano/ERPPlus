import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import FinancePage from '@/pages/Finance'
import { AuthContext } from '@/App'
import api from '@/utils/api'

const CURRENCIES = [
  { code: 'CNY', name: '人民币', symbol: '¥', rate_to_base: 1, is_base: 1 },
  { code: 'USD', name: '美元', symbol: '$', rate_to_base: 7.2, is_base: 0 },
]

vi.mock('@/utils/api', () => ({
  default: {
    get: vi.fn((url) => {
      if (url === '/finance/stats') return Promise.resolve({ monthlyIncome: [], monthlyExpense: [] })
      if (url === '/finance/accounts') return Promise.resolve([])
      if (url === '/currencies') return Promise.resolve(CURRENCIES)
      if (url === '/crm/customers') return Promise.resolve({ data: [{ id: 'c1', name: '格力电器' }], total: 1 })
      if (url === '/inventory/suppliers') return Promise.resolve({ data: [], total: 0 })
      if (url === '/finance/invoices') return Promise.resolve({
        data: [{ id: 'inv-usd', invoice_no: 'INV-USD-1', amount: 1000, tax: 130, total: 1130, base_total: 8136, currency: 'USD', status: 'unpaid', paid_amount: 0 }],
        total: 1, totalPages: 1,
      })
      return Promise.resolve({ data: [], total: 0, totalPages: 1 })
    }),
    post: vi.fn(() => Promise.resolve({ id: 'new' })),
    put: vi.fn(), delete: vi.fn(), patch: vi.fn(),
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

describe('Finance multi-currency UI', () => {
  beforeEach(() => vi.clearAllMocks())

  it('submits selected currency and shows base conversion preview', async () => {
    renderFinance()
    fireEvent.click(screen.getByRole('tab', { name: /应收账款/ }))
    await waitFor(() => expect(screen.getByText('新增应收发票')).toBeInTheDocument())
    fireEvent.click(screen.getByText('新增应收发票'))
    await waitFor(() => expect(screen.getByLabelText('关联客户')).toBeInTheDocument())

    fireEvent.change(screen.getByLabelText('关联客户'), { target: { value: 'c1' } })
    fireEvent.change(screen.getByLabelText('发票金额 *'), { target: { value: '1000' } })
    fireEvent.change(screen.getByLabelText('币种'), { target: { value: 'USD' } })
    expect(screen.getByText(/折算本位币/)).toBeInTheDocument()

    fireEvent.click(screen.getByText('保存'))
    await waitFor(() => {
      const [, payload] = api.post.mock.calls.find(c => c[0] === '/finance/invoices')
      expect(payload.currency).toBe('USD')
    })
  })

  it('displays foreign invoice amount with currency symbol and base total', async () => {
    renderFinance()
    fireEvent.click(screen.getByRole('tab', { name: /应收账款/ }))
    await waitFor(() => expect(screen.getByText('INV-USD-1')).toBeInTheDocument())
    expect(screen.getByText('$1,130')).toBeInTheDocument()
    expect(screen.getByText('≈ ¥8,136')).toBeInTheDocument()
  })
})
