import { Suspense, lazy, useContext, useEffect, useMemo } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { AuthContext } from '../App'
import { hasPermission, parsePermissions } from '../utils/permissions'
import CloudWorkspace from '../components/CloudWorkspace'
import './FinanceSuite.css'
import './CoreHR.css'

const WorkbenchModule = lazy(() => import('./core-hr/WorkbenchModule'))
const OnboardingModule = lazy(() => import('./core-hr/OnboardingModule'))
const ProbationModule = lazy(() => import('./core-hr/ProbationModule'))
const TransfersModule = lazy(() => import('./core-hr/TransfersModule'))
const SecondmentsModule = lazy(() => import('./core-hr/SecondmentsModule'))
const ContractsModule = lazy(() => import('./core-hr/ContractsModule'))
const OffboardingModule = lazy(() => import('./core-hr/OffboardingModule'))
const PeopleModule = lazy(() => import('./core-hr/PeopleModule'))
const SelfServiceModule = lazy(() => import('./core-hr/SelfServiceModule'))
const AnalyticsModule = lazy(() => import('./core-hr/AnalyticsModule'))
const RiskModule = lazy(() => import('./core-hr/RiskModule'))
const BasicModule = lazy(() => import('./core-hr/BasicModule'))

export const CORE_HR_MODULES = [
  { id: 'workbench', no: '01', name: '人事工作台', icon: 'fa-solid fa-user-tie', desc: 'HR 智能助手、团队成员、部门报到接收与待办事项', capabilities: ['HR 智能助手', '团队成员', '部门报到接收', '待办事项', '近期变动'], Component: WorkbenchModule },
  { id: 'onboarding', no: '02', name: '入职管理', icon: 'fa-solid fa-user-plus', desc: '候选人、入职预约、信息采集、审核、报到与完成入职', capabilities: ['入职预约', '信息采集', '资料审核', '部门报到', '完成入职'], Component: OnboardingModule },
  { id: 'probation', no: '03', name: '试用与转正', icon: 'fa-solid fa-hourglass-half', desc: '试用期评估、转正问询、延长试用期与转正办理', capabilities: ['试用期管理', '转正评估', '转正问询', '延长试用', '转正办理'], Component: ProbationModule },
  { id: 'transfers', no: '04', name: '调配管理', icon: 'fa-solid fa-people-arrows', desc: '内部调配、跨公司调动与兼职调配全流程', capabilities: ['内部调配', '跨公司调动', '兼职调配', '审批', '生效'], Component: TransfersModule },
  { id: 'secondments', no: '05', name: '外派管理', icon: 'fa-solid fa-plane-departure', desc: '外派计划、派出、派驻、信息变更与派返管理', capabilities: ['外派计划', '派出管理', '派驻确认', '信息变更', '派返管理'], Component: SecondmentsModule },
  { id: 'contracts', no: '06', name: '劳动合同', icon: 'fa-solid fa-file-signature', desc: '劳动合同、非雇员协议、模板、签署、续签与终止', capabilities: ['合同起草', '合同签署', '合同变更', '续签', '电子签署', '合同模板'], Component: ContractsModule },
  { id: 'offboarding', no: '07', name: '离职管理', icon: 'fa-solid fa-user-minus', desc: '离职申请、审批、交接、访谈、证明与手续完成', capabilities: ['离职申请', '离职审批', '工作交接', '离职访谈', '离职证明', '离职指引'], Component: OffboardingModule },
  { id: 'people', no: '08', name: '人员信息', icon: 'fa-solid fa-address-book', desc: '员工档案、花名册、多视图、信息采集与信息变更', capabilities: ['人员档案', '花名册', '多视图', '信息采集', '信息变更'], Component: PeopleModule },
  { id: 'self-service', no: '09', name: '自助服务中心', icon: 'fa-solid fa-hand-holding-heart', desc: '员工自助提交转正、调动、离职与信息变更申请', capabilities: ['转正申请', '调动申请', '离职申请', '信息变更', '审批跟踪'], Component: SelfServiceModule },
  { id: 'analytics', no: '10', name: '分析洞察', icon: 'fa-solid fa-chart-pie', desc: '人员结构、人员流动与人员流失分析', capabilities: ['人员结构', '人员流动', '人员流失', '离职率', '流失预警'], Component: AnalyticsModule },
  { id: 'risk', no: '11', name: '用工风控', icon: 'fa-solid fa-shield-halved', desc: '用工合规、数据隐私、黑名单与事务预警', capabilities: ['用工合规', '数据隐私', '黑名单', '事务预警', '风险处理'], Component: RiskModule },
  { id: 'basic', no: '12', name: '基础服务', icon: 'fa-solid fa-sliders', desc: '人事业务基础配置与业务输出', capabilities: ['法律实体', '用人单位', '用工关系', '多视图方案', '电子签署', '业务输出'], Component: BasicModule },
]

