import { useState } from 'react'
import { useQueryState } from '../../hooks/useQueryState'
import api from '../../utils/api'
import Modal from '../../components/ui/Modal'
import { notifyError, notifySuccess } from '../../utils/feedback'
import {
  Kpi, Section, Badge, useLoad, ErrorBox, Table, SubTabs, Field,
  STATUS_META, useCanManage, HistoryList, listOf, formatDateTime,
} from './shared'
import { SelectInput, TextArea, TextInput } from '../../components/ui/FormControls'

const DEFAULT_PAYLOAD = JSON.stringify({
  units: [{ code: 'NEW-CENTER', name: '新业务中心', unit_type: 'department', description: '新业务中心', children: [] }],
  positions: [{ code: 'NEW-MGR', name: '中心负责人', job_position_code: 'JP-FIN-MGR', org_unit_code: 'NEW-CENTER', headcount_limit: 1 }],
}, null, 2)

export default function TemplatesModule() {
  const canManage = useCanManage('templates')
  const { values, setParams } = useQueryState({ tab: 'library', type: '' })
  const tab = values.tab
  const typeFilter = values.type || ''
  const setTab = (next) => setParams({ tab: next }, { replace: false })
  const setType = (next) => setParams({ type: next || '' }, { replace: false })
  const [modal, setModal] = useState(null)
  const [form, setForm] = useState({})
  const [applyTarget, setApplyTarget] = useState(null)
  const [applyForm, setApplyForm] = useState({})
  const [saving, setSaving] = useState(false)
  const [historyId, setHistoryId] = useState('')
  const [previewTemplate, setPreviewTemplate] = useState(null)

  const templates = useLoad(() => api.get('/org-dev/templates'))
  const usage = useLoad(() => api.get('/org-dev/templates/usage'))
  const units = useLoad(() => api.get('/org-dev/units'))
  const history = useLoad(() => (historyId ? api.get(`/org-dev/templates/${historyId}/history`) : Promise.resolve(null)), [historyId])

  const reloadAll = () => { templates.reload(); usage.reload(); if (historyId) history.reload() }
  const rows = listOf(templates.data)
  const unitList = listOf(units.data)
  const usageTemplates = usage.data?.templates || []
  const usages = usage.data?.usages || []
  const orgCount = rows.filter(r => r.type === 'org').length
  const posCount = rows.filter(r => r.type === 'position').length
  const totalUsage = rows.reduce((s, r) => s + (Number(r.usage_count) || 0), 0)
  const filteredRows = typeFilter ? rows.filter(row => row.type === typeFilter) : rows

  const openCreate = () => {
    setForm({ code: '', name: '', type: 'org', description: '', payloadText: DEFAULT_PAYLOAD })
    setModal('form')
  }

  const openEdit = (row) => {
    setForm({
      id: row.id, code: row.code, name: row.name, type: row.type,
      description: row.description || '', payloadText: JSON.stringify(row.payload || {}, null, 2),
    })
    setModal('form')
  }

  const save = async () => {
    if (!form.code?.trim() || !form.name?.trim()) { notifyError(null, '请填写模板编码与名称'); return }
    let payload = {}
    try { payload = JSON.parse(form.payloadText || '{}') } catch { notifyError(null, '模板内容不是合法 JSON'); return }
    setSaving(true)
    try {
      const body = { code: form.code.trim(), name: form.name.trim(), type: form.type, description: form.description || null, payload }
      if (form.id) {
        await api.put(`/org-dev/templates/${form.id}`, body)
        notifySuccess('模板已更新')
      } else {
        await api.post('/org-dev/templates', body)
        notifySuccess('模板已创建')
      }
      setModal(null)
      reloadAll()
    } catch (e) { notifyError(e, '保存失败') } finally { setSaving(false) }
  }

  const openApply = (row) => {
    setApplyTarget(row)
    setApplyForm({ parent_id: '', org_unit_id: '', code_prefix: '', name_prefix: '', notes: '' })
    setModal('apply')
  }

  const applyTemplate = async () => {
    if (!applyTarget) return
    if (applyTarget.type !== 'org' && !applyForm.org_unit_id) { notifyError(null, '请选择目标组织'); return }
    setSaving(true)
    try {
      const res = await api.post(`/org-dev/templates/${applyTarget.id}/apply`, {
        parent_id: applyForm.parent_id || null,
        org_unit_id: applyForm.org_unit_id || null,
        code_prefix: applyForm.code_prefix || null,
        name_prefix: applyForm.name_prefix || null,
        notes: applyForm.notes || null,
      })
      notifySuccess(res?.message || '模板应用成功')
      setModal(null)
      setApplyTarget(null)
      reloadAll()
    } catch (e) { notifyError(e, '应用失败') } finally { setSaving(false) }
  }

  const remove = async (row) => {
    if (!window.confirm(`确定删除模板「${row.name}」吗？`)) return
    try {
      await api.delete(`/org-dev/templates/${row.id}`)
      notifySuccess('模板已删除')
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
        <Kpi label="模板总数" value={rows.length} hint={`组织模板 ${orgCount} · 岗位模板 ${posCount}`} icon="fa-solid fa-cubes" />
        <Kpi label="组织模板" value={orgCount} hint="一键复制标准组织架构" icon="fa-solid fa-sitemap" tone="info" />
        <Kpi label="岗位模板" value={posCount} hint="一键复制标准岗位配置" icon="fa-solid fa-id-badge" tone="success" />
        <Kpi label="累计应用" value={totalUsage} hint="模板被应用次数" icon="fa-solid fa-wand-magic-sparkles" tone="warning" />
      </div>

      <SubTabs
        active={tab}
        onChange={setTab}
        tabs={[
          { id: 'library', label: '模板库', icon: 'fa-solid fa-cubes' },
          { id: 'usage', label: '使用统计', icon: 'fa-solid fa-chart-column' },
        ]}
      />

      {tab === 'library' ? (
        <Section
          title="组织与岗位样板间"
          subtitle="沉淀标准组织架构与岗位配置，快速复制到新组织"
          actions={canManage ? <button type="button" className="btn btn-primary btn-sm" onClick={openCreate}><i className="fa-solid fa-plus" /> 新增模板</button> : null}
        >
          <div className="fs-toolbar" role="group" aria-label="按模板类型分组">
            <button type="button" className={`btn btn-sm ${!typeFilter ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setType('')} aria-pressed={!typeFilter}>全部模板 {rows.length}</button>
            <button type="button" className={`btn btn-sm ${typeFilter === 'org' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setType('org')} aria-pressed={typeFilter === 'org'}>组织模板 {orgCount}</button>
            <button type="button" className={`btn btn-sm ${typeFilter === 'position' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setType('position')} aria-pressed={typeFilter === 'position'}>岗位模板 {posCount}</button>
          </div>
          {templates.error ? <ErrorBox error={templates.error} onRetry={templates.reload} updatedAt={templates.updatedAt} /> : (
            <Table
              loading={templates.loading}
              rows={filteredRows}
              empty="暂无模板"
              columns={[
                { key: 'code', title: '模板编码', width: 140 },
                { key: 'name', title: '模板名称', render: r => <div><button type="button" onClick={() => setPreviewTemplate(r)} style={{ border: 'none', background: 'none', padding: 0, color: 'var(--primary)', fontWeight: 600, cursor: 'pointer', textAlign: 'left' }} title="查看模板结构与历史">{r.name}</button><div className="fs-muted">{r.description || '-'}</div></div> },
                { key: 'type', title: '类型', width: 100, render: r => <Badge tone={r.type === 'org' ? 'primary' : 'info'}>{r.type === 'org' ? '组织模板' : '岗位模板'}</Badge> },
                { key: 'payload', title: '内容', render: r => (
                  <div className="fs-tag-row">
                    <span className="fs-tag">{(r.payload?.units || []).length} 个组织</span>
                    <span className="fs-tag">{(r.payload?.positions || []).length} 个岗位</span>
                  </div>
                ) },
                { key: 'usage_count', title: '应用次数', align: 'right' },
                { key: 'status', title: '状态', width: 80, render: r => { const st = STATUS_META[r.status] || { label: r.status, tone: 'neutral' }; return <Badge tone={st.tone}>{st.label}</Badge> } },
                { key: 'actions', title: '操作', width: 280, render: r => (
                  <div className="fs-row-actions">
                    {canManage ? <button type="button" className="btn btn-primary btn-sm" onClick={() => openApply(r)}>应用</button> : null}
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => setHistoryId(r.id)}>历史</button>
                    {canManage ? (
                      <>
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => openEdit(r)}>编辑</button>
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

      {tab === 'usage' ? (
        <div className="fs-module">
          <Section title="模板使用统计" subtitle="按模板汇总应用次数与创建的组织/岗位数量">
            {usage.error ? <ErrorBox error={usage.error} onRetry={usage.reload} updatedAt={usage.updatedAt} /> : (
              <Table
                loading={usage.loading}
                rows={usageTemplates}
                empty="暂无使用统计"
                columns={[
                  { key: 'code', title: '模板编码', width: 140 },
                  { key: 'name', title: '模板名称' },
                  { key: 'type', title: '类型', width: 100, render: r => <Badge tone={r.type === 'org' ? 'primary' : 'info'}>{r.type === 'org' ? '组织模板' : '岗位模板'}</Badge> },
                  { key: 'usage_count', title: '应用次数', align: 'right' },
                  { key: 'usage_records', title: '使用记录', align: 'right' },
                  { key: 'total_units_created', title: '创建组织', align: 'right' },
                  { key: 'total_positions_created', title: '创建岗位', align: 'right' },
                ]}
              />
            )}
          </Section>
          <Section title="应用记录" subtitle="最近 50 次模板应用明细">
            {usage.error ? <ErrorBox error={usage.error} onRetry={usage.reload} updatedAt={usage.updatedAt} /> : (
              <Table
                loading={usage.loading}
                rows={usages}
                empty="暂无应用记录"
                columns={[
                  { key: 'created_at', title: '应用时间', width: 150, render: r => formatDateTime(r.created_at) },
                  { key: 'template_name', title: '模板', render: r => <div><div style={{ fontWeight: 600 }}>{r.template_name}</div><div className="fs-muted">{r.template_code}</div></div> },
                  { key: 'applied_by_name', title: '操作人', render: r => r.applied_by_name || '-' },
                  { key: 'created_units', title: '创建组织', align: 'right' },
                  { key: 'created_positions', title: '创建岗位', align: 'right' },
                  { key: 'notes', title: '备注', render: r => r.notes || '-' },
                ]}
              />
            )}
          </Section>
        </div>
      ) : null}

      {modal === 'form' ? (
        <Modal
          title={form.id ? '编辑模板' : '新增模板'}
          size={680}
          onClose={() => setModal(null)}
          footer={(
            <>
              <button type="button" className="btn btn-secondary" onClick={() => setModal(null)}>取消</button>
              <button type="button" className="btn btn-primary" disabled={saving} onClick={save}>{saving ? '保存中...' : '保存'}</button>
            </>
          )}
        >
          <div className="fs-form-grid">
            <Field label="模板编码 *">
              <TextInput  value={form.code || ''} disabled={!!form.id} onChange={e => setForm({ ...form, code: e.target.value })} placeholder="例如：TPL-ORG-SALES" />
            </Field>
            <Field label="模板名称 *">
              <TextInput  value={form.name || ''} onChange={e => setForm({ ...form, name: e.target.value })} placeholder="例如：区域销售组织模板" />
            </Field>
            <Field label="模板类型">
              <SelectInput  value={form.type || 'org'} onChange={e => setForm({ ...form, type: e.target.value })}>
                <option value="org">组织模板</option>
                <option value="position">岗位模板</option>
              </SelectInput>
            </Field>
            <Field label="模板说明">
              <TextInput  value={form.description || ''} onChange={e => setForm({ ...form, description: e.target.value })} placeholder="模板适用场景" />
            </Field>
            <Field label="模板内容（JSON）" hint="units 为组织节点，positions 为岗位配置；支持 children 嵌套">
              <TextArea  rows={12} value={form.payloadText || '{}'} onChange={e => setForm({ ...form, payloadText: e.target.value })} style={{ fontFamily: 'ui-monospace, monospace', fontSize: 12 }} />
            </Field>
          </div>
        </Modal>
      ) : null}

      {modal === 'apply' && applyTarget ? (
        <Modal
          title={`应用模板 · ${applyTarget.name}`}
          size={560}
          onClose={() => { setModal(null); setApplyTarget(null) }}
          footer={(
            <>
              <button type="button" className="btn btn-secondary" onClick={() => { setModal(null); setApplyTarget(null) }}>取消</button>
              <button type="button" className="btn btn-primary" disabled={saving} onClick={applyTemplate}>{saving ? '应用中...' : '确认应用'}</button>
            </>
          )}
        >
          <p className="fs-detail-notes">
            {applyTarget.type === 'org' ? '将在指定上级组织下创建模板中的组织与岗位。' : '将在指定组织下创建模板中的岗位。'}
          </p>
          {applyTarget.type === 'org' ? (
            <Field label="上级组织">
              <SelectInput  value={applyForm.parent_id || ''} onChange={e => setApplyForm({ ...applyForm, parent_id: e.target.value })}>
                <option value="">无（顶级组织）</option>
                {unitList.map(u => <option key={u.id} value={u.id}>{u.name}（{u.code}）</option>)}
              </SelectInput>
            </Field>
          ) : (
            <Field label="目标组织">
              <SelectInput  value={applyForm.org_unit_id || ''} onChange={e => setApplyForm({ ...applyForm, org_unit_id: e.target.value })}>
                <option value="">请选择组织</option>
                {unitList.map(u => <option key={u.id} value={u.id}>{u.name}（{u.code}）</option>)}
              </SelectInput>
            </Field>
          )}
          <Field label="编码前缀" hint="用于避免与现有组织/岗位编码冲突">
            <TextInput  value={applyForm.code_prefix || ''} onChange={e => setApplyForm({ ...applyForm, code_prefix: e.target.value })} placeholder="例如：2026A" />
          </Field>
          <Field label="名称前缀">
            <TextInput  value={applyForm.name_prefix || ''} onChange={e => setApplyForm({ ...applyForm, name_prefix: e.target.value })} placeholder="例如：华东-" />
          </Field>
          <Field label="备注">
            <TextInput  value={applyForm.notes || ''} onChange={e => setApplyForm({ ...applyForm, notes: e.target.value })} placeholder="应用说明" />
          </Field>
        </Modal>
      ) : null}

      {previewTemplate ? (
        <Modal
          title={`模板预览 · ${previewTemplate.name}`}
          size={680}
          onClose={() => setPreviewTemplate(null)}
          footer={(
            <>
              <button type="button" className="btn btn-secondary" onClick={() => { setHistoryId(previewTemplate.id); setPreviewTemplate(null) }}>查看变更历史</button>
              <button type="button" className="btn btn-secondary" onClick={() => setPreviewTemplate(null)}>关闭</button>
            </>
          )}
        >
          <div className="od-detail-grid">
            <div><span>模板编码</span><strong>{previewTemplate.code}</strong></div>
            <div><span>模板类型</span><strong>{previewTemplate.type === 'org' ? '组织模板' : '岗位模板'}</strong></div>
            <div><span>应用次数</span><strong>{previewTemplate.usage_count ?? 0} 次</strong></div>
            <div><span>状态</span><strong>{(STATUS_META[previewTemplate.status] || {}).label || previewTemplate.status || '-'}</strong></div>
          </div>
          <p className="fs-muted" style={{ marginTop: 10 }}>{previewTemplate.description || '暂无说明'}</p>
          <h4 className="fs-detail-subtitle">模板结构</h4>
          <pre className="od-json-preview">{JSON.stringify(previewTemplate.payload || {}, null, 2)}</pre>
          <p className="fs-muted">预览不会创建组织或岗位；如需应用，请关闭后在模板行点击“应用”。</p>
        </Modal>
      ) : null}

      {historyId ? (
        <Modal
          title="模板变更历史"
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
