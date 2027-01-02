import { useState } from 'react'
import api from '../../utils/api'
import Modal from '../../components/ui/Modal'
import { notifyError, notifySuccess } from '../../utils/feedback'
import {
  Kpi, Section, Badge, useLoad, ErrorBox, Table, SubTabs, Field,
  STATUS_META, useCanManage, HistoryList, listOf,
} from './shared'
import { NumberInput, SelectInput, TextInput } from '../../components/ui/FormControls'

function PositionNode({ node, depth = 0 }) {
  return (
    <div className="od-tree-node">
      <div className="od-tree-card" style={{ cursor: 'default' }}>
        <span className="od-tree-icon"><i className="fa-solid fa-id-badge" aria-hidden="true" /></span>
        <div className="od-tree-main">
          <div className="od-tree-title">
            {node.name}
            <Badge tone={node.status === 'active' ? 'success' : 'neutral'}>{node.status === 'active' ? '启用' : '停用'}</Badge>
            {node.job_level ? <Badge tone="info">{node.job_level}</Badge> : null}
          </div>
          <div className="od-tree-meta">
            {node.code} · {node.org_unit_name || '未归属组织'}
            {node.job_position_name ? ` · ${node.job_position_name}` : ''}
          </div>
        </div>
        <div className="od-tree-stats">
          <span><i className="fa-solid fa-user-group" /> {node.headcount_used ?? 0}/{node.headcount_limit ?? 0}</span>
        </div>
      </div>
      {node.children?.length ? (
        <div className="od-tree-children">
          {node.children.map(child => <PositionNode key={child.id} node={child} depth={depth + 1} />)}
        </div>
      ) : null}
    </div>
  )
}

