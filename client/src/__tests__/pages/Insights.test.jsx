import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import Insights from '@/pages/Insights'
import { CopilotContext } from '@/context/CopilotContext'
import api from '@/utils/api'

const INSIGHT_DATA = {
  generatedAt: '2026-12-25T00:00:00.000Z',
  health: { score: 78, grade: '良好', dimensions: [{ key: 'cashflow', label: '现金流', weight: 25, score: 88, detail: '现金可支撑 6.0 个月' }] },
  summary: { headline: '经营健康度 78 分（良好）', counts: { critical: 0, warning: 1, opportunity: 1, info: 0 }, bullets: [] },
  insights: [{
    id: 'inventory-low-stock', severity: 'warning', category: 'inventory', module: 'inventory',
    title: '2 个产品低于安全库存', summary: '建议补货。', metric: { label: '低库存产品', value: 2, unit: '个' },
    recommendation: '按建议补货量生成采购计划。', action: { label: '查看产品库存', path: '/inventory?tab=products' }, impact: 5000,
  }],
  forecast: [
    { month: '2027-01', income: 200000, expense: 120000, net: 80000 },
    { month: '2027-02', income: 210000, expense: 125000, net: 85000 },
    { month: '2027-03', income: 220000, expense: 130000, net: 90000 },
  ],
  finance: {
    cash: 85000, bank: 3280000, cashPosition: 3365000,
    receivables: 300000, receivablesCount: 4, payables: 120000, payablesCount: 2,
    overdueReceivables: 80000, overdueCount: 1,
    aging: { current: { amount: 220000, count: 3 }, '1_30': { amount: 80000, count: 1 }, '31_60': { amount: 0, count: 0 }, '61_90': { amount: 0, count: 0 }, '90_plus': { amount: 0, count: 0 } },
    topDebtors: [{ id: 'c1', name: '格力电器股份有限公司', credit_level: 'A', amount: 80000, count: 1, oldest_due: '2026-11-01' }],
    monthly: Array.from({ length: 12 }, (_, i) => ({ month: `2026-${String(i + 1).padStart(2, '0')}`, income: 100000 + i * 5000, expense: 80000 + i * 2000, net: 20000 + i * 3000 })),
    forecast: [{ month: '2027-01', income: 200000, expense: 120000, net: 80000 }],
    incomeChangePct: 12.5, expenseChangePct: 4.2, runwayMonths: 6.5, netMargin: 18.2, netPosition: 3545000,
  },
  inventory: {
    totalProducts: 8, outOfStock: 0, lowStock: 2, overstock: 0, totalValue: 500000,
    reorder: [{ id: 'p1', code: 'PRD001', name: '智能传感器模块A型', unit: '个', stock_qty: 45, min_stock: 50, max_stock: 1000, suggested_qty: 55, estimated_cost: 4675, supplier_name: '深圳华强电子有限公司' }],
    overstockItems: [], stalePurchaseOrders: [], tiedCapital: 0, reorderCost: 4675,
  },
  crm: {
    totalLeads: 6, wonCount: 1, lostCount: 0, conversionRate: 16.67,
    stages: [{ stage: 'lead', count: 1, amount: 860000 }, { stage: 'qualified', count: 1, amount: 320000 }, { stage: 'proposal', count: 2, amount: 3500000 }, { stage: 'negotiation', count: 1, amount: 580000 }, { stage: 'won', count: 1, amount: 180000 }],
    bottleneck: { from: 'negotiation', to: 'won', rate: 100 },
    staleOrders: [], creditRisk: [], topCustomers: [], concentration: 20,
  },
  projects: { activeCount: 4, atRisk: [{ id: 'pr1', name: '格力智能工厂自动化改造项目', progress: 35, status: 'in_progress', end_date: '2026-09-30', budget: 2500000, actual_cost: 860000, reasons: ['已逾期 86 天'] }], atRiskCount: 1, overdueTasks: 2, budgetTotal: 8400000, costTotal: 1660000, budgetUsage: 19.76 },
  hr: { totalEmployees: 8, newHires: 0, openJobs: 2, openHeadcount: 3, activeCandidates: 4 },
  history: {
    snapshots: [
      { date: '2026-12-18', score: 70, grade: '良好', dimensions: [], counts: {}, insightIds: ['old-risk'] },
      { date: '2026-12-25', score: 78, grade: '良好', dimensions: [], counts: {}, insightIds: [] },
    ],
    trend: {
      comparedWith: '2026-12-18',
      scoreChange: 8,
      resolvedCount: 1,
      resolvedIds: ['old-risk'],
      newCount: 0,
      newIds: [],
      resolutionRate: 100,
      dimensionChanges: [{ key: 'cashflow', label: '现金流', score: 88, change: 5 }],
    },
  },
}

const ACTIONS = [
  {
    id: 'act-1', type: 'replenish', module: 'inventory', typeLabel: '智能补货', icon: 'fa-solid fa-boxes-stacked',
    title: '生成补货采购草稿', summary: '3 个低库存 SKU，预计采购成本 ¥28,760', payload: {},
    status: 'pending', requested_by: 'u1', requester_name: '系统管理员', created_at: '2026-12-25 10:00:00',
  },
  {
    id: 'act-2', type: 'notify_overdue', module: 'finance', typeLabel: '应收催收', icon: 'fa-solid fa-file-invoice-dollar',
    title: '发起逾期应收催收', summary: '3 张逾期发票，未回款 ¥177,800', payload: {},
    status: 'executed', requested_by: 'u1', requester_name: '系统管理员', created_at: '2026-12-24 09:00:00',
    result: { notified: 2, count: 3, amount: 177800 },
  },
]

