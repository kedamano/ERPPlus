import { useMemo, useState } from 'react'
import api from '../../utils/api'
import { notifyError, notifySuccess } from '../../utils/feedback'
import { Kpi, Section, useLoad, ErrorBox, Table, Field, Loading } from '../finance-suite/shared'
import { Modal, FormGrid, StatusBadge, OFFBOARDING_STATUS, HANDOVER_STATUS, useEmployees } from './shared'
import { SearchInput, SelectInput, TextArea, TextInput } from '../../components/ui/FormControls'

const EMPTY = { employee_id: '', last_working_date: '', leave_type: 'voluntary', reason: '', notes: '' }
const LEAVE_TYPES = { voluntary: '主动离职', involuntary: '被动离职', retirement: '退休', contract_end: '合同到期' }

export default function OffboardingModule() {
  const list = useLoad(() => api.get('/core-hr/offboarding'))
  const { employees } = useEmployees()
  const [keyword, setKeyword] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState(null)
  const [form, setForm] = useState(EMPTY)
  const [action, setAction] = useState(null)
  const [actionForm, setActionForm] = useState({})
  const [saving, setSaving] = useState(false)

  const all = list.data?.data || []
  const rows = useMemo(() => all.filter(r => {
    if (statusFilter && r.status !== statusFilter) return false
    if (keyword) {
      const q = keyword.toLowerCase()
      return [r.employee_name, r.employee_no, r.reason].some(v => String(v || '').toLowerCase().includes(q))
    }
    return true
  }).sort((a, b) => {
    if (!a.last_working_date && !b.last_working_date) return 0
    if (!a.last_working_date) return 1
    if (!b.last_working_date) return -1
    return a.last_working_date.localeCompare(b.last_working_date)
  }), [all, keyword, statusFilter])

  const openCreate = () => { setEditing(null); setForm(EMPTY); setFormOpen(true) }
  const openEdit = (row) => {
    setEditing(row)
    setForm({ employee_id: row.employee_id, last_working_date: row.last_working_date || '', leave_type: row.leave_type || 'voluntary', reason: row.reason || '', notes: row.notes || '' })
    setFormOpen(true)
  }

  const save = async () => {
    if (!editing && !form.employee_id) { notifyError('请选择离职员工'); return }
    setSaving(true)
    try {
      if (editing) {
        await api.put(`/core-hr/offboarding/${editing.id}`, form)
        notifySuccess('离职信息已更新')
      } else {
        await api.post('/core-hr/offboarding', form)
        notifySuccess('离职申请创建成功')
      }
      setFormOpen(false)
      list.reload()
    } catch (e) { notifyError(e, '保存离职申请失败') } finally { setSaving(false) }
  }

  const openAction = (type, row) => {
    setAction({ type, row })
    if (type === 'handover') setActionForm({ handover_status: row.handover_status || 'completed', notes: '' })
    else if (type === 'interview') setActionForm({ notes: row.exit_interview_notes || '' })
    else if (type === 'certificate') setActionForm({ certificate_no: row.certificate_no || '' })
    else if (type === 'complete') setActionForm({ last_working_date: row.last_working_date || '' })
    else setActionForm({})
  }

  const submitAction = async () => {
    if (!action) return
    const { type, row } = action
    if (type === 'interview' && !actionForm.notes?.trim()) { notifyError('请填写访谈记录'); return }
    setSaving(true)
    try {
      if (type === 'approve') { await api.post(`/core-hr/offboarding/${row.id}/approve`, {}); notifySuccess('离职审批通过') }
      else if (type === 'reject') { await api.post(`/core-hr/offboarding/${row.id}/reject`, {}); notifySuccess('离职申请已驳回') }
      else if (type === 'handover') { await api.post(`/core-hr/offboarding/${row.id}/handover`, actionForm); notifySuccess('交接状态已更新') }
      else if (type === 'interview') { await api.post(`/core-hr/offboarding/${row.id}/interview`, actionForm); notifySuccess('离职访谈已记录') }
      else if (type === 'certificate') { await api.post(`/core-hr/offboarding/${row.id}/certificate`, actionForm); notifySuccess('离职证明已开具') }
      else if (type === 'guide') { await api.post(`/core-hr/offboarding/${row.id}/guide`, {}); notifySuccess('离职指引已推送') }
      else if (type === 'complete') { await api.post(`/core-hr/offboarding/${row.id}/complete`, actionForm); notifySuccess('离职手续已完成') }
      setAction(null)
      list.reload()
    } catch (e) { notifyError(e, '操作失败') } finally { setSaving(false) }
  }

  const remove = async (row) => {
    if (!window.confirm(`确定删除「${row.employee_name || '该员工'}」的离职记录吗？`)) return
    try {
      await api.delete(`/core-hr/offboarding/${row.id}`)
      notifySuccess('离职记录已删除')
      list.reload()
    } catch (e) { notifyError(e, '删除失败') }
  }

  if (list.loading && !list.data) return <Loading text="加载离职管理..." />
  if (list.error && !list.data) return <ErrorBox error={list.error} onRetry={list.reload} updatedAt={list.updatedAt} />

  const countBy = (status) => all.filter(r => r.status === status).length
  const activeEmployees = employees.filter(e => e.status === 'active')

  return (
    <div className="fs-module">
      {list.error ? <ErrorBox error={list.error} onRetry={list.reload} updatedAt={list.updatedAt} /> : null}
      <div className="fs-kpi-grid">
        <Kpi label="离职记录" value={all.length} hint="离职申请与手续办理" icon="fa-solid fa-user-minus" />
        <Kpi label="待审批" value={countBy('pending')} hint="等待审批" icon="fa-solid fa-clock" tone="warning" />
        <Kpi label="办理中" value={countBy('approved')} hint="交接、访谈与证明" icon="fa-solid fa-list-check" tone="info" />
        <Kpi label="已完成" value={countBy('completed')} hint="已更新员工与合同状态" icon="fa-solid fa-circle-check" tone="success" />
      </div>

      <Section
        title="离职管理"
        subtitle="离职申请、审批、工作交接、离职访谈、离职证明、指引推送与手续完成"
        actions={<button type="button" className="btn btn-primary btn-sm" onClick={openCreate}><i className="fa-solid fa-plus" /> 新增离职</button>}
      >
        <div className="fs-toolbar">
          <Field label="关键字"><SearchInput placeholder="姓名 / 工号 / 原因" value={keyword} onChange={e => setKeyword(e.target.value)} /></Field>
          <Field label="状态">
            <SelectInput  value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
              <option value="">全部状态</option>
              {Object.entries(OFFBOARDING_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </SelectInput>
          </Field>
        </div>
        <Table
          rows={rows}
          empty="暂无离职记录"
          columns={[
            { key: 'employee_name', title: '员工', render: r => <div><div style={{ fontWeight: 600 }}>{r.employee_name}</div><div className="fs-muted">{r.employee_no} · {r.position || '-'}</div></div> },
            { key: 'dept_name', title: '部门', render: r => r.dept_name || '-' },
            { key: 'last_working_date', title: '最后工作日', render: r => r.last_working_date || '-' },
            { key: 'leave_type', title: '离职类型', render: r => LEAVE_TYPES[r.leave_type] || r.leave_type },
            { key: 'status', title: '状态', render: r => <StatusBadge map={OFFBOARDING_STATUS} value={r.status} /> },
            { key: 'handover_status', title: '交接', render: r => <StatusBadge map={HANDOVER_STATUS} value={r.handover_status} /> },
            { key: 'certificate_issued', title: '证明', render: r => r.certificate_issued ? r.certificate_no || '已开具' : '未开具' },
            {
              key: 'actions', title: '操作', render: r => (
                <div className="fs-row-actions">
                  {r.status === 'pending' ? <button type="button" className="btn btn-primary btn-sm" onClick={() => openAction('approve', r)}>审批通过</button> : null}
                  {r.status === 'pending' ? <button type="button" className="btn btn-secondary btn-sm" onClick={() => openAction('reject', r)}>驳回</button> : null}
                  {r.status !== 'completed' ? <button type="button" className="btn btn-secondary btn-sm" onClick={() => openAction('handover', r)}>交接</button> : null}
                  {r.status !== 'completed' ? <button type="button" className="btn btn-secondary btn-sm" onClick={() => openAction('interview', r)}>访谈</button> : null}
                  {r.status !== 'completed' ? <button type="button" className="btn btn-secondary btn-sm" onClick={() => openAction('certificate', r)}>离职证明</button> : null}
                  {r.status !== 'completed' ? <button type="button" className="btn btn-secondary btn-sm" onClick={() => openAction('guide', r)}>推送指引</button> : null}
                  {r.status === 'approved' ? <button type="button" className="btn btn-primary btn-sm" onClick={() => openAction('complete', r)}>完成离职</button> : null}
                  {r.status !== 'completed' ? <button type="button" className="btn btn-secondary btn-sm" onClick={() => openEdit(r)}>编辑</button> : null}
                  {r.status !== 'completed' ? <button type="button" className="btn btn-danger btn-sm" onClick={() => remove(r)}>删除</button> : null}
                </div>
              ),
            },
          ]}
        />
      </Section>

      {formOpen ? (
        <Modal
          title={editing ? '编辑离职申请' : '新增离职'}
          onClose={() => setFormOpen(false)}
          footer={<><button type="button" className="btn btn-secondary" onClick={() => setFormOpen(false)}>取消</button><button type="button" className="btn btn-primary" disabled={saving} onClick={save}>保存</button></>}
        >
          <FormGrid>
            {!editing ? (
              <Field label="离职员工 *">
                <SelectInput  value={form.employee_id} onChange={e => setForm({ ...form, employee_id: e.target.value })}>
                  <option value="">请选择员工</option>
                  {activeEmployees.map(e => <option key={e.id} value={e.id}>{e.full_name}（{e.employee_no}）</option>)}
                </SelectInput>
              </Field>
            ) : null}
            <Field label="最后工作日"><TextInput type="date"  value={form.last_working_date} onChange={e => setForm({ ...form, last_working_date: e.target.value })} /></Field>
            <Field label="离职类型">
              <SelectInput  value={form.leave_type} onChange={e => setForm({ ...form, leave_type: e.target.value })}>
                {Object.entries(LEAVE_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </SelectInput>
            </Field>
            <Field label="离职原因"><TextInput  value={form.reason} onChange={e => setForm({ ...form, reason: e.target.value })} /></Field>
            <Field label="备注"><TextInput  value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} /></Field>
          </FormGrid>
        </Modal>
      ) : null}

      {action ? (
        <Modal
          title={{ approve: '审批离职', reject: '驳回离职', handover: '工作交接', interview: '离职访谈', certificate: '开具离职证明', guide: '推送离职指引', complete: '完成离职手续' }[action.type] || '离职操作'}
          onClose={() => setAction(null)}
          footer={<><button type="button" className="btn btn-secondary" onClick={() => setAction(null)}>取消</button><button type="button" className="btn btn-primary" disabled={saving} onClick={submitAction}>确定</button></>}
        >
          <p className="fs-muted">员工：{action.row.employee_name} · {action.row.employee_no}</p>
          {action.type === 'handover' ? (
            <FormGrid>
              <Field label="交接状态">
                <SelectInput  value={actionForm.handover_status || 'completed'} onChange={e => setActionForm({ ...actionForm, handover_status: e.target.value })}>
                  <option value="pending">待交接</option>
                  <option value="in_progress">交接中</option>
                  <option value="completed">已交接</option>
                </SelectInput>
              </Field>
              <Field label="交接说明"><TextInput  value={actionForm.notes || ''} onChange={e => setActionForm({ ...actionForm, notes: e.target.value })} /></Field>
            </FormGrid>
          ) : null}
          {action.type === 'interview' ? (
            <Field label="访谈记录 *"><TextArea  rows={4} value={actionForm.notes || ''} onChange={e => setActionForm({ ...actionForm, notes: e.target.value })} /></Field>
          ) : null}
          {action.type === 'certificate' ? (
            <Field label="离职证明编号（可选）"><TextInput  value={actionForm.certificate_no || ''} onChange={e => setActionForm({ ...actionForm, certificate_no: e.target.value })} /></Field>
          ) : null}
          {action.type === 'complete' ? (
            <Field label="最后工作日"><TextInput type="date"  value={actionForm.last_working_date || ''} onChange={e => setActionForm({ ...actionForm, last_working_date: e.target.value })} /></Field>
          ) : null}
          {['approve', 'reject', 'guide'].includes(action.type) ? <p>确认执行「{action.type === 'approve' ? '审批通过' : action.type === 'reject' ? '驳回' : '推送离职指引'}」？</p> : null}
        </Modal>
      ) : null}
    </div>
  )
}