export const CORE_HR_GROUPS = [
  { id: 'lifecycle', label: '员工全生命周期', ids: ['workbench', 'onboarding', 'probation', 'transfers', 'secondments', 'contracts', 'offboarding'] },
  { id: 'people', label: '人员与自助', ids: ['people', 'self-service'] },
  { id: 'insight', label: '分析与风控', ids: ['analytics', 'risk', 'basic'] },
]

function ModuleFallback() {
  return (
    <div className="fs-loading" role="status">
      <div className="spinner" />
      <span>模块加载中...</span>
    </div>
  )
}

export default function CoreHRPage() {
  const { user } = useContext(AuthContext)
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const perms = parsePermissions(user?.permissions)
  const canManage = useMemo(
    () => perms.includes('*') || hasPermission(perms, 'hr') || perms.some(p => String(p).startsWith('hr.') && p !== 'hr.self_service'),
    [perms]
  )
  const canApproveSelfService = useMemo(
    () => perms.includes('*') || hasPermission(perms, 'hr') || hasPermission(perms, 'hr.self_service'),
    [perms]
  )
  const modules = useMemo(
    () => CORE_HR_MODULES.filter(mod => mod.id === 'self-service' || hasPermission(perms, `hr.${mod.id === 'self-service' ? 'self_service' : mod.id}`)),
    [perms]
  )
  const groups = useMemo(
    () => CORE_HR_GROUPS.map(group => ({ ...group, ids: group.ids.filter(id => modules.some(m => m.id === id)) })).filter(group => group.ids.length > 0),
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

  const onNavigate = (target) => {
    if (!target) return
    if (String(target).startsWith('/')) navigate(target)
    else selectModule(target)
  }

  return (
    <CloudWorkspace
      title="核心人力云"
      subtitle="AI 时代核心人事 · 入职、试用、调配、外派、合同、离职、人员信息、自助服务、分析洞察与用工风控"
      icon="fa-solid fa-users-gear"
      badges={[
        ...(modules.some(m => m.id === 'onboarding') ? [{ icon: 'fa-solid fa-user-plus', label: '入职到离职' }] : []),
        { icon: 'fa-solid fa-hand-holding-heart', label: '员工自助' },
        ...(modules.some(m => m.id === 'analytics') ? [{ icon: 'fa-solid fa-chart-pie', label: '分析洞察' }] : []),
        ...(modules.some(m => m.id === 'risk') ? [{ icon: 'fa-solid fa-shield-halved', label: '用工风控' }] : []),
      ]}
      modules={modules}
      groups={groups}
      activeId={active?.id}
      onSelect={selectModule}
      navLabel="核心人力云模块"
      className="chr-page"
    >
      <Suspense fallback={<ModuleFallback />}>
        {ActiveComponent ? <ActiveComponent key={active.id} canManage={active.id === 'self-service' ? canApproveSelfService : canManage} onNavigate={onNavigate} /> : <div className="fs-empty">当前账号没有可访问的核心人力云模块</div>}
      </Suspense>
    </CloudWorkspace>
  )
}
