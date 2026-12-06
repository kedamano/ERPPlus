import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, within, fireEvent } from '@testing-library/react'
import ImportWizard from '@/components/ImportWizard'
import api from '@/utils/api'

const COLUMNS = [
  { key: 'code', label: '产品编码', required: true },
  { key: 'name', label: '产品名称', required: true },
  { key: 'sale_price', label: '销售价', required: false },
]

const PREVIEW = {
  entity: 'products',
  label: '产品',
  strategy: 'skip',
  columns: COLUMNS,
  rows: [
    { rowNo: 2, data: { code: 'P-1', name: '合格产品', sale_price: '10' }, errors: [], action: 'create', existingId: null },
    { rowNo: 3, data: { code: 'P-2', name: '', sale_price: '5' }, errors: ['产品名称不能为空'], action: 'create', existingId: null },
    { rowNo: 4, data: { code: 'P-3', name: '已存在产品', sale_price: '8' }, errors: [], action: 'skip', existingId: 'x1' },
  ],
  summary: { total: 3, valid: 2, invalid: 1, willCreate: 1, willUpdate: 0, willSkip: 1 },
}

vi.mock('@/utils/api', () => ({
  default: {
    get: vi.fn(() => Promise.resolve(new Blob(['csv']))),
    post: vi.fn((url) => {
      if (url === '/import/products/analyze') return Promise.resolve(PREVIEW)
      if (url === '/import/products/commit') return Promise.resolve({ created: 1, updated: 0, skipped: 1, message: '导入完成' })
      return Promise.resolve({})
    }),
    interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } },
  }
}))

// jsdom 没实现 URL.createObjectURL，模板下载会用到
beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:x'), revokeObjectURL: vi.fn() }))
})

function pickFile(name = 'products.xlsx') {
  const input = document.querySelector('input[type="file"]')
  const file = new File(['x'], name, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  fireEvent.change(input, { target: { files: [file] } })
  return file
}

function renderWizard(props = {}) {
  return render(
    <ImportWizard entity="products" label="产品" onClose={vi.fn()} onDone={vi.fn()} {...props} />
  )
}

describe('ImportWizard', () => {
  it('初始显示上传步骤与两个模板下载按钮', () => {
    renderWizard()
    expect(screen.getByText(/批量导入产品/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /下载 Excel 模板/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /下载 CSV 模板/ })).toBeInTheDocument()
    // 未选文件时不能开始预览
    expect(screen.getByRole('button', { name: '开始预览' })).toBeDisabled()
  })

  it('下载模板走 entity 对应的接口并带上格式', async () => {
    renderWizard()
    fireEvent.click(screen.getByRole('button', { name: /下载 CSV 模板/ }))
    await waitFor(() => {
      expect(api.get).toHaveBeenCalledWith('/import/products/template', expect.objectContaining({ params: { format: 'csv' } }))
    })
  })

  it('选择文件后可以开始预览，预览结果带行号与错误原因', async () => {
    renderWizard()
    pickFile()
    fireEvent.click(screen.getByRole('button', { name: '开始预览' }))

    await waitFor(() => expect(screen.getByText('共 3 行')).toBeInTheDocument())

    // 上传走 FormData，并带 strategy
    const [, body, config] = api.post.mock.calls[0]
    expect(body).toBeInstanceOf(FormData)
    expect(config.params.strategy).toBe('skip')

    expect(screen.getByText('可导入 2')).toBeInTheDocument()
    expect(screen.getByText('有错误 1')).toBeInTheDocument()
    expect(screen.getByText(/产品名称不能为空/)).toBeInTheDocument()

    // 行号与 Excel 一致
    const rows = screen.getAllByRole('row')
    expect(within(rows[2]).getByText('3')).toBeInTheDocument()
    expect(within(rows[3]).getByText('已存在·跳过')).toBeInTheDocument()
  })

  it('有错误行时给出明确提示，且只提交有效行', async () => {
    renderWizard()
    pickFile()
    fireEvent.click(screen.getByRole('button', { name: '开始预览' }))
    await waitFor(() => expect(screen.getByText(/1 行未通过校验/)).toBeInTheDocument())

    fireEvent.click(screen.getByRole('button', { name: /确认导入 2 条/ }))
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(2))

    const [url, payload] = api.post.mock.calls[1]
    expect(url).toBe('/import/products/commit')
    // 把预览行原样回传，由服务端复核；错误行服务端会丢弃
    expect(payload.rows).toHaveLength(3)
    expect(payload.strategy).toBe('skip')
  })

  it('切换覆盖策略会重新校验', async () => {
    renderWizard()
    pickFile()
    fireEvent.click(screen.getByRole('button', { name: '开始预览' }))
    await waitFor(() => expect(screen.getByText('共 3 行')).toBeInTheDocument())

    const radios = screen.getAllByRole('radio')
    fireEvent.click(radios[1])   // 覆盖

    await waitFor(() => {
      const analyzeCalls = api.post.mock.calls.filter(c => c[0] === '/import/products/analyze')
      expect(analyzeCalls).toHaveLength(2)
      expect(analyzeCalls[1][2].params.strategy).toBe('update')
    })
  })

  it('导入成功后显示结果汇总，点完成回调 onDone 并关闭', async () => {
    const onDone = vi.fn()
    const onClose = vi.fn()
    render(<ImportWizard entity="products" label="产品" onClose={onClose} onDone={onDone} />)

    pickFile()
    fireEvent.click(screen.getByRole('button', { name: '开始预览' }))
    await waitFor(() => expect(screen.getByText('共 3 行')).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: /确认导入 2 条/ }))

    await waitFor(() => expect(screen.getByText('导入完成')).toBeInTheDocument())
    expect(screen.getByText('新增 1 条 · 更新 0 条 · 跳过 1 条')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '完成' }))
    expect(onDone).toHaveBeenCalled()
    expect(onClose).toHaveBeenCalled()
  })

  it('校验失败时展示服务端返回的错误文案，停留在上传步骤', async () => {
    api.post.mockRejectedValueOnce({ error: '文件缺少必填列：产品名称', code: 1009000007 })
    renderWizard()

    pickFile()
    fireEvent.click(screen.getByRole('button', { name: '开始预览' }))

    await waitFor(() => expect(screen.getByText(/文件缺少必填列：产品名称/)).toBeInTheDocument())
    expect(screen.getByRole('button', { name: '开始预览' })).toBeInTheDocument()
  })

  it('扩展名不在白名单时前端先拦下，不发请求', async () => {
    renderWizard()
    pickFile('products.txt')
    fireEvent.click(screen.getByRole('button', { name: '开始预览' }))

    await waitFor(() => expect(screen.getByText('仅支持 .xlsx / .xls / .csv 文件')).toBeInTheDocument())
    expect(api.post).not.toHaveBeenCalled()
  })

  it('预览全部无效时禁用确认按钮', async () => {
    api.post.mockResolvedValueOnce({
      ...PREVIEW,
      summary: { total: 1, valid: 0, invalid: 1, willCreate: 0, willUpdate: 0, willSkip: 0 },
      rows: [{ rowNo: 2, data: { code: '', name: '' }, errors: ['产品编码不能为空'], action: 'create' }],
    })
    renderWizard()

    pickFile()
    fireEvent.click(screen.getByRole('button', { name: '开始预览' }))
    await waitFor(() => expect(screen.getByText(/产品编码不能为空/)).toBeInTheDocument())
    expect(screen.getByRole('button', { name: '确认导入 0 条' })).toBeDisabled()
  })
})
