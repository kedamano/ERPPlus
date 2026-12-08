import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, act, fireEvent } from '@testing-library/react'
import { ToastContainer, toast } from '@/components/ui/Toast'

describe('Toast', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('展示 success / error 提示', () => {
    render(<ToastContainer />)
    act(() => { toast.success('保存成功'); toast.error('库存不足') })
    expect(screen.getByText('保存成功')).toBeInTheDocument()
    expect(screen.getByText('库存不足')).toBeInTheDocument()
  })

  it('到时自动消失', () => {
    render(<ToastContainer />)
    act(() => { toast.success('保存成功', { duration: 1000 }) })
    expect(screen.getByText('保存成功')).toBeInTheDocument()
    act(() => { vi.advanceTimersByTime(1100) })
    expect(screen.queryByText('保存成功')).not.toBeInTheDocument()
  })

  it('可手动关闭', () => {
    render(<ToastContainer />)
    act(() => { toast.info('提示') })
    fireEvent.click(screen.getByRole('button', { name: '关闭提示' }))
    expect(screen.queryByText('提示')).not.toBeInTheDocument()
  })

  it('空内容不生成提示', () => {
    render(<ToastContainer />)
    act(() => { toast.error('') })
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('无容器时调用不抛错', () => {
    expect(() => toast.error('离线提示')).not.toThrow()
  })
})
