import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import UsersPage from '@/pages/Users'
import { AuthContext } from '@/App'
import api from '@/utils/api'

vi.mock('@/utils/api', () => ({
  default: {
    get: vi.fn(() => Promise.resolve({ data: [], total: 0, totalPages: 1 })),
    post: vi.fn(() => Promise.resolve({ id: 'new-id' })),
    put: vi.fn(() => Promise.resolve({ message: 'ok' })),
    delete: vi.fn(() => Promise.resolve({ message: 'ok' })),
    patch: vi.fn(() => Promise.resolve({ message: 'ok' })),
    interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } },
  }
}))

function renderUsers() {
  return render(
    <AuthContext.Provider value={{ user: { permissions: '["*"]' }, login: vi.fn(), logout: vi.fn() }}>
      <MemoryRouter><UsersPage /></MemoryRouter>
    </AuthContext.Provider>
  )
}

describe('Users page', () => {
  beforeEach(() => vi.clearAllMocks())

  it(' renders page title ', async () => {
    renderUsers()
    expect(screen.getByText('用户与权限管理')).toBeInTheDocument()
  })

  it(' renders tabs ', async () => {
    renderUsers()
    expect(screen.getByText('用户管理')).toBeInTheDocument()
    expect(screen.getByText('角色权限')).toBeInTheDocument()
    expect(screen.getByText('部门管理')).toBeInTheDocument()
  })

  it(' loads data on mount ', async () => {
    renderUsers()
    await waitFor(() => {
      expect(api.get).toHaveBeenCalledWith('/users', expect.any(Object))
    })
  })
})
