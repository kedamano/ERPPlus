import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import DataTable from '@/components/ui/DataTable'
import { AuthContext } from '@/context/AuthContext'

const columns = [
  { key: 'code', title: '编码' },
  { key: 'name', title: '名称', render: row => <strong>{row.name}</strong> },
]

function renderTable(props = {}, auth = { permissions: '["*"]' }) {
  return render(
    <AuthContext.Provider value={{ user: auth }}>
      <DataTable columns={columns} rows={[{ id: '1', code: 'P1', name: '螺丝' }]} {...props} />
    </AuthContext.Provider>
  )
}

describe('DataTable', () => {
  it('渲染表头与数据行', () => {
    renderTable()
    expect(screen.getByText('编码')).toBeInTheDocument()
    expect(screen.getByText('P1')).toBeInTheDocument()
    expect(screen.getByText('螺丝')).toBeInTheDocument()
  })

  it('无数据时展示空态而不是空表格', () => {
    renderTable({ rows: [], empty: { title: '暂无产品', hint: '先去新增一个' } })
    expect(screen.getByText('暂无产品')).toBeInTheDocument()
    expect(screen.getByText('先去新增一个')).toBeInTheDocument()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
  })

  it('错误态展示原因并支持重试', () => {
    const onRetry = vi.fn()
    renderTable({ error: { error: '数据库连接失败' }, onRetry })
    expect(screen.getByText('数据库连接失败')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /重试/ }))
    expect(onRetry).toHaveBeenCalledTimes(1)
  })

  it('加载态渲染骨架屏', () => {
    const { container } = renderTable({ loading: true })
    expect(container.querySelector('.table-skeleton')).toBeTruthy()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
  })

  it('无权限的列不渲染', () => {
    renderTable(
      { columns: [...columns, { key: 'salary', title: '薪资', permission: 'hr' }] },
      { permissions: '["inventory"]' }
    )
    expect(screen.queryByText('薪资')).not.toBeInTheDocument()
    expect(screen.getByText('编码')).toBeInTheDocument()
  })

  it('点击可排序表头按当前页排序，再次点击切换方向', () => {
    const rows = [
      { id: '1', code: 'P2', name: '乙' },
      { id: '2', code: 'P1', name: '甲' },
    ]
    renderTable({ rows, columns: [{ key: 'code', title: '编码', sortable: true }, columns[1]] })
    const header = screen.getByRole('button', { name: /编码/ })
    fireEvent.click(header)
    let cells = screen.getAllByRole('row').slice(1).map(r => r.cells[0].textContent)
    expect(cells).toEqual(['P1', 'P2'])
    fireEvent.click(header)
    cells = screen.getAllByRole('row').slice(1).map(r => r.cells[0].textContent)
    expect(cells).toEqual(['P2', 'P1'])
  })

  it('传分页参数时渲染分页器', () => {
    const { container } = renderTable({ pagination: { page: 2, limit: 10, total: 25, totalPages: 3, onChange: vi.fn() } })
    expect(container.querySelector('.pagination')).toBeTruthy()
    expect(screen.getByText('25')).toBeInTheDocument()
    expect(container.querySelector('.pagination-btn.active').textContent).toBe('2')
  })

  it('点击行触发 onRowClick', () => {
    const onRowClick = vi.fn()
    renderTable({ onRowClick })
    fireEvent.click(screen.getByText('P1').closest('tr'))
    expect(onRowClick).toHaveBeenCalledTimes(1)
  })
})
