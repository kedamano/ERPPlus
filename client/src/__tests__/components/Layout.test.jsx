import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import Layout from '@/components/Layout'
import { AuthContext, ThemeContext } from '@/App'

vi.mock('@/utils/api', () => ({
  default: {
    get: vi.fn(() => Promise.resolve({ notifications: [] })),
    post: vi.fn(), put: vi.fn(), delete: vi.fn(), patch: vi.fn(),
    interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } },
  }
}))

function renderLayout(overrides = {}) {
  const user = overrides.user || { username: 'admin', permissions: '["*"]' }
  const defaultCtx = { user, login: vi.fn(), logout: overrides.logout || vi.fn() }
  const themeCtx = { theme: 'light', toggleTheme: vi.fn() }
  return {
    ...render(
      <ThemeContext.Provider value={themeCtx}>
        <AuthContext.Provider value={defaultCtx}>
          <MemoryRouter>
            <Layout>
              <div data-testid="child-content">Page Content</div>
            </Layout>
          </MemoryRouter>
        </AuthContext.Provider>
      </ThemeContext.Provider>
    ),
    ctx: defaultCtx,
  }
}

describe('Layout component', () => {
  beforeEach(() => vi.clearAllMocks())

  it(' renders children content ', () => {
    renderLayout()
    expect(screen.getByTestId('child-content')).toBeInTheDocument()
  })

  it(' renders navigation groups ', () => {
    renderLayout()
    expect(screen.getByText('核心模块')).toBeInTheDocument()
    expect(screen.getByText('智能工具')).toBeInTheDocument()
    expect(screen.getByText('系统管理')).toBeInTheDocument()
  })

  it(' renders all module links for super admin ', () => {
    renderLayout({ user: { permissions: '["*"]' } })
    expect(screen.getAllByText('工作台').length).toBeGreaterThan(0)
    expect(screen.getByText('人力资源')).toBeInTheDocument()
    expect(screen.getByText('客户关系')).toBeInTheDocument()
    expect(screen.getByText('供应链')).toBeInTheDocument()
    expect(screen.getByText('财务管理')).toBeInTheDocument()
  })

  it(' hides links when user lacks permission ', () => {
    renderLayout({ user: { permissions: '["dashboard"]' } })
    expect(screen.queryByText('人力资源')).not.toBeInTheDocument()
    expect(screen.queryByText('客户关系')).not.toBeInTheDocument()
  })

  it(' filters navigation by aggregated menu permissions ', () => {
    // menus 存在时以菜单权限为准：即使模块权限包含 hr，菜单未授权也不显示
    renderLayout({ user: { permissions: '["dashboard","hr"]', menus: '["dashboard"]' } })
    // 工作台同时出现在导航与面包屑
    expect(screen.getAllByText('工作台').length).toBeGreaterThan(0)
    expect(screen.queryByText('人力资源')).not.toBeInTheDocument()
  })

  it(' menu wildcard shows all navigation groups ', () => {
    renderLayout({ user: { permissions: '["*"]', menus: '["*"]' } })
    expect(screen.getByText('核心模块')).toBeInTheDocument()
    expect(screen.getByText('智能工具')).toBeInTheDocument()
    expect(screen.getByText('系统管理')).toBeInTheDocument()
  })

  it(' shows user name in header and sidebar footer ', () => {
    renderLayout({ user: { username: 'testuser', permissions: '["*"]' } })
    // 用户名同时出现在顶栏用户菜单与侧边栏底部，均属正常渲染
    expect(screen.getAllByText('testuser').length).toBeGreaterThan(0)
  })

  it(' calls logout on button click ', async () => {
    const logout = vi.fn()
    renderLayout({ logout })
    fireEvent.click(screen.getByRole('button', { name: /退出/ }))
    expect(logout).toHaveBeenCalled()
  })

  it(' shows finance hub entry without secondary menus ', () => {
    renderLayout({ user: { permissions: '["dashboard","finance.gl"]', menus: '["dashboard","finance.gl"]' } })
    expect(screen.getByRole('link', { name: /财务云/ })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /总账/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /财务云/ })).not.toBeInTheDocument()
    expect(screen.queryByText('财务管理')).not.toBeInTheDocument()
    expect(document.querySelector('.nav-children')).toBeNull()
  })

  it(' shows core HR hub entry without secondary menus ', () => {
    renderLayout({ user: { permissions: '["dashboard","hr.onboarding"]', menus: '["dashboard","hr.onboarding"]' } })
    expect(screen.getByRole('link', { name: /核心人力云/ })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /入职管理/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /劳动合同/ })).not.toBeInTheDocument()
    expect(screen.queryByText('人力资源')).not.toBeInTheDocument()
    expect(document.querySelector('.nav-children')).toBeNull()
  })

  it(' shows org development hub entry without secondary menus ', () => {
    renderLayout({ user: { permissions: '["dashboard","org_dev.overview"]', menus: '["dashboard","org_dev.overview"]' } })
    expect(screen.getByRole('link', { name: /组织发展云/ })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /组织架构/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /编制管控/ })).not.toBeInTheDocument()
    expect(document.querySelector('.nav-children')).toBeNull()
  })

  it(' shows operations hub entry without secondary menus ', () => {
    renderLayout({ user: { permissions: '["dashboard","operations.production"]', menus: '["dashboard","operations.production"]' } })
    expect(screen.getByRole('link', { name: /运营协同云/ })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /生产管理/ })).not.toBeInTheDocument()
    expect(document.querySelector('.nav-children')).toBeNull()
  })
})
