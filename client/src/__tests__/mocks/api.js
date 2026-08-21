/**
 * API mock 工厂
 */
import { vi } from 'vitest'

export const mockUser = {
  id: 'user-1', username: 'admin', full_name: '系统管理员',
  email: 'admin@erp.com', role_name: '超级管理员',
  permissions: '["*"]', status: 'active',
}

export const mockLoginResponse = { token: 'mock-jwt-token', user: mockUser }

export const mockDashboard = {
  kpis: { totalRevenue: 100000, totalCustomers: 50, totalEmployees: 20, activeProjects: 5, totalOrders: 10, pendingOrders: 2, bankBalance: 500000, lowStockItems: 3, receivables: 200000 },
  revenueTrend: [{ month: '2026-01', income: 100, expense: 80 }],
  salesFunnel: [{ stage: 'lead', count: 5 }],
  deptDistribution: [{ name: 'IT', count: 5 }],
  projectProgress: [], stockAlerts: [], notifications: [], recentTasks: [], customerByProvince: [],
}

export const mockHRStats = { totalEmployees: 20, newHires: 2, openJobs: 3, totalCandidates: 10, deptStats: [{ name: 'IT', count: 5 }], avgSalary: 15000 }

export function installApiMock(overrides = {}) {
  return {
    get: vi.fn((url, config) => {
      const overridKey = '$' + url
      switch (true) {
        case url === '/dashboard': return Promise.resolve(overrides.dashboard || mockDashboard)
        case url === '/hr/stats': return Promise.resolve(overrides.hrStats || mockHRStats)
        case url === '/crm/stats': return Promise.resolve(overrides.crmStats || { totalCustomers: 0, totalLeadValue: 0, wonDeals: {}, openService: 0, stageStats: [], topCustomers: [], monthlyLeads: [] })
        case url === '/finance/stats': return Promise.resolve({ cashBalance: 0, bankBalance: 0, receivables: 0, payables: 0, overdueReceivables: 0, monthlyIncome: [], monthlyExpense: [], totalAssets: 0, taxPayable: 0 })
        case url === '/inventory/inventory/stats': return Promise.resolve({ totalProducts: 0, lowStock: 0, totalValue: 0, categoryStats: [], recentTx: [] })
        case url === '/projects/stats/overview': return Promise.resolve({ total: 0, inProgress: 0, planning: 0, completed: 0, totalBudget: 0, totalCost: 0, taskStats: [], overdueProjects: 0 })
        case url === '/hr/employees': case url === '/hr/jobs': case url === '/hr/candidates': case url === '/hr/performance': case url === '/hr/trainings':
        case url === '/crm/customers': case url === '/crm/leads': case url === '/crm/service': case url === '/finance/accounts': case url === '/finance/vouchers': case url === '/finance/invoices':
        case url === '/inventory/suppliers': case url === '/inventory/products': case url === '/inventory/purchase-orders': case url === '/projects': case url === '/users': case url === '/users/roles/list': case url === '/users/departments/list':
          return Promise.resolve({ data: overrides[overridKey] || [], total: (overrides[overridKey] || []).length, totalPages: 1 })
        default: return Promise.resolve({ data: [], total: 0, totalPages: 1 })
      }
    }),
    post: vi.fn(() => Promise.resolve({ id: 'new-id', message: 'ok', ...overrides })),
    put: vi.fn(() => Promise.resolve({ message: 'ok' })),
    delete: vi.fn(() => Promise.resolve({ message: 'ok' })),
    patch: vi.fn(() => Promise.resolve({ message: 'ok' })),
    interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } },
  }
}
