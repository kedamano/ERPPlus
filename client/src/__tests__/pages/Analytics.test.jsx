import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import Analytics from '@/pages/Analytics'
import { AuthContext } from '@/App'
import api from '@/utils/api'

vi.mock('@/utils/api', () => ({
  default: {
    get: vi.fn((url) => {
      if (url === '/bi/overview') return Promise.resolve({
        hr: { totalEmployees: 20, newEmployeesMonth: 2, avgSalary: 15000, openJobs: 3, totalCandidates: 10 },
        crm: { totalCustomers: 50, wonDealAmount: 100000, openLeads: 5, openTickets: 3 },
        inventory: { totalProducts: 100, lowStock: 5, inventoryValue: 10000, pendingOrders: 2 },
        finance: { bankBalance: 500000, receivables: 100000, payables: 50000, monthRevenue: 10000 },
        projects: { activeProjects: 5, overdueTasks: 1, totalTasks: 20, doneTasks: 10, completionRate: 50 },
      })
      return Promise.resolve({ data: [], total: 0 })
    }),
    post: vi.fn(), put: vi.fn(), delete: vi.fn(), patch: vi.fn(),
    interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } },
  }
}))

function renderAnalytics() {
  return render(
    <AuthContext.Provider value={{ user: { permissions: '["*"]' }, login: vi.fn(), logout: vi.fn() }}>
      <MemoryRouter><Analytics /></MemoryRouter>
    </AuthContext.Provider>
  )
}

describe('Analytics page', () => {
  beforeEach(() => vi.clearAllMocks())

  it(' renders page title ', async () => {
    renderAnalytics()
    expect(screen.getByText('商业智能与分析')).toBeInTheDocument()
  })

  it(' loads data on mount ', async () => {
    renderAnalytics()
    await waitFor(() => {
      expect(api.get).toHaveBeenCalled()
    })
  })
})