vi.mock('@/utils/api', () => ({
  default: {
    get: vi.fn((url) => {
      if (url === '/insights/actions') return Promise.resolve({ actions: ACTIONS })
      return Promise.resolve(INSIGHT_DATA)
    }),
    post: vi.fn((url) => {
      if (url === '/insights/actions') {
        return Promise.resolve({ action: { id: 'act-new', title: '生成补货采购草稿', summary: '3 个低库存 SKU' } })
      }
      if (url === '/insights/actions/act-1/approve') {
        return Promise.resolve({ action: { id: 'act-1', status: 'executed' }, result: { message: '已生成 2 张采购草稿' } })
      }
      if (url === '/insights/actions/act-1/reject') {
        return Promise.resolve({ action: { id: 'act-1', status: 'rejected' } })
      }
      if (url === '/insights/query') {
        return Promise.resolve({ matched: false, suggestions: ['哪些产品需要补货？'] })
      }
      return Promise.resolve({ brief: '## 经营简报', source: 'rules' })
    }),
    put: vi.fn(), delete: vi.fn(), patch: vi.fn(),
    interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } },
  },
}))

function renderInsights() {
  return render(
    <MemoryRouter>
      <CopilotContext.Provider value={{ open: false, openCopilot: vi.fn(), closeCopilot: vi.fn(), ask: vi.fn() }}>
        <Insights />
      </CopilotContext.Provider>
    </MemoryRouter>
  )
}

describe('Insights page', () => {
  beforeEach(() => vi.clearAllMocks())

  it(' loads insights and renders the page title ', async () => {
    renderInsights()
    await waitFor(() => {
      expect(api.get).toHaveBeenCalledWith('/insights')
      expect(screen.getByText('AI 经营洞察')).toBeInTheDocument()
    })
  })

  it(' renders health score and insight cards ', async () => {
    renderInsights()
    await waitFor(() => expect(screen.getByText('78')).toBeInTheDocument())
    expect(screen.getByText('2 个产品低于安全库存')).toBeInTheDocument()
  })

  it(' renders reorder suggestions and at-risk projects ', async () => {
    renderInsights()
    await waitFor(() => expect(screen.getByText('智能补货建议')).toBeInTheDocument())
    expect(screen.getByText('智能传感器模块A型')).toBeInTheDocument()
    expect(screen.getByText('55 个')).toBeInTheDocument()
    expect(screen.getByText('格力智能工厂自动化改造项目')).toBeInTheDocument()
    expect(screen.getByText('已逾期 86 天')).toBeInTheDocument()
  })

  it(' renders finance KPIs and aging buckets ', async () => {
    renderInsights()
    await waitFor(() => expect(screen.getByText('应收账龄分布')).toBeInTheDocument())
    expect(screen.getByText('逾期 90 天以上')).toBeInTheDocument()
    expect(screen.getByText('格力电器股份有限公司')).toBeInTheDocument()
  })

  it(' creates draft purchase orders from reorder suggestions ', async () => {
    api.post.mockResolvedValueOnce({
      created: [{ order_no: 'PO20261225001', supplier_name: '广州化工原料有限公司', total_amount: 12000 }],
      skipped: [],
      totalAmount: 12000,
      message: '已生成 1 张采购草稿',
    })
    renderInsights()
    await waitFor(() => expect(screen.getByText('一键生成采购草稿')).toBeInTheDocument())
    fireEvent.click(screen.getByText('一键生成采购草稿'))
    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith('/insights/replenish', {})
      expect(screen.getByText(/PO20261225001/)).toBeInTheDocument()
    })
  })

  it(' renders health trend card with delta and resolution rate ', async () => {
    renderInsights()
    await waitFor(() => expect(screen.getByText('健康度趋势')).toBeInTheDocument())
    expect(screen.getAllByText(/较 7 天前 \+8 分/).length).toBeGreaterThan(0)
    expect(screen.getByText('风险关闭率 100%')).toBeInTheDocument()
  })

  it(' renders AI action center and approves a pending action ', async () => {
    renderInsights()
    await waitFor(() => expect(screen.getByText('AI 行动中心')).toBeInTheDocument())
    expect(screen.getByText('生成补货采购草稿')).toBeInTheDocument()
    expect(screen.getByText('待审批')).toBeInTheDocument()
    expect(screen.getByText('已通知 2 人')).toBeInTheDocument()
    fireEvent.click(screen.getByText('批准执行'))
    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith('/insights/actions/act-1/approve', {})
      expect(screen.getByText(/已生成 2 张采购草稿/)).toBeInTheDocument()
    })
  })

  it(' submits a replenish approval request ', async () => {
    renderInsights()
    await waitFor(() => expect(screen.getByText('提交审批')).toBeInTheDocument())
    fireEvent.click(screen.getByText('提交审批'))
    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith('/insights/actions', { type: 'replenish' })
      expect(screen.getByText(/已提交审批/)).toBeInTheDocument()
    })
  })

  it(' renders natural language query panel ', async () => {
    renderInsights()
    await waitFor(() => expect(screen.getByText('自然语言取数')).toBeInTheDocument())
    expect(screen.getByLabelText('自然语言取数问题')).toBeInTheDocument()
  })
})
