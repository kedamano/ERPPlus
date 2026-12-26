import { Suspense, lazy, useContext, useEffect, useMemo } from 'react'
import { useSearchParams } from 'react-router-dom'
import { AuthContext } from '../App'
import { hasPermission, parsePermissions } from '../utils/permissions'
import CloudWorkspace from '../components/CloudWorkspace'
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

export const FINANCE_GROUPS = [
  { id: 'accounting', label: '核算与报表', ids: ['gl', 'assets', 'reports', 'inventory'] },
  { id: 'settlement', label: '往来与资金', ids: ['expenses', 'ap', 'ar', 'cash'] },
  { id: 'shared', label: '共享与智能', ids: ['shared', 'digital'] },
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
  const { user } = useContext(AuthContext)
  const [searchParams, setSearchParams] = useSearchParams()
  const perms = parsePermissions(user?.permissions)
  const modules = useMemo(
    () => FINANCE_MODULES.filter(mod => hasPermission(perms, `finance.${mod.id}`)),
    [perms]
  )
  const groups = useMemo(
    () => FINANCE_GROUPS.map(group => ({ ...group, ids: group.ids.filter(id => modules.some(m => m.id === id)) })).filter(group => group.ids.length > 0),
    [modules]
  )
  const requestedId = searchParams.get('module')
  const active = useMemo(() => modules.find(m => m.id === requestedId) || modules[0], [modules, requestedId])
  const ActiveComponent = active?.Component

  useEffect(() => {
    if (modules.length > 0 && requestedId && !modules.some(m => m.id === requestedId)) {
      const next = new URLSearchParams(searchParams)
      next.set('module', modules[0].id)
      setSearchParams(next, { replace: true })
    }
  }, [modules, requestedId, searchParams, setSearchParams])

  const selectModule = (id) => {
    const next = new URLSearchParams(searchParams)
    next.set('module', id)
    setSearchParams(next, { replace: true })
  }

  return (
    <CloudWorkspace
      title="财务云"
      subtitle="10 大财务产品模块 · 业财一体 · 多组织多币种 · AI 数字员工"
      icon="fa-solid fa-landmark"
      badges={[
        { icon: 'fa-solid fa-cubes', label: `${modules.length} 个可用模块` },
        ...(modules.some(m => m.id === 'shared') ? [{ icon: 'fa-solid fa-list-check', label: '共享运营 22 项' }] : []),
        { icon: 'fa-solid fa-globe', label: '多组织多币种' },
      ]}
      modules={modules}
      groups={groups}
      activeId={active?.id}
      onSelect={selectModule}
      navLabel="财务云模块"
    >
      <Suspense fallback={<ModuleFallback />}>
        {ActiveComponent ? <ActiveComponent key={active.id} /> : <div className="fs-empty">当前账号没有可访问的财务云模块</div>}
      </Suspense>
    </CloudWorkspace>
  )
}
