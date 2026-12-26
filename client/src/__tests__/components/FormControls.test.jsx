import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import {
  AttachmentPanel,
  FormField,
  MasterDataSelect,
  NumberInput,
  SearchInput,
  SelectInput,
  TextArea,
  TextInput,
} from '@/components/ui/FormControls'

describe('统一表单控件', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubGlobal('URL', Object.assign(URL, {
      createObjectURL: vi.fn(() => 'blob:preview'),
      revokeObjectURL: vi.fn(),
    }))
  })

  it('FormField 统一标签、必填、提示与错误排版', () => {
    render(
      <FormField label="客户名称" required hint="请输入完整名称" error="名称不能为空">
        <TextInput placeholder="请输入" />
      </FormField>
    )
    expect(screen.getByText('客户名称')).toBeInTheDocument()
    expect(screen.getByText('*')).toBeInTheDocument()
    expect(screen.getByText('名称不能为空')).toBeInTheDocument()
    expect(screen.queryByText('请输入完整名称')).not.toBeInTheDocument()
    expect(screen.getByPlaceholderText('请输入')).toHaveClass('ui-control')
  })

  it('文本、数字、下拉、多行文本共用 ui-control 样式', () => {
    const { container } = render(
      <div>
        <TextInput aria-label="文本" defaultValue="abc" />
        <NumberInput aria-label="数字" defaultValue={12} step="0.01" />
        <SelectInput aria-label="下拉" defaultValue="a" options={[{ value: 'a', label: '选项 A' }, { value: 'b', label: '选项 B' }]} />
        <TextArea aria-label="多行" rows={4} defaultValue="备注" />
      </div>
    )
    const text = screen.getByLabelText('文本')
    const number = screen.getByLabelText('数字')
    const select = screen.getByLabelText('下拉')
    const textarea = screen.getByLabelText('多行')
    expect(text).toHaveClass('ui-control')
    expect(number).toHaveClass('ui-control', 'ui-number')
    expect(select).toHaveClass('ui-control', 'ui-select')
    expect(textarea).toHaveClass('ui-control', 'ui-textarea')
    expect(textarea).toHaveAttribute('rows', '4')
    expect(container.querySelectorAll('.ui-control').length).toBe(4)
  })

  it('SearchInput 支持回车搜索、清空与 Esc 清空', () => {
    const onChange = vi.fn()
    const onSearch = vi.fn()
    const onClear = vi.fn()
    const { rerender } = render(
      <SearchInput value="格力" onChange={onChange} onSearch={onSearch} onClear={onClear} placeholder="搜索客户" />
    )
    const input = screen.getByPlaceholderText('搜索客户')
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(onSearch).toHaveBeenCalledWith('格力')
    fireEvent.click(screen.getByRole('button', { name: '清空搜索' }))
    expect(onChange).toHaveBeenCalledWith({ target: { value: '' } })
    expect(onClear).toHaveBeenCalled()
    rerender(<SearchInput value="格力" onChange={onChange} onSearch={onSearch} onClear={onClear} placeholder="搜索客户" />)
    fireEvent.keyDown(input, { key: 'Escape' })
    expect(onChange).toHaveBeenCalledTimes(2)
  })

  it('MasterDataSelect 支持搜索、选择、清空与键盘操作', async () => {
    const onChange = vi.fn()
    const options = [
      { value: 'c1', label: '格力电器', code: 'C001', description: '珠海' },
      { value: 'c2', label: '美的集团', code: 'C002', description: '佛山' },
    ]
    render(<MasterDataSelect value="" onChange={onChange} options={options} placeholder="请选择客户" searchPlaceholder="搜索客户" />)
    fireEvent.click(screen.getByRole('button', { name: '请选择客户' }))
    expect(screen.getByRole('listbox')).toBeInTheDocument()
    expect(screen.getByRole('option', { name: /格力电器/ })).toBeInTheDocument()
    fireEvent.change(screen.getByPlaceholderText('搜索客户'), { target: { value: '美的' } })
    expect(screen.queryByRole('option', { name: /格力电器/ })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('option', { name: /美的集团/ }))
    expect(onChange).toHaveBeenCalledWith('c2', expect.objectContaining({ label: '美的集团' }))

    onChange.mockClear()
    render(<MasterDataSelect value="c1" onChange={onChange} options={options} placeholder="请选择客户" />)
    fireEvent.click(screen.getByRole('button', { name: '清除选择' }))
    expect(onChange).toHaveBeenCalledWith('', null)
  })

  it('MasterDataSelect 支持键盘上下选择与回车确认', () => {
    const onChange = vi.fn()
    const options = [{ value: 'a', label: '选项 A' }, { value: 'b', label: '选项 B' }]
    render(<MasterDataSelect value="" onChange={onChange} options={options} placeholder="请选择" />)
    const trigger = screen.getByRole('button', { name: '请选择' })
    fireEvent.keyDown(trigger, { key: 'ArrowDown' })
    fireEvent.keyDown(trigger, { key: 'ArrowDown' })
    fireEvent.keyDown(trigger, { key: 'Enter' })
    expect(onChange).toHaveBeenCalledWith('b', expect.objectContaining({ label: '选项 B' }))
  })

  it('AttachmentPanel 支持选择、校验、预览与移除附件', async () => {
    const onChange = vi.fn()
    const onFilesSelected = vi.fn()
    const { container } = render(
      <AttachmentPanel onChange={onChange} onFilesSelected={onFilesSelected} maxSizeMB={1} maxFiles={2} title="单据附件" />
    )
    const input = container.querySelector('input[type="file"]')
    const image = new File([new Uint8Array([1, 2, 3])], 'invoice.png', { type: 'image/png' })
    fireEvent.change(input, { target: { files: [image] } })
    expect(onFilesSelected).toHaveBeenCalledWith([image])
    expect(onChange).toHaveBeenCalledWith([expect.objectContaining({ name: 'invoice.png', type: 'image/png' })])
    expect(await screen.findByAltText('附件预览')).toBeInTheDocument()

    const big = new File([new Uint8Array(2 * 1024 * 1024)], 'big.pdf', { type: 'application/pdf' })
    fireEvent.change(input, { target: { files: [big] } })
    expect(await screen.findByRole('alert')).toHaveTextContent('超过 1MB 限制')
  })

  it('AttachmentPanel 受控模式可移除附件', () => {
    const onChange = vi.fn()
    const files = [{ id: 'f1', name: '合同.pdf', size: 2048, type: 'application/pdf' }]
    render(<AttachmentPanel value={files} onChange={onChange} title="附件" />)
    expect(screen.getByText('合同.pdf')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '移除 合同.pdf' }))
    expect(onChange).toHaveBeenCalledWith([])
  })
})
