import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'

// Mock react-router-dom to avoid nested Router issues
vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual('react-router-dom')
  return {
    ...actual,
    BrowserRouter: ({ children }) => <div>{children}</div>,
    MemoryRouter: ({ children }) => <div>{children}</div>,
    Routes: ({ children }) => <div>{children}</div>,
    Route: () => null,
    Navigate: () => null,
    Link: ({ children, to }) => <a href={to}>{children}</a>,
    NavLink: ({ children, to }) => <a href={to}>{children}</a>,
    useNavigate: () => vi.fn(),
    useLocation: () => ({ pathname: '/' }),
    useParams: () => ({}),
  }
})

import App, { AuthContext, ThemeContext } from '@/App'

vi.mock('@/utils/api', () => ({
  default: {
    get: vi.fn(() => Promise.resolve({ data: [], total: 0 })),
    post: vi.fn(), put: vi.fn(), delete: vi.fn(), patch: vi.fn(),
    interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } },
  }
}))

function renderApp(opts = {}) {
  const user = opts.user || null
  const ctx = { user, login: vi.fn(), logout: vi.fn() }
  const themeCtx = { theme: 'light', toggleTheme: vi.fn() }
  return render(
    <ThemeContext.Provider value={themeCtx}>
      <AuthContext.Provider value={ctx}>
        <App />
      </AuthContext.Provider>
    </ThemeContext.Provider>
  )
}

describe('App routing', () => {
  beforeEach(() => { localStorage.clear(); vi.clearAllMocks() })

  it(' renders without crashing when no user ', () => {
    renderApp({ user: null })
    expect(document.body).toBeInTheDocument()
  })

  it(' reads theme from localStorage ', () => {
    localStorage.setItem('erp_theme', 'dark')
    renderApp({ user: null })
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark')
  })
})
