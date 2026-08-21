import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import ProjectsPage from '@/pages/Projects'
import { AuthContext } from '@/App'
import api from '@/utils/api'

vi.mock('@/utils/api', () => ({
  default: {
    get: vi.fn((url) => {
      if (url === '/projects/stats/overview') return Promise.resolve({ total: 10, inProgress: 5, planning: 2, completed: 3, totalBudget: 1000000, actualCost: 500000, taskStats: [], overdueProjects: 1 })
      return Promise.resolve({ data: [], total: 0, totalPages: 1 })
    }),
    post: vi.fn(() => Promise.resolve({ id: 'new-id' })),
    put: vi.fn(() => Promise.resolve({ message: 'ok' })),
    delete: vi.fn(() => Promise.resolve({ message: 'ok' })),
    patch: vi.fn(() => Promise.resolve({ message: 'ok' })),
    interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } },
  }
}))

function renderProjects() {
  return render(
    <AuthContext.Provider value={{ user: { permissions: '["*"]' }, login: vi.fn(), logout: vi.fn() }}>
      <MemoryRouter><ProjectsPage /></MemoryRouter>
    </AuthContext.Provider>
  )
}

describe('Projects page', () => {
  beforeEach(() => vi.clearAllMocks())

  it(' renders page title ', async () => {
    renderProjects()
    expect(screen.getByText('项目管理')).toBeInTheDocument()
  })

  it(' displays KPI stats ', async () => {
    renderProjects()
    await waitFor(() => {
      expect(screen.getByText('项目总数')).toBeInTheDocument()
    })
  })

  it(' renders search and filter controls ', async () => {
    renderProjects()
    expect(screen.getByPlaceholderText('搜索项目...')).toBeInTheDocument()
  })

  it(' loads project list on mount ', async () => {
    renderProjects()
    await waitFor(() => {
      expect(api.get).toHaveBeenCalledWith('/projects', expect.any(Object))
    })
  })
})
