import { useMemo, useState } from 'react'
import api from '../../utils/api'
import { notifyError, notifySuccess } from '../../utils/feedback'
import { Kpi, Section, useLoad, ErrorBox, Table, Field, Loading } from '../finance-suite/shared'
import { Modal, FormGrid, StatusBadge, PROBATION_STATUS, useEmployees } from './shared'
import { formatDaysToEnd } from '../../utils/date'
import { NumberInput, SearchInput, SelectInput, TextArea, TextInput } from '../../components/ui/FormControls'

export default function ProbationModule() {
  const list = useLoad(() => api.get('/core-hr/probation'))
  const { employees } = useEmployees()
  const [keyword, setKeyword] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [createOpen, setCreateOpen] = useState(false)
  const [createForm, setCreateForm] = useState({ employee_id: '', probation_months: 3, probation_end: '' })
  const [action, setAction] = useState(null)
  const [actionForm, setActionForm] = useState({})
  const [saving, setSaving] = useState(false)

  const all = list.data?.data || []
  const rows = useMemo(() => all.filter(r => {
    if (statusFilter === 'due_soon') {
      if (!['probation', 'extended'].includes(r.status) || r.days_to_end === null || r.days_to_end === undefined) return false
      if (!(Number(r.days_to_end) >= 0 && Number(r.days_to_end) <= 30)) return false
    } else if (statusFilter === 'overdue') {
      if (!['probation', 'extended'].includes(r.status) || r.days_to_end === null || r.days_to_end === undefined) return false
      if (!(Number(r.days_to_end) < 0)) return false
    } else if (statusFilter && r.status !== statusFilter) return false
    if (keyword) {
      const q = keyword.toLowerCase()
      return [r.employee_name, r.employee_no, r.position].some(v => String(v || '').toLowerCase().includes(q))
    }
    return true
  }), [all, keyword, statusFilter])

  const openAction = (type, row) => {
    setAction({ type, row })
    if (type === 'update') setActionForm({ evaluation_score: row.evaluation_score ?? '', evaluation_notes: row.evaluation_notes || '' })
    else if (type === 'response') setActionForm({ response: row.inquiry_response || '' })
    else if (type === 'extend') setActionForm({ probation_end: row.probation_end || '', evaluation_notes: '' })
    else if (type === 'regularize') setActionForm({ regularization_date: '', evaluation_score: row.evaluation_score ?? '', evaluation_notes: row.evaluation_notes || '' })
    else if (type === 'terminate') setActionForm({ leave_date: '', reason: '' })
    else setActionForm({})
  }

  const submitCreate = async () => {
    if (!createForm.employee_id) { notifyError('请选择员工'); return }
    if (!(Number(createForm.probation_months) > 0)) { notifyError('试用期月数必须大于 0'); return }
    setSaving(true)
    try {
      await api.post('/core-hr/probation', createForm)
      notifySuccess('试用期记录创建成功')
      setCreateOpen(false)
      setCreateForm({ employee_id: '', probation_months: 3, probation_end: '' })
      list.reload()
    } catch (e) { notifyError(e, '创建试用期失败') } finally { setSaving(false) }
  }

  const submitAction = async () => {
    if (!action) return
    const { type, row } = action
    if (['update', 'regularize'].includes(type) && actionForm.evaluation_score !== '' && actionForm.evaluation_score != null) {
      const score = Number(actionForm.evaluation_score)
      if (!Number.isFinite(score) || score < 0 || score > 100) { notifyError('评估分数需在 0-100 之间'); return }
    }
    if (type === 'extend') {
      if (!actionForm.probation_end) { notifyError('请选择延长后结束日期'); return }
      if (row.probation_end && actionForm.probation_end <= row.probation_end) { notifyError('延长后结束日期必须晚于当前结束日期'); return }
    }
    setSaving(true)
    try {
      if (type === 'update') {
        await api.put(`/core-hr/probation/${row.id}`, actionForm)
        notifySuccess('试用期记录已更新')
      } else if (type === 'inquiry') {
        await api.post(`/core-hr/probation/${row.id}/inquiry`, {})
        notifySuccess('转正问询已发送')
      } else if (type === 'response') {
        await api.post(`/core-hr/probation/${row.id}/inquiry-response`, actionForm)
        notifySuccess('问询回复已记录')
      } else if (type === 'extend') {
        await api.post(`/core-hr/probation/${row.id}/extend`, actionForm)
        notifySuccess('试用期已延长')
      } else if (type === 'regularize') {
        await api.post(`/core-hr/probation/${row.id}/regularize`, actionForm)
        notifySuccess('转正办理成功')
      } else if (type === 'terminate') {
        await api.post(`/core-hr/probation/${row.id}/terminate`, actionForm)
        notifySuccess('试用期已终止')
      }
      setAction(null)
      list.reload()
    } catch (e) { notifyError(e, '操作失败') } finally { setSaving(false) }
  }

  if (list.loading && !list.data) return <Loading text="加载试用与转正..." />
  if (list.error && !list.data) return <ErrorBox error={list.error} onRetry={list.reload} updatedAt={list.updatedAt} />

  const countBy = (status) => all.filter(r => r.status === status).length
  const activeProbation = all.filter(r => ['probation', 'extended'].includes(r.status))
  const dueSoon = activeProbation.filter(r => r.days_to_end !== null && r.days_to_end !== undefined && Number(r.days_to_end) >= 0 && Number(r.days_to_end) <= 30).length
  const overdue = activeProbation.filter(r => r.days_to_end !== null && r.days_to_end !== undefined && Number(r.days_to_end) < 0).length

  return (
    <div className="fs-module">
      {list.error ? <ErrorBox error={list.error} onRetry={list.reload} updatedAt={list.updatedAt} /> : null}
      <div className="fs-kpi-grid">
        <Kpi label="试用期记录" value={all.length} hint="试用与转正全流程" icon="fa-solid fa-hourglass-half" />
        <Kpi label="试用中" value={countBy('probation') + countBy('extended')} hint={`30 天内到期 ${dueSoon} 人${overdue ? ` · 已超期 ${overdue} 人` : ''}`} icon="fa-solid fa-user-clock" tone="warning" />
        <Kpi label="已转正" value={countBy('regularized')} hint="已完成转正办理" icon="fa-solid fa-circle-check" tone="success" />
        <Kpi label="已终止" value={countBy('terminated')} hint="试用期未通过" icon="fa-solid fa-user-xmark" tone="danger" />
      </div>

      <Section
        title="试用与转正"
        subtitle="试用期评估、转正问询、延长试用期、转正办理与终止"
        actions={<button type="button" className="btn btn-primary btn-sm" onClick={() => setCreateOpen(true)}><i className="fa-solid fa-plus" /> 新增试用期</button>}
      >
        <div className="fs-toolbar">
          <Field label="关键字"><SearchInput placeholder="姓名 / 工号 / 岗位" value={keyword} onChange={e => setKeyword(e.target.value)} /></Field>
          <Field label="状态">
            <SelectInput  value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
              <option value="">全部状态</option>
              <option value="due_soon">临近到期（30 天内）</option>
              <option value="overdue">已超期</option>
              {Object.entries(PROBATION_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </SelectInput>
          </Field>
        </div>
        <Table
          rows={rows}
          empty="暂无试用期记录"
          columns={[
            { key: 'employee_name', title: '员工', render: r => <div><div style={{ fontWeight: 600 }}>{r.employee_name}</div><div className="fs-muted">{r.employee_no} · {r.position || '-'}</div></div> },
            { key: 'dept_name', title: '部门', render: r => r.dept_name || '-' },
            { key: 'probation_start', title: '开始日期', render: r => r.probation_start || '-' },
            { key: 'probation_end', title: '结束日期', render: r => <div>{r.probation_end || '-'}{formatDaysToEnd(r.days_to_end) ? <div className="fs-muted">{formatDaysToEnd(r.days_to_end)}</div> : null}</div> },
            { key: 'status', title: '状态', render: r => <StatusBadge map={PROBATION_STATUS} value={r.status} /> },
            { key: 'evaluation_score', title: '评估', render: r => r.evaluation_score ?? '-' },
            {
              key: 'actions', title: '操作', render: r => (
                <div className="fs-row-actions">
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => openAction('update', r)}>评估</button>
                  {['probation', 'extended'].includes(r.status) ? <button type="button" className="btn btn-secondary btn-sm" onClick={() => openAction('inquiry', r)}>发送问询</button> : null}
                  {r.inquiry_status === 'sent' ? <button type="button" className="btn btn-secondary btn-sm" onClick={() => openAction('response', r)}>记录回复</button> : null}
                  {['probation', 'extended'].includes(r.status) ? <button type="button" className="btn btn-secondary btn-sm" onClick={() => openAction('extend', r)}>延长</button> : null}
                  {['probation', 'extended'].includes(r.status) ? <button type="button" className="btn btn-primary btn-sm" onClick={() => openAction('regularize', r)}>转正</button> : null}
                  {['probation', 'extended'].includes(r.status) ? <button type="button" className="btn btn-danger btn-sm" onClick={() => openAction('terminate', r)}>终止</button> : null}
                </div>
              ),
            },
          ]}
        />
      </Section>

      {createOpen ? (
        <Modal
          title="新增试用期"
          onClose={() => setCreateOpen(false)}
          footer={<><button type="button" className="btn btn-secondary" onClick={() => setCreateOpen(false)}>取消</button><button type="button" className="btn btn-primary" disabled={saving} onClick={submitCreate}>保存</button></>}
        >
          <FormGrid>
            <Field label="员工 *">
              <SelectInput  value={createForm.employee_id} onChange={e => setCreateForm({ ...createForm, employee_id: e.target.value })}>
                <option value="">请选择员工</option>
                {employees.map(e => <option key={e.id} value={e.id}>{e.full_name}（{e.employee_no}）</option>)}
              </SelectInput>
            </Field>
            <Field label="试用期（月）"><NumberInput type="number"  value={createForm.probation_months} onChange={e => setCreateForm({ ...createForm, probation_months: e.target.value })} /></Field>
            <Field label="结束日期"><TextInput type="date"  value={createForm.probation_end} onChange={e => setCreateForm({ ...createForm, probation_end: e.target.value })} /></Field>
          </FormGrid>
        </Modal>
      ) : null}

      {action ? (
        <Modal
          title={{ update: '试用期评估', inquiry: '发送转正问询', response: '记录问询回复', extend: '延长试用期', regularize: '办理转正', terminate: '终止试用期' }[action.type] || '试用期操作'}
          onClose={() => setAction(null)}
          footer={<><button type="button" className="btn btn-secondary" onClick={() => setAction(null)}>取消</button><button type="button" className="btn btn-primary" disabled={saving} onClick={submitAction}>确定</button></>}
        >
          <p className="fs-muted">员工：{action.row.employee_name} · {action.row.employee_no}</p>
          {action.type === 'update' ? (
            <FormGrid>
              <Field label="评估分数"><NumberInput type="number"  value={actionForm.evaluation_score ?? ''} onChange={e => setActionForm({ ...actionForm, evaluation_score: e.target.value })} /></Field>
              <Field label="评估说明"><TextInput  value={actionForm.evaluation_notes || ''} onChange={e => setActionForm({ ...actionForm, evaluation_notes: e.target.value })} /></Field>
            </FormGrid>
          ) : null}
          {action.type === 'response' ? (
            <Field label="回复内容"><TextArea  rows={3} value={actionForm.response || ''} onChange={e => setActionForm({ ...actionForm, response: e.target.value })} /></Field>
          ) : null}
          {action.type === 'extend' ? (
            <FormGrid>
              <Field label="延长后结束日期"><TextInput type="date"  value={actionForm.probation_end || ''} onChange={e => setActionForm({ ...actionForm, probation_end: e.target.value })} /></Field>
              <Field label="说明"><TextInput  value={actionForm.evaluation_notes || ''} onChange={e => setActionForm({ ...actionForm, evaluation_notes: e.target.value })} /></Field>
            </FormGrid>
          ) : null}
          {action.type === 'regularize' ? (
            <FormGrid>
              <Field label="转正日期"><TextInput type="date"  value={actionForm.regularization_date || ''} onChange={e => setActionForm({ ...actionForm, regularization_date: e.target.value })} /></Field>
              <Field label="评估分数"><NumberInput type="number"  value={actionForm.evaluation_score ?? ''} onChange={e => setActionForm({ ...actionForm, evaluation_score: e.target.value })} /></Field>
              <Field label="评估说明"><TextInput  value={actionForm.evaluation_notes || ''} onChange={e => setActionForm({ ...actionForm, evaluation_notes: e.target.value })} /></Field>
            </FormGrid>
          ) : null}
          {action.type === 'terminate' ? (
            <FormGrid>
              <Field label="离职日期"><TextInput type="date"  value={actionForm.leave_date || ''} onChange={e => setActionForm({ ...actionForm, leave_date: e.target.value })} /></Field>
              <Field label="终止原因"><TextInput  value={actionForm.reason || ''} onChange={e => setActionForm({ ...actionForm, reason: e.target.value })} /></Field>
            </FormGrid>
          ) : null}
          {action.type === 'inquiry' ? <p>确认向该员工发送转正问询？</p> : null}
        </Modal>
      ) : null}
    </div>
  )
}
