import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import AIAssistant from '@/pages/AIAssistant'
import { AuthContext } from '@/App'

vi.mock('@/utils/api', () => ({
  default: {
    get: vi.fn(() => Promise.resolve({ data: [], total: 0 })),
    post: vi.fn(() => Promise.resolve({ reply: 'mock' })),
    put: vi.fn(), delete: vi.fn(), patch: vi.fn(),
    interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } },
  }
}))

function renderAI() {
  return render(
    <AuthContext.Provider value={{ user: { permissions: '["*"]' }, login: vi.fn(), logout: vi.fn() }}>
      <MemoryRouter><AIAssistant /></MemoryRouter>
    </AuthContext.Provider>
  )
}

describe('AIAssistant page', () => {
  beforeEach(() => vi.clearAllMocks())

  it(' renders page title ', async () => {
    renderAI()
    expect(screen.getAllByText(/AI 助手/i).length).toBeGreaterThan(0)
  })

  it(' renders input area ', async () => {
    renderAI()
    expect(screen.getByPlaceholderText(/问我任何企业数据问题/i)).toBeInTheDocument()
  })

  it(' renders send button ', async () => {
    renderAI()
    expect(screen.getByRole('button', { name: '发送' })).toBeInTheDocument()
  })
})
