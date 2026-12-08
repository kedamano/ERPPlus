import { describe, it, expect } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { useQueryState } from '@/hooks/useQueryState'

function Probe() {
  const { values, setParam, reset } = useQueryState({ tab: 'products', page: 1, q: '' })
  const location = useLocation()
  return (
    <div>
      <span data-testid="tab">{values.tab}</span>
      <span data-testid="page">{values.page}</span>
      <span data-testid="q">{values.q}</span>
      <span data-testid="search">{location.search}</span>
      <button onClick={() => setParam('page', 3)}>page3</button>
      <button onClick={() => setParam('page', 1)}>page1</button>
      <button onClick={() => setParam('q', '螺丝')}>search</button>
      <button onClick={reset}>reset</button>
    </div>
  )
}

function renderProbe(entry = '/inventory') {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <Probe />
    </MemoryRouter>
  )
}

describe('useQueryState', () => {
  it('从 URL 读取并按默认值类型解析', () => {
    renderProbe('/inventory?tab=suppliers&page=2&q=abc')
    expect(screen.getByTestId('tab').textContent).toBe('suppliers')
    expect(screen.getByTestId('page').textContent).toBe('2')
    expect(screen.getByTestId('q').textContent).toBe('abc')
  })

  it('无参数时使用默认值', () => {
    renderProbe()
    expect(screen.getByTestId('tab').textContent).toBe('products')
    expect(screen.getByTestId('page').textContent).toBe('1')
  })

  it('setParam 写入 URL', () => {
    renderProbe()
    fireEvent.click(screen.getByText('page3'))
    expect(screen.getByTestId('search').textContent).toContain('page=3')
    expect(screen.getByTestId('page').textContent).toBe('3')
  })

  it('写回默认值时从 URL 移除该参数', () => {
    renderProbe('/inventory?page=3&q=abc')
    fireEvent.click(screen.getByText('page1'))
    expect(screen.getByTestId('search').textContent).not.toContain('page=')
    expect(screen.getByTestId('search').textContent).toContain('q=abc')
  })

  it('中文筛选值可正确往返', () => {
    renderProbe()
    fireEvent.click(screen.getByText('search'))
    expect(screen.getByTestId('q').textContent).toBe('螺丝')
  })

  it('reset 只清除本 Hook 管理的参数', () => {
    renderProbe('/inventory?tab=suppliers&page=2&foo=bar')
    fireEvent.click(screen.getByText('reset'))
    expect(screen.getByTestId('search').textContent).toContain('foo=bar')
    expect(screen.getByTestId('tab').textContent).toBe('products')
  })
})
