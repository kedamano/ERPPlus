import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import DocumentOcrModal from '@/components/DocumentOcrModal'
import api from '@/utils/api'

vi.mock('@/utils/api', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(), delete: vi.fn(), patch: vi.fn(),
    interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } },
  },
}))

const OCR_RESULT = {
  docType: 'invoice',
  docTypeLabel: '发票',
  documentNo: 'INV-2026-888',
  date: '2026-12-20',
  dueDate: '2027-01-19',
  counterparty: '武汉钢铁集团有限公司',
  amount: 10000.5,
  tax: 1300.07,
  total: 11300.57,
  currency: 'CNY',
  items: [{ name: '智能传感器模块A型', quantity: 10, unitPrice: 1000.05, amount: 10000.5 }],
  confidence: 0.92,
  notes: '合同编号 HT-001',
  model: 'glm-4v-flash',
}

function makeFile(name = 'invoice.png', type = 'image/png') {
  return new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])], name, { type })
}

describe('DocumentOcrModal', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    api.get.mockResolvedValue({ configured: true, maxSizeMB: 8, model: 'glm-4v-flash' })
  })

  it('上传图片后调用识别接口并展示可编辑结果', async () => {
    api.post.mockResolvedValue(OCR_RESULT)
    const onApply = vi.fn()
    const { container } = render(
      <DocumentOcrModal open onClose={vi.fn()} defaultDocType="invoice" onApply={onApply} />
    )
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/ocr/status'))

    const input = container.querySelector('input[type="file"]')
    fireEvent.change(input, { target: { files: [makeFile()] } })
    await waitFor(() => expect(screen.getByAltText('单据预览')).toBeInTheDocument())

    fireEvent.click(screen.getByRole('button', { name: /开始识别/ }))
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/ocr/extract', expect.objectContaining({
      docType: 'invoice',
      image: expect.stringContaining('data:image/png;base64,'),
    })))
    await waitFor(() => expect(screen.getByText('识别结果')).toBeInTheDocument())
    expect(screen.getByDisplayValue('INV-2026-888')).toBeInTheDocument()
    expect(screen.getByDisplayValue('武汉钢铁集团有限公司')).toBeInTheDocument()
    expect(screen.getByText('置信度 92%')).toBeInTheDocument()
    expect(screen.getByDisplayValue('智能传感器模块A型')).toBeInTheDocument()

    fireEvent.change(screen.getByDisplayValue('INV-2026-888'), { target: { value: 'INV-EDITED' } })
    fireEvent.click(screen.getByRole('button', { name: /应用到表单/ }))
    expect(onApply).toHaveBeenCalledWith(expect.objectContaining({ documentNo: 'INV-EDITED', total: 11300.57 }))
  })

  it('未配置密钥时显示提示并禁用识别', async () => {
    api.get.mockResolvedValue({ configured: false, maxSizeMB: 8 })
    render(<DocumentOcrModal open onClose={vi.fn()} defaultDocType="invoice" onApply={vi.fn()} />)
    await waitFor(() => expect(screen.getByText(/未配置 GLM_API_KEY/)).toBeInTheDocument())
    expect(screen.getByRole('button', { name: /开始识别/ })).toBeDisabled()
  })

  it('拒绝不支持的图片格式', async () => {
    const { container } = render(<DocumentOcrModal open onClose={vi.fn()} defaultDocType="invoice" onApply={vi.fn()} />)
    await waitFor(() => expect(api.get).toHaveBeenCalled())
    const input = container.querySelector('input[type="file"]')
    fireEvent.change(input, { target: { files: [new File(['hello'], 'a.txt', { type: 'text/plain' })] } })
    await waitFor(() => expect(screen.getByText(/仅支持 PNG/)).toBeInTheDocument())
  })

  it('识别失败时展示后端错误信息', async () => {
    api.post.mockRejectedValue({ error: '单据识别失败，请稍后重试或手动填写' })
    const { container } = render(<DocumentOcrModal open onClose={vi.fn()} defaultDocType="invoice" onApply={vi.fn()} />)
    await waitFor(() => expect(api.get).toHaveBeenCalled())
    const input = container.querySelector('input[type="file"]')
    fireEvent.change(input, { target: { files: [makeFile()] } })
    await waitFor(() => expect(screen.getByAltText('单据预览')).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: /开始识别/ }))
    await waitFor(() => expect(screen.getByText('单据识别失败，请稍后重试或手动填写')).toBeInTheDocument())
  })
})
