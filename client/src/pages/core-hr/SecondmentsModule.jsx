import { useMemo, useState } from 'react'
import api from '../../utils/api'
import { notifyError, notifySuccess } from '../../utils/feedback'
import { Kpi, Section, useLoad, ErrorBox, Table, Field, Loading } from '../finance-suite/shared'
import { Modal, FormGrid, StatusBadge, SECONDMENT_TYPES, SECONDMENT_STATUS, SECONDMENT_EVENT_TYPES, useEmployees, formatDateTime } from './shared'
import { formatMoney } from '../../utils/currency'
import { NumberInput, SearchInput, SelectInput, TextInput } from '../../components/ui/FormControls'

const EMPTY = { employee_id: '', secondment_type: 'dispatch', host_unit: '', host_department: '', host_location: '', start_date: '', end_date: '', allowance: '', notes: '' }

export default function SecondmentsModule() {
  const list = useLoad(() => api.get('/core-hr/secondments'))
  const { employees } = useEmployees()
  const [keyword, setKeyword] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState(null)
  const [form, setForm] = useState(EMPTY)
  const [changeTarget, setChangeTarget] = useState(null)
  const [changeForm, setChangeForm] = useState({})
  const [detail, setDetail] = useState(null)
  const [saving, setSaving] = useState(false)

  const all = list.data?.data || []
  const rows = useMemo(() => all.filter(r => {
    if (statusFilter && r.status !== statusFilter) return false
    if (keyword) {
      const q = keyword.toLowerCase()
      return [r.employee_name, r.employee_no, r.host_unit].some(v => String(v || '').toLowerCase().includes(q))
    }
    return true
  }), [all, keyword, statusFilter])

  const openCreate = () => { setEditing(null); setForm(EMPTY); setFormOpen(true) }
  const openEdit = (row) => {
    setEditing(row)
    setForm({
      employee_id: row.employee_id, secondment_type: row.secondment_type || 'dispatch', host_unit: row.host_unit || '',
      host_department: row.host_department || '', host_location: row.host_location || '', start_date: row.start_date || '',
      end_date: row.end_date || '', allowance: row.allowance ?? '', notes: row.notes || '',
    })
    setFormOpen(true)
  }

  const save = async () => {
    if (!editing && !form.employee_id) { notifyError('请选择外派员工'); return }
    if (!form.host_unit.trim()) { notifyError('请填写派驻单位'); return }
    if (form.start_date && form.end_date && form.end_date < form.start_date) { notifyError('结束日期不能早于开始日期'); return }
    if (form.allowance !== '' && form.allowance != null && (!Number.isFinite(Number(form.allowance)) || Number(form.allowance) < 0)) { notifyError('外派补贴必须为不小于 0 的数字'); return }
    setSaving(true)
    try {
      if (editing) {
        await api.put(`/core-hr/secondments/${editing.id}`, form)
        notifySuccess('外派信息已更新')
      } else {
        await api.post('/core-hr/secondments', form)
        notifySuccess('外派计划创建成功')
      }
      setFormOpen(false)
      list.reload()
    } catch (e) { notifyError(e, '保存外派计划失败') } finally { setSaving(false) }
  }

  const act = async (type, row) => {
    try {
      if (type === 'dispatch') { await api.post(`/core-hr/secondments/${row.id}/dispatch`, {}); notifySuccess('已办理派出') }
      else if (type === 'station') { await api.post(`/core-hr/secondments/${row.id}/station`, {}); notifySuccess('已确认派驻') }
      else if (type === 'return') { await api.post(`/core-hr/secondments/${row.id}/return`, {}); notifySuccess('已办理派返') }
      else if (type === 'delete') {
        if (!window.confirm(`确定删除「${row.employee_name || '该员工'}」的外派计划吗？`)) return
        await api.delete(`/core-hr/secondments/${row.id}`)
        notifySuccess('外派计划已删除')
      }
      list.reload()
    } catch (e) { notifyError(e, '操作失败') }
  }

  const openChange = (row) => {
    setChangeTarget(row)
    setChangeForm({ host_unit: row.host_unit || '', host_department: row.host_department || '', host_location: row.host_location || '', end_date: row.end_date || '', allowance: row.allowance ?? '', notes: '' })
  }

  const submitChange = async () => {
    if (!changeTarget) return
    if (changeForm.host_unit !== undefined && !changeForm.host_unit.trim()) { notifyError('请填写派驻单位'); return }
    if (changeForm.end_date && changeTarget.start_date && changeForm.end_date < changeTarget.start_date) { notifyError('结束日期不能早于开始日期'); return }
    if (changeForm.allowance !== '' && changeForm.allowance != null && (!Number.isFinite(Number(changeForm.allowance)) || Number(changeForm.allowance) < 0)) { notifyError('外派补贴必须为不小于 0 的数字'); return }
    setSaving(true)
    try {
      await api.post(`/core-hr/secondments/${changeTarget.id}/change`, changeForm)
      notifySuccess('外派信息已变更')
      setChangeTarget(null)
      list.reload()
    } catch (e) { notifyError(e, '变更失败') } finally { setSaving(false) }
  }

  const openDetail = async (row) => {
    try {
      const res = await api.get(`/core-hr/secondments/${row.id}`)
      setDetail(res)
    } catch (e) { notifyError(e, '加载外派日志失败') }
  }

  if (list.loading && !list.data) return <Loading text="加载外派管理..." />
  if (list.error && !list.data) return <ErrorBox error={list.error} onRetry={list.reload} updatedAt={list.updatedAt} />

  const countBy = (status) => all.filter(r => r.status === status).length

  return (
    <div className="fs-module">
      {list.error ? <ErrorBox error={list.error} onRetry={list.reload} updatedAt={list.updatedAt} /> : null}
      <div className="fs-kpi-grid">
        <Kpi label="外派记录" value={all.length} hint="派出 / 派驻 / 派返全流程" icon="fa-solid fa-plane-departure" />
        <Kpi label="草稿计划" value={countBy('draft')} hint="待派出" icon="fa-solid fa-file-pen" tone="info" />
        <Kpi label="外派中" value={countBy('dispatched') + countBy('stationed')} hint="已派出或已派驻" icon="fa-solid fa-location-dot" tone="warning" />
        <Kpi label="已派返" value={countBy('returned')} hint="外派结束已回归" icon="fa-solid fa-circle-check" tone="success" />
      </div>

      <Section
        title="外派管理"
        subtitle="外派计划、派出管理、派驻确认、外派信息变更与派返管理"
        actions={<button type="button" className="btn btn-primary btn-sm" onClick={openCreate}><i className="fa-solid fa-plus" /> 新增外派</button>}
      >
        <div className="fs-toolbar">
          <Field label="关键字"><SearchInput placeholder="姓名 / 工号 / 派驻单位" value={keyword} onChange={e => setKeyword(e.target.value)} /></Field>
          <Field label="状态">
            <SelectInput  value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
              <option value="">全部状态</option>
              {Object.entries(SECONDMENT_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </SelectInput>
          </Field>
        </div>
        <Table
          rows={rows}
          empty="暂无外派记录"
          columns={[
            { key: 'employee_name', title: '员工', render: r => <div><div style={{ fontWeight: 600 }}>{r.employee_name}</div><div className="fs-muted">{r.employee_no} · {r.position || '-'}</div></div> },
            { key: 'host_unit', title: '派驻单位', render: r => <div><div>{r.host_unit}</div><div className="fs-muted">{r.host_department || '-'} · {r.host_location || '-'}</div></div> },
            { key: 'start_date', title: '外派期间', render: r => `${r.start_date || '-'} ~ ${r.end_date || '-'}` },
            { key: 'allowance', title: '外派补贴', align: 'right', render: r => formatMoney(r.allowance || 0, 'CNY') },
            { key: 'status', title: '状态', render: r => <StatusBadge map={SECONDMENT_STATUS} value={r.status} /> },
            {
              key: 'actions', title: '操作', render: r => (
                <div className="fs-row-actions">
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => openDetail(r)}>日志</button>
                  {r.status === 'draft' ? <button type="button" className="btn btn-primary btn-sm" onClick={() => act('dispatch', r)}>派出</button> : null}
                  {r.status === 'dispatched' ? <button type="button" className="btn btn-primary btn-sm" onClick={() => act('station', r)}>派驻</button> : null}
                  {['draft', 'dispatched', 'stationed'].includes(r.status) ? <button type="button" className="btn btn-secondary btn-sm" onClick={() => openEdit(r)}>编辑</button> : null}
                  {['dispatched', 'stationed'].includes(r.status) ? <button type="button" className="btn btn-secondary btn-sm" onClick={() => openChange(r)}>信息变更</button> : null}
                  {r.status !== 'returned' ? <button type="button" className="btn btn-primary btn-sm" onClick={() => act('return', r)}>派返</button> : null}
                  {r.status === 'draft' ? <button type="button" className="btn btn-danger btn-sm" onClick={() => act('delete', r)}>删除</button> : null}
                </div>
              ),
            },
          ]}
        />
      </Section>

      {formOpen ? (
        <Modal
          title={editing ? '编辑外派计划' : '新增外派'}
          onClose={() => setFormOpen(false)}
          footer={<><button type="button" className="btn btn-secondary" onClick={() => setFormOpen(false)}>取消</button><button type="button" className="btn btn-primary" disabled={saving} onClick={save}>保存</button></>}
        >
          <FormGrid>
            {!editing ? (
              <Field label="员工 *">
                <SelectInput  value={form.employee_id} onChange={e => setForm({ ...form, employee_id: e.target.value })}>
                  <option value="">请选择员工</option>
                  {employees.map(e => <option key={e.id} value={e.id}>{e.full_name}（{e.employee_no}）</option>)}
                </SelectInput>
              </Field>
            ) : null}
            <Field label="外派类型">
              <SelectInput  value={form.secondment_type} onChange={e => setForm({ ...form, secondment_type: e.target.value })}>
                {Object.entries(SECONDMENT_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </SelectInput>
            </Field>
            <Field label="派驻单位 *"><TextInput  value={form.host_unit} onChange={e => setForm({ ...form, host_unit: e.target.value })} /></Field>
            <Field label="派驻部门"><TextInput  value={form.host_department} onChange={e => setForm({ ...form, host_department: e.target.value })} /></Field>
            <Field label="派驻地点"><TextInput  value={form.host_location} onChange={e => setForm({ ...form, host_location: e.target.value })} /></Field>
            <Field label="开始日期"><TextInput type="date"  value={form.start_date} onChange={e => setForm({ ...form, start_date: e.target.value })} /></Field>
            <Field label="结束日期"><TextInput type="date"  value={form.end_date} onChange={e => setForm({ ...form, end_date: e.target.value })} /></Field>
            <Field label="外派补贴"><NumberInput type="number"  value={form.allowance} onChange={e => setForm({ ...form, allowance: e.target.value })} /></Field>
            <Field label="备注"><TextInput  value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} /></Field>
          </FormGrid>
        </Modal>
      ) : null}

      {changeTarget ? (
        <Modal
          title="外派信息变更"
          onClose={() => setChangeTarget(null)}
          footer={<><button type="button" className="btn btn-secondary" onClick={() => setChangeTarget(null)}>取消</button><button type="button" className="btn btn-primary" disabled={saving} onClick={submitChange}>保存</button></>}
        >
          <p className="fs-muted">员工：{changeTarget.employee_name} · {changeTarget.host_unit}</p>
          <FormGrid>
            <Field label="派驻单位"><TextInput  value={changeForm.host_unit || ''} onChange={e => setChangeForm({ ...changeForm, host_unit: e.target.value })} /></Field>
            <Field label="派驻部门"><TextInput  value={changeForm.host_department || ''} onChange={e => setChangeForm({ ...changeForm, host_department: e.target.value })} /></Field>
            <Field label="派驻地点"><TextInput  value={changeForm.host_location || ''} onChange={e => setChangeForm({ ...changeForm, host_location: e.target.value })} /></Field>
            <Field label="结束日期"><TextInput type="date"  value={changeForm.end_date || ''} onChange={e => setChangeForm({ ...changeForm, end_date: e.target.value })} /></Field>
            <Field label="外派补贴"><NumberInput type="number"  value={changeForm.allowance ?? ''} onChange={e => setChangeForm({ ...changeForm, allowance: e.target.value })} /></Field>
            <Field label="变更说明"><TextInput  value={changeForm.notes || ''} onChange={e => setChangeForm({ ...changeForm, notes: e.target.value })} /></Field>
          </FormGrid>
        </Modal>
      ) : null}

      {detail ? (
        <Modal title={`外派日志 · ${detail.employee_name}`} onClose={() => setDetail(null)} footer={<button type="button" className="btn btn-secondary" onClick={() => setDetail(null)}>关闭</button>}>
          <div className="chr-detail-grid">
            <div><span>派驻单位</span><strong>{detail.host_unit}</strong></div>
            <div><span>派驻部门</span><strong>{detail.host_department || '-'}</strong></div>
            <div><span>派驻地点</span><strong>{detail.host_location || '-'}</strong></div>
            <div><span>外派期间</span><strong>{detail.start_date || '-'} ~ {detail.end_date || '-'}</strong></div>
            <div><span>状态</span><strong><StatusBadge map={SECONDMENT_STATUS} value={detail.status} /></strong></div>
            <div><span>补贴</span><strong>{formatMoney(detail.allowance || 0, 'CNY')}</strong></div>
          </div>
          <h4 className="fs-detail-subtitle">外派日志（{(detail.logs || []).length}）</h4>
          {(detail.logs || []).length === 0 ? (
            <div className="fs-empty" role="status"><span>暂无外派日志</span></div>
          ) : (
            <div className="chr-timeline">
              {(detail.logs || []).map(log => (
                <div className="chr-timeline-item" key={log.id}>
                  <div className="chr-timeline-dot" />
                  <div>
                    <div className="chr-timeline-title">{SECONDMENT_EVENT_TYPES[log.event_type] || log.event_type} · {log.effective_date || '-'}</div>
                    <div className="fs-muted">{log.notes || '-'} · {log.operator_name || '系统'} · {formatDateTime(log.created_at)}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Modal>
      ) : null}
    </div>
  )
}
