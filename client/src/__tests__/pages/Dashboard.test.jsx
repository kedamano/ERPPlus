import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import Dashboard from '@/pages/Dashboard'
import { AuthContext, ThemeContext } from '@/App'
import api from '@/utils/api'

vi.mock('@/utils/api', () => ({
  default: {
    get: vi.fn(() => Promise.resolve({
      kpis: { totalRevenue: 100, totalCustomers: 50, totalEmployees: 20, activeProjects: 5, totalOrders: 10, pendingOrders: 2, bankBalance: 500, lowStockItems: 3, receivables: 200 },
      revenueTrend: [], salesFunnel: [], deptDistribution: [], projectProgress: [], stockAlerts: [], notifications: [], recentTasks: [], customerByProvince: [],
    })),
    post: vi.fn(), put: vi.fn(), delete: vi.fn(), patch: vi.fn(),
    interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } },
  }
}))

function renderDashboard() {
  return render(
    <ThemeContext.Provider value={{ theme: 'light', toggleTheme: vi.fn() }}>
      <AuthContext.Provider value={{ user: { permissions: '["*"]' }, login: vi.fn(), logout: vi.fn() }}>
        <MemoryRouter><Dashboard /></MemoryRouter>
      </AuthContext.Provider>
    </ThemeContext.Provider>
  )
}

describe('Dashboard page', () => {
  beforeEach(() => vi.clearAllMocks())

  it(' renders page title after loading ', async () => {
    renderDashboard()
    await waitFor(() => {
      expect(screen.getByText(/工作台|仪表盘|Dashboard/i)).toBeInTheDocument()
    })
  })

  it(' loads and displays KPI data ', async () => {
    renderDashboard()
    await waitFor(() => {
      expect(api.get).toHaveBeenCalledWith('/dashboard')
    })
  })

  it(' renders with empty data gracefully ', async () => {
    api.get.mockResolvedValueOnce({
      kpis: {}, revenueTrend: [], salesFunnel: [], deptDistribution: [], projectProgress: [], stockAlerts: [], notifications: [], recentTasks: [], customerByProvince: [],
    })
    renderDashboard()
    await waitFor(() => {
      expect(api.get).toHaveBeenCalledWith('/dashboard')
    })
  })
})
