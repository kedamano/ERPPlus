import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, fireEvent, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import UsersPage from '@/pages/Users'
import { AuthContext } from '@/App'
import api from '@/utils/api'

const ROLES = [
  { id: 'role-1', name: '财务经理', description: '财务', permissions: '["finance"]', menus: '["finance"]', data_scope: 'all', fields: '{}', user_count: 1 },
  { id: 'role-2', name: '普通员工', description: '基础', permissions: '["dashboard"]', menus: '["dashboard"]', data_scope: 'self', fields: '{}', user_count: 3 },
]
const USERS = [
  { id: 'u-1', username: 'wangfang', full_name: '王芳', email: 'w@e.com', status: 'active', role_ids: ['role-1'], role_names: ['财务经理'] },
]
const FIELD_REGISTRY = {
  entities: [{ entity: 'employees', fields: ['salary', 'id_card', 'birth_date'] }],
  dataScopes: ['all', 'dept_and_child', 'dept', 'self'],
}

vi.mock('@/utils/api', () => ({
  default: {
    get: vi.fn((url) => {
      if (url === '/users') return Promise.resolve({ data: USERS, total: 1, totalPages: 1 })
      if (url === '/users/roles/list') return Promise.resolve(ROLES)
      if (url === '/users/departments/list') return Promise.resolve([])
      if (url === '/users/authz/fields') return Promise.resolve(FIELD_REGISTRY)
      return Promise.resolve({ data: [], total: 0, totalPages: 1 })
    }),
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
  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(window, 'alert').mockImplementation(() => {})
  })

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

  it(' 用户列表展示多角色名称 ', async () => {
    renderUsers()
    await waitFor(() => expect(screen.getByText('财务经理')).toBeInTheDocument())
  })

  describe('角色管理', () => {
    it(' 角色标签页展示数据范围与使用人数 ', async () => {
      renderUsers()
      fireEvent.click(screen.getByText('角色权限'))
      await waitFor(() => expect(screen.getByText('财务经理')).toBeInTheDocument())
      expect(screen.getByText('全部数据')).toBeInTheDocument()
      expect(screen.getByText('仅本人')).toBeInTheDocument()
    })

    it(' 打开角色编辑器并保存授权配置 ', async () => {
      renderUsers()
      fireEvent.click(screen.getByText('角色权限'))
      await waitFor(() => expect(screen.getByText('新建角色')).toBeInTheDocument())
      fireEvent.click(screen.getByText('新建角色'))

      await waitFor(() => expect(screen.getByTestId('role-fields')).toBeInTheDocument())
      fireEvent.change(screen.getByLabelText('角色名称 *'), { target: { value: '审计专员' } })
      // 勾选功能权限与菜单（同名标签在两个分组中各出现一次，用 testid 定位）
      fireEvent.click(within(screen.getByTestId('role-perms')).getByLabelText('财务管理'))
      fireEvent.click(within(screen.getByTestId('role-menus')).getByLabelText('商业智能'))
      // 勾选敏感字段
      fireEvent.click(within(screen.getByTestId('role-fields')).getByLabelText('薪资'))
      // 选择数据范围
      fireEvent.change(screen.getByLabelText('数据范围'), { target: { value: 'dept' } })

      fireEvent.click(screen.getByText('保存角色'))
      await waitFor(() => expect(api.post).toHaveBeenCalledWith('/users/roles', expect.objectContaining({
        name: '审计专员',
        data_scope: 'dept',
        permissions: expect.arrayContaining(['finance']),
        menus: expect.arrayContaining(['analytics']),
        fields: { employees: ['salary'] },
      })))
    })

    it(' 编辑已有角色走 PUT ', async () => {
      renderUsers()
      fireEvent.click(screen.getByText('角色权限'))
      await waitFor(() => expect(screen.getAllByText('配置授权').length).toBeGreaterThan(0))
      fireEvent.click(screen.getAllByText('配置授权')[0])
      await waitFor(() => expect(screen.getByText(/配置角色 — 财务经理/)).toBeInTheDocument())
      fireEvent.click(screen.getByText('保存角色'))
      await waitFor(() => expect(api.put).toHaveBeenCalledWith('/users/roles/role-1', expect.objectContaining({ name: '财务经理' })))
    })
  })

  describe('用户多角色分配', () => {
    it(' 打开分配弹窗并提交 role_ids ', async () => {
      renderUsers()
      // 操作列的分配按钮带 title="分配角色"，避免与"角色权限"标签页混淆
      await waitFor(() => expect(screen.getAllByTitle('分配角色').length).toBeGreaterThan(0))
      fireEvent.click(screen.getAllByTitle('分配角色')[0])
      await waitFor(() => expect(screen.getByText(/分配角色 — 王芳/)).toBeInTheDocument())

      // 勾选第二个角色
      const checkboxes = screen.getAllByRole('checkbox')
      expect(checkboxes).toHaveLength(2)
      expect(checkboxes[0]).toBeChecked()
      expect(checkboxes[1]).not.toBeChecked()
      fireEvent.click(checkboxes[1])

      fireEvent.click(screen.getByText('保存'))
      await waitFor(() => expect(api.put).toHaveBeenCalledWith('/users/u-1/roles', { role_ids: ['role-1', 'role-2'] }))
    })
  })
})
