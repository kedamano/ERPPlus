import { useMemo, useState } from 'react'
import api from '../../utils/api'
import { notifyError, notifySuccess } from '../../utils/feedback'
import { Kpi, Section, useLoad, ErrorBox, Table, Field, Loading } from '../finance-suite/shared'
import { Modal, FormGrid, StatusBadge, ONBOARDING_STATUS, INFO_STATUS, FIELD_LABELS, useDepartments, formatDateTime } from './shared'
import { MasterDataSelect, NumberInput, SearchInput, SelectInput, TextInput } from '../../components/ui/FormControls'

const EMPTY_FORM = { name: '', phone: '', email: '', department_id: '', position: '', planned_hire_date: '', notes: '' }

export default function OnboardingModule() {
  const list = useLoad(() => api.get('/core-hr/onboarding'))
  const departments = useDepartments()
  const [keyword, setKeyword] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [createOpen, setCreateOpen] = useState(false)
  const [form, setForm] = useState(EMPTY_FORM)
  const [action, setAction] = useState(null)
  const [actionForm, setActionForm] = useState({})
  const [detail, setDetail] = useState(null)
  const [saving, setSaving] = useState(false)

  const rows = useMemo(() => {
    const data = list.data?.data || []
    return data.filter(r => {
      if (statusFilter && r.status !== statusFilter) return false
      if (keyword) {
        const q = keyword.toLowerCase()
        return [r.name, r.phone, r.email, r.position].some(v => String(v || '').toLowerCase().includes(q))
      }
      return true
    })
  }, [list.data, keyword, statusFilter])

  const all = list.data?.data || []
  const countBy = (status) => all.filter(r => r.status === status).length

  const openAction = (type, row) => {
    setAction({ type, row })
    if (type === 'appointment') setActionForm({ appointment_date: row.appointment_date || '', appointment_time: row.appointment_time || '09:30', appointment_location: row.appointment_location || '上海总部 3F 人力资源部' })
    else if (type === 'collect') setActionForm({ gender: row.info?.gender || '', id_card: row.info?.id_card || '', education: row.info?.education || '', salary: row.info?.salary || '', emergency_contact: row.info?.emergency_contact || '' })
    else if (type === 'review') setActionForm({ decision: 'approve', notes: '' })
    else if (type === 'complete') setActionForm({ employee_no: '', hire_date: row.planned_hire_date || '', probation_end_date: '' })
    else setActionForm({})
  }

  const submitCreate = async () => {
    if (!form.name.trim()) { notifyError('请填写入职人员姓名'); return }
    if (form.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) { notifyError('请输入有效的邮箱地址'); return }
    setSaving(true)
    try {
      await api.post('/core-hr/onboarding', form)
      notifySuccess('入职记录创建成功')
      setCreateOpen(false)
      setForm(EMPTY_FORM)
      list.reload()
    } catch (e) { notifyError(e, '创建入职记录失败') } finally { setSaving(false) }
  }

  const submitAction = async () => {
    if (!action) return
    const { type, row } = action
    if (type === 'collect' && actionForm.salary !== '' && actionForm.salary != null && Number(actionForm.salary) < 0) { notifyError('薪资不能为负数'); return }
    if (type === 'complete' && actionForm.hire_date && actionForm.probation_end_date && actionForm.probation_end_date < actionForm.hire_date) { notifyError('试用期结束日期不能早于入职日期'); return }
    setSaving(true)
    try {
      if (type === 'appointment') {
        await api.post(`/core-hr/onboarding/${row.id}/appointment`, actionForm)
        notifySuccess('入职预约成功')
      } else if (type === 'collect') {
        await api.post(`/core-hr/onboarding/${row.id}/collect`, { info: actionForm })
        notifySuccess('信息采集已提交')
      } else if (type === 'review') {
        await api.post(`/core-hr/onboarding/${row.id}/review`, actionForm)
        notifySuccess(actionForm.decision === 'approve' ? '信息审核通过' : '信息审核已退回')
      } else if (type === 'report') {
        await api.post(`/core-hr/onboarding/${row.id}/report`, {})
        notifySuccess('部门报到已接收')
      } else if (type === 'guide') {
        await api.post(`/core-hr/onboarding/${row.id}/guide`, {})
        notifySuccess('入职指引已推送')
      } else if (type === 'complete') {
        await api.post(`/core-hr/onboarding/${row.id}/complete`, actionForm)
        notifySuccess('入职办理完成，已创建员工档案')
      }
      setAction(null)
      list.reload()
    } catch (e) { notifyError(e, '操作失败') } finally { setSaving(false) }
  }

  const remove = async (row) => {
    if (!window.confirm(`确定删除「${row.name || '该入职记录'}」的入职记录吗？`)) return
    try {
      await api.delete(`/core-hr/onboarding/${row.id}`)
      notifySuccess('入职记录已删除')
      list.reload()
    } catch (e) { notifyError(e, '删除失败') }
  }

  const openDetail = async (row) => {
    try {
      const res = await api.get(`/core-hr/onboarding/${row.id}`)
      setDetail(res)
    } catch (e) { notifyError(e, '加载详情失败') }
  }

  if (list.loading && !list.data) return <Loading text="加载入职管理..." />
  if (list.error && !list.data) return <ErrorBox error={list.error} onRetry={list.reload} updatedAt={list.updatedAt} />

  return (
    <div className="fs-module">
      {list.error ? <ErrorBox error={list.error} onRetry={list.reload} updatedAt={list.updatedAt} /> : null}
      <div className="fs-kpi-grid">
        <Kpi label="入职记录" value={all.length} hint="全流程入职管理" icon="fa-solid fa-user-plus" />
        <Kpi label="待预约" value={countBy('pending_appointment')} hint="等待预约入职时间" icon="fa-solid fa-calendar-plus" tone="warning" />
        <Kpi label="资料审核中" value={countBy('checking')} hint="已采集待审核" icon="fa-solid fa-clipboard-check" tone="info" />
        <Kpi label="已完成入职" value={countBy('completed')} hint="已创建员工档案与试用期" icon="fa-solid fa-circle-check" tone="success" />
      </div>

      <Section
        title="入职管理"
        subtitle="从候选人、预约、信息采集、审核、部门报到到完成入职的全流程"
        actions={<button type="button" className="btn btn-primary btn-sm" onClick={() => { setForm(EMPTY_FORM); setCreateOpen(true) }}><i className="fa-solid fa-plus" /> 新增入职</button>}
      >
        <div className="fs-toolbar">
          <Field label="关键字">
            <SearchInput placeholder="姓名 / 手机 / 邮箱 / 岗位" value={keyword} onChange={e => setKeyword(e.target.value)} />
          </Field>
          <Field label="状态">
            <SelectInput  value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
              <option value="">全部状态</option>
              {Object.entries(ONBOARDING_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </SelectInput>
          </Field>
        </div>
        <Table
          rows={rows}
          empty="暂无入职记录"
          columns={[
            { key: 'name', title: '姓名', render: r => <div><div style={{ fontWeight: 600 }}>{r.name}</div><div className="fs-muted">{r.position || '-'}</div></div> },
            { key: 'dept_name', title: '部门', render: r => r.dept_name || '-' },
            { key: 'planned_hire_date', title: '预计入职', render: r => r.planned_hire_date || '-' },
            { key: 'status', title: '状态', render: r => <StatusBadge map={ONBOARDING_STATUS} value={r.status} /> },
            { key: 'info_status', title: '信息采集', render: r => <StatusBadge map={INFO_STATUS} value={r.info_status} /> },
            { key: 'guide_sent', title: '指引', render: r => r.guide_sent ? '已推送' : '未推送' },
            {
              key: 'actions', title: '操作', render: r => (
                <div className="fs-row-actions">
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => openDetail(r)}>详情</button>
                  {r.status === 'pending_appointment' ? <button type="button" className="btn btn-primary btn-sm" onClick={() => openAction('appointment', r)}>预约</button> : null}
                  {['appointed', 'checking'].includes(r.status) && r.info_status !== 'approved' ? <button type="button" className="btn btn-primary btn-sm" onClick={() => openAction('collect', r)}>采集信息</button> : null}
                  {r.status === 'checking' ? <button type="button" className="btn btn-primary btn-sm" onClick={() => openAction('review', r)}>审核</button> : null}
                  {r.status === 'approved' ? <button type="button" className="btn btn-primary btn-sm" onClick={() => openAction('report', r)}>部门报到</button> : null}
                  {['approved', 'reported'].includes(r.status) ? <button type="button" className="btn btn-secondary btn-sm" onClick={() => openAction('guide', r)}>推送指引</button> : null}
                  {['approved', 'reported'].includes(r.status) ? <button type="button" className="btn btn-primary btn-sm" onClick={() => openAction('complete', r)}>完成入职</button> : null}
                  {!r.employee_id ? <button type="button" className="btn btn-danger btn-sm" onClick={() => remove(r)}>删除</button> : null}
                </div>
              ),
            },
          ]}
        />
      </Section>

      {createOpen ? (
        <Modal
          title="新增入职"
          onClose={() => setCreateOpen(false)}
          footer={<><button type="button" className="btn btn-secondary" onClick={() => setCreateOpen(false)}>取消</button><button type="button" className="btn btn-primary" disabled={saving} onClick={submitCreate}>保存</button></>}
        >
          <FormGrid>
            <Field label="姓名 *"><TextInput  value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} /></Field>
            <Field label="手机"><TextInput  value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })} /></Field>
            <Field label="邮箱"><TextInput  value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} /></Field>
            <Field label="部门">
              <MasterDataSelect
                value={form.department_id}
                onChange={value => setForm({ ...form, department_id: value })}
                options={departments.map(d => ({ value: d.id, label: d.name, code: d.code || '' }))}
                placeholder="请选择部门"
                searchPlaceholder="搜索部门名称"
              />
            </Field>
            <Field label="岗位"><TextInput  value={form.position} onChange={e => setForm({ ...form, position: e.target.value })} /></Field>
            <Field label="预计入职日期"><TextInput type="date"  value={form.planned_hire_date} onChange={e => setForm({ ...form, planned_hire_date: e.target.value })} /></Field>
            <Field label="备注"><TextInput  value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} /></Field>
          </FormGrid>
        </Modal>
      ) : null}

      {action ? (
        <Modal
          title={{ appointment: '预约入职', collect: '信息采集', review: '信息审核', report: '部门报到', guide: '推送入职指引', complete: '完成入职办理' }[action.type] || '入职操作'}
          onClose={() => setAction(null)}
          footer={<><button type="button" className="btn btn-secondary" onClick={() => setAction(null)}>取消</button><button type="button" className="btn btn-primary" disabled={saving} onClick={submitAction}>确定</button></>}
        >
          <p className="fs-muted">入职人员：{action.row.name} · {action.row.position || '-'}</p>
          {action.type === 'appointment' ? (
            <FormGrid>
              <Field label="预约日期"><TextInput type="date"  value={actionForm.appointment_date || ''} onChange={e => setActionForm({ ...actionForm, appointment_date: e.target.value })} /></Field>
              <Field label="预约时间"><TextInput  value={actionForm.appointment_time || ''} onChange={e => setActionForm({ ...actionForm, appointment_time: e.target.value })} /></Field>
              <Field label="预约地点"><TextInput  value={actionForm.appointment_location || ''} onChange={e => setActionForm({ ...actionForm, appointment_location: e.target.value })} /></Field>
            </FormGrid>
          ) : null}
          {action.type === 'collect' ? (
            <FormGrid>
              <Field label="性别"><SelectInput  value={actionForm.gender || ''} onChange={e => setActionForm({ ...actionForm, gender: e.target.value })}><option value="">请选择</option><option value="男">男</option><option value="女">女</option></SelectInput></Field>
              <Field label="身份证号"><TextInput  value={actionForm.id_card || ''} onChange={e => setActionForm({ ...actionForm, id_card: e.target.value })} /></Field>
              <Field label="学历"><TextInput  value={actionForm.education || ''} onChange={e => setActionForm({ ...actionForm, education: e.target.value })} /></Field>
              <Field label="薪资"><NumberInput type="number"  value={actionForm.salary || ''} onChange={e => setActionForm({ ...actionForm, salary: e.target.value })} /></Field>
              <Field label="紧急联系人"><TextInput  value={actionForm.emergency_contact || ''} onChange={e => setActionForm({ ...actionForm, emergency_contact: e.target.value })} /></Field>
            </FormGrid>
          ) : null}
          {action.type === 'review' ? (
            <FormGrid>
              <Field label="审核结果">
                <SelectInput  value={actionForm.decision || 'approve'} onChange={e => setActionForm({ ...actionForm, decision: e.target.value })}>
                  <option value="approve">审核通过</option>
                  <option value="reject">退回补充</option>
                </SelectInput>
              </Field>
              <Field label="审核意见"><TextInput  value={actionForm.notes || ''} onChange={e => setActionForm({ ...actionForm, notes: e.target.value })} /></Field>
            </FormGrid>
          ) : null}
          {action.type === 'complete' ? (
            <FormGrid>
              <Field label="工号（可选）"><TextInput  value={actionForm.employee_no || ''} onChange={e => setActionForm({ ...actionForm, employee_no: e.target.value })} /></Field>
              <Field label="入职日期"><TextInput type="date"  value={actionForm.hire_date || ''} onChange={e => setActionForm({ ...actionForm, hire_date: e.target.value })} /></Field>
              <Field label="试用期结束日期"><TextInput type="date"  value={actionForm.probation_end_date || ''} onChange={e => setActionForm({ ...actionForm, probation_end_date: e.target.value })} /></Field>
            </FormGrid>
          ) : null}
          {['report', 'guide'].includes(action.type) ? <p>确认执行「{action.type === 'report' ? '部门报到' : '推送入职指引'}」？</p> : null}
        </Modal>
      ) : null}

      {detail ? (
        <Modal title={`入职详情 · ${detail.name}`} onClose={() => setDetail(null)} footer={<button type="button" className="btn btn-secondary" onClick={() => setDetail(null)}>关闭</button>}>
          <div className="chr-detail-grid">
            <div><span>姓名</span><strong>{detail.name}</strong></div>
            <div><span>手机</span><strong>{detail.phone || '-'}</strong></div>
            <div><span>邮箱</span><strong>{detail.email || '-'}</strong></div>
            <div><span>部门</span><strong>{detail.dept_name || '-'}</strong></div>
            <div><span>岗位</span><strong>{detail.position || '-'}</strong></div>
            <div><span>预计入职</span><strong>{detail.planned_hire_date || '-'}</strong></div>
            <div><span>状态</span><strong><StatusBadge map={ONBOARDING_STATUS} value={detail.status} /></strong></div>
            <div><span>信息采集</span><strong><StatusBadge map={INFO_STATUS} value={detail.info_status} /></strong></div>
            <div><span>预约时间</span><strong>{detail.appointment_date || '-'} {detail.appointment_time || ''}</strong></div>
            <div><span>预约地点</span><strong>{detail.appointment_location || '-'}</strong></div>
            <div><span>创建时间</span><strong>{formatDateTime(detail.created_at)}</strong></div>
            <div><span>备注</span><strong>{detail.notes || '-'}</strong></div>
          </div>
          {detail.info && Object.keys(detail.info).length ? (
            <>
              <h4 className="fs-detail-subtitle">采集信息</h4>
              <div className="chr-detail-grid">
                {Object.entries(detail.info).map(([key, value]) => (
                  <div key={key}><span>{FIELD_LABELS[key] || key}</span><strong>{value === null || value === undefined || value === '' ? '-' : String(value)}</strong></div>
                ))}
              </div>
            </>
          ) : null}
        </Modal>
      ) : null}
    </div>
  )
}
