import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import CRMPage from '@/pages/CRM'
import { AuthContext } from '@/App'
import api from '@/utils/api'

vi.mock('@/utils/api', () => ({
  default: {
    get: vi.fn((url) => {
      if (url === '/crm/stats') return Promise.resolve({ totalCustomers: 50, totalLeadValue: 1000000, wonDeals: {}, openService: 3, stageStats: [], topCustomers: [], monthlyLeads: [] })
      return Promise.resolve({ data: [], total: 0, totalPages: 1 })
    }),
    post: vi.fn(() => Promise.resolve({ id: 'new-id' })),
    put: vi.fn(() => Promise.resolve({ message: 'ok' })),
    delete: vi.fn(() => Promise.resolve({ message: 'ok' })),
    patch: vi.fn(() => Promise.resolve({ message: 'ok' })),
    interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } },
  }
}))

function renderCRM() {
  return render(
    <AuthContext.Provider value={{ user: { permissions: '["*"]' }, login: vi.fn(), logout: vi.fn() }}>
      <MemoryRouter><CRMPage /></MemoryRouter>
    </AuthContext.Provider>
  )
}

describe('CRM page', () => {
  beforeEach(() => vi.clearAllMocks())

  it(' renders page title ', async () => {
    renderCRM()
    expect(screen.getByText('客户关系管理')).toBeInTheDocument()
  })

  it(' displays KPI stats ', async () => {
    renderCRM()
    await waitFor(() => {
      expect(screen.getByText('客户总数')).toBeInTheDocument()
    })
  })

  it(' renders all tabs ', async () => {
    renderCRM()
    expect(screen.getByText('客户列表')).toBeInTheDocument()
    expect(screen.getByText('销售线索')).toBeInTheDocument()
    expect(screen.getByText('服务请求')).toBeInTheDocument()
  })

  it(' loads customers on mount ', async () => {
    renderCRM()
    await waitFor(() => {
      expect(api.get).toHaveBeenCalledWith('/crm/customers', expect.any(Object))
    })
  })

  it(' switches tab on click ', async () => {
    renderCRM()
    await waitFor(() => { expect(api.get).toHaveBeenCalledWith('/crm/customers', expect.any(Object)) })
    fireEvent.click(screen.getByRole('button', { name: /销售线索/ }))
    await waitFor(() => {
      expect(api.get).toHaveBeenCalledWith('/crm/leads', expect.any(Object))
    })
  })
})
