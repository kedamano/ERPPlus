import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import Modal from '@/components/ui/Modal'

describe('Modal', () => {
  it('渲染标题、内容与底部操作区', () => {
    render(
      <Modal title="新增产品" onClose={vi.fn()} footer={<button>保存</button>}>
        <p>表单内容</p>
      </Modal>
    )
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(screen.getByText('新增产品')).toBeInTheDocument()
    expect(screen.getByText('表单内容')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '保存' })).toBeInTheDocument()
  })

  it('未传 footer 时不渲染底部区域', () => {
    const { container } = render(<Modal title="详情" onClose={vi.fn()}>内容</Modal>)
    expect(container.querySelector('.modal-footer')).toBeNull()
  })

  it('按 Esc 关闭', () => {
    const onClose = vi.fn()
    render(<Modal title="详情" onClose={onClose}>内容</Modal>)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('点击遮罩关闭，点击内容区不关闭', () => {
    const onClose = vi.fn()
    const { container } = render(<Modal title="详情" onClose={onClose}>内容</Modal>)
    fireEvent.mouseDown(screen.getByText('内容'))
    expect(onClose).not.toHaveBeenCalled()
    fireEvent.mouseDown(container.querySelector('.modal-overlay'))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('closeOnOverlay=false 时点击遮罩不关闭', () => {
    const onClose = vi.fn()
    const { container } = render(<Modal title="详情" onClose={onClose} closeOnOverlay={false}>内容</Modal>)
    fireEvent.mouseDown(container.querySelector('.modal-overlay'))
    expect(onClose).not.toHaveBeenCalled()
  })

  it('open=false 不渲染', () => {
    const { container } = render(<Modal open={false} title="详情" onClose={vi.fn()}>内容</Modal>)
    expect(container.firstChild).toBeNull()
  })

  it('打开时锁定 body 滚动，关闭后恢复', () => {
    const { unmount } = render(<Modal title="详情" onClose={vi.fn()}>内容</Modal>)
    expect(document.body.style.overflow).toBe('hidden')
    unmount()
    expect(document.body.style.overflow).toBe('')
  })
})
