import { useContext } from 'react'
import { AuthContext } from '../../App'
import { hasPermission, parsePermissions } from '../../utils/permissions'
import { Empty } from '../finance-suite/shared'

export { Kpi, Section, Badge, Money, useLoad, Loading, ErrorBox, Empty, Field, Table, SubTabs } from '../finance-suite/shared'

export const UNIT_TYPES = {
  group: { label: '集团', tone: 'primary', icon: 'fa-solid fa-building-columns' },
  company: { label: '公司', tone: 'info', icon: 'fa-solid fa-building' },
  branch: { label: '分公司', tone: 'info', icon: 'fa-solid fa-city' },
  department: { label: '部门', tone: 'neutral', icon: 'fa-solid fa-users-rectangle' },
  project: { label: '项目团队', tone: 'warning', icon: 'fa-solid fa-diagram-project' },
  team: { label: '工作组', tone: 'success', icon: 'fa-solid fa-people-group' },
}

export const ASSIGNMENT_TYPES = {
  admin: { label: '行政任职', tone: 'primary' },
  project: { label: '项目任职', tone: 'warning' },
  team: { label: '工作组任职', tone: 'success' },
  function: { label: '职能任职', tone: 'info' },
}

export const ROLE_LABELS = {
  leader: '负责人',
  member: '成员',
  sponsor: '发起人',
  reviewer: '审批人',
}

export const HISTORY_ACTION_LABELS = {
  create: '新增',
  update: '更新',
  delete: '删除',
  restore: '回溯',
  approve: '审批通过',
  reject: '驳回',
  end: '结束',
  activate: '启用',
  deactivate: '停用',
}

export const RELATION_TYPES = {
  solid: { label: '实线汇报', tone: 'primary' },
  dotted: { label: '虚线汇报', tone: 'warning' },
  functional: { label: '职能汇报', tone: 'info' },
  project: { label: '项目汇报', tone: 'success' },
}

export const STATUS_META = {
  active: { label: '启用', tone: 'success' },
  inactive: { label: '停用', tone: 'neutral' },
  draft: { label: '草稿', tone: 'warning' },
  approved: { label: '已审批', tone: 'success' },
  ended: { label: '已结束', tone: 'neutral' },
  none: { label: '未编制', tone: 'neutral' },
}

export const RULE_TYPES = {
  control_strategy: '总量控制策略',
  special_occupancy: '特殊占编规则',
}

export const SEVERITY_META = {
  high: { label: '高风险', tone: 'danger' },
  medium: { label: '中风险', tone: 'warning' },
  low: { label: '低风险', tone: 'info' },
}

export function useCanManage(moduleKey) {
  const { user } = useContext(AuthContext)
  if (!moduleKey) return false
  const perms = parsePermissions(user?.permissions)
  if (perms.includes('*') || perms.includes('system') || perms.includes('org_dev') || perms.includes('org_dev.*')) return true
  return hasPermission(user?.permissions, `org_dev.${moduleKey}`)
}

export function headcountMeta(row = {}) {
  const planStatus = row.plan_status || (row.plan_id ? 'draft' : 'none')
  const approved = Number(row.approved_headcount) || 0
  const used = Number(row.used_headcount) || 0
  const available = row.available_headcount !== undefined && row.available_headcount !== null
    ? Number(row.available_headcount)
    : approved - used
  const hasPlan = planStatus !== 'none'
  const isApproved = planStatus === 'approved'
  const hasApproved = approved > 0
  const hasDenominator = hasApproved
  let state = 'approved'
  let label = '正常'
  let tone = 'success'
  let reason = ''
  if (!hasPlan) {
    state = 'none'; label = '未制定'; tone = 'neutral'; reason = '未制定编制计划'
  } else if (!isApproved) {
    state = 'draft'; label = '未批准'; tone = 'warning'; reason = '编制计划待审批'
  } else if (!hasApproved) {
    state = 'zero'; label = '批准为零'; tone = 'warning'; reason = '批准编制为 0，无法计算使用率'
  }
  if (row.over_limit) {
    label = '超编'; tone = 'danger'
  }
  return {
    planStatus,
    hasPlan,
    isApproved,
    hasApproved,
    hasDenominator,
    approved,
    used,
    available,
    state,
    label,
    tone,
    reason,
    plannedDisplay: hasPlan ? (Number(row.planned_headcount) || 0) : '—',
    approvedDisplay: hasPlan ? approved : '—',
    availableDisplay: hasPlan ? available : '—',
    usageDisplay: hasDenominator ? `${row.usage_rate ?? 0}%` : '—',
    usageReason: hasDenominator ? '' : reason,
    overLimit: Boolean(row.over_limit),
  }
}

export function headcountTotalsMeta(totals = {}, rows = []) {
  const approved = Number(totals.approved_headcount) || 0
  const used = Number(totals.used_headcount) || 0
  const available = totals.available_headcount !== undefined && totals.available_headcount !== null
    ? Number(totals.available_headcount)
    : approved - used
  const hasPlan = rows.some(r => (r.plan_status || (r.plan_id ? 'draft' : 'none')) !== 'none')
  const hasApprovedPlan = rows.some(r => r.plan_status === 'approved')
  const hasDenominator = approved > 0
  let reason = ''
  if (!hasPlan) reason = '尚未制定编制计划'
  else if (!hasApprovedPlan) reason = '编制计划尚未审批'
  else if (!hasDenominator) reason = '批准编制为 0，无法计算使用率'
  return {
    hasPlan,
    hasApprovedPlan,
    hasDenominator,
    approved,
    used,
    available,
    overLimitUnits: Number(totals.over_limit_units) || 0,
    usageDisplay: hasDenominator ? `${totals.usage_rate ?? 0}%` : '—',
    usageReason: hasDenominator ? '' : reason,
    approvedDisplay: hasPlan ? approved : '—',
    availableDisplay: hasPlan ? available : '—',
  }
}

export function listOf(res) {
  if (Array.isArray(res)) return res
  return res?.data || []
}

export function formatDateTime(value) {
  if (!value) return '-'
  return String(value).replace('T', ' ').slice(0, 16)
}

export function HistoryList({ rows, onRestore, canManage = false, empty = '暂无变更记录' }) {
  if (!rows || rows.length === 0) return <Empty text={empty} icon="fa-solid fa-clock-rotate-left" />
  return (
    <ul className="fs-timeline">
      {rows.map(row => (
        <li key={row.id}>
          <span className="fs-timeline-dot" />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="fs-timeline-title">
              {row.entity_name || HISTORY_ACTION_LABELS[row.action] || row.action}
              <span className="fs-tag" style={{ marginLeft: 8 }}>{HISTORY_ACTION_LABELS[row.action] || row.action}</span>
            </div>
            <div className="fs-timeline-desc">{row.comment || '-'}</div>
            <div className="fs-timeline-time">
              {formatDateTime(row.created_at)}
              {row.operator_name ? ` · ${row.operator_name}` : ''}
            </div>
            {canManage && onRestore && row.action === 'update' ? (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                style={{ marginTop: 6 }}
                onClick={() => { if (window.confirm('确定回溯到该历史版本吗？当前数据将被覆盖。')) onRestore(row) }}
              >
                <i className="fa-solid fa-rotate-left" /> 回溯到此版本
              </button>
            ) : null}
          </div>
        </li>
      ))}
    </ul>
  )
}
