import { useContext } from 'react'
import { AuthContext } from '../../App'
import { parsePermissions } from '../../utils/permissions'

export { Kpi, Section, Badge, Money, useLoad, Loading, ErrorBox, Empty, Field, Table, SubTabs } from '../finance-suite/shared'

export function listOf(res) {
  if (Array.isArray(res)) return res
  return res?.data || []
}

export function totalOf(res) {
  if (Array.isArray(res)) return res.length
  return res?.total ?? listOf(res).length
}

export function formatDate(value) {
  if (!value) return '-'
  return String(value).slice(0, 10)
}

export function formatDateTime(value) {
  if (!value) return '-'
  return String(value).replace('T', ' ').slice(0, 16)
}

export function useCanManage(moduleKey) {
  const { user } = useContext(AuthContext)
  const perms = parsePermissions(user?.permissions)
  if (perms.includes('*') || perms.includes('system') || perms.includes('operations')) return true
  return perms.some(p => p === moduleKey || p === `${moduleKey}.*` || moduleKey.startsWith(`${p}.`))
}

export const PRODUCTION_STATUS = {
  planned: { label: '已计划', tone: 'info' },
  in_progress: { label: '生产中', tone: 'primary' },
  completed: { label: '已完成', tone: 'success' },
  cancelled: { label: '已取消', tone: 'neutral' },
  pending: { label: '待排产', tone: 'warning' },
  paused: { label: '已暂停', tone: 'warning' },
}

export const PRIORITY_META = {
  high: { label: '高', tone: 'danger' },
  normal: { label: '中', tone: 'info' },
  low: { label: '低', tone: 'neutral' },
}

export const LOGISTICS_STATUS = {
  pending: { label: '待发运', tone: 'warning' },
  in_transit: { label: '运输中', tone: 'primary' },
  delivered: { label: '已签收', tone: 'success' },
  exception: { label: '异常', tone: 'danger' },
}

export const TASK_STATUS = {
  todo: { label: '待处理', tone: 'warning' },
  in_progress: { label: '进行中', tone: 'primary' },
  done: { label: '已完成', tone: 'success' },
  blocked: { label: '已阻塞', tone: 'danger' },
}

export const WORKFLOW_STATUS = {
  pending: { label: '审批中', tone: 'warning' },
  approved: { label: '已通过', tone: 'success' },
  rejected: { label: '已驳回', tone: 'danger' },
  cancelled: { label: '已取消', tone: 'neutral' },
}

export const RISK_LEVEL = {
  critical: { label: '重大', tone: 'danger' },
  high: { label: '高', tone: 'danger' },
  medium: { label: '中', tone: 'warning' },
  low: { label: '低', tone: 'info' },
}

export const CHECK_RESULT = {
  pass: { label: '通过', tone: 'success' },
  fail: { label: '不通过', tone: 'danger' },
  pending: { label: '待检查', tone: 'warning' },
}

export const POLICY_STATUS = {
  active: { label: '生效中', tone: 'success' },
  draft: { label: '草稿', tone: 'warning' },
  archived: { label: '已归档', tone: 'neutral' },
}

export const CONNECTOR_STATUS = {
  active: { label: '正常', tone: 'success' },
  inactive: { label: '已停用', tone: 'neutral' },
  error: { label: '异常', tone: 'danger' },
}

export function ProgressBar({ value = 0, tone = '' }) {
  const pct = Math.max(0, Math.min(100, Number(value) || 0))
  return (
    <div className="ops-progress" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
      <span className={`ops-progress-fill ${tone}`.trim()} style={{ width: `${pct}%` }} />
    </div>
  )
}

export function EmptyHint({ text, icon = 'fa-solid fa-inbox' }) {
  return (
    <div className="ops-empty" role="status">
      <i className={icon} aria-hidden="true" />
      <span>{text}</span>
    </div>
  )
}
