import { useMemo, useState } from 'react'
import { useQueryState } from '../../hooks/useQueryState'
import api from '../../utils/api'
import { notifyError, notifySuccess } from '../../utils/feedback'
import { Kpi, Section, useLoad, ErrorBox, Table, Field, Loading, SubTabs, Badge } from '../finance-suite/shared'
import { Modal, FormGrid, StatusBadge, CONTRACT_TYPES, CONTRACT_STATUS, useEmployees } from './shared'
import { formatDaysToEnd } from '../../utils/date'
import { MasterDataSelect, SearchInput, SelectInput, TextArea, TextInput } from '../../components/ui/FormControls'

const EMPTY_CONTRACT = { employee_id: '', contract_type: 'employee_labor', template_id: '', start_date: '', end_date: '', notes: '' }
const EMPTY_TEMPLATE = { code: '', name: '', contract_type: 'employee_labor', content: '', status: 'active' }

export default function ContractsModule() {
  const { values, setParams } = useQueryState({ tab: 'contracts' })
  const tab = values.tab
  const setTab = (next) => setParams({ tab: next }, { replace: false })
  const list = useLoad(() => api.get('/core-hr/contracts'))
  const templates = useLoad(() => api.get('/core-hr/contract-templates'))
  const { employees } = useEmployees()
  const [keyword, setKeyword] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [typeFilter, setTypeFilter] = useState('')
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState(null)
  const [form, setForm] = useState(EMPTY_CONTRACT)
  const [action, setAction] = useState(null)
  const [actionForm, setActionForm] = useState({})
  const [tplOpen, setTplOpen] = useState(false)
  const [tplEditing, setTplEditing] = useState(null)
  const [tplForm, setTplForm] = useState(EMPTY_TEMPLATE)
  const [saving, setSaving] = useState(false)

  const all = list.data?.data || []
  const tplList = templates.data?.data || []
  const rows = useMemo(() => all.filter(r => {
    if (statusFilter && r.status !== statusFilter) return false
    if (typeFilter && r.contract_type !== typeFilter) return false
    if (keyword) {
      const q = keyword.toLowerCase()
      return [r.employee_name, r.employee_no, r.contract_no].some(v => String(v || '').toLowerCase().includes(q))
    }
    return true
  }), [all, keyword, statusFilter, typeFilter])

  const openCreate = () => { setEditing(null); setForm(EMPTY_CONTRACT); setFormOpen(true) }
  const openEdit = (row) => {
    setEditing(row)
    setForm({
      employee_id: row.employee_id, contract_type: row.contract_type || 'employee_labor', template_id: row.template_id || '',
      start_date: row.start_date || '', end_date: row.end_date || '', notes: row.notes || '',
    })
    setFormOpen(true)
  }

  const save = async () => {
    if (!editing && !form.employee_id) { notifyError('请选择员工'); return }
    if (form.start_date && form.end_date && form.end_date < form.start_date) { notifyError('结束日期不能早于开始日期'); return }
    setSaving(true)
    try {
      if (editing) {
        await api.put(`/core-hr/contracts/${editing.id}`, form)
        notifySuccess('合同已更新')
      } else {
        await api.post('/core-hr/contracts', form)
        notifySuccess('合同创建成功')
      }
      setFormOpen(false)
      list.reload()
    } catch (e) { notifyError(e, '保存合同失败') } finally { setSaving(false) }
  }

  const openAction = (type, row) => {
    setAction({ type, row })
    if (type === 'change') setActionForm({ end_date: row.end_date || '', notes: '' })
    else if (type === 'renew') setActionForm({ start_date: '', end_date: '', notes: '' })
    else if (type === 'terminate') setActionForm({ end_date: '', notes: '' })
    else setActionForm({})
  }

  const submitAction = async () => {
    if (!action) return
    const { type, row } = action
    if (type === 'renew') {
      if (!actionForm.end_date) { notifyError('请选择续签结束日期'); return }
      if (actionForm.start_date && actionForm.end_date < actionForm.start_date) { notifyError('续签结束日期不能早于开始日期'); return }
    }
    if (type === 'change' && actionForm.end_date && row.start_date && actionForm.end_date < row.start_date) { notifyError('变更后结束日期不能早于合同开始日期'); return }
    setSaving(true)
    try {
      if (type === 'sign') { await api.post(`/core-hr/contracts/${row.id}/sign`, {}); notifySuccess('合同签署成功') }
      else if (type === 'esign') { await api.post(`/core-hr/contracts/${row.id}/esign`, {}); notifySuccess('电子签署完成') }
      else if (type === 'change') { await api.post(`/core-hr/contracts/${row.id}/change`, actionForm); notifySuccess('合同变更成功') }
      else if (type === 'renew') { await api.post(`/core-hr/contracts/${row.id}/renew`, actionForm); notifySuccess('合同续签成功') }
      else if (type === 'terminate') { await api.post(`/core-hr/contracts/${row.id}/terminate`, actionForm); notifySuccess('合同已终止') }
      setAction(null)
      list.reload()
    } catch (e) { notifyError(e, '操作失败') } finally { setSaving(false) }
  }

  const remove = async (row) => {
    if (!window.confirm(`确定删除合同「${row.contract_no || row.employee_name || ''}」吗？`)) return
    try {
      await api.delete(`/core-hr/contracts/${row.id}`)
      notifySuccess('合同已删除')
      list.reload()
    } catch (e) { notifyError(e, '删除合同失败') }
  }

  const openTplCreate = () => { setTplEditing(null); setTplForm(EMPTY_TEMPLATE); setTplOpen(true) }
  const openTplEdit = (row) => {
    setTplEditing(row)
    setTplForm({ code: row.code, name: row.name, contract_type: row.contract_type || 'employee_labor', content: row.content || '', status: row.status || 'active' })
    setTplOpen(true)
  }
  const saveTpl = async () => {
    if (!tplForm.code.trim() || !tplForm.name.trim()) { notifyError('模板编码与名称不能为空'); return }
    setSaving(true)
    try {
      if (tplEditing) {
        await api.put(`/core-hr/contract-templates/${tplEditing.id}`, tplForm)
        notifySuccess('合同模板已更新')
      } else {
        await api.post('/core-hr/contract-templates', tplForm)
        notifySuccess('合同模板创建成功')
      }
      setTplOpen(false)
      templates.reload()
    } catch (e) { notifyError(e, '保存模板失败') } finally { setSaving(false) }
  }
  const removeTpl = async (row) => {
    if (!window.confirm(`确定删除合同模板「${row.name || row.code || ''}」吗？`)) return
    try {
      await api.delete(`/core-hr/contract-templates/${row.id}`)
      notifySuccess('合同模板已删除')
      templates.reload()
    } catch (e) { notifyError(e, '删除模板失败') }
  }

  if (list.loading && !list.data) return <Loading text="加载劳动合同..." />
  if (list.error && !list.data) return <ErrorBox error={list.error} onRetry={list.reload} updatedAt={list.updatedAt} />

  const countBy = (status) => all.filter(r => r.status === status).length

  return (
    <div className="fs-module">
      {list.error ? <ErrorBox error={list.error} onRetry={list.reload} updatedAt={list.updatedAt} /> : null}
      <SubTabs
        active={tab}
        onChange={setTab}
        tabs={[
          { id: 'contracts', label: '劳动合同', icon: 'fa-solid fa-file-signature' },
          { id: 'templates', label: '合同模板', icon: 'fa-solid fa-file-lines' },
        ]}
      />

      {tab === 'contracts' ? (
        <>
          <div className="fs-kpi-grid">
            <Kpi label="合同总数" value={all.length} hint="劳动合同 / 非雇员协议 / 附属协议" icon="fa-solid fa-file-contract" />
            <Kpi label="生效中" value={countBy('active') + countBy('expiring')} hint={`即将到期 ${countBy('expiring')} 份`} icon="fa-solid fa-file-shield" tone="success" />
            <Kpi label="待签署" value={countBy('pending_signing') + countBy('draft')} hint="草稿与待签署合同" icon="fa-solid fa-pen-nib" tone="warning" />
            <Kpi label="已终止" value={countBy('terminated')} hint="终止或解除合同" icon="fa-solid fa-file-circle-xmark" tone="danger" />
          </div>
          <Section
            title="劳动合同和协议"
            subtitle="合同起草、签署、变更、续签、电子签署与终止"
            actions={<button type="button" className="btn btn-primary btn-sm" onClick={openCreate}><i className="fa-solid fa-plus" /> 新增合同</button>}
          >
            <div className="fs-toolbar">
              <Field label="关键字"><SearchInput placeholder="姓名 / 工号 / 合同编号" value={keyword} onChange={e => setKeyword(e.target.value)} /></Field>
              <Field label="合同类型">
                <SelectInput  value={typeFilter} onChange={e => setTypeFilter(e.target.value)}>
                  <option value="">全部类型</option>
                  {Object.entries(CONTRACT_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </SelectInput>
              </Field>
              <Field label="状态">
                <SelectInput  value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
                  <option value="">全部状态</option>
                  {Object.entries(CONTRACT_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                </SelectInput>
              </Field>
            </div>
            <Table
              rows={rows}
              empty="暂无合同记录"
              columns={[
                { key: 'contract_no', title: '合同编号', render: r => <div><div style={{ fontWeight: 600 }}>{r.contract_no}</div><div className="fs-muted">{r.template_name || '-'}</div></div> },
                { key: 'employee_name', title: '员工', render: r => <div><div>{r.employee_name}</div><div className="fs-muted">{r.employee_no} · {r.dept_name || '-'}</div></div> },
                { key: 'contract_type', title: '类型', render: r => CONTRACT_TYPES[r.contract_type] || r.contract_type },
                { key: 'start_date', title: '合同期限', render: r => <div>{r.start_date || '-'} ~ {r.end_date || '-'}{formatDaysToEnd(r.days_to_end) ? <div className="fs-muted">{formatDaysToEnd(r.days_to_end)}</div> : null}</div> },
                { key: 'status', title: '状态', render: r => <div><StatusBadge map={CONTRACT_STATUS} value={r.status} />{r.electronic_signed ? <span className="chr-inline-tag">电子签</span> : null}</div> },
                {
                  key: 'actions', title: '操作', render: r => (
                    <div className="fs-row-actions">
                      {['draft', 'pending_signing'].includes(r.status) ? <button type="button" className="btn btn-primary btn-sm" onClick={() => openAction('sign', r)}>签署</button> : null}
                      {r.status !== 'terminated' ? <button type="button" className="btn btn-secondary btn-sm" onClick={() => openAction('esign', r)}>电子签署</button> : null}
                      {r.status !== 'terminated' ? <button type="button" className="btn btn-secondary btn-sm" onClick={() => openAction('change', r)}>变更</button> : null}
                      {r.status !== 'terminated' ? <button type="button" className="btn btn-secondary btn-sm" onClick={() => openAction('renew', r)}>续签</button> : null}
                      {r.status !== 'terminated' ? <button type="button" className="btn btn-danger btn-sm" onClick={() => openAction('terminate', r)}>终止</button> : null}
                      {r.status === 'draft' ? <button type="button" className="btn btn-secondary btn-sm" onClick={() => openEdit(r)}>编辑</button> : null}
                      {r.status === 'draft' ? <button type="button" className="btn btn-danger btn-sm" onClick={() => remove(r)}>删除</button> : null}
                    </div>
                  ),
                },
              ]}
            />
          </Section>
        </>
      ) : null}

      {tab === 'templates' ? (
        <Section
          title="合同模板"
          subtitle="维护标准劳动合同、非雇员协议、实习协议与保密协议模板"
          actions={<button type="button" className="btn btn-primary btn-sm" onClick={openTplCreate}><i className="fa-solid fa-plus" /> 新增模板</button>}
        >
          {templates.error ? <ErrorBox error={templates.error} onRetry={templates.reload} updatedAt={templates.updatedAt} /> : (
            <Table
              loading={templates.loading}
              rows={tplList}
              empty="暂无合同模板"
              columns={[
                { key: 'code', title: '模板编码', render: r => <span style={{ fontWeight: 600 }}>{r.code}</span> },
                { key: 'name', title: '模板名称' },
                { key: 'contract_type', title: '合同类型', render: r => CONTRACT_TYPES[r.contract_type] || r.contract_type },
                { key: 'status', title: '状态', render: r => <Badge tone={r.status === 'active' ? 'success' : 'neutral'}>{r.status === 'active' ? '启用' : '停用'}</Badge> },
                { key: 'content', title: '模板内容', render: r => <span className="fs-muted">{String(r.content || '').slice(0, 40)}{String(r.content || '').length > 40 ? '…' : ''}</span> },
                {
                  key: 'actions', title: '操作', render: r => (
                    <div className="fs-row-actions">
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => openTplEdit(r)}>编辑</button>
                      <button type="button" className="btn btn-danger btn-sm" onClick={() => removeTpl(r)}>删除</button>
                    </div>
                  ),
                },
              ]}
            />
          )}
        </Section>
      ) : null}

      {formOpen ? (
        <Modal
          title={editing ? '编辑合同' : '新增合同'}
          onClose={() => setFormOpen(false)}
          footer={<><button type="button" className="btn btn-secondary" onClick={() => setFormOpen(false)}>取消</button><button type="button" className="btn btn-primary" disabled={saving} onClick={save}>保存</button></>}
        >
          <FormGrid>
            {!editing ? (
              <Field label="员工 *">
                <MasterDataSelect
                  value={form.employee_id}
                  onChange={value => setForm({ ...form, employee_id: value })}
                  options={employees.map(e => ({ value: e.id, label: e.full_name, code: e.employee_no, description: [e.position, e.dept_name].filter(Boolean).join(' · ') }))}
                  placeholder="请选择员工"
                  searchPlaceholder="搜索姓名 / 工号 / 岗位"
                />
              </Field>
            ) : null}
            <Field label="合同类型">
              <SelectInput  value={form.contract_type} onChange={e => setForm({ ...form, contract_type: e.target.value })}>
                {Object.entries(CONTRACT_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </SelectInput>
            </Field>
            <Field label="合同模板">
              <SelectInput  value={form.template_id} onChange={e => setForm({ ...form, template_id: e.target.value })}>
                <option value="">不使用模板</option>
                {tplList.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
              </SelectInput>
            </Field>
            <Field label="开始日期"><TextInput type="date"  value={form.start_date} onChange={e => setForm({ ...form, start_date: e.target.value })} /></Field>
            <Field label="结束日期"><TextInput type="date"  value={form.end_date} onChange={e => setForm({ ...form, end_date: e.target.value })} /></Field>
            <Field label="备注"><TextInput  value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} /></Field>
          </FormGrid>
        </Modal>
      ) : null}

      {action ? (
        <Modal
          title={{ sign: '签署合同', esign: '电子签署', change: '合同变更', renew: '合同续签', terminate: '终止合同' }[action.type] || '合同操作'}
          onClose={() => setAction(null)}
          footer={<><button type="button" className="btn btn-secondary" onClick={() => setAction(null)}>取消</button><button type="button" className="btn btn-primary" disabled={saving} onClick={submitAction}>确定</button></>}
        >
          <p className="fs-muted">合同：{action.row.contract_no} · {action.row.employee_name}</p>
          {action.type === 'change' ? (
            <FormGrid>
              <Field label="变更后结束日期"><TextInput type="date"  value={actionForm.end_date || ''} onChange={e => setActionForm({ ...actionForm, end_date: e.target.value })} /></Field>
              <Field label="变更说明"><TextInput  value={actionForm.notes || ''} onChange={e => setActionForm({ ...actionForm, notes: e.target.value })} /></Field>
            </FormGrid>
          ) : null}
          {action.type === 'renew' ? (
            <FormGrid>
              <Field label="续签开始日期"><TextInput type="date"  value={actionForm.start_date || ''} onChange={e => setActionForm({ ...actionForm, start_date: e.target.value })} /></Field>
              <Field label="续签结束日期 *"><TextInput type="date"  value={actionForm.end_date || ''} onChange={e => setActionForm({ ...actionForm, end_date: e.target.value })} /></Field>
              <Field label="备注"><TextInput  value={actionForm.notes || ''} onChange={e => setActionForm({ ...actionForm, notes: e.target.value })} /></Field>
            </FormGrid>
          ) : null}
          {action.type === 'terminate' ? (
            <FormGrid>
              <Field label="终止日期"><TextInput type="date"  value={actionForm.end_date || ''} onChange={e => setActionForm({ ...actionForm, end_date: e.target.value })} /></Field>
              <Field label="终止说明"><TextInput  value={actionForm.notes || ''} onChange={e => setActionForm({ ...actionForm, notes: e.target.value })} /></Field>
            </FormGrid>
          ) : null}
          {['sign', 'esign'].includes(action.type) ? <p>确认执行「{action.type === 'sign' ? '合同签署' : '电子签署'}」？</p> : null}
        </Modal>
      ) : null}

      {tplOpen ? (
        <Modal
          title={tplEditing ? '编辑合同模板' : '新增合同模板'}
          onClose={() => setTplOpen(false)}
          footer={<><button type="button" className="btn btn-secondary" onClick={() => setTplOpen(false)}>取消</button><button type="button" className="btn btn-primary" disabled={saving} onClick={saveTpl}>保存</button></>}
        >
          <FormGrid>
            <Field label="模板编码 *"><TextInput  value={tplForm.code} disabled={!!tplEditing} onChange={e => setTplForm({ ...tplForm, code: e.target.value })} /></Field>
            <Field label="模板名称 *"><TextInput  value={tplForm.name} onChange={e => setTplForm({ ...tplForm, name: e.target.value })} /></Field>
            <Field label="合同类型">
              <SelectInput  value={tplForm.contract_type} onChange={e => setTplForm({ ...tplForm, contract_type: e.target.value })}>
                {Object.entries(CONTRACT_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </SelectInput>
            </Field>
            <Field label="状态">
              <SelectInput  value={tplForm.status} onChange={e => setTplForm({ ...tplForm, status: e.target.value })}>
                <option value="active">启用</option>
                <option value="inactive">停用</option>
              </SelectInput>
            </Field>
          </FormGrid>
          <Field label="模板内容"><TextArea  rows={5} value={tplForm.content} onChange={e => setTplForm({ ...tplForm, content: e.target.value })} /></Field>
        </Modal>
      ) : null}
    </div>
  )
}
