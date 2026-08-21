import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import HRPage from '@/pages/HR'
import { AuthContext } from '@/App'
import api from '@/utils/api'

vi.mock('@/utils/api', () => ({
  default: {
    get: vi.fn((url) => {
      if (url === '/hr/stats') return Promise.resolve({ totalEmployees: 20, newHires: 2, openJobs: 3, totalCandidates: 10, deptStats: [], avgSalary: 15000 })
      if (url === '/users/departments/list') return Promise.resolve([])
      return Promise.resolve({ data: [], total: 0, totalPages: 1 })
    }),
    post: vi.fn(() => Promise.resolve({ id: 'new-id' })),
    put: vi.fn(() => Promise.resolve({ message: 'ok' })),
    delete: vi.fn(() => Promise.resolve({ message: 'ok' })),
    patch: vi.fn(() => Promise.resolve({ message: 'ok' })),
    interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } },
  }
}))

function renderHR() {
  return render(
    <AuthContext.Provider value={{ user: { permissions: '["*"]' }, login: vi.fn(), logout: vi.fn() }}>
      <MemoryRouter><HRPage /></MemoryRouter>
    </AuthContext.Provider>
  )
}

describe('HR page', () => {
  beforeEach(() => vi.clearAllMocks())

  it(' renders page title ', async () => {
    renderHR()
    expect(screen.getByText('人力资源管理')).toBeInTheDocument()
  })

  it(' displays KPI stats ', async () => {
    renderHR()
    await waitFor(() => {
      expect(screen.getByText('在职员工')).toBeInTheDocument()
    })
  })

  it(' renders all tabs ', async () => {
    renderHR()
    expect(screen.getByText('员工档案')).toBeInTheDocument()
    expect(screen.getByText('招聘管理')).toBeInTheDocument()
    expect(screen.getByText('应聘者')).toBeInTheDocument()
    expect(screen.getByText('绩效考核')).toBeInTheDocument()
    expect(screen.getByText('培训管理')).toBeInTheDocument()
  })

  it(' loads employee list on mount ', async () => {
    renderHR()
    await waitFor(() => {
      expect(api.get).toHaveBeenCalledWith('/hr/employees', expect.any(Object))
    })
  })

  it(' switches tab on click ', async () => {
    renderHR()
    await waitFor(() => { expect(api.get).toHaveBeenCalledWith('/hr/employees', expect.any(Object)) })
    fireEvent.click(screen.getByText('招聘管理'))
    await waitFor(() => {
      expect(api.get).toHaveBeenCalledWith('/hr/jobs', expect.any(Object))
    })
  })
})
