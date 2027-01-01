import { Suspense, lazy, useContext, useEffect, useMemo } from 'react'
import { useSearchParams } from 'react-router-dom'
import { AuthContext } from '../App'
import { hasPermission, parsePermissions } from '../utils/permissions'
import CloudWorkspace from '../components/CloudWorkspace'
import './FinanceSuite.css'
import './OperationsSuite.css'

const ProductionModule = lazy(() => import('./operations/ProductionModule'))
const LogisticsModule = lazy(() => import('./operations/LogisticsModule'))
const CollaborationModule = lazy(() => import('./operations/CollaborationModule'))
const IntegrationModule = lazy(() => import('./operations/IntegrationModule'))
const ComplianceModule = lazy(() => import('./operations/ComplianceModule'))

export const OPERATIONS_MODULES = [
  { id: 'production', no: '01', name: '生产管理', icon: 'fa-solid fa-industry', desc: '生产计划、工单排产、车间负荷与质量检验闭环', capabilities: ['生产计划', '生产工单', '车间负荷', '质量检验', '完工回写'], Component: ProductionModule },
  { id: 'logistics', no: '02', name: '物流管理', icon: 'fa-solid fa-truck-fast', desc: '销售发货、承运商管理、运费核算与在途轨迹跟踪', capabilities: ['物流单', '发货明细', '承运商', '在途跟踪', '签收管理'], Component: LogisticsModule },
  { id: 'collaboration', no: '03', name: '协同工作流', icon: 'fa-solid fa-people-group', desc: '跨部门协同任务、知识文档与多级审批流程配置', capabilities: ['协同任务', '知识文档', '流程定义', '审批实例', '审批流转'], Component: CollaborationModule },
  { id: 'integration', no: '04', name: '开放集成', icon: 'fa-solid fa-plug', desc: 'API 客户端、第三方连接器、自定义字段表单与 Webhook', capabilities: ['API 客户端', '密钥轮换', '第三方连接器', '自定义字段', '自定义表单', 'Webhook'], Component: IntegrationModule },
  { id: 'compliance', no: '05', name: '合规风控', icon: 'fa-solid fa-shield-halved', desc: '合规制度、风险评估矩阵与检查整改闭环', capabilities: ['合规制度', '风险评估', '风险矩阵', '合规检查', '整改闭环'], Component: ComplianceModule },
]

export const OPERATIONS_GROUPS = [
  { id: 'supply', label: '生产与物流', ids: ['production', 'logistics'] },
  { id: 'collab', label: '协同与开放', ids: ['collaboration', 'integration'] },
  { id: 'risk', label: '合规与风控', ids: ['compliance'] },
]

function ModuleFallback() {
  return (
    <div className="fs-loading" role="status">
      <div className="spinner" />
      <span>模块加载中...</span>
    </div>
  )
}

export default function OperationsSuite() {
  const { user } = useContext(AuthContext)
  const [searchParams, setSearchParams] = useSearchParams()
  const perms = parsePermissions(user?.permissions)
  const modules = useMemo(
    () => OPERATIONS_MODULES.filter(mod => hasPermission(perms, `operations.${mod.id}`) || hasPermission(perms, mod.id)),
    [perms]
  )
  const groups = useMemo(
    () => OPERATIONS_GROUPS.map(group => ({ ...group, ids: group.ids.filter(id => modules.some(m => m.id === id)) })).filter(group => group.ids.length > 0),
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
      title="运营协同云"
      subtitle="生产制造 · 物流履约 · 协同工作流 · 开放集成 · 合规风控一体化运营平台"
      icon="fa-solid fa-cubes"
      badges={[
        ...(modules.some(m => m.id === 'production') ? [{ icon: 'fa-solid fa-industry', label: '生产制造' }] : []),
        ...(modules.some(m => m.id === 'logistics') ? [{ icon: 'fa-solid fa-truck-fast', label: '物流履约' }] : []),
        ...(modules.some(m => m.id === 'collaboration') ? [{ icon: 'fa-solid fa-diagram-project', label: '协同工作流' }] : []),
        ...(modules.some(m => m.id === 'integration') ? [{ icon: 'fa-solid fa-plug', label: '开放集成' }] : []),
        ...(modules.some(m => m.id === 'compliance') ? [{ icon: 'fa-solid fa-shield-halved', label: '合规风控' }] : []),
      ]}
      modules={modules}
      groups={groups}
      activeId={active?.id}
      onSelect={selectModule}
      navLabel="运营协同云模块"
      className="ops-page"
    >
      <Suspense fallback={<ModuleFallback />}>
        {ActiveComponent ? <ActiveComponent key={active.id} /> : <div className="fs-empty">当前账号没有可访问的运营协同云模块</div>}
      </Suspense>
    </CloudWorkspace>
  )
}
