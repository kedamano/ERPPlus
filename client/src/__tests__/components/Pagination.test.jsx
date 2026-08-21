import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import Pagination from '@/components/Pagination'

describe('Pagination component', () => {
  it(' renders page numbers ', () => {
    render(<Pagination total={50} page={2} limit={10} totalPages={5} onChange={vi.fn()} />)
    expect(screen.getByRole('button', { name: '2' })).toBeInTheDocument()
  })

  it(' disables previous button on first page ', () => {
    render(<Pagination total={50} page={1} limit={10} totalPages={5} onChange={vi.fn()} />)
    const prevBtn = screen.getByRole('button', { name: /上一页|前/i })
    expect(prevBtn).toBeDisabled()
  })

  it(' disables next button on last page ', () => {
    render(<Pagination total={50} page={5} limit={10} totalPages={5} onChange={vi.fn()} />)
    const nextBtn = screen.getByRole('button', { name: /下一页|后/i })
    expect(nextBtn).toBeDisabled()
  })

  it(' calls onChange on page click ', () => {
    const onChange = vi.fn()
    render(<Pagination total={50} page={1} limit={10} totalPages={5} onChange={onChange} />)
    fireEvent.click(screen.getByRole('button', { name: '3' }))
    expect(onChange).toHaveBeenCalledWith(3)
  })

  it(' calls onChange on next button click ', () => {
    const onChange = vi.fn()
    render(<Pagination total={50} page={1} limit={10} totalPages={5} onChange={onChange} />)
    fireEvent.click(screen.getByRole('button', { name: /下一页|后/i }))
    expect(onChange).toHaveBeenCalledWith(2)
  })

  it(' calls onChange on prev button click ', () => {
    const onChange = vi.fn()
    render(<Pagination total={50} page={3} limit={10} totalPages={5} onChange={onChange} />)
    fireEvent.click(screen.getByRole('button', { name: /上一页|前/i }))
    expect(onChange).toHaveBeenCalledWith(2)
  })

  it(' shows total count ', () => {
    render(<Pagination total={123} page={1} limit={10} totalPages={13} onChange={vi.fn()} />)
    expect(screen.getByText(/123/)).toBeInTheDocument()
  })
})
