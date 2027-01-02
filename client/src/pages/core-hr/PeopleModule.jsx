import { useState, useMemo } from 'react'
import { useQueryState } from '../../hooks/useQueryState'
import api from '../../utils/api'
import { notifyError, notifySuccess } from '../../utils/feedback'
import { Kpi, Section, useLoad, ErrorBox, Table, Field, Loading, SubTabs, Badge } from '../finance-suite/shared'
import { Modal, FormGrid, StatusBadge, EMPLOYMENT_TYPES, EMPLOYMENT_STATUS, ASSIGNMENT_TYPES, CONTRACT_TYPES, CONTRACT_STATUS, EMPLOYMENT_CHANGE_TYPES, EMPLOYMENT_CHANGE_STATUS, FIELD_LABELS, useDepartments, formatDateTime } from './shared'
import { SearchInput, SelectInput, TextInput } from '../../components/ui/FormControls'
import FieldValue from '../../components/ui/FieldValue'

const EMPTY_PERSON = {
  full_name: '', gender: '', phone: '', email: '', department_id: '', position: '', hire_date: '',
  employment_type: 'employee', employment_status: 'active', work_location: '', education: '', marital_status: '', bank_account: '', notes: '',
}

export default function PeopleModule() {
  const { values, setParams } = useQueryState({ tab: 'people', dept: '' })
  const tab = values.tab
  const deptFilter = values.dept || ''
  const setTab = (next) => setParams({ tab: next }, { replace: false })
  const departments = useDepartments()
  const [page, setPage] = useState(1)
  const setDept = (next) => { setParams({ dept: next || '' }, { replace: false }); setPage(1) }
  const [keyword, setKeyword] = useState('')
  const [typeFilter, setTypeFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const list = useLoad(() => api.get('/core-hr/people', { params: { page, limit: 10, keyword, employment_type: typeFilter, employment_status: statusFilter, department_id: deptFilter } }), [page, keyword, typeFilter, statusFilter, deptFilter])
  const roster = useLoad(() => api.get('/core-hr/people/roster'))
  const changes = useLoad(() => api.get('/core-hr/info-changes'))
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState(null)
  const [form, setForm] = useState(EMPTY_PERSON)
  const [detail, setDetail] = useState(null)
  const [collectTarget, setCollectTarget] = useState(null)
  const [collectForm, setCollectForm] = useState({})
  const [changeOpen, setChangeOpen] = useState(false)
  const [changeForm, setChangeForm] = useState({ employee_id: '', phone: '', email: '', address: '', reason: '' })
  const [saving, setSaving] = useState(false)

  const deptTree = useMemo(() => {
    const byParent = new Map()
    departments.forEach(item => {
      const key = item.parent_id || ''
      if (!byParent.has(key)) byParent.set(key, [])
      byParent.get(key).push(item)
    })
    return byParent
  }, [departments])
  const renderDeptNodes = (parentId, depth = 0) => (deptTree.get(parentId) || []).map(item => (
    <div key={item.id}>
      <button
        type="button"
        className={`od-filter-item ${deptFilter === item.id ? 'active' : ''}`.trim()}
        style={{ paddingLeft: 10 + depth * 14 }}
        onClick={() => setDept(deptFilter === item.id ? '' : item.id)}
        aria-pressed={deptFilter === item.id}
      >
        <i className="fa-solid fa-building" aria-hidden="true" />
        <span>{item.name}</span>
      </button>
      {renderDeptNodes(item.id, depth + 1)}
    </div>
  ))
  const selectedDept = departments.find(item => item.id === deptFilter)
  const rows = list.data?.data || []
  const total = list.data?.total || 0
  const totalPages = list.data?.totalPages || 1
  const rosterData = roster.data || {}
  const summary = rosterData.summary || {}
  const changeRows = changes.data?.data || []

  const openCreate = () => { setEditing(null); setForm(EMPTY_PERSON); setFormOpen(true) }
  const openEdit = (row) => {
    setEditing(row)
    setForm({
      full_name: row.full_name || '', gender: row.gender || '', phone: row.phone || '', email: row.email || '',
      department_id: row.department_id || '', position: row.position || '', hire_date: row.hire_date || '',
      employment_type: row.employment_type || 'employee', employment_status: row.employment_status || 'active',
      work_location: row.work_location || '', education: row.education || '', marital_status: row.marital_status || '',
      bank_account: row.bank_account || '', notes: row.notes || '',
    })
    setFormOpen(true)
  }

  const save = async () => {
    if (!form.full_name.trim()) { notifyError('请填写姓名'); return }
    if (form.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) { notifyError('请输入有效的邮箱地址'); return }
    setSaving(true)
    try {
      if (editing) {
        await api.put(`/core-hr/people/${editing.id}`, form)
        notifySuccess('人员档案已更新')
      } else {
        await api.post('/core-hr/people', form)
        notifySuccess('人员档案创建成功')
      }
      setFormOpen(false)
      list.reload()
      roster.reload()
    } catch (e) { notifyError(e, '保存人员档案失败') } finally { setSaving(false) }
  }

  const openDetail = async (row) => {
    try {
      const res = await api.get(`/core-hr/people/${row.id}`)
      setDetail(res)
    } catch (e) { notifyError(e, '加载人员详情失败') }
  }

  const openCollect = (row) => {
    setCollectTarget(row)
    setCollectForm({ education: row.education || '', marital_status: row.marital_status || '', bank_account: row.bank_account || '', emergency_contact_phone: row.emergency_contact_phone || '', address: row.address || '' })
  }
  const submitCollect = async () => {
    if (!collectTarget) return
    setSaving(true)
    try {
      await api.post(`/core-hr/people/${collectTarget.id}/collect`, collectForm)
      notifySuccess('人员信息采集已保存')
      setCollectTarget(null)
      list.reload()
    } catch (e) { notifyError(e, '保存采集信息失败') } finally { setSaving(false) }
  }

  const submitChange = async () => {
    if (!changeForm.employee_id) { notifyError('请选择员工'); return }
    if (changeForm.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(changeForm.email.trim())) { notifyError('请输入有效的邮箱地址'); return }
    const fields = {}
    for (const key of ['phone', 'email', 'address']) if (changeForm[key]) fields[key] = changeForm[key]
    if (Object.keys(fields).length === 0) { notifyError('请填写变更内容'); return }
    setSaving(true)
    try {
      await api.post('/core-hr/info-changes', { employee_id: changeForm.employee_id, change_fields: fields, reason: changeForm.reason })
      notifySuccess('信息变更申请已提交')
      setChangeOpen(false)
      setChangeForm({ employee_id: '', phone: '', email: '', address: '', reason: '' })
      changes.reload()
    } catch (e) { notifyError(e, '提交信息变更失败') } finally { setSaving(false) }
  }

  const handleChange = async (type, row) => {
    try {
      await api.post(`/core-hr/info-changes/${row.id}/${type}`, {})
      notifySuccess(type === 'approve' ? '信息变更已通过并生效' : '信息变更已驳回')
      changes.reload()
      list.reload()
    } catch (e) { notifyError(e, '处理信息变更失败') }
  }

  if (list.loading && !list.data) return <Loading text="加载人员信息..." />
  if (list.error && !list.data) return <ErrorBox error={list.error} onRetry={list.reload} updatedAt={list.updatedAt} />

  return (
    <div className="fs-module">
      {list.error ? <ErrorBox error={list.error} onRetry={list.reload} updatedAt={list.updatedAt} /> : null}
      <SubTabs
        active={tab}
        onChange={setTab}
        tabs={[
          { id: 'people', label: '人员列表', icon: 'fa-solid fa-address-book' },
          { id: 'roster', label: '花名册', icon: 'fa-solid fa-table-list' },
          { id: 'changes', label: '信息变更', icon: 'fa-solid fa-pen-to-square' },
        ]}
      />

      {tab === 'people' ? (
        <div className="od-filter-layout">
          <aside className="card od-filter-tree" aria-label="按部门筛选人员">
            <div className="od-filter-title">部门范围</div>
            <button type="button" className={`od-filter-item ${!deptFilter ? 'active' : ''}`.trim()} onClick={() => setDept('')} aria-pressed={!deptFilter}>
              <i className="fa-solid fa-sitemap" aria-hidden="true" />
              <span>全部部门</span>
            </button>
            {renderDeptNodes('')}
          </aside>
          <div className="od-filter-main">
        <>
          <div className="fs-kpi-grid">
            <Kpi label="人员总数" value={summary.total ?? total} hint="全量员工档案" icon="fa-solid fa-users" />
            <Kpi label="雇员" value={summary.by_type?.employee ?? 0} hint="签订劳动合同的正式员工" icon="fa-solid fa-user-tie" tone="info" />
            <Kpi label="实习生 / 非雇员" value={`${summary.by_type?.intern ?? 0} / ${summary.by_type?.non_employee ?? 0}`} hint="多元化用工" icon="fa-solid fa-user-graduate" tone="warning" />
            <Kpi label="在职" value={summary.by_status?.active ?? 0} hint={`试用期 ${summary.by_status?.probation ?? 0} 人`} icon="fa-solid fa-user-check" tone="success" />
          </div>
          <Section
            title="人员信息"
            subtitle={selectedDept ? `当前部门：${selectedDept.name} · 共 ${total} 人` : '员工档案、多视图花名册、信息采集与信息变更审批'}
            actions={<button type="button" className="btn btn-primary btn-sm" onClick={openCreate}><i className="fa-solid fa-plus" /> 新增人员</button>}
          >
            <div className="fs-toolbar">
              <Field label="关键字"><SearchInput placeholder="姓名 / 工号 / 手机 / 岗位" value={keyword} onChange={e => { setKeyword(e.target.value); setPage(1) }} /></Field>
              <Field label="用工类型">
                <SelectInput  value={typeFilter} onChange={e => { setTypeFilter(e.target.value); setPage(1) }}>
                  <option value="">全部类型</option>
                  {Object.entries(EMPLOYMENT_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </SelectInput>
              </Field>
              <Field label="用工状态">
                <SelectInput  value={statusFilter} onChange={e => { setStatusFilter(e.target.value); setPage(1) }}>
                  <option value="">全部状态</option>
                  {Object.entries(EMPLOYMENT_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </SelectInput>
              </Field>
            </div>
            <Table
              rows={rows}
              empty="暂无人员数据"
              columns={[
                { key: 'employee_no', title: '工号', render: r => <span style={{ fontWeight: 600 }}>{r.employee_no}</span> },
                { key: 'full_name', title: '姓名', render: r => <div><div style={{ fontWeight: 600 }}>{r.full_name}</div><div className="fs-muted">{r.gender || '-'} · <FieldValue value={r.phone} type="phone" /></div></div> },
                { key: 'dept_name', title: '部门 / 岗位', render: r => <div><div>{r.dept_name || '-'}</div><div className="fs-muted">{r.position || '-'}</div></div> },
                { key: 'employment_type', title: '用工类型', render: r => EMPLOYMENT_TYPES[r.employment_type] || r.employment_type || '-' },
                { key: 'employment_status', title: '用工状态', render: r => <Badge tone={r.employment_status === 'active' ? 'success' : r.employment_status === 'probation' ? 'warning' : 'neutral'}>{EMPLOYMENT_STATUS[r.employment_status] || r.employment_status || '-'}</Badge> },
                { key: 'assignment_type', title: '任职类型', render: r => ASSIGNMENT_TYPES[r.assignment_type] || r.assignment_type || '-' },
                {
                  key: 'actions', title: '操作', render: r => (
                    <div className="fs-row-actions">
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => openDetail(r)}>详情</button>
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => openEdit(r)}>编辑</button>
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => openCollect(r)}>信息采集</button>
                    </div>
                  ),
                },
              ]}
            />
            <div className="chr-pagination">
              <span className="fs-muted">共 {total} 人 · 第 {page} / {totalPages} 页</span>
              <div className="fs-row-actions">
                <button type="button" className="btn btn-secondary btn-sm" disabled={page <= 1} onClick={() => setPage(p => Math.max(1, p - 1))}>上一页</button>
                <button type="button" className="btn btn-secondary btn-sm" disabled={page >= totalPages} onClick={() => setPage(p => p + 1)}>下一页</button>
              </div>
            </div>
          </Section>
        </>
          </div>
        </div>
      ) : null}

      {tab === 'roster' ? (
        <>
          <div className="fs-kpi-grid">
            <Kpi label="花名册人数" value={summary.total ?? 0} hint="全量人员" icon="fa-solid fa-table-list" />
            <Kpi label="部门数" value={Object.keys(summary.by_dept || {}).length} hint="按部门分布" icon="fa-solid fa-building" tone="info" />
            <Kpi label="多视图方案" value={(rosterData.views || []).length} hint="全员 / 在职 / 试用期视图" icon="fa-solid fa-layer-group" tone="success" />
            <Kpi label="用工类型" value={Object.keys(summary.by_type || {}).length} hint="雇员 / 实习生 / 非雇员" icon="fa-solid fa-user-group" tone="warning" />
          </div>
          <Section title="花名册" subtitle="按部门、用工类型与状态汇总的人员花名册">
            {roster.error ? <ErrorBox error={roster.error} onRetry={roster.reload} updatedAt={roster.updatedAt} /> : (
              <Table
                loading={roster.loading}
                rows={rosterData.data || []}
                empty="暂无花名册数据"
                columns={[
                  { key: 'employee_no', title: '工号' },
                  { key: 'full_name', title: '姓名' },
                  { key: 'dept_name', title: '部门' },
                  { key: 'position', title: '岗位' },
                  { key: 'employment_type', title: '用工类型', render: r => EMPLOYMENT_TYPES[r.employment_type] || r.employment_type || '-' },
                  { key: 'employment_status', title: '用工状态', render: r => EMPLOYMENT_STATUS[r.employment_status] || r.employment_status || '-' },
                  { key: 'hire_date', title: '入职日期', render: r => r.hire_date || '-' },
                ]}
              />
            )}
            {(rosterData.views || []).length ? (
              <div className="chr-view-list">
                {rosterData.views.map(v => <span className="fs-tag" key={v.id}>{v.name} · {v.description || ''}</span>)}
              </div>
            ) : null}
          </Section>
        </>
      ) : null}

      {tab === 'changes' ? (
        <Section
          title="信息变更"
          subtitle="员工信息变更申请与审批，审批通过后自动更新员工档案"
          actions={<button type="button" className="btn btn-primary btn-sm" onClick={() => setChangeOpen(true)}><i className="fa-solid fa-plus" /> 发起信息变更</button>}
        >
          {changes.error ? <ErrorBox error={changes.error} onRetry={changes.reload} updatedAt={changes.updatedAt} /> : (
            <Table
              loading={changes.loading}
              rows={changeRows}
              empty="暂无信息变更记录"
              columns={[
                { key: 'employee_name', title: '员工', render: r => <div><div style={{ fontWeight: 600 }}>{r.employee_name}</div><div className="fs-muted">{r.employee_no}</div></div> },
                { key: 'change_fields', title: '变更内容', render: r => Object.entries(r.change_fields || {}).map(([k, v]) => <div key={k} className="fs-muted">{FIELD_LABELS[k] || k}：{String(v)}</div>) },
                { key: 'reason', title: '变更原因', render: r => r.reason || '-' },
                { key: 'status', title: '状态', render: r => <Badge tone={r.status === 'approved' ? 'success' : r.status === 'rejected' ? 'danger' : 'warning'}>{r.status === 'approved' ? '已通过' : r.status === 'rejected' ? '已驳回' : '待审批'}</Badge> },
                { key: 'created_at', title: '申请时间', render: r => formatDateTime(r.created_at) },
                {
                  key: 'actions', title: '操作', render: r => r.status === 'pending' ? (
                    <div className="fs-row-actions">
                      <button type="button" className="btn btn-primary btn-sm" onClick={() => handleChange('approve', r)}>通过</button>
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => handleChange('reject', r)}>驳回</button>
                    </div>
                  ) : <span className="fs-muted">已处理</span>,
                },
              ]}
            />
          )}
        </Section>
      ) : null}

      {formOpen ? (
        <Modal
          title={editing ? '编辑人员档案' : '新增人员'}
          onClose={() => setFormOpen(false)}
          footer={<><button type="button" className="btn btn-secondary" onClick={() => setFormOpen(false)}>取消</button><button type="button" className="btn btn-primary" disabled={saving} onClick={save}>保存</button></>}
        >
          <FormGrid>
            <Field label="姓名 *"><TextInput  value={form.full_name} onChange={e => setForm({ ...form, full_name: e.target.value })} /></Field>
            <Field label="性别"><SelectInput  value={form.gender} onChange={e => setForm({ ...form, gender: e.target.value })}><option value="">请选择</option><option value="男">男</option><option value="女">女</option></SelectInput></Field>
            <Field label="手机"><TextInput  value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })} /></Field>
            <Field label="邮箱"><TextInput  value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} /></Field>
            <Field label="部门">
              <SelectInput  value={form.department_id} onChange={e => setForm({ ...form, department_id: e.target.value })}>
                <option value="">请选择部门</option>
                {departments.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
              </SelectInput>
            </Field>
            <Field label="岗位"><TextInput  value={form.position} onChange={e => setForm({ ...form, position: e.target.value })} /></Field>
            <Field label="入职日期"><TextInput type="date"  value={form.hire_date} onChange={e => setForm({ ...form, hire_date: e.target.value })} /></Field>
            <Field label="用工类型">
              <SelectInput  value={form.employment_type} onChange={e => setForm({ ...form, employment_type: e.target.value })}>
                {Object.entries(EMPLOYMENT_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </SelectInput>
            </Field>
            <Field label="用工状态">
              <SelectInput  value={form.employment_status} onChange={e => setForm({ ...form, employment_status: e.target.value })}>
                {Object.entries(EMPLOYMENT_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </SelectInput>
            </Field>
            <Field label="工作地点"><TextInput  value={form.work_location} onChange={e => setForm({ ...form, work_location: e.target.value })} /></Field>
            <Field label="学历"><TextInput  value={form.education} onChange={e => setForm({ ...form, education: e.target.value })} /></Field>
            <Field label="婚姻状况"><SelectInput  value={form.marital_status} onChange={e => setForm({ ...form, marital_status: e.target.value })}><option value="">请选择</option><option value="未婚">未婚</option><option value="已婚">已婚</option></SelectInput></Field>
            <Field label="银行卡号"><TextInput  value={form.bank_account} onChange={e => setForm({ ...form, bank_account: e.target.value })} /></Field>
            <Field label="备注"><TextInput  value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} /></Field>
          </FormGrid>
        </Modal>
      ) : null}

      {detail ? (
        <Modal title={`人员详情 · ${detail.full_name}`} onClose={() => setDetail(null)} footer={<button type="button" className="btn btn-secondary" onClick={() => setDetail(null)}>关闭</button>}>
          <div className="chr-detail-grid">
            <div><span>工号</span><strong>{detail.employee_no}</strong></div>
            <div><span>姓名</span><strong>{detail.full_name}</strong></div>
            <div><span>部门 / 岗位</span><strong>{detail.dept_name || '-'} · {detail.position || '-'}</strong></div>
            <div><span>用工类型 / 状态</span><strong>{EMPLOYMENT_TYPES[detail.employment_type] || detail.employment_type || '-'} · {EMPLOYMENT_STATUS[detail.employment_status] || detail.employment_status || '-'}</strong></div>
            <div><span>入职日期</span><strong>{detail.hire_date || '-'}</strong></div>
            <div><span>试用期结束</span><strong>{detail.probation_end_date || '-'}</strong></div>
            <div><span>转正日期</span><strong>{detail.regularization_date || '-'}</strong></div>
            <div><span>工作地点</span><strong>{detail.work_location || '-'}</strong></div>
            <div><span>手机</span><strong>{detail.phone || '-'}</strong></div>
            <div><span>邮箱</span><strong>{detail.email || '-'}</strong></div>
            <div><span>学历</span><strong>{detail.education || '-'}</strong></div>
            <div><span>婚姻状况</span><strong>{detail.marital_status || '-'}</strong></div>
          </div>
          <h4 className="fs-detail-subtitle">合同（{(detail.contracts || []).length}）</h4>
          <Table
            rows={detail.contracts || []}
            empty="暂无合同"
            columns={[
              { key: 'contract_no', title: '合同编号' },
              { key: 'contract_type', title: '类型', render: r => CONTRACT_TYPES[r.contract_type] || r.contract_type || '-' },
              { key: 'start_date', title: '开始', render: r => r.start_date || '-' },
              { key: 'end_date', title: '结束', render: r => r.end_date || '-' },
              { key: 'status', title: '状态', render: r => <StatusBadge map={CONTRACT_STATUS} value={r.status} /> },
            ]}
          />
          <h4 className="fs-detail-subtitle">人事变动记录（{(detail.employment_changes || []).length}）</h4>
          <Table
            rows={detail.employment_changes || []}
            empty="暂无变动记录"
            columns={[
              { key: 'change_type', title: '类型', render: r => EMPLOYMENT_CHANGE_TYPES[r.change_type] || r.change_type || '-' },
              { key: 'effective_date', title: '生效日期', render: r => r.effective_date || '-' },
              { key: 'status', title: '状态', render: r => <StatusBadge map={EMPLOYMENT_CHANGE_STATUS} value={r.status} /> },
              { key: 'notes', title: '说明', render: r => r.notes || '-' },
            ]}
          />
        </Modal>
      ) : null}

      {collectTarget ? (
        <Modal
          title={`信息采集 · ${collectTarget.full_name}`}
          onClose={() => setCollectTarget(null)}
          footer={<><button type="button" className="btn btn-secondary" onClick={() => setCollectTarget(null)}>取消</button><button type="button" className="btn btn-primary" disabled={saving} onClick={submitCollect}>保存</button></>}
        >
          <FormGrid>
            <Field label="学历"><TextInput  value={collectForm.education || ''} onChange={e => setCollectForm({ ...collectForm, education: e.target.value })} /></Field>
            <Field label="婚姻状况"><SelectInput  value={collectForm.marital_status || ''} onChange={e => setCollectForm({ ...collectForm, marital_status: e.target.value })}><option value="">请选择</option><option value="未婚">未婚</option><option value="已婚">已婚</option></SelectInput></Field>
            <Field label="银行卡号"><TextInput  value={collectForm.bank_account || ''} onChange={e => setCollectForm({ ...collectForm, bank_account: e.target.value })} /></Field>
            <Field label="紧急联系电话"><TextInput  value={collectForm.emergency_contact_phone || ''} onChange={e => setCollectForm({ ...collectForm, emergency_contact_phone: e.target.value })} /></Field>
            <Field label="住址"><TextInput  value={collectForm.address || ''} onChange={e => setCollectForm({ ...collectForm, address: e.target.value })} /></Field>
          </FormGrid>
        </Modal>
      ) : null}

      {changeOpen ? (
        <Modal
          title="发起信息变更"
          onClose={() => setChangeOpen(false)}
          footer={<><button type="button" className="btn btn-secondary" onClick={() => setChangeOpen(false)}>取消</button><button type="button" className="btn btn-primary" disabled={saving} onClick={submitChange}>提交</button></>}
        >
          <FormGrid>
            <Field label="员工 *">
              <SelectInput  value={changeForm.employee_id} onChange={e => setChangeForm({ ...changeForm, employee_id: e.target.value })}>
                <option value="">请选择员工</option>
                {rows.map(e => <option key={e.id} value={e.id}>{e.full_name}（{e.employee_no}）</option>)}
              </SelectInput>
            </Field>
            <Field label="变更原因"><TextInput  value={changeForm.reason} onChange={e => setChangeForm({ ...changeForm, reason: e.target.value })} /></Field>
            <Field label="新手机号"><TextInput  value={changeForm.phone} onChange={e => setChangeForm({ ...changeForm, phone: e.target.value })} /></Field>
            <Field label="新邮箱"><TextInput  value={changeForm.email} onChange={e => setChangeForm({ ...changeForm, email: e.target.value })} /></Field>
            <Field label="新住址"><TextInput  value={changeForm.address} onChange={e => setChangeForm({ ...changeForm, address: e.target.value })} /></Field>
          </FormGrid>
        </Modal>
      ) : null}
    </div>
  )
}
