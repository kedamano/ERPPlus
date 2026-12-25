import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import CommandPalette from '@/components/CommandPalette'
import api from '@/utils/api'

vi.mock('@/utils/api', () => ({
  default: {
    get: vi.fn(() => Promise.resolve({
      query: '格力',
      total: 1,
      groups: [{
        type: 'customers',
        label: '客户',
        icon: 'fa-solid fa-handshake',
        items: [{ id: 'c1', title: '格力电器股份有限公司', subtitle: '吴志远 · 珠海', meta: '信用 A', path: '/crm?tab=customers&q=格力' }],
      }],
    })),
    post: vi.fn(), put: vi.fn(), delete: vi.fn(), patch: vi.fn(),
    interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } },
  },
}))

function LocationProbe() {
  const loc = useLocation()
  return <div data-testid="location">{loc.pathname}{loc.search}</div>
}

const NAV_ITEMS = [
  { path: '/', icon: 'fa-solid fa-gauge-high', label: '工作台' },
  { path: '/sales', icon: 'fa-solid fa-file-invoice-dollar', label: '销售订单' },
]

function renderPalette(props = {}) {
  return render(
    <MemoryRouter initialEntries={['/']}>
      <CommandPalette open onClose={props.onClose || vi.fn()} onAskAI={props.onAskAI || vi.fn()} navItems={NAV_ITEMS} />
      <LocationProbe />
    </MemoryRouter>
  )
}

describe('CommandPalette', () => {
  beforeEach(() => vi.clearAllMocks())

  it(' renders search input and navigation when opened ', () => {
    renderPalette()
    expect(screen.getByLabelText('搜索或提问')).toBeInTheDocument()
    expect(screen.getByText('页面导航')).toBeInTheDocument()
    expect(screen.getByText('销售订单')).toBeInTheDocument()
  })

  it(' renders nothing when closed ', () => {
    render(
      <MemoryRouter>
        <CommandPalette open={false} onClose={vi.fn()} onAskAI={vi.fn()} navItems={NAV_ITEMS} />
      </MemoryRouter>
    )
    expect(screen.queryByLabelText('搜索或提问')).not.toBeInTheDocument()
  })

  it(' searches across modules and shows results ', async () => {
    renderPalette()
    fireEvent.change(screen.getByLabelText('搜索或提问'), { target: { value: '格力' } })
    await waitFor(() => {
      expect(api.get).toHaveBeenCalledWith('/search', { params: { q: '格力', limit: 5 } })
      expect(screen.getByText('格力电器股份有限公司')).toBeInTheDocument()
    })
  })

  it(' asks AI when the AI row is submitted ', async () => {
    const onAskAI = vi.fn()
    const onClose = vi.fn()
    renderPalette({ onAskAI, onClose })
    const input = screen.getByLabelText('搜索或提问')
    fireEvent.change(input, { target: { value: '本月利润如何' } })
    await waitFor(() => expect(screen.getByText(/问 AI：本月利润如何/)).toBeInTheDocument())
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(onAskAI).toHaveBeenCalledWith('本月利润如何')
    expect(onClose).toHaveBeenCalled()
  })

  it(' navigates to a result on click ', async () => {
    renderPalette()
    fireEvent.change(screen.getByLabelText('搜索或提问'), { target: { value: '格力' } })
    await waitFor(() => expect(screen.getByText('格力电器股份有限公司')).toBeInTheDocument())
    fireEvent.click(screen.getByText('格力电器股份有限公司'))
    await waitFor(() => {
      expect(screen.getByTestId('location').textContent).toContain('/crm')
    })
  })

  it(' closes on Escape ', () => {
    const onClose = vi.fn()
    renderPalette({ onClose })
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(onClose).toHaveBeenCalled()
  })
})
