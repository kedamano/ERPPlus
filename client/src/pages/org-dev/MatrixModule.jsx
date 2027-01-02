import { useState } from 'react'
import { useQueryState } from '../../hooks/useQueryState'
import api from '../../utils/api'
import Modal from '../../components/ui/Modal'
import { notifyError, notifySuccess } from '../../utils/feedback'
import {
  Kpi, Section, Badge, useLoad, ErrorBox, Table, SubTabs, Field,
  ASSIGNMENT_TYPES, RELATION_TYPES, ROLE_LABELS, STATUS_META, SEVERITY_META, useCanManage, listOf,
} from './shared'
import { NumberInput, SearchInput, SelectInput, TextInput } from '../../components/ui/FormControls'

const CONFLICT_LABELS = {
  multiple_primary: '多主岗冲突',
  over_allocation: '分配比例超 100%',
  missing_primary: '缺少主岗',
  self_reporting: '自汇报',
  circular_reporting: '循环汇报',
  headcount_over_limit: '编制超编',
}

function MatrixGraph({ graph }) {
  const nodes = graph?.nodes || []
  const edges = graph?.edges || []
  const units = nodes.filter(n => n.type === 'unit')
  const users = nodes.filter(n => n.type === 'user')
  const width = 900
  const height = 620
  const padY = 44
  const unitX = 150
  const userX = 750
  const pos = {}
  units.forEach((n, i) => {
    pos[n.id] = { ...n, x: unitX, y: units.length === 1 ? height / 2 : padY + (i * (height - padY * 2)) / (units.length - 1) }
  })
  users.forEach((n, i) => {
    pos[n.id] = { ...n, x: userX, y: users.length === 1 ? height / 2 : padY + (i * (height - padY * 2)) / (users.length - 1) }
  })
  const edgeColor = (type) => {
    if (type === 'admin') return 'var(--primary)'
    if (type === 'project') return 'var(--warning)'
    if (type === 'team') return 'var(--success)'
    if (type === 'function') return 'var(--info)'
    if (type === 'solid') return 'var(--primary)'
    if (type === 'dotted') return 'var(--warning)'
    return 'var(--text-muted)'
  }
  return (
    <div className="od-graph-wrap">
      <svg className="od-graph-svg" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="矩阵关系图谱">
        {edges.map((e, i) => {
          const s = pos[e.source]
          const t = pos[e.target]
          if (!s || !t) return null
          const isRelation = s.type === 'user' && t.type === 'user'
          return (
            <line
              key={`e-${i}`}
              x1={s.x} y1={s.y} x2={t.x} y2={t.y}
              stroke={edgeColor(e.type)}
              strokeWidth={e.is_primary ? 2.4 : 1.4}
              strokeOpacity={e.is_primary ? 0.85 : 0.45}
              strokeDasharray={isRelation ? '6 4' : undefined}
            />
          )
        })}
        {Object.values(pos).map(n => (
          <g key={n.id}>
            <circle cx={n.x} cy={n.y} r={n.type === 'unit' ? 15 : 13} fill={n.type === 'unit' ? 'var(--primary)' : 'var(--success)'} opacity={0.9} />
            <text
              x={n.type === 'unit' ? n.x + 22 : n.x - 22}
              y={n.y + 4}
              textAnchor={n.type === 'unit' ? 'start' : 'end'}
              fontSize="11"
              fill="var(--text)"
            >
              {n.label}
            </text>
            <title>{n.label}</title>
          </g>
        ))}
      </svg>
      <div className="od-graph-legend">
        <span><i className="od-graph-dot" style={{ background: 'var(--primary)' }} /> 组织单元</span>
        <span><i className="od-graph-dot" style={{ background: 'var(--success)' }} /> 人员</span>
        <span><i className="od-graph-dot" style={{ background: 'var(--primary)' }} /> 行政 / 实线</span>
        <span><i className="od-graph-dot" style={{ background: 'var(--warning)' }} /> 项目 / 虚线</span>
        <span><i className="od-graph-dot" style={{ background: 'var(--success)' }} /> 工作组</span>
        <span>共 {nodes.length} 个节点 · {edges.length} 条关系</span>
      </div>
    </div>
  )
}

