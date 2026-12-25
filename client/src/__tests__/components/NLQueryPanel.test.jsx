import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import NLQueryPanel from '@/components/NLQueryPanel'
import api from '@/utils/api'

vi.mock('@/utils/api', () => ({
  default: {
    get: vi.fn(() => Promise.resolve({})),
    post: vi.fn(),
    put: vi.fn(), delete: vi.fn(), patch: vi.fn(),
    interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } },
  },
}))

const MATCHED = {
  matched: true,
  intent: 'low_stock',
  module: 'inventory',
  title: '低库存与补货建议',
  question: '哪些产品需要补货？',
  summary: '共 2 个产品低于安全库存，建议补货 50 件，预计采购成本 ¥16,000。',
  columns: [
    { key: 'name', label: '产品' },
    { key: 'stock_qty', label: '当前库存' },
    { key: 'estimated_cost', label: '预计成本', type: 'money' },
  ],
  rows: [
    { name: '防腐涂料HG-01', stock_qty: 0, estimated_cost: 9000 },
    { name: '环保溶剂FL-500', stock_qty: 12, estimated_cost: 7000 },
  ],
  chart: { type: 'bar', xKey: 'name', series: [{ key: 'stock_qty', label: '当前库存' }] },
}

describe('NLQueryPanel', () => {
  beforeEach(() => vi.clearAllMocks())

  it(' renders input and quick questions ', () => {
    render(<NLQueryPanel />)
    expect(screen.getByText('自然语言取数')).toBeInTheDocument()
    expect(screen.getByLabelText('自然语言取数问题')).toBeInTheDocument()
    expect(screen.getByText('哪些产品需要补货？')).toBeInTheDocument()
  })

  it(' asks a question and renders summary, table and chart ', async () => {
    api.post.mockResolvedValueOnce(MATCHED)
    render(<NLQueryPanel />)
    fireEvent.change(screen.getByLabelText('自然语言取数问题'), { target: { value: '哪些产品需要补货？' } })
    fireEvent.click(screen.getByRole('button', { name: /查询/ }))
    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith('/insights/query', { question: '哪些产品需要补货？' })
      expect(screen.getByText(/共 2 个产品低于安全库存/)).toBeInTheDocument()
    })
    expect(screen.getByText('低库存与补货建议')).toBeInTheDocument()
    expect(screen.getByText('防腐涂料HG-01')).toBeInTheDocument()
    expect(screen.getByText('¥9,000')).toBeInTheDocument()
    expect(screen.getByText('2 条结果')).toBeInTheDocument()
  })

  it(' sends a quick question on chip click ', async () => {
    api.post.mockResolvedValueOnce(MATCHED)
    render(<NLQueryPanel />)
    fireEvent.click(screen.getByText('哪些产品需要补货？'))
    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith('/insights/query', { question: '哪些产品需要补货？' })
    })
  })

  it(' shows suggestions when no template matches ', async () => {
    api.post.mockResolvedValueOnce({ matched: false, suggestions: ['哪些产品需要补货？', '逾期应收有多少？'] })
    render(<NLQueryPanel />)
    fireEvent.change(screen.getByLabelText('自然语言取数问题'), { target: { value: '今天天气怎么样' } })
    fireEvent.click(screen.getByRole('button', { name: /查询/ }))
    await waitFor(() => expect(screen.getByText('没有匹配到查询模板')).toBeInTheDocument())
    expect(screen.getByText('逾期应收有多少？')).toBeInTheDocument()
  })

  it(' shows permission error from backend ', async () => {
    api.post.mockRejectedValueOnce({ error: '无权查询「逾期应收与欠款客户」相关数据' })
    render(<NLQueryPanel />)
    fireEvent.change(screen.getByLabelText('自然语言取数问题'), { target: { value: '逾期应收有多少？' } })
    fireEvent.click(screen.getByRole('button', { name: /查询/ }))
    await waitFor(() => expect(screen.getByText(/无权查询/)).toBeInTheDocument())
  })
})
