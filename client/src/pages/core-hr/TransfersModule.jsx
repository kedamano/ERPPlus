import { useMemo, useState } from 'react'
import api from '../../utils/api'
import { notifyError, notifySuccess } from '../../utils/feedback'
import { Kpi, Section, useLoad, ErrorBox, Table, Field, Loading } from '../finance-suite/shared'
import { Modal, FormGrid, StatusBadge, TRANSFER_TYPES, TRANSFER_STATUS, useEmployees, useDepartments } from './shared'
import { SearchInput, SelectInput, TextInput } from '../../components/ui/FormControls'

const EMPTY = { employee_id: '', transfer_type: 'internal', to_department_id: '', to_position: '', effective_date: '', reason: '', notes: '' }

export default function TransfersModule() {
  const list = useLoad(() => api.get('/core-hr/transfers'))
  const { employees } = useEmployees()
  const departments = useDepartments()
  const [keyword, setKeyword] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [typeFilter, setTypeFilter] = useState('')
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState(null)
  const [form, setForm] = useState(EMPTY)
  const [saving, setSaving] = useState(false)

  const all = list.data?.data || []
  const rows = useMemo(() => all.filter(r => {
    if (statusFilter && r.status !== statusFilter) return false
    if (typeFilter && r.transfer_type !== typeFilter) return false
    if (keyword) {
      const q = keyword.toLowerCase()
      return [r.employee_name, r.employee_no, r.to_position].some(v => String(v || '').toLowerCase().includes(q))
    }
    return true
  }), [all, keyword, statusFilter, typeFilter])

  const openCreate = () => { setEditing(null); setForm(EMPTY); setFormOpen(true) }
  const openEdit = (row) => {
    setEditing(row)
    setForm({
      employee_id: row.employee_id, transfer_type: row.transfer_type || 'internal', to_department_id: row.to_department_id || '',
      to_position: row.to_position || '', effective_date: row.effective_date || '', reason: row.reason || '', notes: row.notes || '',
    })
    setFormOpen(true)
  }

  const save = async () => {
    if (!editing && !form.employee_id) { notifyError('请选择员工'); return }
    if (!form.to_department_id && !form.to_position) { notifyError('请填写调配后的部门或岗位'); return }
    setSaving(true)
    try {
      if (editing) {
        await api.put(`/core-hr/transfers/${editing.id}`, form)
        notifySuccess('调配申请已更新')
      } else {
        await api.post('/core-hr/transfers', form)
        notifySuccess('调配申请创建成功')
      }
      setFormOpen(false)
      list.reload()
    } catch (e) { notifyError(e, '保存调配申请失败') } finally { setSaving(false) }
  }

  const act = async (type, row) => {
    try {
      if (type === 'approve') { await api.post(`/core-hr/transfers/${row.id}/approve`, {}); notifySuccess('调配审批通过') }
      else if (type === 'reject') { await api.post(`/core-hr/transfers/${row.id}/reject`, {}); notifySuccess('调配已驳回') }
      else if (type === 'complete') { await api.post(`/core-hr/transfers/${row.id}/complete`, {}); notifySuccess('调配已完成') }
      else if (type === 'delete') {
        if (!window.confirm(`确定删除「${row.employee_name || '该员工'}」的调配记录吗？`)) return
        await api.delete(`/core-hr/transfers/${row.id}`)
        notifySuccess('调配记录已删除')
      }
      list.reload()
    } catch (e) { notifyError(e, '操作失败') }
  }

  if (list.loading && !list.data) return <Loading text="加载调配管理..." />
  if (list.error && !list.data) return <ErrorBox error={list.error} onRetry={list.reload} updatedAt={list.updatedAt} />

  const countBy = (status) => all.filter(r => r.status === status).length

  return (
    <div className="fs-module">
      {list.error ? <ErrorBox error={list.error} onRetry={list.reload} updatedAt={list.updatedAt} /> : null}
      <div className="fs-kpi-grid">
        <Kpi label="调配记录" value={all.length} hint="内部 / 跨公司 / 兼职调配" icon="fa-solid fa-people-arrows" />
        <Kpi label="待审批" value={countBy('pending')} hint="等待 HR 审批" icon="fa-solid fa-clock" tone="warning" />
        <Kpi label="已通过待完成" value={countBy('approved')} hint="审批通过后办理生效" icon="fa-solid fa-check-double" tone="info" />
        <Kpi label="已完成" value={countBy('completed')} hint="已更新员工任职信息" icon="fa-solid fa-circle-check" tone="success" />
      </div>

      <Section
        title="调配管理"
        subtitle="内部调配、跨公司调动与兼职调配的申请、审批与生效"
        actions={<button type="button" className="btn btn-primary btn-sm" onClick={openCreate}><i className="fa-solid fa-plus" /> 新增调配</button>}
      >
        <div className="fs-toolbar">
          <Field label="关键字"><SearchInput placeholder="姓名 / 工号 / 目标岗位" value={keyword} onChange={e => setKeyword(e.target.value)} /></Field>
          <Field label="调配类型">
            <SelectInput  value={typeFilter} onChange={e => setTypeFilter(e.target.value)}>
              <option value="">全部类型</option>
              {Object.entries(TRANSFER_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </SelectInput>
          </Field>
          <Field label="状态">
            <SelectInput  value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
              <option value="">全部状态</option>
              {Object.entries(TRANSFER_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </SelectInput>
          </Field>
        </div>
        <Table
          rows={rows}
          empty="暂无调配记录"
          columns={[
            { key: 'employee_name', title: '员工', render: r => <div><div style={{ fontWeight: 600 }}>{r.employee_name}</div><div className="fs-muted">{r.employee_no}</div></div> },
            { key: 'transfer_type', title: '类型', render: r => TRANSFER_TYPES[r.transfer_type] || r.transfer_type },
            { key: 'from_dept_name', title: '原部门 / 岗位', render: r => <div><div>{r.from_dept_name || '-'}</div><div className="fs-muted">{r.from_position || '-'}</div></div> },
            { key: 'to_dept_name', title: '目标部门 / 岗位', render: r => <div><div>{r.to_dept_name || '-'}</div><div className="fs-muted">{r.to_position || '-'}</div></div> },
            { key: 'effective_date', title: '生效日期', render: r => r.effective_date || '-' },
            { key: 'status', title: '状态', render: r => <StatusBadge map={TRANSFER_STATUS} value={r.status} /> },
            {
              key: 'actions', title: '操作', render: r => (
                <div className="fs-row-actions">
                  {r.status === 'pending' ? <button type="button" className="btn btn-primary btn-sm" onClick={() => act('approve', r)}>审批通过</button> : null}
                  {r.status === 'pending' ? <button type="button" className="btn btn-secondary btn-sm" onClick={() => act('reject', r)}>驳回</button> : null}
                  {r.status === 'approved' ? <button type="button" className="btn btn-primary btn-sm" onClick={() => act('complete', r)}>完成调配</button> : null}
                  {r.status !== 'completed' ? <button type="button" className="btn btn-secondary btn-sm" onClick={() => openEdit(r)}>编辑</button> : null}
                  {r.status !== 'completed' ? <button type="button" className="btn btn-danger btn-sm" onClick={() => act('delete', r)}>删除</button> : null}
                </div>
              ),
            },
          ]}
        />
      </Section>

      {formOpen ? (
        <Modal
          title={editing ? '编辑调配申请' : '新增调配'}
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
            <Field label="调配类型">
              <SelectInput  value={form.transfer_type} onChange={e => setForm({ ...form, transfer_type: e.target.value })}>
                {Object.entries(TRANSFER_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </SelectInput>
            </Field>
            <Field label="目标部门">
              <SelectInput  value={form.to_department_id} onChange={e => setForm({ ...form, to_department_id: e.target.value })}>
                <option value="">请选择部门</option>
                {departments.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
              </SelectInput>
            </Field>
            <Field label="目标岗位"><TextInput  value={form.to_position} onChange={e => setForm({ ...form, to_position: e.target.value })} /></Field>
            <Field label="生效日期"><TextInput type="date"  value={form.effective_date} onChange={e => setForm({ ...form, effective_date: e.target.value })} /></Field>
            <Field label="调配原因"><TextInput  value={form.reason} onChange={e => setForm({ ...form, reason: e.target.value })} /></Field>
            <Field label="备注"><TextInput  value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} /></Field>
          </FormGrid>
        </Modal>
      ) : null}
    </div>
  )
}
