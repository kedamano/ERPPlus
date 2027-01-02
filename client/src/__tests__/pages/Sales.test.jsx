import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import SalesPage from '@/pages/Sales'
import { AuthContext } from '@/App'
import api from '@/utils/api'

const ORDERS = [
  { id: 'o1', order_no: 'SO202612060001', customer_name: '杭州云启科技', total_amount: 12000, status: 'draft', order_date: '2026-12-06', expected_date: '2026-12-20' },
  { id: 'o2', order_no: 'SO202612060002', customer_name: '上海恒远贸易', total_amount: 3600, status: 'shipped', order_date: '2026-12-05', expected_date: null },
]

vi.mock('@/utils/api', () => ({
  default: {
    get: vi.fn((url) => {
      if (url === '/sales/sales-orders') return Promise.resolve({ data: ORDERS, total: 2, totalPages: 1 })
      if (url === '/crm/customers') return Promise.resolve({ data: [{ id: 'c1', name: '杭州云启科技' }], total: 1 })
      if (url === '/inventory/products') return Promise.resolve({ data: [{ id: 'p1', name: '工业传感器', stock_qty: 80, sale_price: 1200 }], total: 1 })
      return Promise.resolve({ data: [], total: 0, totalPages: 1 })
    }),
    post: vi.fn(() => Promise.resolve({ id: 'new', order_no: 'SO202612069999' })),
    put: vi.fn(() => Promise.resolve({ message: 'ok' })),
    delete: vi.fn(), patch: vi.fn(),
    interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } },
  }
}))

// 页面里用 confirm/alert 做二次确认，jsdom 未实现，需要打桩
beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal('confirm', vi.fn(() => true))
  vi.stubGlobal('alert', vi.fn())
})

function renderSales() {
  return render(
    <AuthContext.Provider value={{ user: { permissions: '["*"]' }, login: vi.fn(), logout: vi.fn() }}>
      <MemoryRouter><SalesPage /></MemoryRouter>
    </AuthContext.Provider>
  )
}

describe('Sales page', () => {
  it(' renders page title and subtitle ', () => {
    renderSales()
    expect(screen.getByText('销售订单')).toBeInTheDocument()
    expect(screen.getByText(/发货出库 → 开具应收发票/)).toBeInTheDocument()
  })

  it(' loads orders from the sales endpoint on mount ', async () => {
    renderSales()
    await waitFor(() => {
      expect(api.get).toHaveBeenCalledWith('/sales/sales-orders',
        expect.objectContaining({ params: expect.objectContaining({ page: 1, limit: 20 }) }))
    })
  })

  it(' renders order rows with customer and formatted amount ', async () => {
    renderSales()
    await waitFor(() => expect(screen.getByText('SO202612060001')).toBeInTheDocument())
    expect(screen.getByText('杭州云启科技')).toBeInTheDocument()
    // 金额千分位
    expect(screen.getByText('¥12,000')).toBeInTheDocument()
  })

  it(' maps status codes to Chinese labels ', async () => {
    renderSales()
    await waitFor(() => expect(screen.getByText('SO202612060001')).toBeInTheDocument())
    const rows = screen.getAllByRole('row')
    // 第一行是表头，其后依次是两条订单
    expect(within(rows[1]).getByText('草稿')).toBeInTheDocument()
    expect(within(rows[2]).getByText('已发货')).toBeInTheDocument()
  })

  it(' only offers actions allowed by the state machine ', async () => {
    renderSales()
    await waitFor(() => expect(screen.getByText('SO202612060001')).toBeInTheDocument())
    // 草稿单：可确认、可发货、可取消
    expect(screen.getAllByRole('button', { name: '确认' })).toHaveLength(1)
    expect(screen.getAllByRole('button', { name: '发货' })).toHaveLength(1)
    expect(screen.getAllByRole('button', { name: '取消' })).toHaveLength(1)
    // 已发货单：可开票、可关闭，但不再有发货/确认
    expect(screen.getAllByRole('button', { name: '开票' })).toHaveLength(1)
    expect(screen.getAllByRole('button', { name: '关闭订单' })).toHaveLength(1)
  })

  it(' creates an order through the modal', async () => {
    const { default: userEvent } = await import('@testing-library/user-event')
    const user = userEvent.setup()
    renderSales()

    await waitFor(() => expect(screen.getByText('SO202612060001')).toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: /新建订单/ }))

    const modal = screen.getByText('新建销售订单').closest('.modal')
    const combos = within(modal).getAllByRole('combobox')

    // 未选客户时前端直接拦截，不发请求
    await user.click(within(modal).getByRole('button', { name: '保存订单' }))
    expect(await within(modal).findByText(/请先选择客户/)).toBeInTheDocument()
    expect(api.post).not.toHaveBeenCalled()

    await user.selectOptions(combos[0], 'c1')
    // combos[1] 是明细里的产品下拉，选中后应自动带出 sale_price
    await user.selectOptions(combos[1], 'p1')
    await user.click(within(modal).getByRole('button', { name: '保存订单' }))

    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith('/sales/sales-orders', expect.objectContaining({
        customer_id: 'c1',
        items: [{ product_id: 'p1', quantity: 1, unit_price: 1200 }],
      }))
    })
  })

  it(' ships an order and hits the status endpoint ', async () => {
    const { default: userEvent } = await import('@testing-library/user-event')
    const user = userEvent.setup()
    renderSales()

    await waitFor(() => expect(screen.getByText('SO202612060001')).toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: '发货' }))

    expect(globalThis.confirm).toHaveBeenCalled()
    await waitFor(() => {
      expect(api.put).toHaveBeenCalledWith('/sales/sales-orders/o1/status', { status: 'shipped' })
    })
  })

  it(' invoices a shipped order ', async () => {
    const { default: userEvent } = await import('@testing-library/user-event')
    const user = userEvent.setup()
    renderSales()

    await waitFor(() => expect(screen.getByText('SO202612060002')).toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: '开票' }))

    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith('/sales/sales-orders/o2/invoice', {})
    })
  })

  it(' shows an error banner when the list request fails ', async () => {
    api.get.mockImplementationOnce(() => Promise.reject({ error: '无权访问该模块' }))
    renderSales()
    expect(await screen.findByText('无权访问该模块')).toBeInTheDocument()
  })
})
