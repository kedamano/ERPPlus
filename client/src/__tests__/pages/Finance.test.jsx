import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import FinancePage from '@/pages/Finance'
import { AuthContext } from '@/App'
import api from '@/utils/api'

vi.mock('@/utils/api', () => ({
  default: {
    get: vi.fn((url) => {
      if (url === '/finance/stats') return Promise.resolve({ cashBalance: 85000, bankBalance: 3280000, receivables: 5675191, payables: 4028525, overdueReceivables: 20, monthlyIncome: [], monthlyExpense: [], totalAssets: 9040191, taxPayable: 0 })
      if (url === '/finance/accounts') return Promise.resolve([])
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

describe('Finance page', () => {
  beforeEach(() => vi.clearAllMocks())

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
    // "应收账款" appears multiple times (tab + stat label) - use getAllByText
    expect(screen.getAllByText('应收账款').length).toBeGreaterThan(0)
    expect(screen.getAllByText('应付账款').length).toBeGreaterThan(0)
  })

  it(' loads accounts on mount ', async () => {
    renderFinance()
    await waitFor(() => {
      expect(api.get).toHaveBeenCalledWith('/finance/accounts')
    })
  })
})
