import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import Layout from '@/components/Layout'
import { AuthContext, ThemeContext } from '@/App'

const ORGS = [
  { id: 'org-hq', code: 'HQ', name: 'ERPPlus 科技有限公司', short_name: '总部', base_currency: 'CNY', is_default: true },
  { id: 'org-east', code: 'EAST', name: 'ERPPlus 华东分公司', short_name: '华东分公司', base_currency: 'CNY' },
]

vi.mock('@/utils/api', () => ({
  default: {
    get: vi.fn((url) => {
      if (url === '/organizations') return Promise.resolve(ORGS)
      if (url === '/dashboard/notifications/unread-count') return Promise.resolve({ count: 0 })
      return Promise.resolve({})
    }),
    post: vi.fn(), put: vi.fn(), delete: vi.fn(), patch: vi.fn(),
    interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } },
  }
}))

function renderLayout() {
  return render(
    <ThemeContext.Provider value={{ theme: 'light', toggleTheme: vi.fn() }}>
      <AuthContext.Provider value={{ user: { username: 'admin', permissions: '["*"]' }, login: vi.fn(), logout: vi.fn() }}>
        <MemoryRouter>
          <Layout><div>content</div></Layout>
        </MemoryRouter>
      </AuthContext.Provider>
    </ThemeContext.Provider>
  )
}

describe('Organization switcher', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
  })

  it('shows current organization and lists accessible organizations', async () => {
    renderLayout()
    const trigger = await screen.findByRole('button', { name: '切换组织' })
    expect(trigger).toHaveTextContent('总部')
    fireEvent.click(trigger)
    expect(screen.getByRole('menu')).toBeInTheDocument()
    expect(screen.getByText('ERPPlus 华东分公司')).toBeInTheDocument()
    expect(screen.getByText('EAST · CNY')).toBeInTheDocument()
  })

  it('stores selected organization in localStorage', async () => {
    const reload = vi.fn()
    const originalLocation = window.location
    delete window.location
    window.location = { ...originalLocation, reload }
    try {
      renderLayout()
      const trigger = await screen.findByRole('button', { name: '切换组织' })
      fireEvent.click(trigger)
      fireEvent.click(screen.getByRole('menuitem', { name: /ERPPlus 华东分公司/ }))
      expect(localStorage.getItem('erp_org_id')).toBe('org-east')
      expect(reload).toHaveBeenCalled()
    } finally {
      window.location = originalLocation
    }
  })
})
