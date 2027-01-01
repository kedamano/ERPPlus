import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import SystemMaintenance from '@/pages/SystemMaintenance'
import api from '@/utils/api'

vi.mock('@/utils/api', () => ({
  default: {
    get: vi.fn(() => Promise.resolve({ data: [{ name: 'erp-20270101-100000-000.db', size: 204800, mtime: '2027-01-01T10:00:00.000Z' }], total: 1 })),
    post: vi.fn((url) => {
      if (url === '/system/backups') return Promise.resolve({ name: 'erp-20270101-110000-000.db', size: 210000, verification: { ok: true }, message: '数据库备份成功' })
      if (url === '/system/backups/verify') return Promise.resolve({ ok: true, result: ['ok'] })
      if (url === '/system/backups/restore') return Promise.resolve({ message: '数据库已恢复，请重启服务使连接生效' })
      return Promise.resolve({})
    }),
    put: vi.fn(), delete: vi.fn(), patch: vi.fn(),
    interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } },
  },
}))

describe('SystemMaintenance page', () => {
  beforeEach(() => vi.clearAllMocks())

  it('lists backups and triggers create, verify and restore', async () => {
    render(<SystemMaintenance />)
    expect(screen.getByText('数据备份与恢复')).toBeInTheDocument()
    expect(await screen.findByText('erp-20270101-100000-000.db')).toBeInTheDocument()
    expect(screen.getByText('200.0 KB')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /立即备份/ }))
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/system/backups', { keep: 14 }))

    fireEvent.click(screen.getByRole('button', { name: '校验' }))
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/system/backups/verify', { name: 'erp-20270101-100000-000.db' }))
    expect(await screen.findByText(/完整性校验通过/)).toBeInTheDocument()

    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true)
    fireEvent.click(screen.getByRole('button', { name: '恢复' }))
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/system/backups/restore', { name: 'erp-20270101-100000-000.db' }))
    confirmSpy.mockRestore()
  })
})
