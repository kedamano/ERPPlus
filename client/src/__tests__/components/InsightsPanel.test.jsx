import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import InsightsPanel from '@/components/InsightsPanel'
import api from '@/utils/api'

vi.mock('@/utils/api', () => ({
  default: {
    get: vi.fn(() => Promise.resolve({})),
    post: vi.fn(() => Promise.resolve({ brief: '## 经营简报\n\n**综合健康度：82 分**', source: 'rules' })),
    put: vi.fn(), delete: vi.fn(), patch: vi.fn(),
    interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } },
  },
}))

const DATA = {
  generatedAt: '2026-12-25T00:00:00.000Z',
  health: {
    score: 82,
    grade: '良好',
    dimensions: [
      { key: 'cashflow', label: '现金流', weight: 25, score: 90, detail: '现金可支撑 8.0 个月' },
      { key: 'inventory', label: '库存健康', weight: 20, score: 70, detail: '1 个断货 / 2 个低库存' },
    ],
  },
  summary: {
    headline: '经营健康度 82 分（良好），识别 1 项紧急事项、1 项风险提醒',
    counts: { critical: 1, warning: 1, opportunity: 0, info: 0 },
    bullets: [],
  },
  history: {
    snapshots: [{ date: '2026-12-18', score: 77 }, { date: '2026-12-25', score: 82 }],
    trend: { comparedWith: '2026-12-18', scoreChange: 5, resolvedCount: 2, resolvedIds: [], newCount: 1, newIds: [], resolutionRate: 50, dimensionChanges: [] },
  },
  insights: [
    {
      id: 'finance-overdue-receivables',
      severity: 'critical',
      severityLabel: '紧急',
      category: 'finance',
      module: 'finance',
      title: '应收账款逾期 ¥120,000，涉及 2 张发票',
      summary: '主要欠款方为「格力电器股份有限公司」。',
      metric: { label: '逾期应收', value: 120000, unit: '¥' },
      recommendation: '优先催收重点客户。',
      action: { label: '查看应收账款', path: '/finance?tab=sales' },
      impact: 120000,
    },
    {
      id: 'inventory-low-stock',
      severity: 'warning',
      severityLabel: '风险',
      category: 'inventory',
      module: 'inventory',
      title: '2 个产品低于安全库存',
      summary: '建议补货 2 个 SKU。',
      metric: { label: '低库存产品', value: 2, unit: '个' },
      recommendation: '按建议补货量生成采购计划。',
      action: { label: '查看产品库存', path: '/inventory?tab=products' },
      impact: 5000,
    },
  ],
}

function renderPanel(props = {}) {
  return render(
    <MemoryRouter>
      <InsightsPanel data={props.data === undefined ? DATA : props.data} loading={!!props.loading} compact={!!props.compact} onAskAI={props.onAskAI} />
    </MemoryRouter>
  )
}

describe('InsightsPanel', () => {
  beforeEach(() => vi.clearAllMocks())

  it(' renders health score, headline and insights ', () => {
    renderPanel()
    expect(screen.getByText('82')).toBeInTheDocument()
    expect(screen.getByText('良好')).toBeInTheDocument()
    expect(screen.getByText(/经营健康度 82 分/)).toBeInTheDocument()
    expect(screen.getByText('应收账款逾期 ¥120,000，涉及 2 张发票')).toBeInTheDocument()
    expect(screen.getByText('优先催收重点客户。')).toBeInTheDocument()
  })

  it(' shows only top 3 insights in compact mode ', () => {
    const many = {
      ...DATA,
      insights: [...DATA.insights, { ...DATA.insights[0], id: 'third', title: '第三条洞察' }, { ...DATA.insights[0], id: 'fourth', title: '第四条洞察' }],
    }
    renderPanel({ data: many, compact: true })
    expect(screen.getByText('第三条洞察')).toBeInTheDocument()
    expect(screen.queryByText('第四条洞察')).not.toBeInTheDocument()
    expect(screen.getByText(/还有 1 条洞察/)).toBeInTheDocument()
  })

  it(' shows health delta and resolved count from history ', () => {
    renderPanel()
    expect(screen.getByText(/较 7 天前 \+5 分/)).toBeInTheDocument()
    expect(screen.getByText(/已关闭 2 项风险/)).toBeInTheDocument()
  })

  it(' calls onAskAI with insight context ', () => {
    const onAskAI = vi.fn()
    renderPanel({ onAskAI })
    fireEvent.click(screen.getAllByText('问 AI')[0])
    expect(onAskAI).toHaveBeenCalledWith(expect.stringContaining('应收账款逾期'))
  })

  it(' generates a brief via API and renders it ', async () => {
    renderPanel()
    fireEvent.click(screen.getByRole('button', { name: /生成 AI 经营简报/ }))
    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith('/insights/brief', {})
      expect(screen.getByText(/综合健康度：82 分/)).toBeInTheDocument()
    })
    expect(screen.getByText('本地洞察引擎')).toBeInTheDocument()
  })

  it(' renders loading skeleton ', () => {
    const { container } = renderPanel({ loading: true })
    expect(container.querySelector('.skeleton-ring')).toBeTruthy()
  })

  it(' renders empty state when data is null ', () => {
    renderPanel({ data: null })
    expect(screen.getByText('暂时无法生成经营洞察')).toBeInTheDocument()
  })
})
