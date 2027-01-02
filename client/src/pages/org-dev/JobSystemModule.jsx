import { useState } from 'react'
import { useQueryState } from '../../hooks/useQueryState'
import api from '../../utils/api'
import Modal from '../../components/ui/Modal'
import { notifyError, notifySuccess } from '../../utils/feedback'
import {
  Kpi, Section, Badge, useLoad, ErrorBox, Table, SubTabs, Field,
  STATUS_META, useCanManage, HistoryList, listOf,
} from './shared'
import { SelectInput, TextInput } from '../../components/ui/FormControls'

export default function JobSystemModule() {
  const canManage = useCanManage('job_system')
  const { values, setParams } = useQueryState({ tab: 'systems', system: '' })
  const tab = values.tab
  const systemFilter = values.system || ''
  const setTab = (next) => setParams({ tab: next }, { replace: false })
  const setSystem = (next) => setParams({ system: next || '' }, { replace: false })
  const [modal, setModal] = useState(null)
  const [form, setForm] = useState({})
  const [saving, setSaving] = useState(false)
  const [historyId, setHistoryId] = useState('')

  const systems = useLoad(() => api.get('/org-dev/job-systems'))
  const positions = useLoad(() => api.get('/org-dev/job-positions'))
  const standards = useLoad(() => api.get('/org-dev/standard-positions'))
  const history = useLoad(() => (historyId ? api.get(`/org-dev/job-positions/${historyId}/history`) : Promise.resolve(null)), [historyId])

  const reloadAll = () => { systems.reload(); positions.reload(); standards.reload(); if (historyId) history.reload() }
  const systemRows = listOf(systems.data)
  const positionRows = listOf(positions.data)
  const standardRows = listOf(standards.data)
  const filteredPositions = systemFilter ? positionRows.filter(row => row.job_system_id === systemFilter) : positionRows
  const selectedSystem = systemRows.find(row => row.id === systemFilter)

  const openSystemModal = (row = null) => {
    setForm(row ? { id: row.id, code: row.code, name: row.name, description: row.description || '', is_default: !!row.is_default } : { code: '', name: '', description: '', is_default: false })
    setModal('system')
  }

  const saveSystem = async () => {
    if (!form.code?.trim() || !form.name?.trim()) { notifyError(null, '请填写职位体系编码与名称'); return }
    setSaving(true)
    try {
      const payload = { code: form.code.trim(), name: form.name.trim(), description: form.description || null, is_default: !!form.is_default }
      if (form.id) {
        await api.put(`/org-dev/job-systems/${form.id}`, payload)
        notifySuccess('职位体系已更新')
      } else {
        await api.post('/org-dev/job-systems', payload)
        notifySuccess('职位体系已创建')
      }
      setModal(null)
      reloadAll()
    } catch (e) { notifyError(e, '保存失败') } finally { setSaving(false) }
  }

  const removeSystem = async (row) => {
    if (!window.confirm(`确定删除职位体系「${row.name}」吗？`)) return
    try {
      await api.delete(`/org-dev/job-systems/${row.id}`)
      notifySuccess('职位体系已删除')
      reloadAll()
    } catch (e) { notifyError(e, '删除失败') }
  }

  const openPositionModal = (row = null) => {
    setForm(row ? {
      id: row.id, code: row.code, name: row.name, job_system_id: row.job_system_id || '',
      level: row.level || '', description: row.description || '',
    } : { code: '', name: '', job_system_id: systemRows[0]?.id || '', level: '', description: '' })
    setModal('position')
  }

  const savePosition = async () => {
    if (!form.code?.trim() || !form.name?.trim()) { notifyError(null, '请填写职位编码与名称'); return }
    setSaving(true)
    try {
      const payload = {
        code: form.code.trim(), name: form.name.trim(), job_system_id: form.job_system_id || null,
        level: form.level || null, description: form.description || null,
      }
      if (form.id) {
        await api.put(`/org-dev/job-positions/${form.id}`, payload)
        notifySuccess('职位已更新')
      } else {
        await api.post('/org-dev/job-positions', payload)
        notifySuccess('职位已创建')
      }
      setModal(null)
      reloadAll()
    } catch (e) { notifyError(e, '保存失败') } finally { setSaving(false) }
  }

  const togglePosition = async (row) => {
    try {
      await api.post(`/org-dev/job-positions/${row.id}/${row.status === 'active' ? 'disable' : 'enable'}`, {})
      notifySuccess(row.status === 'active' ? '职位已禁用' : '职位已启用')
      reloadAll()
    } catch (e) { notifyError(e, '操作失败') }
  }

  const removePosition = async (row) => {
    if (!window.confirm(`确定删除职位「${row.name}」吗？`)) return
    try {
      await api.delete(`/org-dev/job-positions/${row.id}`)
      notifySuccess('职位已删除')
      reloadAll()
    } catch (e) { notifyError(e, '删除失败') }
  }

  const openStandardModal = (row = null) => {
    setForm(row ? {
      id: row.id, code: row.code, name: row.name, category: row.category || '',
      level: row.level || '', description: row.description || '',
    } : { code: '', name: '', category: '', level: '', description: '' })
    setModal('standard')
  }

  const saveStandard = async () => {
    if (!form.code?.trim() || !form.name?.trim()) { notifyError(null, '请填写标准岗位编码与名称'); return }
    setSaving(true)
    try {
      const payload = {
        code: form.code.trim(), name: form.name.trim(), category: form.category || null,
        level: form.level || null, description: form.description || null,
      }
      if (form.id) {
        await api.put(`/org-dev/standard-positions/${form.id}`, payload)
        notifySuccess('标准岗位已更新')
      } else {
        await api.post('/org-dev/standard-positions', payload)
        notifySuccess('标准岗位已创建')
      }
      setModal(null)
      reloadAll()
    } catch (e) { notifyError(e, '保存失败') } finally { setSaving(false) }
  }

  const removeStandard = async (row) => {
    if (!window.confirm(`确定删除标准岗位「${row.name}」吗？`)) return
    try {
      await api.delete(`/org-dev/standard-positions/${row.id}`)
      notifySuccess('标准岗位已删除')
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
        <Kpi label="职位体系" value={systemRows.length} hint="管理 / 专业 / 操作等序列" icon="fa-solid fa-layer-group" />
        <Kpi label="职位数量" value={positionRows.length} hint={`启用 ${positionRows.filter(p => p.status === 'active').length} 个`} icon="fa-solid fa-briefcase" tone="info" />
        <Kpi label="标准岗位" value={standardRows.length} hint="集团标准岗位画像" icon="fa-solid fa-address-card" tone="success" />
        <Kpi label="已配置岗位" value={positionRows.reduce((s, p) => s + (p.positions_count || 0), 0)} hint="职位关联的实际岗位数" icon="fa-solid fa-id-badge" tone="warning" />
      </div>

      <SubTabs
        active={tab}
        onChange={setTab}
        tabs={[
          { id: 'systems', label: '职位体系', icon: 'fa-solid fa-layer-group' },
          { id: 'positions', label: '职位', icon: 'fa-solid fa-briefcase' },
          { id: 'standards', label: '标准岗位', icon: 'fa-solid fa-address-card' },
        ]}
      />

      {tab === 'systems' ? (
        <Section
          title="职位体系"
          subtitle="定义管理、专业、操作等多套职位发展通道"
          actions={canManage ? <button type="button" className="btn btn-primary btn-sm" onClick={() => openSystemModal()}><i className="fa-solid fa-plus" /> 新增职位体系</button> : null}
        >
          {systems.error ? <ErrorBox error={systems.error} onRetry={systems.reload} updatedAt={systems.updatedAt} /> : (
            <Table
              loading={systems.loading}
              rows={systemRows}
              empty="暂无职位体系"
              columns={[
                { key: 'code', title: '编码', width: 120 },
                { key: 'name', title: '名称', render: r => <div><div style={{ fontWeight: 600 }}>{r.name}</div><div className="fs-muted">{r.description || '-'}</div></div> },
                { key: 'positions_count', title: '职位数', align: 'right' },
                { key: 'is_default', title: '默认', width: 80, render: r => r.is_default ? <Badge tone="primary">默认</Badge> : <span className="fs-muted">-</span> },
                { key: 'status', title: '状态', width: 80, render: r => { const st = STATUS_META[r.status] || { label: r.status, tone: 'neutral' }; return <Badge tone={st.tone}>{st.label}</Badge> } },
                { key: 'actions', title: '操作', width: 140, render: r => canManage ? (
                  <div className="fs-row-actions">
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => openSystemModal(r)}>编辑</button>
                    <button type="button" className="btn btn-danger btn-sm" onClick={() => removeSystem(r)}>删除</button>
                  </div>
                ) : <span className="fs-muted">只读</span> },
              ]}
            />
          )}
        </Section>
      ) : null}

      {tab === 'positions' ? (
        <div className="od-filter-layout">
          <aside className="card od-filter-tree" aria-label="按职位体系筛选职位">
            <div className="od-filter-title">职位体系</div>
            <button type="button" className={`od-filter-item ${!systemFilter ? 'active' : ''}`.trim()} onClick={() => setSystem('')} aria-pressed={!systemFilter}>
              <i className="fa-solid fa-layer-group" aria-hidden="true" />
              <span>全部体系</span>
              <span className="od-filter-count">{positionRows.length}</span>
            </button>
            {systemRows.map(item => (
              <button
                key={item.id}
                type="button"
                className={`od-filter-item ${systemFilter === item.id ? 'active' : ''}`.trim()}
                onClick={() => setSystem(systemFilter === item.id ? '' : item.id)}
                aria-pressed={systemFilter === item.id}
              >
                <i className="fa-solid fa-layer-group" aria-hidden="true" />
                <span>{item.name}</span>
                <span className="od-filter-count">{positionRows.filter(row => row.job_system_id === item.id).length}</span>
              </button>
            ))}
          </aside>
          <div className="od-filter-main">
        <Section
          title="职位管理"
          subtitle={selectedSystem ? `当前体系：${selectedSystem.name} · 共 ${filteredPositions.length} 个职位` : '维护职位、职级与所属职位体系'}
          actions={canManage ? <button type="button" className="btn btn-primary btn-sm" onClick={() => openPositionModal()}><i className="fa-solid fa-plus" /> 新增职位</button> : null}
        >
          {positions.error ? <ErrorBox error={positions.error} onRetry={positions.reload} updatedAt={positions.updatedAt} /> : (
            <Table
              loading={positions.loading}
              rows={filteredPositions}
              empty="暂无职位"
              columns={[
                { key: 'code', title: '职位编码', width: 130 },
                { key: 'name', title: '职位名称', render: r => <div><div style={{ fontWeight: 600 }}>{r.name}</div><div className="fs-muted">{r.description || '-'}</div></div> },
                { key: 'job_system_name', title: '职位体系', render: r => r.job_system_name || '-' },
                { key: 'level', title: '职级', width: 80, render: r => r.level ? <Badge tone="info">{r.level}</Badge> : '-' },
                { key: 'positions_count', title: '关联岗位', align: 'right' },
                { key: 'status', title: '状态', width: 80, render: r => { const st = STATUS_META[r.status] || { label: r.status, tone: 'neutral' }; return <Badge tone={st.tone}>{st.label}</Badge> } },
                { key: 'actions', title: '操作', width: 250, render: r => (
                  <div className="fs-row-actions">
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => setHistoryId(r.id)}>历史</button>
                    {canManage ? (
                      <>
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => openPositionModal(r)}>编辑</button>
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => togglePosition(r)}>{r.status === 'active' ? '禁用' : '启用'}</button>
                        <button type="button" className="btn btn-danger btn-sm" onClick={() => removePosition(r)}>删除</button>
                      </>
                    ) : null}
                  </div>
                ) },
              ]}
            />
          )}
        </Section>
          </div>
        </div>
      ) : null}

      {tab === 'standards' ? (
        <Section
          title="标准岗位"
          subtitle="集团标准岗位画像，用于组织与岗位快速复制"
          actions={canManage ? <button type="button" className="btn btn-primary btn-sm" onClick={() => openStandardModal()}><i className="fa-solid fa-plus" /> 新增标准岗位</button> : null}
        >
          {standards.error ? <ErrorBox error={standards.error} onRetry={standards.reload} updatedAt={standards.updatedAt} /> : (
            <Table
              loading={standards.loading}
              rows={standardRows}
              empty="暂无标准岗位"
              columns={[
                { key: 'code', title: '编码', width: 140 },
                { key: 'name', title: '标准岗位名称', render: r => <div><div style={{ fontWeight: 600 }}>{r.name}</div><div className="fs-muted">{r.description || '-'}</div></div> },
                { key: 'category', title: '岗位类别', width: 110, render: r => r.category || '-' },
                { key: 'level', title: '职级', width: 80, render: r => r.level ? <Badge tone="info">{r.level}</Badge> : '-' },
                { key: 'actions', title: '操作', width: 140, render: r => canManage ? (
                  <div className="fs-row-actions">
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => openStandardModal(r)}>编辑</button>
                    <button type="button" className="btn btn-danger btn-sm" onClick={() => removeStandard(r)}>删除</button>
                  </div>
                ) : <span className="fs-muted">只读</span> },
              ]}
            />
          )}
        </Section>
      ) : null}

      {modal === 'system' ? (
        <Modal
          title={form.id ? '编辑职位体系' : '新增职位体系'}
          onClose={() => setModal(null)}
          footer={(
            <>
              <button type="button" className="btn btn-secondary" onClick={() => setModal(null)}>取消</button>
              <button type="button" className="btn btn-primary" disabled={saving} onClick={saveSystem}>{saving ? '保存中...' : '保存'}</button>
            </>
          )}
        >
          <Field label="体系编码 *">
            <TextInput  value={form.code || ''} disabled={!!form.id} onChange={e => setForm({ ...form, code: e.target.value })} placeholder="例如：JS-TECH" />
          </Field>
          <Field label="体系名称 *">
            <TextInput  value={form.name || ''} onChange={e => setForm({ ...form, name: e.target.value })} placeholder="例如：技术序列" />
          </Field>
          <Field label="说明">
            <TextInput  value={form.description || ''} onChange={e => setForm({ ...form, description: e.target.value })} placeholder="体系说明" />
          </Field>
          <label className="od-checkbox-row">
            <input type="checkbox" checked={!!form.is_default} onChange={e => setForm({ ...form, is_default: e.target.checked })} />
            设为默认职位体系
          </label>
        </Modal>
      ) : null}

      {modal === 'position' ? (
        <Modal
          title={form.id ? '编辑职位' : '新增职位'}
          onClose={() => setModal(null)}
          footer={(
            <>
              <button type="button" className="btn btn-secondary" onClick={() => setModal(null)}>取消</button>
              <button type="button" className="btn btn-primary" disabled={saving} onClick={savePosition}>{saving ? '保存中...' : '保存'}</button>
            </>
          )}
        >
          <Field label="职位编码 *">
            <TextInput  value={form.code || ''} disabled={!!form.id} onChange={e => setForm({ ...form, code: e.target.value })} placeholder="例如：JP-TECH-LEAD" />
          </Field>
          <Field label="职位名称 *">
            <TextInput  value={form.name || ''} onChange={e => setForm({ ...form, name: e.target.value })} placeholder="例如：技术负责人" />
          </Field>
          <Field label="所属职位体系">
            <SelectInput  value={form.job_system_id || ''} onChange={e => setForm({ ...form, job_system_id: e.target.value })}>
              <option value="">请选择职位体系</option>
              {systemRows.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
            </SelectInput>
          </Field>
          <Field label="职级">
            <TextInput  value={form.level || ''} onChange={e => setForm({ ...form, level: e.target.value })} placeholder="例如：P6 / M3" />
          </Field>
          <Field label="职位说明">
            <TextInput  value={form.description || ''} onChange={e => setForm({ ...form, description: e.target.value })} placeholder="职位职责说明" />
          </Field>
        </Modal>
      ) : null}

      {modal === 'standard' ? (
        <Modal
          title={form.id ? '编辑标准岗位' : '新增标准岗位'}
          onClose={() => setModal(null)}
          footer={(
            <>
              <button type="button" className="btn btn-secondary" onClick={() => setModal(null)}>取消</button>
              <button type="button" className="btn btn-primary" disabled={saving} onClick={saveStandard}>{saving ? '保存中...' : '保存'}</button>
            </>
          )}
        >
          <Field label="标准岗位编码 *">
            <TextInput  value={form.code || ''} disabled={!!form.id} onChange={e => setForm({ ...form, code: e.target.value })} placeholder="例如：STD-TECH-LEAD" />
          </Field>
          <Field label="标准岗位名称 *">
            <TextInput  value={form.name || ''} onChange={e => setForm({ ...form, name: e.target.value })} placeholder="例如：标准技术负责人" />
          </Field>
          <Field label="岗位类别">
            <TextInput  value={form.category || ''} onChange={e => setForm({ ...form, category: e.target.value })} placeholder="例如：研发" />
          </Field>
          <Field label="职级">
            <TextInput  value={form.level || ''} onChange={e => setForm({ ...form, level: e.target.value })} placeholder="例如：P6" />
          </Field>
          <Field label="岗位画像说明">
            <TextInput  value={form.description || ''} onChange={e => setForm({ ...form, description: e.target.value })} placeholder="能力要求与职责说明" />
          </Field>
        </Modal>
      ) : null}

      {historyId ? (
        <Modal
          title="职位变更历史"
          size={620}
          onClose={() => setHistoryId('')}
          footer={<button type="button" className="btn btn-secondary" onClick={() => setHistoryId('')}>关闭</button>}
        >
          {history.error ? <ErrorBox error={history.error} onRetry={history.reload} updatedAt={history.updatedAt} /> : history.loading ? (
            <div className="fs-loading" role="status"><div className="spinner" /><span>加载历史...</span></div>
          ) : (
            <HistoryList rows={historyRows} canManage={canManage} onRestore={restore} />
          )}
        </Modal>
      ) : null}
    </div>
  )
}