export default function PositionsModule() {
  const canManage = useCanManage('positions')
  const [tab, setTab] = useState('list')
  const [keyword, setKeyword] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [modal, setModal] = useState(null)
  const [form, setForm] = useState({})
  const [saving, setSaving] = useState(false)
  const [historyId, setHistoryId] = useState('')

  const positions = useLoad(() => api.get('/org-dev/positions'))
  const tree = useLoad(() => api.get('/org-dev/positions/reporting-tree'))
  const units = useLoad(() => api.get('/org-dev/units'))
  const jobPositions = useLoad(() => api.get('/org-dev/job-positions'))
  const history = useLoad(() => (historyId ? api.get(`/org-dev/positions/${historyId}/history`) : Promise.resolve(null)), [historyId])

  const reloadAll = () => { positions.reload(); tree.reload(); if (historyId) history.reload() }
  const rows = listOf(positions.data)
  const filtered = rows.filter(r => {
    if (statusFilter && r.status !== statusFilter) return false
    if (!keyword) return true
    const q = keyword.toLowerCase()
    return [r.code, r.name, r.org_unit_name, r.job_position_name, r.job_level].some(v => String(v || '').toLowerCase().includes(q))
  })
  const unitList = listOf(units.data)
  const jobList = listOf(jobPositions.data)
  const treeRoots = listOf(tree.data)
  const activeCount = rows.filter(r => r.status === 'active').length
  const totalLimit = rows.reduce((s, r) => s + (Number(r.headcount_limit) || 0), 0)
  const totalUsed = rows.reduce((s, r) => s + (Number(r.headcount_used) || 0), 0)

  const openCreate = () => {
    setForm({ code: '', name: '', org_unit_id: '', job_position_id: '', reports_to_position_id: '', headcount_limit: 1, description: '' })
    setModal('form')
  }

  const openEdit = (row) => {
    setForm({
      id: row.id, code: row.code, name: row.name, org_unit_id: row.org_unit_id || '',
      job_position_id: row.job_position_id || '', reports_to_position_id: row.reports_to_position_id || '',
      headcount_limit: row.headcount_limit ?? 0, description: row.description || '',
    })
    setModal('form')
  }

  const save = async () => {
    if (!form.code?.trim() || !form.name?.trim()) { notifyError(null, '请填写岗位编码与名称'); return }
    const headcountLimit = Number(form.headcount_limit)
    if (!Number.isFinite(headcountLimit) || headcountLimit < 0) { notifyError(null, '编制上限必须为不小于 0 的数字'); return }
    setSaving(true)
    try {
      const payload = {
        code: form.code.trim(), name: form.name.trim(),
        org_unit_id: form.org_unit_id || null, job_position_id: form.job_position_id || null,
        reports_to_position_id: form.reports_to_position_id || null,
        headcount_limit: Number(form.headcount_limit) || 0, description: form.description || null,
      }
      if (form.id) {
        await api.put(`/org-dev/positions/${form.id}`, payload)
        notifySuccess('岗位已更新')
      } else {
        await api.post('/org-dev/positions', payload)
        notifySuccess('岗位已创建')
      }
      setModal(null)
      reloadAll()
    } catch (e) { notifyError(e, '保存失败') } finally { setSaving(false) }
  }

  const toggleStatus = async (row) => {
    try {
      await api.post(`/org-dev/positions/${row.id}/${row.status === 'active' ? 'disable' : 'enable'}`, {})
      notifySuccess(row.status === 'active' ? '岗位已停用' : '岗位已启用')
      reloadAll()
    } catch (e) { notifyError(e, '操作失败') }
  }

  const remove = async (row) => {
    if (!window.confirm(`确定删除岗位「${row.name}」吗？`)) return
    try {
      await api.delete(`/org-dev/positions/${row.id}`)
      notifySuccess('岗位已删除')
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

  const historyRows = history.data?.data || []

  return (
    <div className="fs-module">
      <div className="fs-kpi-grid">
        <Kpi label="岗位总数" value={rows.length} hint={`在用 ${activeCount} 个`} icon="fa-solid fa-id-badge" />
        <Kpi label="岗位编制合计" value={totalLimit} hint="各岗位编制上限之和" icon="fa-solid fa-gauge-high" tone="info" />
        <Kpi label="在岗人数" value={totalUsed} hint={`岗位满编率 ${totalLimit ? Math.round((totalUsed / totalLimit) * 100) : 0}%`} icon="fa-solid fa-user-group" tone="success" />
        <Kpi label="空缺岗位" value={rows.filter(r => r.status === 'active' && (r.headcount_used || 0) === 0).length} hint="尚无在岗人员的岗位" icon="fa-solid fa-user-slash" tone="warning" />
      </div>

      <SubTabs
        active={tab}
        onChange={setTab}
        tabs={[
          { id: 'list', label: '岗位列表', icon: 'fa-solid fa-list' },
          { id: 'tree', label: '汇报关系树', icon: 'fa-solid fa-sitemap' },
        ]}
      />

      {tab === 'list' ? (
        <Section
          title="岗位设置"
          subtitle="维护岗位、所属组织、对应职位、汇报关系与岗位编制"
          actions={canManage ? <button type="button" className="btn btn-primary btn-sm" onClick={openCreate}><i className="fa-solid fa-plus" /> 新增岗位</button> : null}
        >
          <div className="fs-toolbar">
            <Field label="关键字">
              <TextInput  value={keyword} onChange={e => setKeyword(e.target.value)} placeholder="编码 / 名称 / 组织 / 职位" />
            </Field>
            <Field label="状态">
              <SelectInput  value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
                <option value="">全部状态</option>
                <option value="active">启用</option>
                <option value="inactive">停用</option>
              </SelectInput>
            </Field>
            <button type="button" className="btn btn-secondary btn-sm" onClick={positions.reload}><i className="fa-solid fa-rotate-right" /> 刷新</button>
          </div>
          {positions.error ? <ErrorBox error={positions.error} onRetry={positions.reload} /> : (
            <Table
              loading={positions.loading}
              rows={filtered}
              empty="暂无岗位"
              columns={[
                { key: 'code', title: '岗位编码', width: 120 },
                { key: 'name', title: '岗位名称', render: r => <div><div style={{ fontWeight: 600 }}>{r.name}</div><div className="fs-muted">{r.description || '-'}</div></div> },
                { key: 'org_unit_name', title: '所属组织', render: r => r.org_unit_name || '-' },
                { key: 'job_position_name', title: '对应职位', render: r => r.job_position_name ? `${r.job_position_name}${r.job_level ? ` · ${r.job_level}` : ''}` : '-' },
                { key: 'reports_to_name', title: '汇报岗位', render: r => r.reports_to_name || '-' },
                { key: 'headcount', title: '在岗/编制', align: 'right', render: r => `${r.headcount_used ?? 0}/${r.headcount_limit ?? 0}` },
                { key: 'status', title: '状态', width: 80, render: r => { const st = STATUS_META[r.status] || { label: r.status, tone: 'neutral' }; return <Badge tone={st.tone}>{st.label}</Badge> } },
                { key: 'actions', title: '操作', width: 250, render: r => (
                  <div className="fs-row-actions">
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => setHistoryId(r.id)}>历史</button>
                    {canManage ? (
                      <>
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => openEdit(r)}>编辑</button>
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => toggleStatus(r)}>{r.status === 'active' ? '停用' : '启用'}</button>
                        <button type="button" className="btn btn-danger btn-sm" onClick={() => remove(r)}>删除</button>
                      </>
                    ) : null}
                  </div>
                ) },
              ]}
            />
          )}
        </Section>
      ) : null}

      {tab === 'tree' ? (
        <Section title="岗位汇报关系树" subtitle="按汇报关系展示岗位层级与在岗/编制情况">
          {tree.error ? <ErrorBox error={tree.error} onRetry={tree.reload} /> : tree.loading ? (
            <div className="fs-loading" role="status"><div className="spinner" /><span>加载汇报关系...</span></div>
          ) : treeRoots.length === 0 ? <div className="fs-empty" role="status"><i className="fa-solid fa-inbox" /><span>暂无岗位</span></div> : (
            <div className="od-tree">
              {treeRoots.map(root => <PositionNode key={root.id} node={root} />)}
            </div>
          )}
        </Section>
      ) : null}

      {modal === 'form' ? (
        <Modal
          title={form.id ? '编辑岗位' : '新增岗位'}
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
            <Field label="岗位编码 *">
              <TextInput  value={form.code || ''} disabled={!!form.id} onChange={e => setForm({ ...form, code: e.target.value })} placeholder="例如：POS-RD-LEAD" />
            </Field>
            <Field label="岗位名称 *">
              <TextInput  value={form.name || ''} onChange={e => setForm({ ...form, name: e.target.value })} placeholder="例如：研发组长" />
            </Field>
            <Field label="所属组织">
              <SelectInput  value={form.org_unit_id || ''} onChange={e => setForm({ ...form, org_unit_id: e.target.value })}>
                <option value="">请选择组织</option>
                {unitList.map(u => <option key={u.id} value={u.id}>{u.name}（{u.code}）</option>)}
              </SelectInput>
            </Field>
            <Field label="对应职位">
              <SelectInput  value={form.job_position_id || ''} onChange={e => setForm({ ...form, job_position_id: e.target.value })}>
                <option value="">请选择职位</option>
                {jobList.map(j => <option key={j.id} value={j.id}>{j.name}（{j.level || '-'}）</option>)}
              </SelectInput>
            </Field>
            <Field label="汇报岗位">
              <SelectInput  value={form.reports_to_position_id || ''} onChange={e => setForm({ ...form, reports_to_position_id: e.target.value })}>
                <option value="">无（顶级岗位）</option>
                {rows.filter(p => p.id !== form.id).map(p => <option key={p.id} value={p.id}>{p.name}（{p.code}）</option>)}
              </SelectInput>
            </Field>
            <Field label="岗位编制">
              <NumberInput  type="number" value={form.headcount_limit ?? 0} onChange={e => setForm({ ...form, headcount_limit: e.target.value })} />
            </Field>
            <Field label="岗位职责">
              <TextInput  value={form.description || ''} onChange={e => setForm({ ...form, description: e.target.value })} placeholder="岗位职责说明" />
            </Field>
          </div>
        </Modal>
      ) : null}

      {historyId ? (
        <Modal
          title="岗位变更历史"
          size={620}
          onClose={() => setHistoryId('')}
          footer={<button type="button" className="btn btn-secondary" onClick={() => setHistoryId('')}>关闭</button>}
        >
          {history.error ? <ErrorBox error={history.error} onRetry={history.reload} /> : history.loading ? (
            <div className="fs-loading" role="status"><div className="spinner" /><span>加载历史...</span></div>
          ) : (
            <HistoryList rows={historyRows} canManage={canManage} onRestore={restore} />
          )}
        </Modal>
      ) : null}
    </div>
  )
}
