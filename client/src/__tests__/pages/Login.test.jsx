import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import LoginPage from '@/pages/Login'
import { AuthContext } from '@/App'
import api from '@/utils/api'

vi.mock('@/utils/api', () => ({
  default: {
    get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn(), patch: vi.fn(),
    interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } },
  }
}))

function renderLogin() {
  const ctx = { user: null, login: vi.fn(), logout: vi.fn() }
  return {
    ...render(
      <AuthContext.Provider value={ctx}>
        <MemoryRouter><LoginPage /></MemoryRouter>
      </AuthContext.Provider>
    ),
    ctx,
  }
}

describe('Login page', () => {
  beforeEach(() => vi.clearAllMocks())

  it(' renders logo and title ', () => {
    renderLogin()
    expect(screen.getByText('ERPPlus')).toBeInTheDocument()
  })

  it(' renders username and password inputs via placeholder ', () => {
    renderLogin()
    expect(screen.getByPlaceholderText('请输入用户名')).toBeInTheDocument()
    expect(screen.getByPlaceholderText('请输入密码')).toBeInTheDocument()
  })

  it(' inputs are initially empty (security best practice) ', () => {
    renderLogin()
    expect(screen.getByPlaceholderText('请输入用户名')).toHaveValue('')
    expect(screen.getByPlaceholderText('请输入密码')).toHaveValue('')
  })

  it(' updates form on input change ', () => {
    renderLogin()
    const usernameInput = screen.getByPlaceholderText('请输入用户名')
    fireEvent.change(usernameInput, { target: { value: 'newuser' } })
    expect(usernameInput).toHaveValue('newuser')
  })

  it(' calls API on form submit with entered credentials ', async () => {
    api.post.mockResolvedValueOnce({ token: 't', user: { id: '1' } })
    const { ctx } = renderLogin()
    fireEvent.change(screen.getByPlaceholderText('请输入用户名'), { target: { value: 'admin' } })
    fireEvent.change(screen.getByPlaceholderText('请输入密码'), { target: { value: 'Admin@123' } })
    fireEvent.click(screen.getByText('登录系统'))
    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith('/auth/login', expect.objectContaining({ username: 'admin', password: 'Admin@123' }))
    })
    expect(ctx.login).toHaveBeenCalled()
  })

  it(' shows error message on failed login ', async () => {
    api.post.mockRejectedValueOnce({ error: '用户名或密码错误' })
    renderLogin()
    // 表单带 required，空表单不会触发提交，需先填入凭据
    fireEvent.change(screen.getByPlaceholderText('请输入用户名'), { target: { value: 'admin' } })
    fireEvent.change(screen.getByPlaceholderText('请输入密码'), { target: { value: 'wrong-password' } })
    fireEvent.click(screen.getByText('登录系统'))
    await waitFor(() => {
      expect(screen.getByText('用户名或密码错误')).toBeInTheDocument()
    })
    expect(api.post).toHaveBeenCalledWith('/auth/login', { username: 'admin', password: 'wrong-password' })
  })
})
