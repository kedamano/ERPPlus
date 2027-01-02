import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render } from '@testing-library/react'
import {
  useScrollRestore,
  readScrollPosition,
  writeScrollPosition,
  clearScrollPositions,
} from '@/hooks/useScrollRestore'

function Probe({ scrollKey }) {
  useScrollRestore(scrollKey)
  return <div data-testid="probe" />
}

function setScrollHeight(value) {
  Object.defineProperty(document.documentElement, 'scrollHeight', { value, configurable: true })
}

function setScrollY(value) {
  Object.defineProperty(window, 'scrollY', { value, writable: true, configurable: true })
  Object.defineProperty(window, 'pageYOffset', { value, writable: true, configurable: true })
}

describe('useScrollRestore', () => {
  let scrollTo

  beforeEach(() => {
    vi.useFakeTimers()
    clearScrollPositions()
    window.sessionStorage.clear()
    scrollTo = vi.fn((x, y) => setScrollY(y))
    Object.defineProperty(window, 'scrollTo', { value: scrollTo, writable: true, configurable: true })
    Object.defineProperty(window, 'innerHeight', { value: 500, configurable: true })
    setScrollHeight(2000)
    setScrollY(0)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('没有保存位置时回到顶部', () => {
    render(<Probe scrollKey="org-a:/users" />)
    expect(scrollTo).toHaveBeenCalledWith(0, 0)
    expect(readScrollPosition('org-a:/users')).toBeNull()
  })

  it('按 key 恢复之前保存的滚动位置', () => {
    writeScrollPosition('org-a:/users?page=2', 320)
    render(<Probe scrollKey="org-a:/users?page=2" />)
    expect(scrollTo).toHaveBeenCalledWith(0, 320)
  })

  it('不同组织/页面的位置互相隔离', () => {
    writeScrollPosition('org-a:/users', 320)
    writeScrollPosition('org-b:/users', 120)
    render(<Probe scrollKey="org-b:/users?page=1" />)
    expect(scrollTo).toHaveBeenCalledWith(0, 0)
    expect(readScrollPosition('org-a:/users')).toBe(320)
    expect(readScrollPosition('org-b:/users')).toBe(120)
  })

  it('页面内容异步撑开后继续恢复到达目标位置', () => {
    writeScrollPosition('org-a:/inventory', 400)
    setScrollHeight(300) // 最大可滚动高度 0，暂时无法到达 400
    render(<Probe scrollKey="org-a:/inventory" />)
    expect(scrollTo).not.toHaveBeenCalledWith(0, 400)
    setScrollHeight(2000)
    vi.advanceTimersByTime(80)
    expect(scrollTo).toHaveBeenCalledWith(0, 400)
  })

  it('恢复完成后滚动会写回新位置，并在卸载时保存', () => {
    writeScrollPosition('org-a:/list', 100)
    const { unmount } = render(<Probe scrollKey="org-a:/list" />)
    // 恢复后等待稳定期结束，才允许把用户滚动写回
    vi.advanceTimersByTime(100)
    setScrollY(600)
    window.dispatchEvent(new Event('scroll'))
    vi.advanceTimersByTime(20)
    expect(readScrollPosition('org-a:/list')).toBe(600)

    setScrollY(720)
    unmount()
    expect(readScrollPosition('org-a:/list')).toBe(720)
  })

  it('用户主动滚动会中断恢复，避免被拉回旧位置', () => {
    writeScrollPosition('org-a:/long', 800)
    setScrollHeight(300)
    render(<Probe scrollKey="org-a:/long" />)
    window.dispatchEvent(new Event('wheel'))
    setScrollHeight(3000)
    vi.advanceTimersByTime(120)
    expect(scrollTo).not.toHaveBeenCalledWith(0, 800)
  })
})
