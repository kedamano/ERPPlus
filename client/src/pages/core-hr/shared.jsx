import { useEffect } from 'react'
import api from '../../utils/api'
import { useLoad, Badge } from '../finance-suite/shared'
import { parsePermissions } from '../../utils/permissions'

export const ONBOARDING_STATUS = {
  pending_appointment: { label: '待预约', tone: 'warning' },
  appointed: { label: '已预约', tone: 'info' },
  checking: { label: '资料审核中', tone: 'info' },
  approved: { label: '审核通过', tone: 'success' },
  reported: { label: '已报到', tone: 'primary' },
  completed: { label: '已完成', tone: 'success' },
  rejected: { label: '已退回', tone: 'danger' },
}

export const INFO_STATUS = {
  pending: { label: '待采集', tone: 'warning' },
  collecting: { label: '采集中', tone: 'info' },
  submitted: { label: '已提交', tone: 'info' },
  approved: { label: '已通过', tone: 'success' },
  rejected: { label: '已退回', tone: 'danger' },
}

export const PROBATION_STATUS = {
  probation: { label: '试用期', tone: 'warning' },
  extended: { label: '已延长', tone: 'info' },
  regularized: { label: '已转正', tone: 'success' },
  terminated: { label: '已终止', tone: 'danger' },
}

export const TRANSFER_TYPES = {
  internal: '内部调配',
  cross_company: '跨公司调动',
  part_time: '兼职调配',
}

export const TRANSFER_STATUS = {
  pending: { label: '待审批', tone: 'warning' },
  approved: { label: '已通过', tone: 'info' },
  rejected: { label: '已驳回', tone: 'danger' },
  completed: { label: '已完成', tone: 'success' },
}

export const SECONDMENT_TYPES = {
  dispatch: '派出',
  station: '派驻',
}

export const SECONDMENT_STATUS = {
  draft: { label: '草稿', tone: 'neutral' },
  dispatched: { label: '已派出', tone: 'info' },
  stationed: { label: '已派驻', tone: 'primary' },
  returned: { label: '已派返', tone: 'success' },
}

export const CONTRACT_TYPES = {
  employee_labor: '劳动合同',
  non_employee: '非雇员协议',
  ancillary: '附属协议',
}

export const FIELD_LABELS = {
  phone: '手机号',
  email: '邮箱',
  address: '住址',
  emergency_contact: '紧急联系人',
  emergency_contact_phone: '紧急联系电话',
  bank_account: '银行卡号',
  marital_status: '婚姻状况',
  education: '学历',
  gender: '性别',
  id_card: '身份证号',
  salary: '薪资',
  source: '来源',
  candidate_name: '候选人',
  notes: '备注',
}

export const SECONDMENT_EVENT_TYPES = {
  create: '创建计划',
  dispatch: '派出',
  station: '派驻确认',
  return: '派返',
  change: '信息变更',
}

export const EMPLOYMENT_CHANGE_TYPES = {
  hire: '入职建档',
  onboarding: '入职办理',
  probation: '试用期',
  probation_extend: '延长试用期',
  probation_inquiry: '转正问询',
  probation_terminate: '试用期终止',
  regularization: '转正',
  transfer: '调动',
  secondment: '外派',
  secondment_return: '外派派返',
  secondment_change: '外派变更',
  contract: '合同创建',
  contract_sign: '合同签署',
  contract_change: '合同变更',
  contract_renew: '合同续签',
  contract_terminate: '合同终止',
  contract_esign: '电子合同签署',
  offboarding: '离职办理',
  offboarding_handover: '工作交接',
  offboarding_interview: '离职访谈',
  offboarding_certificate: '离职证明',
  offboarding_guide: '离职指引',
  info_change: '信息变更',
  info_collect: '信息采集',
}

export const EMPLOYMENT_CHANGE_STATUS = {
  pending: { label: '待处理', tone: 'warning' },
  completed: { label: '已完成', tone: 'success' },
  rejected: { label: '已驳回', tone: 'danger' },
  cancelled: { label: '已取消', tone: 'neutral' },
}

export const CONTRACT_STATUS = {
  draft: { label: '草稿', tone: 'neutral' },
  pending_signing: { label: '待签署', tone: 'warning' },
  active: { label: '生效中', tone: 'success' },
  expiring: { label: '即将到期', tone: 'warning' },
  terminated: { label: '已终止', tone: 'danger' },
}

export const OFFBOARDING_STATUS = {
  pending: { label: '待审批', tone: 'warning' },
  approved: { label: '已通过', tone: 'info' },
  rejected: { label: '已驳回', tone: 'danger' },
  completed: { label: '已完成', tone: 'success' },
}

