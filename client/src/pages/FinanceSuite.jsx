import { Suspense, lazy, useMemo } from 'react'
import { useSearchParams } from 'react-router-dom'
import './FinanceSuite.css'

const GlModule = lazy(() => import('./finance-suite/GlModule'))
const AssetsModule = lazy(() => import('./finance-suite/AssetsModule'))
const ReportsModule = lazy(() => import('./finance-suite/ReportsModule'))
const SharedCenterModule = lazy(() => import('./finance-suite/SharedCenterModule'))
const DigitalEmployeesModule = lazy(() => import('./finance-suite/DigitalEmployeesModule'))
const InventoryAccountingModule = lazy(() => import('./finance-suite/InventoryAccountingModule'))
const ExpensesModule = lazy(() => import('./finance-suite/ExpensesModule'))
const ApModule = lazy(() => import('./finance-suite/ApModule'))
const ArModule = lazy(() => import('./finance-suite/ArModule'))
const CashModule = lazy(() => import('./finance-suite/CashModule'))

export const FINANCE_MODULES = [
  { id: 'gl', no: '01', name: '总账', icon: 'fa-solid fa-book-open', desc: '凭证、模板、期间结账与试算平衡', capabilities: ['凭证管理', '凭证模板', '期间结账/反结账', '试算平衡', '明细账查询'], Component: GlModule },
  { id: 'assets', no: '02', name: '固定资产', icon: 'fa-solid fa-building', desc: '资产卡片、折旧计提、调拨与处置', capabilities: ['资产卡片', '资产分类', '折旧计提', '资产调拨', '资产处置'], Component: AssetsModule },
  { id: 'reports', no: '03', name: '财务报表', icon: 'fa-solid fa-chart-pie', desc: '资产负债表、利润表、现金流量表', capabilities: ['资产负债表', '利润表', '现金流量表', '自定义报表', '报表模板'], Component: ReportsModule },
  { id: 'shared', no: '04', name: '共享任务中心', icon: 'fa-solid fa-list-check', desc: '任务池、共享运营 22 项能力', capabilities: ['任务池', '认领分配', '审批退回', '知识库/质量抽检', '运营看板（22 项）'], Component: SharedCenterModule },
  { id: 'digital', no: '05', name: '数字员工', icon: 'fa-solid fa-robot', desc: 'AI 数字员工管理、任务执行与日志', capabilities: ['数字员工', '技能配置', '任务执行', '运行日志', '绩效统计'], Component: DigitalEmployeesModule },
  { id: 'inventory', no: '06', name: '存货核算', icon: 'fa-solid fa-boxes-stacked', desc: '移动加权平均、成本调整与估值', capabilities: ['成本记录', '移动加权平均', '成本调整', '跌价准备', '存货估值'], Component: InventoryAccountingModule },
  { id: 'expenses', no: '07', name: '费用核算', icon: 'fa-solid fa-receipt', desc: '报销申请、预算控制与付款', capabilities: ['报销申请', '预算控制', '审批付款', '费用分摊', '多币种折算'], Component: ExpensesModule },
  { id: 'ap', no: '08', name: '应付管理', icon: 'fa-solid fa-file-invoice-dollar', desc: '应付单据、付款核销与供应商对账', capabilities: ['应付单据', '付款核销', '供应商对账', '账龄分析', '多币种'], Component: ApModule },
  { id: 'ar', no: '09', name: '应收管理', icon: 'fa-solid fa-hand-holding-dollar', desc: '应收单据、收款核销与催收', capabilities: ['应收单据', '收款核销', '催收跟进', '客户对账', '坏账核销'], Component: ArModule },
  { id: 'cash', no: '10', name: '出纳', icon: 'fa-solid fa-vault', desc: '资金账户、收支流水、银行对账与票据', capabilities: ['资金账户', '收支流水', '银行对账', '票据管理', '余额汇总'], Component: CashModule },
]

function ModuleFallback() {
  return (
    <div className="fs-loading" role="status">
      <div className="spinner" />
      <span>模块加载中...</span>
    </div>
  )
}

export default function FinanceSuitePage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const activeId = searchParams.get('module') || 'gl'
  const active = useMemo(() => FINANCE_MODULES.find(m => m.id === activeId) || FINANCE_MODULES[0], [activeId])
  const ActiveComponent = active.Component

  const selectModule = (id) => {
    const next = new URLSearchParams(searchParams)
    next.set('module', id)
    setSearchParams(next, { replace: true })
  }

  return (
    <div className="fs-page">
      <header className="page-header fs-page-header">
        <div>
          <h1><i className="fa-solid fa-landmark" aria-hidden="true" /> 财务云</h1>
          <p>10 大财务产品模块 · 业财一体 · 多组织多币种 · AI 数字员工</p>
        </div>
        <div className="fs-header-badges">
          <span className="fs-header-badge"><i className="fa-solid fa-cubes" /> 10 大模块</span>
          <span className="fs-header-badge"><i className="fa-solid fa-list-check" /> 共享运营 22 项</span>
          <span className="fs-header-badge"><i className="fa-solid fa-globe" /> 多组织多币种</span>
        </div>
      </header>

      <nav className="fs-module-grid" aria-label="财务云模块">
        {FINANCE_MODULES.map(mod => (
          <button
            key={mod.id}
            type="button"
            className={`fs-module-card ${active.id === mod.id ? 'active' : ''}`.trim()}
            aria-pressed={active.id === mod.id}
            onClick={() => selectModule(mod.id)}
          >
            <div className="fs-module-card-top">
              <span className="fs-module-no">{mod.no}</span>
              <span className="fs-module-icon"><i className={mod.icon} aria-hidden="true" /></span>
            </div>
            <div className="fs-module-name">{mod.name}</div>
            <div className="fs-module-desc">{mod.desc}</div>
            <div className="fs-module-caps">
              {mod.capabilities.map(cap => <span key={cap}>{cap}</span>)}
            </div>
          </button>
        ))}
      </nav>

      <div className="fs-active-head">
        <div>
          <span className="fs-active-no">{active.no}</span>
          <h2>{active.name}</h2>
          <p>{active.desc}</p>
        </div>
        <div className="fs-active-caps">
          {active.capabilities.map(cap => <span className="fs-tag" key={cap}>{cap}</span>)}
        </div>
      </div>

      <Suspense fallback={<ModuleFallback />}>
        <ActiveComponent key={active.id} />
      </Suspense>
    </div>
  )
}
