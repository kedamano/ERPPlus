import { useState } from 'react'
import api from '../../utils/api'
import { notifyError, notifySuccess } from '../../utils/feedback'
import { Kpi, Section, useLoad, ErrorBox, Table, Field, Loading, Badge } from '../finance-suite/shared'
import { Modal, FormGrid, StatusBadge, REQUEST_TYPES, REQUEST_STATUS, TRANSFER_TYPES, useDepartments, formatDateTime } from './shared'
import { SelectInput, TextArea, TextInput } from '../../components/ui/FormControls'

const PAYLOAD_LABELS = {
  to_department_id: '目标部门',
  to_position: '目标岗位',
  effective_date: '期望生效日期',
  reason: '申请原因',
  last_working_date: '最后工作日',
  phone: '手机号',
  email: '邮箱',
  address: '住址',
  evaluation_notes: '转正说明',
  regularization_date: '转正日期',
  transfer_type: '调动类型',
}

function formatPayload(row, departments) {
  const payload = row.payload || {}
  const deptName = (id) => (departments || []).find(d => d.id === id)?.name || id
  const parts = Object.entries(payload)
    .filter(([key, value]) => key !== 'employee_id' && value !== null && value !== undefined && value !== '')
    .map(([key, value]) => {
      if (key === 'to_department_id') return `目标部门：${deptName(value)}`
      if (key === 'to_legal_entity_id') return '目标法人主体：已指定'
      if (key === 'transfer_type') return `调动类型：${TRANSFER_TYPES[value] || value}`
      return `${PAYLOAD_LABELS[key] || key}：${value}`
    })
  return parts.length ? parts.join('；') : '-'
}

const TYPE_ICONS = {
  regularization: 'fa-solid fa-hourglass-half',
  transfer: 'fa-solid fa-people-arrows',
  resignation: 'fa-solid fa-user-minus',
  info_change: 'fa-solid fa-pen-to-square',
}