export default function MatrixModule() {
  const canManage = useCanManage('matrix')
  const { values, setParams } = useQueryState({ tab: 'assignments' })
  const tab = values.tab
  const setTab = (next) => setParams({ tab: next }, { replace: false })
  const [modal, setModal] = useState(null)
  const [form, setForm] = useState({})
  const [saving, setSaving] = useState(false)
  const [assignFilter, setAssignFilter] = useState({ keyword: '', assignment_type: '', status: 'active' })
  const [relationFilter, setRelationFilter] = useState({ relation_type: '', status: 'active' })

  const assignments = useLoad(() => api.get('/org-dev/matrix/assignments'))
  const relations = useLoad(() => api.get('/org-dev/matrix/relations'))
  const overview = useLoad(() => api.get('/org-dev/matrix/overview'))
  const conflicts = useLoad(() => api.get('/org-dev/matrix/conflicts'))
  const graph = useLoad(() => api.get('/org-dev/matrix/graph'))
  const units = useLoad(() => api.get('/org-dev/units'))
  const users = useLoad(() => api.get('/users', { params: { limit: 100 } }).then(listOf).catch(() => []))
  const positions = useLoad(() => api.get('/org-dev/positions'))

  const reloadAll = () => { assignments.reload(); relations.reload(); overview.reload(); conflicts.reload(); graph.reload() }
  const assignmentRows = listOf(assignments.data)
  const relationRows = listOf(relations.data)
  const overviewRows = listOf(overview.data)
  const conflictRows = listOf(conflicts.data)
  const unitList = listOf(units.data)
  const userList = listOf(users.data)
  const positionList = listOf(positions.data)
  const graphData = graph.data || { nodes: [], edges: [] }

  const filteredAssignments = assignmentRows.filter(r => {
    if (assignFilter.status && r.status !== assignFilter.status) return false
    if (assignFilter.assignment_type && r.assignment_type !== assignFilter.assignment_type) return false
    if (assignFilter.keyword) {
      const q = assignFilter.keyword.toLowerCase()
      return [r.user_name, r.org_unit_name, r.position_name, r.role].some(v => String(v || '').toLowerCase().includes(q))
    }
    return true
  })
  const filteredRelations = relationRows.filter(r => {
    if (relationFilter.status && r.status !== relationFilter.status) return false
    if (relationFilter.relation_type && r.relation_type !== relationFilter.relation_type) return false
    return true
  })

  const openAssignmentModal = (row = null) => {
    setForm(row ? {
      id: row.id, user_id: row.user_id, org_unit_id: row.org_unit_id, position_id: row.position_id || '',
      assignment_type: row.assignment_type, role: row.role || 'member', reporting_to_user_id: row.reporting_to_user_id || '',
      is_primary: !!row.is_primary, allocation_pct: row.allocation_pct ?? 100, counts_headcount: !!row.counts_headcount,
      matrix_line: row.matrix_line || 'solid', notes: row.notes || '',
    } : {
      user_id: '', org_unit_id: '', position_id: '', assignment_type: 'project', role: 'member',
      reporting_to_user_id: '', is_primary: false, allocation_pct: 20, counts_headcount: false,
      matrix_line: 'dotted', notes: '',
    })
    setModal('assignment')
  }

  const saveAssignment = async () => {
    if (!form.user_id || !form.org_unit_id) { notifyError(null, '请选择任职人员与任职组织'); return }
    const allocation = Number(form.allocation_pct)
    if (form.allocation_pct !== '' && form.allocation_pct != null && (!Number.isFinite(allocation) || allocation < 0 || allocation > 100)) { notifyError(null, '投入比例需在 0-100 之间'); return }
    setSaving(true)
    try {
      const payload = {
        user_id: form.user_id, org_unit_id: form.org_unit_id, position_id: form.position_id || null,
        assignment_type: form.assignment_type, role: form.role || 'member',
        reporting_to_user_id: form.reporting_to_user_id || null,
        is_primary: !!form.is_primary, allocation_pct: Number(form.allocation_pct) || 0,
        counts_headcount: !!form.counts_headcount, matrix_line: form.matrix_line || null, notes: form.notes || null,
      }
      if (form.id) {
        await api.put(`/org-dev/matrix/assignments/${form.id}`, payload)
        notifySuccess('任职记录已更新')
      } else {
        await api.post('/org-dev/matrix/assignments', payload)
        notifySuccess('任职记录已创建')
      }
      setModal(null)
      reloadAll()
    } catch (e) { notifyError(e, '保存失败') } finally { setSaving(false) }
  }

  const endAssignment = async (row) => {
    try {
      await api.post(`/org-dev/matrix/assignments/${row.id}/end`, {})
      notifySuccess('任职已结束')
      reloadAll()
    } catch (e) { notifyError(e, '操作失败') }
  }

  const removeAssignment = async (row) => {
    if (!window.confirm(`确定删除「${row.user_name}」在「${row.org_unit_name}」的任职记录吗？`)) return
    try {
      await api.delete(`/org-dev/matrix/assignments/${row.id}`)
      notifySuccess('任职记录已删除')
      reloadAll()
    } catch (e) { notifyError(e, '删除失败') }
  }

  const openRelationModal = (row = null) => {
    setForm(row ? {
      id: row.id, user_id: row.user_id, manager_user_id: row.manager_user_id,
      relation_type: row.relation_type, org_unit_id: row.org_unit_id || '', notes: row.notes || '',
    } : { user_id: '', manager_user_id: '', relation_type: 'dotted', org_unit_id: '', notes: '' })
    setModal('relation')
  }

  const saveRelation = async () => {
    if (!form.user_id || !form.manager_user_id) { notifyError(null, '请选择汇报人与汇报对象'); return }
    setSaving(true)
    try {
      const payload = {
        user_id: form.user_id, manager_user_id: form.manager_user_id, relation_type: form.relation_type,
        org_unit_id: form.org_unit_id || null, notes: form.notes || null,
      }
      if (form.id) {
        await api.put(`/org-dev/matrix/relations/${form.id}`, payload)
        notifySuccess('汇报关系已更新')
      } else {
        await api.post('/org-dev/matrix/relations', payload)
        notifySuccess('汇报关系已创建')
      }
      setModal(null)
      reloadAll()
    } catch (e) { notifyError(e, '保存失败') } finally { setSaving(false) }
  }

  const endRelation = async (row) => {
    try {
      await api.post(`/org-dev/matrix/relations/${row.id}/end`, {})
      notifySuccess('汇报关系已结束')
      reloadAll()
    } catch (e) { notifyError(e, '操作失败') }
  }

  const removeRelation = async (row) => {
    if (!window.confirm(`确定删除「${row.user_name} → ${row.manager_name}」的汇报关系吗？`)) return
    try {
      await api.delete(`/org-dev/matrix/relations/${row.id}`)
      notifySuccess('汇报关系已删除')
      reloadAll()
    } catch (e) { notifyError(e, '删除失败') }
  }

  const matrixAssignments = assignmentRows.filter(a => a.assignment_type !== 'admin' && a.status === 'active').length
  const activeRelations = relationRows.filter(r => r.status === 'active').length
  const highConflicts = conflictRows.filter(c => c.severity === 'high').length

  return (
    <div className="fs-module">
      <div className="fs-kpi-grid">
        <Kpi label="任职记录" value={assignmentRows.length} hint={`有效 ${assignmentRows.filter(a => a.status === 'active').length} 条`} icon="fa-solid fa-user-tie" />
        <Kpi label="矩阵任职" value={matrixAssignments} hint="项目 / 工作组 / 职能任职" icon="fa-solid fa-network-wired" tone="info" />
        <Kpi label="汇报关系" value={activeRelations} hint={`实线 ${relationRows.filter(r => r.relation_type === 'solid' && r.status === 'active').length} · 虚线 ${relationRows.filter(r => r.relation_type === 'dotted' && r.status === 'active').length}`} icon="fa-solid fa-arrows-turn-to-dots" tone="success" />
        <Kpi label="矩阵冲突" value={conflictRows.length} hint={`高风险 ${highConflicts} 项`} icon="fa-solid fa-triangle-exclamation" tone={conflictRows.length ? 'danger' : 'warning'} />
      </div>

      <SubTabs
        active={tab}
        onChange={setTab}
        tabs={[
          { id: 'assignments', label: '任职管理', icon: 'fa-solid fa-user-tie' },
          { id: 'relations', label: '汇报关系', icon: 'fa-solid fa-arrows-turn-to-dots' },
          { id: 'overview', label: '矩阵总览', icon: 'fa-solid fa-table-cells-large' },
          { id: 'conflicts', label: '冲突检测', icon: 'fa-solid fa-triangle-exclamation' },
          { id: 'graph', label: '矩阵图谱', icon: 'fa-solid fa-share-nodes' },
        ]}
      />

      {tab === 'assignments' ? (
        <Section
          title="多组织单元任职"
          subtitle="支持行政主岗、项目团队、工作组与职能任职；主岗唯一，分配比例可跨组织累计"
          actions={canManage ? <button type="button" className="btn btn-primary btn-sm" onClick={() => openAssignmentModal()}><i className="fa-solid fa-plus" /> 新增任职</button> : null}
        >
          <div className="fs-toolbar">
            <Field label="关键字">
              <SearchInput value={assignFilter.keyword} onChange={e => setAssignFilter({ ...assignFilter, keyword: e.target.value })} placeholder="姓名 / 组织 / 岗位" />
            </Field>
            <Field label="任职类型">
              <SelectInput  value={assignFilter.assignment_type} onChange={e => setAssignFilter({ ...assignFilter, assignment_type: e.target.value })}>
                <option value="">全部类型</option>
                {Object.entries(ASSIGNMENT_TYPES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
              </SelectInput>
            </Field>
            <Field label="状态">
              <SelectInput  value={assignFilter.status} onChange={e => setAssignFilter({ ...assignFilter, status: e.target.value })}>
                <option value="">全部状态</option>
                <option value="active">有效</option>
                <option value="ended">已结束</option>
              </SelectInput>
            </Field>
            <button type="button" className="btn btn-secondary btn-sm" onClick={assignments.reload} title="刷新任职数据" aria-label="刷新任职数据"><i className="fa-solid fa-rotate-right" /> 刷新任职数据</button>
          </div>
          {assignments.error ? <ErrorBox error={assignments.error} onRetry={assignments.reload} updatedAt={assignments.updatedAt} /> : (
            <Table
              loading={assignments.loading}
              rows={filteredAssignments}
              empty="暂无任职记录"
              columns={[
                { key: 'user_name', title: '人员', render: r => <div><div style={{ fontWeight: 600 }}>{r.user_name || '-'}</div><div className="fs-muted">{r.employee_no || r.username || '-'}</div></div> },
                { key: 'org_unit_name', title: '任职组织', render: r => <div><div>{r.org_unit_name || '-'}</div><div className="fs-muted">{r.position_name || '-'}</div></div> },
                { key: 'assignment_type', title: '类型', width: 100, render: r => { const meta = ASSIGNMENT_TYPES[r.assignment_type] || { label: r.assignment_type, tone: 'neutral' }; return <Badge tone={meta.tone}>{meta.label}</Badge> } },
                { key: 'role', title: '角色', width: 90, render: r => ROLE_LABELS[r.role] || r.role || '-' },
                { key: 'is_primary', title: '主岗', width: 80, render: r => r.is_primary ? <Badge tone="primary">主岗</Badge> : <Badge tone="neutral">兼任</Badge> },
                { key: 'allocation_pct', title: '分配比例', align: 'right', render: r => `${r.allocation_pct ?? 0}%` },
                { key: 'counts_headcount', title: '占编', width: 70, render: r => r.counts_headcount ? <Badge tone="warning">占编</Badge> : <span className="fs-muted">不占编</span> },
                { key: 'reporting_to_name', title: '汇报对象', render: r => r.reporting_to_name || '-' },
                { key: 'status', title: '状态', width: 80, render: r => { const st = STATUS_META[r.status] || { label: r.status, tone: 'neutral' }; return <Badge tone={st.tone}>{st.label}</Badge> } },
                { key: 'actions', title: '操作', width: 220, render: r => canManage ? (
                  <div className="fs-row-actions">
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => openAssignmentModal(r)}>编辑</button>
                    {r.status === 'active' ? <button type="button" className="btn btn-secondary btn-sm" onClick={() => endAssignment(r)}>结束</button> : null}
                    <button type="button" className="btn btn-danger btn-sm" onClick={() => removeAssignment(r)}>删除</button>
                  </div>
                ) : <span className="fs-muted">只读</span> },
              ]}
            />
          )}
        </Section>
      ) : null}

      {tab === 'relations' ? (
        <Section
          title="矩阵汇报关系"
          subtitle="维护实线、虚线、职能与项目汇报线，识别循环汇报与多头指挥"
          actions={canManage ? <button type="button" className="btn btn-primary btn-sm" onClick={() => openRelationModal()}><i className="fa-solid fa-plus" /> 新增汇报关系</button> : null}
        >
          <div className="fs-toolbar">
            <Field label="汇报类型">
              <SelectInput  value={relationFilter.relation_type} onChange={e => setRelationFilter({ ...relationFilter, relation_type: e.target.value })}>
                <option value="">全部类型</option>
                {Object.entries(RELATION_TYPES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
              </SelectInput>
            </Field>
            <Field label="状态">
              <SelectInput  value={relationFilter.status} onChange={e => setRelationFilter({ ...relationFilter, status: e.target.value })}>
                <option value="">全部状态</option>
                <option value="active">有效</option>
                <option value="ended">已结束</option>
              </SelectInput>
            </Field>
            <button type="button" className="btn btn-secondary btn-sm" onClick={relations.reload} title="刷新汇报关系" aria-label="刷新汇报关系"><i className="fa-solid fa-rotate-right" /> 刷新汇报关系</button>
          </div>
          {relations.error ? <ErrorBox error={relations.error} onRetry={relations.reload} updatedAt={relations.updatedAt} /> : (
            <Table
              loading={relations.loading}
              rows={filteredRelations}
              empty="暂无汇报关系"
              columns={[
                { key: 'user_name', title: '汇报人', render: r => <div><div style={{ fontWeight: 600 }}>{r.user_name || '-'}</div><div className="fs-muted">{r.org_unit_name || '-'}</div></div> },
                { key: 'manager_name', title: '汇报对象', render: r => r.manager_name || '-' },
                { key: 'relation_type', title: '汇报类型', width: 110, render: r => { const meta = RELATION_TYPES[r.relation_type] || { label: r.relation_type, tone: 'neutral' }; return <Badge tone={meta.tone}>{meta.label}</Badge> } },
                { key: 'notes', title: '说明', render: r => r.notes || '-' },
                { key: 'status', title: '状态', width: 80, render: r => { const st = STATUS_META[r.status] || { label: r.status, tone: 'neutral' }; return <Badge tone={st.tone}>{st.label}</Badge> } },
                { key: 'actions', title: '操作', width: 220, render: r => canManage ? (
                  <div className="fs-row-actions">
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => openRelationModal(r)}>编辑</button>
                    {r.status === 'active' ? <button type="button" className="btn btn-secondary btn-sm" onClick={() => endRelation(r)}>结束</button> : null}
                    <button type="button" className="btn btn-danger btn-sm" onClick={() => removeRelation(r)}>删除</button>
                  </div>
                ) : <span className="fs-muted">只读</span> },
              ]}
            />
          )}
        </Section>
      ) : null}

      {tab === 'overview' ? (
        <Section title="矩阵总览" subtitle="按人员汇总主岗、兼任组织、分配比例与汇报线">
          {overview.error ? <ErrorBox error={overview.error} onRetry={overview.reload} updatedAt={overview.updatedAt} /> : overview.loading ? (
            <div className="fs-loading" role="status"><div className="spinner" /><span>加载矩阵总览...</span></div>
          ) : overviewRows.length === 0 ? <div className="fs-empty" role="status"><i className="fa-solid fa-inbox" /><span>暂无矩阵任职</span></div> : (
            <div className="od-chart-grid">
              {overviewRows.map(u => (
                <div className="od-chart-card" key={u.id}>
                  <div className="od-chart-head">
                    <span className="od-tree-icon"><i className="fa-solid fa-user" aria-hidden="true" /></span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <h4>{u.full_name}</h4>
                      <div className="fs-muted">{u.username} · {u.department_name || '-'}</div>
                    </div>
                    <Badge tone={u.total_allocation_pct > 100 ? 'danger' : 'success'}>{u.total_allocation_pct ?? 0}%</Badge>
                  </div>
                  <div className="od-detail-grid">
                    <div className="od-detail-item"><span>主岗</span><strong>{u.primary_unit_name || '未设置'}</strong></div>
                    <div className="od-detail-item"><span>任职数</span><strong>{u.assignment_count ?? 0}</strong></div>
                    <div className="od-detail-item"><span>实线汇报</span><strong>{(u.solid_managers || []).join('、') || '-'}</strong></div>
                    <div className="od-detail-item"><span>虚线汇报</span><strong>{(u.dotted_managers || []).join('、') || '-'}</strong></div>
                  </div>
                  <div className="fs-tag-row">
                    {(u.assignments || []).map(a => (
                      <span className="fs-tag" key={a.id}>{a.org_unit_name} · {a.allocation_pct}%{a.is_primary ? ' · 主岗' : ''}</span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Section>
      ) : null}

      {tab === 'conflicts' ? (
        <Section
          title="矩阵冲突检测"
          subtitle="自动检测多主岗、分配超 100%、缺主岗、自汇报、循环汇报与编制超编"
          actions={<button type="button" className="btn btn-secondary btn-sm" onClick={conflicts.reload}><i className="fa-solid fa-rotate-right" /> 重新检测</button>}
        >
          {conflicts.error ? <ErrorBox error={conflicts.error} onRetry={conflicts.reload} updatedAt={conflicts.updatedAt} /> : conflicts.loading ? (
            <div className="fs-loading" role="status"><div className="spinner" /><span>检测中...</span></div>
          ) : (
            <>
              <div className="fs-tag-row">
                <Badge tone={conflictRows.length ? 'danger' : 'success'}>{conflictRows.length ? `发现 ${conflictRows.length} 项冲突` : '未发现冲突'}</Badge>
                <Badge tone="danger">高风险 {conflicts.data?.by_severity?.high ?? 0}</Badge>
                <Badge tone="warning">中风险 {conflicts.data?.by_severity?.medium ?? 0}</Badge>
              </div>
              {conflictRows.length === 0 ? <div className="fs-empty" role="status"><i className="fa-solid fa-circle-check" /><span>矩阵关系健康，暂无冲突</span></div> : (
                <div className="od-alert-list">
                  {conflictRows.map((c, idx) => {
                    const sev = SEVERITY_META[c.severity] || { label: c.severity, tone: 'neutral' }
                    return (
                      <div key={`${c.type}-${idx}`} className={`od-alert-item ${c.severity}`.trim()}>
                        <span className="od-alert-icon"><i className="fa-solid fa-triangle-exclamation" aria-hidden="true" /></span>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div className="od-alert-title">
                            {CONFLICT_LABELS[c.type] || c.type}
                            <span style={{ marginLeft: 8 }}><Badge tone={sev.tone}>{sev.label}</Badge></span>
                          </div>
                          <div className="od-alert-detail">{c.message}</div>
                          {c.detail ? (
                            <div className="fs-muted" style={{ marginTop: 4 }}>
                              {Array.isArray(c.detail) ? c.detail.join('、') : typeof c.detail === 'object' ? JSON.stringify(c.detail) : c.detail}
                            </div>
                          ) : null}
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </>
          )}
        </Section>
      ) : null}

      {tab === 'graph' ? (
        <Section title="矩阵关系图谱" subtitle="左侧为组织单元，右侧为人员；连线展示任职与汇报关系">
          {graph.error ? <ErrorBox error={graph.error} onRetry={graph.reload} updatedAt={graph.updatedAt} /> : graph.loading ? (
            <div className="fs-loading" role="status"><div className="spinner" /><span>加载图谱...</span></div>
          ) : (
            <MatrixGraph graph={graphData} />
          )}
        </Section>
      ) : null}

      {modal === 'assignment' ? (
        <Modal
          title={form.id ? '编辑任职记录' : '新增任职记录'}
          size={640}
          onClose={() => setModal(null)}
          footer={(
            <>
              <button type="button" className="btn btn-secondary" onClick={() => setModal(null)}>取消</button>
              <button type="button" className="btn btn-primary" disabled={saving} onClick={saveAssignment}>{saving ? '保存中...' : '保存'}</button>
            </>
          )}
        >
          <div className="fs-form-grid">
            <Field label="任职人员 *">
              <SelectInput  value={form.user_id || ''} onChange={e => setForm({ ...form, user_id: e.target.value })}>
                <option value="">请选择人员</option>
                {userList.map(u => <option key={u.id} value={u.id}>{u.full_name || u.username}</option>)}
              </SelectInput>
            </Field>
            <Field label="任职组织 *">
              <SelectInput  value={form.org_unit_id || ''} onChange={e => setForm({ ...form, org_unit_id: e.target.value })}>
                <option value="">请选择组织</option>
                {unitList.map(u => <option key={u.id} value={u.id}>{u.name}（{u.code}）</option>)}
              </SelectInput>
            </Field>
            <Field label="任职岗位">
              <SelectInput  value={form.position_id || ''} onChange={e => setForm({ ...form, position_id: e.target.value })}>
                <option value="">不指定岗位</option>
                {positionList.map(p => <option key={p.id} value={p.id}>{p.name}（{p.code}）</option>)}
              </SelectInput>
            </Field>
            <Field label="任职类型">
              <SelectInput  value={form.assignment_type || 'project'} onChange={e => setForm({ ...form, assignment_type: e.target.value })}>
                {Object.entries(ASSIGNMENT_TYPES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
              </SelectInput>
            </Field>
            <Field label="角色">
              <SelectInput value={form.role || 'member'} onChange={e => setForm({ ...form, role: e.target.value })}>
                {Object.entries(ROLE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </SelectInput>
            </Field>
            <Field label="汇报对象">
              <SelectInput  value={form.reporting_to_user_id || ''} onChange={e => setForm({ ...form, reporting_to_user_id: e.target.value })}>
                <option value="">无</option>
                {userList.filter(u => u.id !== form.user_id).map(u => <option key={u.id} value={u.id}>{u.full_name || u.username}</option>)}
              </SelectInput>
            </Field>
            <Field label="分配比例（%）">
              <NumberInput  type="number" min="1" max="100" value={form.allocation_pct ?? 100} onChange={e => setForm({ ...form, allocation_pct: e.target.value })} />
            </Field>
            <Field label="矩阵汇报线">
              <SelectInput  value={form.matrix_line || 'solid'} onChange={e => setForm({ ...form, matrix_line: e.target.value })}>
                {Object.entries(RELATION_TYPES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
              </SelectInput>
            </Field>
            <Field label="备注">
              <TextInput  value={form.notes || ''} onChange={e => setForm({ ...form, notes: e.target.value })} placeholder="任职说明" />
            </Field>
          </div>
          <div className="fs-row-actions" style={{ marginTop: 10 }}>
            <label className="od-checkbox-row">
              <input type="checkbox" checked={!!form.is_primary} onChange={e => setForm({ ...form, is_primary: e.target.checked })} />
              设为主岗（自动取消该人员其他主岗）
            </label>
            <label className="od-checkbox-row">
              <input type="checkbox" checked={!!form.counts_headcount} onChange={e => setForm({ ...form, counts_headcount: e.target.checked })} />
              占用组织编制
            </label>
          </div>
        </Modal>
      ) : null}

      {modal === 'relation' ? (
        <Modal
          title={form.id ? '编辑汇报关系' : '新增汇报关系'}
          size={560}
          onClose={() => setModal(null)}
          footer={(
            <>
              <button type="button" className="btn btn-secondary" onClick={() => setModal(null)}>取消</button>
              <button type="button" className="btn btn-primary" disabled={saving} onClick={saveRelation}>{saving ? '保存中...' : '保存'}</button>
            </>
          )}
        >
          <Field label="汇报人 *">
            <SelectInput  value={form.user_id || ''} onChange={e => setForm({ ...form, user_id: e.target.value })}>
              <option value="">请选择汇报人</option>
              {userList.map(u => <option key={u.id} value={u.id}>{u.full_name || u.username}</option>)}
            </SelectInput>
          </Field>
          <Field label="汇报对象 *">
            <SelectInput  value={form.manager_user_id || ''} onChange={e => setForm({ ...form, manager_user_id: e.target.value })}>
              <option value="">请选择汇报对象</option>
              {userList.filter(u => u.id !== form.user_id).map(u => <option key={u.id} value={u.id}>{u.full_name || u.username}</option>)}
            </SelectInput>
          </Field>
          <Field label="汇报类型">
            <SelectInput  value={form.relation_type || 'dotted'} onChange={e => setForm({ ...form, relation_type: e.target.value })}>
              {Object.entries(RELATION_TYPES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </SelectInput>
          </Field>
          <Field label="关联组织">
            <SelectInput  value={form.org_unit_id || ''} onChange={e => setForm({ ...form, org_unit_id: e.target.value })}>
              <option value="">不关联组织</option>
              {unitList.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
            </SelectInput>
          </Field>
          <Field label="说明">
            <TextInput  value={form.notes || ''} onChange={e => setForm({ ...form, notes: e.target.value })} placeholder="汇报关系说明" />
          </Field>
        </Modal>
      ) : null}
    </div>
  )
}
