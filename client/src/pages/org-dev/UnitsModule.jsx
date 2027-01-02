import { useState } from 'react'
import api from '../../utils/api'
import Modal from '../../components/ui/Modal'
import { notifyError, notifySuccess } from '../../utils/feedback'
import {
  Kpi, Section, Badge, useLoad, ErrorBox, Table, Field,
  UNIT_TYPES, ASSIGNMENT_TYPES, STATUS_META, useCanManage, HistoryList, listOf,
} from './shared'
import { MasterDataSelect, NumberInput, SelectInput, TextInput } from '../../components/ui/FormControls'

const ADMIN_TYPES = ['group', 'company', 'branch', 'department']

const COPY = {
  admin: { title: '行政组织', create: '新增组织', edit: '编辑组织', namePlaceholder: '例如：华南区域公司', desc: '集团总部、区域公司、分公司与部门' },
  project: { title: '项目团队', create: '新增项目团队', edit: '编辑项目团队', namePlaceholder: '例如：新能源电池项目组', desc: '围绕重点项目组建的跨部门交付团队' },
  team: { title: '工作组', create: '新增工作组', edit: '编辑工作组', namePlaceholder: '例如：流程优化工作组', desc: '专项工作组与共享服务组' },
}

export default function UnitsModule({ unitType = 'admin' }) {
  const canManage = useCanManage(unitType)
  const copy = COPY[unitType] || COPY.admin
  const [keyword, setKeyword] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [modal, setModal] = useState(null)
  const [form, setForm] = useState({})
  const [saving, setSaving] = useState(false)
  const [detailId, setDetailId] = useState('')

  const units = useLoad(() => api.get('/org-dev/units', { params: { unit_type: unitType } }), [unitType], { cacheKey: `org-dev:units:${unitType}` })
  const allUnits = useLoad(() => api.get('/org-dev/units'), [], { cacheKey: 'org-dev:units' })
  const users = useLoad(() => api.get('/users', { params: { limit: 100 } }).then(listOf).catch(() => []), [], { cacheKey: 'users:list:100' })
  const detail = useLoad(() => (detailId ? api.get(`/org-dev/units/${detailId}`) : Promise.resolve(null)), [detailId], { cacheKey: detailId ? `org-dev:units:detail:${detailId}` : '' })

  const reloadAll = () => { units.reload(); allUnits.reload(); if (detailId) detail.reload() }
  const rows = listOf(units.data)
  const filtered = rows.filter(r => {
    if (statusFilter && r.status !== statusFilter) return false
    if (keyword) {
      const q = keyword.toLowerCase()
      return [r.code, r.name, r.leader_name, r.parent_name, r.cost_center].some(v => String(v || '').toLowerCase().includes(q))
    }
    return true
  })
  const activeCount = rows.filter(r => r.status === 'active').length
  const totalApproved = rows.reduce((s, r) => s + (Number(r.headcount_approved ?? r.approved_headcount) || 0), 0)
  const totalUsed = rows.reduce((s, r) => s + (Number(r.headcount_used ?? r.used_headcount) || 0), 0)
  const overLimitCount = rows.filter(r => {
    const approved = Number(r.headcount_approved ?? r.approved_headcount) || 0
    const used = Number(r.headcount_used ?? r.used_headcount) || 0
    return approved > 0 && used > approved
  }).length
  const unitsUnavailable = units.error && !units.data
  const userList = listOf(users.data)
  const unitList = listOf(allUnits.data)

  const openCreate = () => {
    setForm({
      code: '', name: '', unit_type: unitType === 'admin' ? 'department' : unitType,
      parent_id: '', leader_id: '', cost_center: '', description: '', sort_order: 0,
    })
    setModal('form')
  }

  const openEdit = (row) => {
    setForm({
      id: row.id, code: row.code, name: row.name, unit_type: row.unit_type,
      parent_id: row.parent_id || '', leader_id: row.leader_id || '',
      cost_center: row.cost_center || '', description: row.description || '', sort_order: row.sort_order || 0,
    })
    setModal('form')
  }

  const save = async () => {
    if (!form.code?.trim() || !form.name?.trim()) { notifyError(null, '请填写组织编码与名称'); return }
    setSaving(true)
    try {
      const payload = {
        code: form.code.trim(), name: form.name.trim(), unit_type: form.unit_type,
        parent_id: form.parent_id || null, leader_id: form.leader_id || null,
        cost_center: form.cost_center || null, description: form.description || null,
        sort_order: Number(form.sort_order) || 0,
      }
      if (form.id) {
        await api.put(`/org-dev/units/${form.id}`, payload)
        notifySuccess('组织已更新')
      } else {
        await api.post('/org-dev/units', payload)
        notifySuccess('组织已创建')
      }
      setModal(null)
      reloadAll()
    } catch (e) { notifyError(e, '保存失败') } finally { setSaving(false) }
  }

  const toggleStatus = async (row) => {
    try {
      await api.post(`/org-dev/units/${row.id}/${row.status === 'active' ? 'deactivate' : 'activate'}`, {})
      notifySuccess(row.status === 'active' ? '组织已停用' : '组织已启用')
      reloadAll()
    } catch (e) { notifyError(e, '操作失败') }
  }

  const remove = async (row) => {
    if (!window.confirm(`确定删除组织「${row.name}」吗？`)) return
    try {
      await api.delete(`/org-dev/units/${row.id}`)
      notifySuccess('组织已删除')
      if (detailId === row.id) setDetailId('')
      reloadAll()
    } catch (e) { notifyError(e, '删除失败') }
  }

  const restore = async (log) => {
    try {
      await api.post(`/org-dev/history/${log.id}/restore`, {})
      notifySuccess('已回溯到历史版本')
      reloadAll()
    } catch (e) { notifyError(e, '回溯失败') }
  }

  const d = detail.data

  return (
    <div className="fs-module">
      <div className="fs-kpi-grid">
        <Kpi label={`${copy.title}数量`} value={unitsUnavailable ? '—' : rows.length} hint={`在用 ${unitsUnavailable ? '—' : activeCount} 个`} icon="fa-solid fa-sitemap" />
        <Kpi label="批准编制" value={unitsUnavailable ? '—' : totalApproved} hint="年度批准编制合计" icon="fa-solid fa-gauge-high" tone="info" />
        <Kpi label="已用编制" value={unitsUnavailable ? '—' : totalUsed} hint={totalApproved > 0 ? `利用率 ${Math.round((totalUsed / totalApproved) * 100)}%` : '批准编制为 0，无法计算利用率'} icon="fa-solid fa-user-group" tone="success" />
        <Kpi label="超编组织" value={unitsUnavailable ? '—' : overLimitCount} hint="已用人数超过批准编制（仅统计有批准编制的组织）" icon="fa-solid fa-triangle-exclamation" tone="danger" />
      </div>

      <Section
        title={copy.title}
        subtitle={copy.desc}
        actions={canManage ? <button type="button" className="btn btn-primary btn-sm" onClick={openCreate}><i className="fa-solid fa-plus" /> {copy.create}</button> : null}
      >
        <div className="fs-toolbar">
          <Field label="关键字">
            <TextInput  value={keyword} onChange={e => setKeyword(e.target.value)} placeholder="编码 / 名称 / 负责人" />
          </Field>
          <Field label="状态">
            <SelectInput  value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
              <option value="">全部状态</option>
              <option value="active">启用</option>
              <option value="inactive">停用</option>
            </SelectInput>
          </Field>
          <button type="button" className="btn btn-secondary btn-sm" onClick={units.reload} title="刷新当前表格" aria-label="刷新当前表格"><i className="fa-solid fa-rotate-right" /> 刷新当前表格</button>
        </div>
        {units.error ? <ErrorBox error={units.error} onRetry={units.reload} updatedAt={units.updatedAt} /> : null}
        {unitsUnavailable ? null : (
          <Table
            loading={units.loading}
            rows={filtered}
            empty="暂无组织数据"
            columns={[
              { key: 'identity', title: '组织名称 / 编码', render: r => (
                <div>
                  <button type="button" className="btn btn-link btn-sm" style={{ padding: 0, fontWeight: 600 }} onClick={() => setDetailId(r.id)}>{r.name}</button>
                  <div className="fs-muted">{r.code}</div>
                </div>
              ) },
              { key: 'unit_type', title: '类型', width: 100, render: r => { const meta = UNIT_TYPES[r.unit_type] || { label: r.unit_type, tone: 'neutral' }; return <Badge tone={meta.tone}>{meta.label}</Badge> } },
              { key: 'leader_name', title: '负责人', render: r => r.leader_name || '-' },
              { key: 'headcount', title: '用编/批准', align: 'right', render: r => {
                const approved = Number(r.headcount_approved ?? r.approved_headcount) || 0
                const used = Number(r.headcount_used ?? r.used_headcount) || 0
                return <span style={{ color: approved > 0 && used > approved ? 'var(--danger)' : undefined }}>{used}/{approved > 0 ? approved : '—'}</span>
              } },
              { key: 'positions_count', title: '岗位', align: 'right', render: r => r.positions_count ?? 0 },
              { key: 'status', title: '状态', width: 80, render: r => { const st = STATUS_META[r.status] || { label: r.status, tone: 'neutral' }; return <Badge tone={st.tone}>{st.label}</Badge> } },
              { key: 'actions', title: '操作', width: 200, render: r => (
                <div className="fs-row-actions">
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => setDetailId(r.id)}>详情</button>
                  {canManage ? (
                    <>
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => openEdit(r)}>编辑</button>
                      <details className="fs-more">
                        <summary className="btn btn-secondary btn-sm">更多</summary>
                        <div className="fs-more-menu">
                          <button type="button" className="btn btn-secondary btn-sm" onClick={() => toggleStatus(r)}>{r.status === 'active' ? '停用' : '启用'}</button>
                          <button type="button" className="btn btn-danger btn-sm" onClick={() => remove(r)}>删除</button>
                        </div>
                      </details>
                    </>
                  ) : null}
                </div>
              ) },
            ]}
          />
        )}
      </Section>

      {modal === 'form' ? (
        <Modal
          title={form.id ? copy.edit : copy.create}
          size={620}
          onClose={() => setModal(null)}
          footer={(
            <>
              <button type="button" className="btn btn-secondary" onClick={() => setModal(null)}>取消</button>
              <button type="button" className="btn btn-primary" disabled={saving} onClick={save}>{saving ? '保存中...' : '保存'}</button>
            </>
          )}
        >
          <div className="fs-form-grid">
            <Field label="组织编码 *">
              <TextInput  value={form.code || ''} disabled={!!form.id} onChange={e => setForm({ ...form, code: e.target.value })} placeholder="例如：DEPT-RD" />
            </Field>
            <Field label="组织名称 *">
              <TextInput  value={form.name || ''} onChange={e => setForm({ ...form, name: e.target.value })} placeholder={copy.namePlaceholder} />
            </Field>
            <Field label="组织类型">
              {unitType === 'admin' ? (
                <SelectInput  value={form.unit_type || 'department'} onChange={e => setForm({ ...form, unit_type: e.target.value })}>
                  {ADMIN_TYPES.map(t => <option key={t} value={t}>{(UNIT_TYPES[t] || {}).label || t}</option>)}
                </SelectInput>
              ) : (
                <TextInput  value={(UNIT_TYPES[form.unit_type] || {}).label || form.unit_type || ''} disabled />
              )}
            </Field>
            <Field label="上级组织">
              <MasterDataSelect
                value={form.parent_id || ''}
                onChange={value => setForm({ ...form, parent_id: value })}
                options={unitList.filter(u => u.id !== form.id).map(u => ({ value: u.id, label: u.name, code: u.code }))}
                placeholder="无（顶级组织）"
                searchPlaceholder="搜索组织名称 / 编码"
              />
            </Field>
            <Field label="负责人">
              <MasterDataSelect
                value={form.leader_id || ''}
                onChange={value => setForm({ ...form, leader_id: value })}
                options={userList.map(u => ({ value: u.id, label: u.full_name || u.username, code: u.username, description: u.department_name || u.email || '' }))}
                placeholder="未指定"
                searchPlaceholder="搜索姓名 / 用户名"
              />
            </Field>
            <Field label="成本中心">
              <TextInput  value={form.cost_center || ''} onChange={e => setForm({ ...form, cost_center: e.target.value })} placeholder="例如：CC-RD" />
            </Field>
            <Field label="排序号">
              <NumberInput  type="number" value={form.sort_order ?? 0} onChange={e => setForm({ ...form, sort_order: e.target.value })} />
            </Field>
            <Field label="描述">
              <TextInput  value={form.description || ''} onChange={e => setForm({ ...form, description: e.target.value })} placeholder="组织职责说明" />
            </Field>
          </div>
        </Modal>
      ) : null}

      {detailId ? (
        <Modal
          title={d ? `组织详情 · ${d.name}` : '组织详情'}
          size={820}
          onClose={() => setDetailId('')}
          footer={<button type="button" className="btn btn-secondary" onClick={() => setDetailId('')}>关闭</button>}
        >
          {detail.error ? <ErrorBox error={detail.error} onRetry={detail.reload} updatedAt={detail.updatedAt} /> : detail.loading ? (
            <div className="fs-loading" role="status"><div className="spinner" /><span>加载中...</span></div>
          ) : d ? (
            <div className="fs-detail">
              <div className="od-detail-grid">
                <div className="od-detail-item"><span>编码</span><strong>{d.code}</strong></div>
                <div className="od-detail-item"><span>类型</span><strong>{(UNIT_TYPES[d.unit_type] || {}).label || d.unit_type}</strong></div>
                <div className="od-detail-item"><span>上级组织</span><strong>{d.parent_name || '-'}</strong></div>
                <div className="od-detail-item"><span>负责人</span><strong>{d.leader_name || '-'}</strong></div>
                <div className="od-detail-item"><span>成本中心</span><strong>{d.cost_center || '-'}</strong></div>
                <div className="od-detail-item"><span>状态</span><strong>{(STATUS_META[d.status] || {}).label || d.status}</strong></div>
                <div className="od-detail-item"><span>编制使用</span><strong>{d.headcount ? `${d.headcount.used_headcount ?? 0}/${d.headcount.approved_headcount ?? 0}（${d.headcount.usage_rate ?? 0}%）` : '-'}</strong></div>
                <div className="od-detail-item"><span>组织路径</span><strong>{d.path || '-'}</strong></div>
              </div>
              {d.description ? <p className="fs-detail-notes">{d.description}</p> : null}
              <h4 className="fs-detail-subtitle">岗位（{d.positions?.length || 0}）</h4>
              <Table
                rows={d.positions || []}
                empty="暂无岗位"
                columns={[
                  { key: 'code', title: '岗位编码', width: 120 },
                  { key: 'name', title: '岗位名称' },
                  { key: 'job_position_name', title: '对应职位' },
                  { key: 'headcount_limit', title: '编制', align: 'right' },
                ]}
              />
              <h4 className="fs-detail-subtitle">任职人员（{d.assignments?.length || 0}）</h4>
              <Table
                rows={d.assignments || []}
                empty="暂无任职"
                columns={[
                  { key: 'user_name', title: '姓名' },
                  { key: 'position_name', title: '岗位' },
                  { key: 'assignment_type', title: '任职类型', render: r => { const meta = ASSIGNMENT_TYPES[r.assignment_type] || { label: r.assignment_type, tone: 'neutral' }; return <Badge tone={meta.tone}>{meta.label}</Badge> } },
                  { key: 'is_primary', title: '主岗', render: r => r.is_primary ? <Badge tone="primary">主岗</Badge> : <Badge tone="neutral">兼任</Badge> },
                  { key: 'allocation_pct', title: '分配比例', align: 'right', render: r => `${r.allocation_pct ?? 0}%` },
                ]}
              />
              <h4 className="fs-detail-subtitle">变更历史</h4>
              <HistoryList rows={d.history || []} canManage={canManage} onRestore={restore} />
            </div>
          ) : null}
        </Modal>
      ) : null}
    </div>
  )
}
