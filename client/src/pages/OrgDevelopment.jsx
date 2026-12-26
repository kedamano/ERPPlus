import { Suspense, lazy, useContext, useEffect, useMemo } from 'react'
import { useSearchParams } from 'react-router-dom'
import { AuthContext } from '../App'
import { hasPermission, parsePermissions } from '../utils/permissions'
import CloudWorkspace from '../components/CloudWorkspace'
import './FinanceSuite.css'
import './OrgDevelopment.css'

const OrgOverviewModule = lazy(() => import('./org-dev/OrgOverviewModule'))
const UnitsModule = lazy(() => import('./org-dev/UnitsModule'))
const HeadcountModule = lazy(() => import('./org-dev/HeadcountModule'))
const PositionsModule = lazy(() => import('./org-dev/PositionsModule'))
const JobSystemModule = lazy(() => import('./org-dev/JobSystemModule'))
const TemplatesModule = lazy(() => import('./org-dev/TemplatesModule'))
const MatrixModule = lazy(() => import('./org-dev/MatrixModule'))
const InsightsModule = lazy(() => import('./org-dev/InsightsModule'))
const CollaborationModule = lazy(() => import('./org-dev/CollaborationModule'))
const WorkspaceModule = lazy(() => import('./org-dev/WorkspaceModule'))

export const ORG_MODULES = [
  { id: 'overview', no: '01', name: '组织架构', icon: 'fa-solid fa-sitemap', desc: '集团组织全景、层级架构图与组织健康预警', capabilities: ['集团组织树', '组织架构图', '组织详情', '变更轨迹', '健康预警'], Component: OrgOverviewModule },
  { id: 'admin', no: '02', name: '行政组织', icon: 'fa-solid fa-building-columns', desc: '集团/公司/分公司/部门行政组织全生命周期管理', capabilities: ['集团总部', '区域公司', '分公司', '部门', '停用启用'], Component: UnitsModule, props: { unitType: 'admin' } },
  { id: 'project', no: '03', name: '项目团队', icon: 'fa-solid fa-diagram-project', desc: '围绕重点项目组建跨部门项目团队，支持矩阵任职', capabilities: ['项目团队', '项目负责人', '成员任职', '占编规则', '项目汇报'], Component: UnitsModule, props: { unitType: 'project' } },
  { id: 'team', no: '04', name: '工作组', icon: 'fa-solid fa-people-group', desc: '专项工作组与共享服务组，灵活跨组织协同', capabilities: ['专项工作组', '共享服务组', '跨部门协同', '不占编任职', '虚线汇报'], Component: UnitsModule, props: { unitType: 'team' } },
  { id: 'headcount', no: '05', name: '编制管控', icon: 'fa-solid fa-gauge-high', desc: '年度编制计划、编制使用监控与超编预警', capabilities: ['编制计划', '编制使用', '编制规则', '审批', '超编预警'], Component: HeadcountModule },
  { id: 'positions', no: '06', name: '岗位设置', icon: 'fa-solid fa-id-badge', desc: '岗位体系、汇报关系与岗位编制管理', capabilities: ['岗位列表', '汇报关系树', '岗位编制', '在岗人数', '历史回溯'], Component: PositionsModule },
  { id: 'job-system', no: '07', name: '职位体系', icon: 'fa-solid fa-layer-group', desc: '多套职位体系、职位职级与集团标准岗位画像', capabilities: ['职位体系', '职位管理', '职级', '标准岗位', '岗位画像'], Component: JobSystemModule },
  { id: 'templates', no: '08', name: '样板间', icon: 'fa-solid fa-cubes', desc: '沉淀标准组织与岗位模板，一键复制到新组织', capabilities: ['组织模板', '岗位模板', '一键应用', '使用统计', '模板历史'], Component: TemplatesModule },
  { id: 'matrix', no: '09', name: '矩阵管理', icon: 'fa-solid fa-network-wired', desc: '多组织单元任职、实线/虚线汇报与矩阵冲突检测', capabilities: ['多岗任职', '主岗唯一', '实线/虚线汇报', '冲突检测', '矩阵图谱'], Component: MatrixModule },
  { id: 'insights', no: '10', name: '洞察对标', icon: 'fa-solid fa-chart-line', desc: '组织健康度诊断、行业对标与管理幅度分析', capabilities: ['组织画像', '健康度诊断', '行业对标', '管理幅度', '改进建议'], Component: InsightsModule },
  { id: 'collaboration', no: '11', name: '业务协同', icon: 'fa-solid fa-handshake-angle', desc: '与 HR、项目、财务协同，开放数据服务与外部服务', capabilities: ['员工关系', '薪酬绩效', '招聘培训', '数据服务', '外部服务'], Component: CollaborationModule },
  { id: 'workspace', no: '12', name: '工作台', icon: 'fa-solid fa-user-tie', desc: 'HRBP 工作台、经理人工作台与员工自助门户', capabilities: ['HRBP 工作台', '经理人工作台', '自助门户', '组织搜索', '我的任职'], Component: WorkspaceModule },
]

export const ORG_GROUPS = [
  { id: 'org', label: '组织与岗位', ids: ['overview', 'admin', 'project', 'team', 'positions', 'job-system'] },
  { id: 'control', label: '编制与矩阵', ids: ['headcount', 'matrix'] },
  { id: 'insight', label: '模板与洞察', ids: ['templates', 'insights', 'collaboration', 'workspace'] },
]

function ModuleFallback() {
  return (
    <div className="fs-loading" role="status">
      <div className="spinner" />
      <span>模块加载中...</span>
    </div>
  )
}

export default function OrgDevelopmentPage() {
  const { user } = useContext(AuthContext)
  const [searchParams, setSearchParams] = useSearchParams()
  const perms = parsePermissions(user?.permissions)
  const modules = useMemo(
    () => ORG_MODULES.filter(mod => hasPermission(perms, `org_dev.${mod.id === 'job-system' ? 'job_system' : mod.id}`)),
    [perms]
  )
  const groups = useMemo(
    () => ORG_GROUPS.map(group => ({ ...group, ids: group.ids.filter(id => modules.some(m => m.id === id)) })).filter(group => group.ids.length > 0),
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
      title="组织发展云"
      subtitle="集团级组织架构 · 矩阵式复杂管理 · 编制管控 · 职位岗位 · 样板间 · 洞察对标"
      icon="fa-solid fa-sitemap"
      badges={[
        ...(modules.some(m => ['overview', 'admin', 'project', 'team'].includes(m.id)) ? [{ icon: 'fa-solid fa-building-columns', label: '集团组织' }] : []),
        ...(modules.some(m => m.id === 'matrix') ? [{ icon: 'fa-solid fa-network-wired', label: '矩阵管理' }] : []),
        ...(modules.some(m => m.id === 'headcount') ? [{ icon: 'fa-solid fa-gauge-high', label: '编制管控' }] : []),
        ...(modules.some(m => m.id === 'insights') ? [{ icon: 'fa-solid fa-brain', label: 'AI 洞察' }] : []),
      ]}
      modules={modules}
      groups={groups}
      activeId={active?.id}
      onSelect={selectModule}
      navLabel="组织发展云模块"
      className="od-page"
    >
      <Suspense fallback={<ModuleFallback />}>
        {ActiveComponent ? <ActiveComponent key={active.id} {...(active.props || {})} /> : <div className="fs-empty">当前账号没有可访问的组织发展云模块</div>}
      </Suspense>
    </CloudWorkspace>
  )
}