export default function SelfServiceModule({ canManage = false }) {
  const summary = useLoad(() => api.get('/core-hr/self-service/summary'))
  const requests = useLoad(() => api.get('/core-hr/self-service/requests', { params: canManage ? { all: 1 } : {} }), [canManage])
  const departments = useDepartments()
  const [modalType, setModalType] = useState(null)
  const [form, setForm] = useState({})
  const [saving, setSaving] = useState(false)

  const s = summary.data || {}
  const counts = s.counts || {}
  const employee = s.employee
  const rows = requests.data?.data || []

  const openRequest = (type) => {
    setModalType(type)
    if (type === 'transfer') setForm({ to_department_id: '', to_position: '', effective_date: '', reason: '' })
    else if (type === 'resignation') setForm({ last_working_date: '', reason: '' })
    else if (type === 'info_change') setForm({ phone: employee?.phone || '', email: employee?.email || '', address: employee?.address || '' })
    else setForm({ evaluation_notes: '' })
  }

  const submit = async () => {
    if (!modalType) return
    let payload = {}
    if (modalType === 'transfer') {
      if (!form.to_department_id && !form.to_position) { notifyError('请填写调动后的部门或岗位'); return }
      payload = { to_department_id: form.to_department_id || undefined, to_position: form.to_position || undefined, effective_date: form.effective_date || undefined, reason: form.reason || undefined }
    } else if (modalType === 'resignation') {
      if (!form.last_working_date) { notifyError('请填写最后工作日'); return }
      payload = { last_working_date: form.last_working_date, reason: form.reason || undefined }
    } else if (modalType === 'info_change') {
      if (form.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) { notifyError('请输入有效的邮箱地址'); return }
      payload = {}
      for (const key of ['phone', 'email', 'address']) if (form[key]) payload[key] = form[key]
      if (Object.keys(payload).length === 0) { notifyError('请填写变更内容'); return }
    } else if (modalType === 'regularization') {
      payload = { employee_id: employee?.id, evaluation_notes: form.evaluation_notes || undefined }
    }
    setSaving(true)
    try {
      await api.post('/core-hr/self-service/requests', { request_type: modalType, payload })
      notifySuccess('申请已提交')
      setModalType(null)
      summary.reload()
      requests.reload()
    } catch (e) { notifyError(e, '提交申请失败') } finally { setSaving(false) }
  }

  const cancel = async (row) => {
    try {
      await api.post(`/core-hr/self-service/requests/${row.id}/cancel`, {})
      notifySuccess('申请已撤回')
      summary.reload()
      requests.reload()
    } catch (e) { notifyError(e, '撤回申请失败') }
  }

  const handle = async (type, row) => {
    try {
      await api.post(`/core-hr/self-service/requests/${row.id}/${type}`, {})
      notifySuccess(type === 'approve' ? '申请已通过' : '申请已驳回')
      summary.reload()
      requests.reload()
    } catch (e) { notifyError(e, '处理申请失败') }
  }

  if (summary.loading && !summary.data) return <Loading text="加载自助服务中心..." />
  if (summary.error && !summary.data) return <ErrorBox error={summary.error} onRetry={summary.reload} updatedAt={summary.updatedAt} />

  return (
    <div className="fs-module">
      {summary.error ? <ErrorBox error={summary.error} onRetry={summary.reload} updatedAt={summary.updatedAt} /> : null}
      <div className="chr-profile-card">
        <span className="chr-profile-avatar"><i className="fa-solid fa-user" aria-hidden="true" /></span>
        <div style={{ flex: 1, minWidth: 180 }}>
          <h4>{employee?.full_name || '当前用户'}</h4>
          <p>{employee ? `${employee.employee_no || ''} · ${employee.dept_name || '-'} · ${employee.position || '-'}` : '未关联员工档案，可提交申请后由 HR 处理'}</p>
        </div>
        <Badge tone="primary">HR 自助服务中心</Badge>
      </div>

      <div className="fs-kpi-grid">
        <Kpi label="待审批" value={counts.pending ?? 0} hint="等待 HR 审批" icon="fa-solid fa-clock" tone="warning" />
        <Kpi label="已通过" value={counts.approved ?? 0} hint="审批通过并生效" icon="fa-solid fa-circle-check" tone="success" />
        <Kpi label="已驳回" value={counts.rejected ?? 0} hint="审批未通过" icon="fa-solid fa-circle-xmark" tone="danger" />
        <Kpi label="已撤回" value={counts.cancelled ?? 0} hint="本人主动撤回" icon="fa-solid fa-rotate-left" tone="info" />
      </div>

      <Section title="发起自助申请" subtitle="转正、调动、离职与个人信息变更，在线提交并跟踪审批进度">
        <div className="chr-request-grid">
          {(s.request_types || Object.entries(REQUEST_TYPES).map(([type, label]) => ({ type, label }))).map(item => (
            <button key={item.type} type="button" className="chr-request-card" onClick={() => openRequest(item.type)}>
              <span className="chr-request-icon"><i className={TYPE_ICONS[item.type] || 'fa-solid fa-file'} aria-hidden="true" /></span>
              <span className="chr-request-main">
                <span className="chr-request-label">{item.label}</span>
                <span className="fs-muted">在线提交 · 自动流转审批</span>
              </span>
              <i className="fa-solid fa-arrow-right chr-request-arrow" aria-hidden="true" />
            </button>
          ))}
        </div>
      </Section>

      <Section title={canManage ? '全部自助申请' : '我的申请'} subtitle={canManage ? 'HR 可查看并审批全部员工申请' : '查看申请进度，待审批申请可撤回'}>
        {requests.error ? <ErrorBox error={requests.error} onRetry={requests.reload} updatedAt={requests.updatedAt} /> : (
          <Table
            loading={requests.loading}
            rows={rows}
            empty="暂无申请记录"
            columns={[
              { key: 'title', title: '申请事项', render: r => <div><div style={{ fontWeight: 600 }}>{r.title}</div><div className="fs-muted">{REQUEST_TYPES[r.request_type] || r.request_type}</div></div> },
              { key: 'employee_name', title: '申请人', render: r => <div><div>{r.employee_name || r.user_name || '-'}</div><div className="fs-muted">{formatDateTime(r.created_at)}</div></div> },
              { key: 'payload', title: '申请内容', render: r => <span className="fs-muted">{formatPayload(r, departments)}</span> },
              { key: 'status', title: '状态', render: r => <StatusBadge map={REQUEST_STATUS} value={r.status} /> },
              { key: 'approver_name', title: '审批人', render: r => r.approver_name || '-' },
              {
                key: 'actions', title: '操作', render: r => (
                  <div className="fs-row-actions">
                    {r.status === 'pending' ? <button type="button" className="btn btn-secondary btn-sm" onClick={() => cancel(r)}>撤回</button> : null}
                    {canManage && r.status === 'pending' ? <button type="button" className="btn btn-primary btn-sm" onClick={() => handle('approve', r)}>通过</button> : null}
                    {canManage && r.status === 'pending' ? <button type="button" className="btn btn-danger btn-sm" onClick={() => handle('reject', r)}>驳回</button> : null}
                  </div>
                ),
              },
            ]}
          />
        )}
      </Section>

      {modalType ? (
        <Modal
          title={REQUEST_TYPES[modalType] || '自助申请'}
          onClose={() => setModalType(null)}
          footer={<><button type="button" className="btn btn-secondary" onClick={() => setModalType(null)}>取消</button><button type="button" className="btn btn-primary" disabled={saving} onClick={submit}>提交申请</button></>}
        >
          {modalType === 'regularization' ? (
            <Field label="转正说明"><TextArea  rows={3} value={form.evaluation_notes || ''} onChange={e => setForm({ ...form, evaluation_notes: e.target.value })} /></Field>
          ) : null}
          {modalType === 'transfer' ? (
            <FormGrid>
              <Field label="目标部门">
                <SelectInput  value={form.to_department_id || ''} onChange={e => setForm({ ...form, to_department_id: e.target.value })}>
                  <option value="">请选择部门</option>
                  {departments.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
                </SelectInput>
              </Field>
              <Field label="目标岗位"><TextInput  value={form.to_position || ''} onChange={e => setForm({ ...form, to_position: e.target.value })} /></Field>
              <Field label="期望生效日期"><TextInput type="date"  value={form.effective_date || ''} onChange={e => setForm({ ...form, effective_date: e.target.value })} /></Field>
              <Field label="申请原因"><TextInput  value={form.reason || ''} onChange={e => setForm({ ...form, reason: e.target.value })} /></Field>
            </FormGrid>
          ) : null}
          {modalType === 'resignation' ? (
            <FormGrid>
              <Field label="最后工作日 *"><TextInput type="date"  value={form.last_working_date || ''} onChange={e => setForm({ ...form, last_working_date: e.target.value })} /></Field>
              <Field label="离职原因"><TextInput  value={form.reason || ''} onChange={e => setForm({ ...form, reason: e.target.value })} /></Field>
            </FormGrid>
          ) : null}
          {modalType === 'info_change' ? (
            <FormGrid>
              <Field label="新手机号"><TextInput  value={form.phone || ''} onChange={e => setForm({ ...form, phone: e.target.value })} /></Field>
              <Field label="新邮箱"><TextInput  value={form.email || ''} onChange={e => setForm({ ...form, email: e.target.value })} /></Field>
              <Field label="新住址"><TextInput  value={form.address || ''} onChange={e => setForm({ ...form, address: e.target.value })} /></Field>
            </FormGrid>
          ) : null}
        </Modal>
      ) : null}
    </div>
  )
}
