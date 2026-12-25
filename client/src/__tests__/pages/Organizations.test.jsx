import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import OrganizationsPage from '@/pages/Organizations'
import { AuthContext } from '@/App'
import api from '@/utils/api'

const ORGS = [
  { id: 'org-hq', code: 'HQ', name: 'ERPPlus 科技有限公司', short_name: '总部', base_currency: 'CNY', status: 'active', is_default: true },
  { id: 'org-east', code: 'EAST', name: 'ERPPlus 华东分公司', short_name: '华东分公司', base_currency: 'CNY', status: 'active' },
]
const CURRENCIES = [
  { code: 'CNY', name: '人民币', symbol: '¥', rate_to_base: 1, is_base: 1 },
  { code: 'USD', name: '美元', symbol: '$', rate_to_base: 7.2, is_base: 0 },
]

vi.mock('@/utils/api', () => ({
  default: {
    get: vi.fn((url) => {
      if (url === '/organizations') return Promise.resolve(ORGS)
      if (url === '/currencies') return Promise.resolve(CURRENCIES)
      return Promise.resolve([])
    }),
    post: vi.fn(() => Promise.resolve({ id: 'org-new' })),
    put: vi.fn(() => Promise.resolve({ message: 'ok' })),
    delete: vi.fn(), patch: vi.fn(),
    interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } },
  }
}))

function renderPage(permissions = '["*"]') {
  return render(
    <AuthContext.Provider value={{ user: { permissions }, login: vi.fn(), logout: vi.fn() }}>
      <MemoryRouter><OrganizationsPage /></MemoryRouter>
    </AuthContext.Provider>
  )
}

describe('Organizations page', () => {
  beforeEach(() => vi.clearAllMocks())

  it('renders organizations and currencies tabs', async () => {
    renderPage()
    expect(screen.getByText('组织与币种')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByText('ERPPlus 科技有限公司')).toBeInTheDocument())
    expect(screen.getByText('ERPPlus 华东分公司')).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: /币种与汇率/ })).toBeInTheDocument()
  })

  it('shows currency rates and updates a rate', async () => {
    renderPage()
    fireEvent.click(screen.getByRole('tab', { name: /币种与汇率/ }))
    await waitFor(() => expect(screen.getByText('USD')).toBeInTheDocument())
    expect(screen.getByText('7.2000')).toBeInTheDocument()

    const editButtons = screen.getAllByRole('button', { name: '编辑' })
    fireEvent.click(editButtons[editButtons.length - 1])
    const rateInput = await screen.findByLabelText('折算汇率 *')
    fireEvent.change(rateInput, { target: { value: '7.3' } })
    fireEvent.click(screen.getByRole('button', { name: '保存' }))
    await waitFor(() => {
      expect(api.put).toHaveBeenCalledWith('/currencies/USD', expect.objectContaining({ rate_to_base: 7.3 }))
    })
  })

  it('creates a new organization as admin', async () => {
    renderPage()
    await waitFor(() => expect(screen.getByText('ERPPlus 科技有限公司')).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: /新增组织/ }))
    fireEvent.change(screen.getByLabelText('组织编码 *'), { target: { value: 'south' } })
    fireEvent.change(screen.getByLabelText('组织名称 *'), { target: { value: '华南分公司' } })
    fireEvent.click(screen.getByRole('button', { name: '保存' }))
    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith('/organizations', expect.objectContaining({ code: 'SOUTH', name: '华南分公司' }))
    })
  })

  it('hides management actions for non-admin users', async () => {
    renderPage('["dashboard"]')
    await waitFor(() => expect(screen.getByText('ERPPlus 科技有限公司')).toBeInTheDocument())
    expect(screen.queryByRole('button', { name: /新增组织/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '编辑' })).not.toBeInTheDocument()
  })
})
