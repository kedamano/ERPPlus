import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import InventoryPage from '@/pages/Inventory'
import { AuthContext } from '@/App'
import api from '@/utils/api'

vi.mock('@/utils/api', () => ({
  default: {
    get: vi.fn((url) => {
      if (url === '/inventory/inventory/stats') return Promise.resolve({ totalProducts: 10, lowStock: 2, totalValue: 5000, categoryStats: [], recentTx: [] })
      return Promise.resolve({ data: [], total: 0, totalPages: 1 })
    }),
    post: vi.fn(() => Promise.resolve({ id: 'new-id' })),
    put: vi.fn(() => Promise.resolve({ message: 'ok' })),
    delete: vi.fn(() => Promise.resolve({ message: 'ok' })),
    patch: vi.fn(() => Promise.resolve({ message: 'ok' })),
    interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } },
  }
}))

function renderInventory() {
  return render(
    <AuthContext.Provider value={{ user: { permissions: '["*"]' }, login: vi.fn(), logout: vi.fn() }}>
      <MemoryRouter><InventoryPage /></MemoryRouter>
    </AuthContext.Provider>
  )
}

describe('Inventory page', () => {
  beforeEach(() => vi.clearAllMocks())

  it(' renders page title ', async () => {
    renderInventory()
    expect(screen.getByText('供应链管理')).toBeInTheDocument()
  })

  it(' displays KPI stats ', async () => {
    renderInventory()
    await waitFor(() => {
      expect(api.get).toHaveBeenCalledWith('/inventory/inventory/stats')
    })
  })

  it(' renders all tabs ', async () => {
    renderInventory()
    expect(screen.getByText('产品库存')).toBeInTheDocument()
    expect(screen.getByText('供应商')).toBeInTheDocument()
    expect(screen.getByText('采购订单')).toBeInTheDocument()
  })

  it(' loads products on mount ', async () => {
    renderInventory()
    await waitFor(() => {
      expect(api.get).toHaveBeenCalledWith('/inventory/products', expect.any(Object))
    })
  })
})