export const HANDOVER_STATUS = {
  pending: { label: '待交接', tone: 'warning' },
  in_progress: { label: '交接中', tone: 'info' },
  completed: { label: '已交接', tone: 'success' },
}

export const EMPLOYMENT_TYPES = {
  employee: '雇员',
  intern: '实习生',
  non_employee: '非雇员',
}

export const EMPLOYMENT_STATUS = {
  probation: '试用期',
  active: '在职',
  leave: '休假/停薪',
  terminated: '离职',
}

export const ASSIGNMENT_TYPES = {
  primary: '主岗',
  part_time: '兼职',
  secondment: '外派',
}

export const REQUEST_TYPES = {
  regularization: '转正申请',
  transfer: '调动申请',
  resignation: '离职申请',
  info_change: '信息变更申请',
}

export const REQUEST_STATUS = {
  pending: { label: '待审批', tone: 'warning' },
  approved: { label: '已通过', tone: 'success' },
  rejected: { label: '已驳回', tone: 'danger' },
  cancelled: { label: '已撤回', tone: 'neutral' },
}

export const RISK_TYPES = {
  compliance: '用工合规',
  privacy: '数据隐私',
  blacklist: '黑名单',
  transaction: '事务预警',
}

export const RISK_SEVERITY = {
  high: { label: '高风险', tone: 'danger' },
  medium: { label: '中风险', tone: 'warning' },
  low: { label: '低风险', tone: 'info' },
}

export const CONFIG_TYPES = {
  hr_org: '人事管理组织',
  legal_entity: '法律实体',
  employer_unit: '用人单位',
  employment_type: '用工关系类型',
  employment_status: '用工关系状态',
  assignment_type: '任职类型',
  assignment_status: '任职状态',
  country_region: '国家地区',
  employee_group: '员工组',
  view_scheme: '多视图方案',
  collection_config: '人员信息采集配置',
  esign_service: '电子签署服务',
}

export function useCanManage() {
  try {
    const stored = localStorage.getItem('erp_user')
    const user = stored ? JSON.parse(stored) : null
    const perms = parsePermissions(user?.permissions)
    return perms.includes('*') || perms.includes('hr') || perms.includes('hr.*')
  } catch {
    return false
  }
}

export function useEmployees() {
  const { data, loading, reload } = useLoad(() => api.get('/core-hr/people', { params: { limit: 100 } }))
  return { employees: data?.data || [], loading, reload }
}

export function useDepartments() {
  const { data } = useLoad(() => api.get('/users/departments/list'))
  const list = Array.isArray(data) ? data : (data?.data || [])
  return list
}

export function StatusBadge({ map, value }) {
  const meta = map[value] || { label: value || '-', tone: 'neutral' }
  return <Badge tone={meta.tone}>{meta.label}</Badge>
}

export function Modal({ title, onClose, children, footer, width = 720 }) {
  useEffect(() => {
    const onKeyDown = (e) => { if (e.key === 'Escape') onClose?.() }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [onClose])
  return (
    <div className="modal-overlay" role="presentation" onMouseDown={e => { if (e.target === e.currentTarget) onClose?.() }}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={title} style={{ maxWidth: width }}>
        <div className="modal-header">
          <h2>{title}</h2>
          <button type="button" className="modal-close" onClick={onClose} aria-label="关闭">×</button>
        </div>
        <div className="modal-body">{children}</div>
        {footer ? <div className="modal-footer">{footer}</div> : null}
      </div>
    </div>
  )
}

export function FormGrid({ children }) {
  return <div className="ui-form-grid fs-form-grid chr-form-grid">{children}</div>
}

export function ProgressBar({ value, max = 100, tone = '' }) {
  const pct = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0
  return (
    <div className="chr-progress" aria-label={`${value}/${max}`}>
      <div className={`chr-progress-bar ${tone}`.trim()} style={{ width: `${pct}%` }} />
    </div>
  )
}

export function BarList({ items, total }) {
  const rows = items || []
  const sum = total || rows.reduce((acc, r) => acc + (r.value || 0), 0)
  if (rows.length === 0) return <div className="fs-empty" role="status"><span>暂无数据</span></div>
  return (
    <div className="chr-bar-list">
      {rows.map(row => (
        <div className="chr-bar-row" key={row.label}>
          <div className="chr-bar-head">
            <span>{row.label}</span>
            <strong>{row.value}{sum ? ` · ${Math.round((row.value / sum) * 100)}%` : ''}</strong>
          </div>
          <ProgressBar value={row.value} max={sum} />
        </div>
      ))}
    </div>
  )
}

export function toBarItems(obj) {
  return Object.entries(obj || {}).map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value)
}

export function formatDateTime(value) {
  if (!value) return '-'
  return String(value).replace('T', ' ').slice(0, 16)
}
