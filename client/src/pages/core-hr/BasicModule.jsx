import { useMemo, useState } from 'react'
import { useQueryState } from '../../hooks/useQueryState'
import api from '../../utils/api'
import { notifyError, notifySuccess } from '../../utils/feedback'
import { Kpi, Section, useLoad, ErrorBox, Table, Field, Loading, SubTabs, Badge } from '../finance-suite/shared'
import { Modal, FormGrid, CONFIG_TYPES } from './shared'
import { NumberInput, SelectInput, TextInput } from '../../components/ui/FormControls'

const EMPTY = { config_type: 'employment_type', code: '', name: '', description: '', enabled: true, sort_order: 0 }

export default function BasicModule({ onNavigate }) {
  const { values, setParams } = useQueryState({ tab: 'configs', type: '' })
  const tab = values.tab
  const typeFilter = values.type || ''
  const setTab = (next) => setParams({ tab: next }, { replace: false })
  const setType = (next) => setParams({ type: next || '' }, { replace: false })
  const configs = useLoad(() => api.get('/core-hr/basic/configs'))
  const outputs = useLoad(() => api.get('/core-hr/basic/outputs'))
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState(null)
  const [form, setForm] = useState(EMPTY)
  const [saving, setSaving] = useState(false)

  const all = configs.data?.data || []
  const types = configs.data?.types || CONFIG_TYPES
  const summary = configs.data?.summary || {}
  const rows = useMemo(() => all.filter(c => !typeFilter || c.config_type === typeFilter), [all, typeFilter])
  const out = outputs.data || {}

  const openCreate = () => { setEditing(null); setForm(EMPTY); setFormOpen(true) }
  const openEdit = (row) => {
    setEditing(row)
    setForm({ config_type: row.config_type, code: row.code, name: row.name, description: row.description || '', enabled: !!row.enabled, sort_order: row.sort_order || 0 })
    setFormOpen(true)
  }

  const save = async () => {
    if (!form.code.trim() || !form.name.trim()) { notifyError('配置编码与名称不能为空'); return }
    setSaving(true)
    try {
      if (editing) {
        await api.put(`/core-hr/basic/configs/${editing.id}`, form)
        notifySuccess('基础配置已更新')
      } else {
        await api.post('/core-hr/basic/configs', form)
        notifySuccess('基础配置创建成功')
      }
      setFormOpen(false)
      configs.reload()
    } catch (e) { notifyError(e, '保存基础配置失败') } finally { setSaving(false) }
  }

  const remove = async (row) => {
    if (!window.confirm(`确定删除基础配置「${row.name || row.code || ''}」吗？`)) return
    try {
      await api.delete(`/core-hr/basic/configs/${row.id}`)
      notifySuccess('基础配置已删除')
      configs.reload()
    } catch (e) { notifyError(e, '删除基础配置失败') }
  }

  if (configs.loading && !configs.data) return <Loading text="加载人事基础服务..." />
  if (configs.error && !configs.data) return <ErrorBox error={configs.error} onRetry={configs.reload} updatedAt={configs.updatedAt} />

  return (
    <div className="fs-module">
      {configs.error ? <ErrorBox error={configs.error} onRetry={configs.reload} updatedAt={configs.updatedAt} /> : null}
      <SubTabs
        active={tab}
        onChange={setTab}
        tabs={[
          { id: 'configs', label: '基础配置', icon: 'fa-solid fa-sliders' },
          { id: 'outputs', label: '业务输出', icon: 'fa-solid fa-diagram-project' },
        ]}
      />

      {tab === 'configs' ? (
        <div className="od-filter-layout">
          <aside className="card od-filter-tree" aria-label="按配置类型筛选">
            <div className="od-filter-title">配置类型</div>
            <button type="button" className={`od-filter-item ${!typeFilter ? 'active' : ''}`.trim()} onClick={() => setType('')} aria-pressed={!typeFilter}>
              <i className="fa-solid fa-sliders" aria-hidden="true" />
              <span>全部类型</span>
              <span className="od-filter-count">{all.length}</span>
            </button>
            {Object.entries(types).map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={`od-filter-item ${typeFilter === key ? 'active' : ''}`.trim()}
                onClick={() => setType(typeFilter === key ? '' : key)}
                aria-pressed={typeFilter === key}
              >
                <i className="fa-solid fa-sliders" aria-hidden="true" />
                <span>{label}</span>
                <span className="od-filter-count">{all.filter(c => c.config_type === key).length}</span>
              </button>
            ))}
          </aside>
          <div className="od-filter-main">
        <>
          <div className="fs-kpi-grid">
            <Kpi label="配置项总数" value={all.length} hint="人事业务基础配置" icon="fa-solid fa-sliders" />
            <Kpi label="配置类型" value={Object.keys(types).length} hint="组织 / 用工 / 视图 / 电子签" icon="fa-solid fa-layer-group" tone="info" />
            <Kpi label="用工关系类型" value={summary.employment_type ?? 0} hint="雇员 / 实习生 / 非雇员" icon="fa-solid fa-user-group" tone="success" />
            <Kpi label="多视图方案" value={summary.view_scheme ?? 0} hint="全员 / 在职 / 试用期视图" icon="fa-solid fa-table-columns" tone="warning" />
          </div>
          <Section
            title="人事业务基础服务"
            subtitle={typeFilter ? `当前类型：${types[typeFilter] || typeFilter} · 共 ${rows.length} 项` : '人事管理组织、法律实体、用人单位、用工关系、任职状态、国家地区、员工组、多视图与电子签署配置'}
            actions={<button type="button" className="btn btn-primary btn-sm" onClick={openCreate}><i className="fa-solid fa-plus" /> 新增配置</button>}
          >
            <Table
              rows={rows}
              empty="暂无基础配置"
              columns={[
                { key: 'config_type', title: '配置类型', render: r => types[r.config_type] || r.config_type },
                { key: 'code', title: '编码', render: r => <span style={{ fontWeight: 600 }}>{r.code}</span> },
                { key: 'name', title: '名称' },
                { key: 'description', title: '说明', render: r => r.description || '-' },
                { key: 'enabled', title: '状态', render: r => <Badge tone={r.enabled ? 'success' : 'neutral'}>{r.enabled ? '启用' : '停用'}</Badge> },
                { key: 'sort_order', title: '排序', align: 'right', render: r => r.sort_order ?? 0 },
                {
                  key: 'actions', title: '操作', render: r => (
                    <div className="fs-row-actions">
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => openEdit(r)}>编辑</button>
                      <button type="button" className="btn btn-danger btn-sm" onClick={() => remove(r)}>删除</button>
                    </div>
                  ),
                },
              ]}
            />
          </Section>
        </>
          </div>
        </div>
      ) : null}

      {tab === 'outputs' ? (
        <>
          <div className="fs-kpi-grid">
            <Kpi label="业务输出模块" value={out.total ?? 0} hint="与 HR 其他模块协同" icon="fa-solid fa-diagram-project" />
            <Kpi label="合同模板" value={out.templates_count ?? 0} hint="劳动合同与协议模板" icon="fa-solid fa-file-lines" tone="info" />
            <Kpi label="基础配置" value={out.configs_count ?? 0} hint="人事基础服务配置项" icon="fa-solid fa-sliders" tone="success" />
            <Kpi label="协同模块" value={(out.modules || []).length} hint="工时假勤 / 薪资 / 人才 / 绩效 / 培训 / 内部应聘" icon="fa-solid fa-handshake-angle" tone="warning" />
          </div>
          <Section title="业务输出" subtitle="核心人力云向工时假勤、薪资发放、人才发展、绩效、培训与内部应聘输出基础数据">
            {outputs.error ? <ErrorBox error={outputs.error} onRetry={outputs.reload} updatedAt={outputs.updatedAt} /> : outputs.loading ? <Loading text="加载业务输出..." /> : (
              <div className="chr-output-grid">
                {(out.modules || []).map(m => (
                  <div className="chr-output-card" key={m.key}>
                    <div className="chr-output-head">
                      <span className="chr-output-icon"><i className="fa-solid fa-cubes" aria-hidden="true" /></span>
                      <div>
                        <h4>{m.name}</h4>
                        <p>{m.description}</p>
                      </div>
                      <strong>{m.count ?? 0}</strong>
                    </div>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => onNavigate?.(m.route || '/hr')}>前往模块</button>
                  </div>
                ))}
              </div>
            )}
          </Section>
        </>
      ) : null}

      {formOpen ? (
        <Modal
          title={editing ? '编辑基础配置' : '新增基础配置'}
          onClose={() => setFormOpen(false)}
          footer={<><button type="button" className="btn btn-secondary" onClick={() => setFormOpen(false)}>取消</button><button type="button" className="btn btn-primary" disabled={saving} onClick={save}>保存</button></>}
        >
          <FormGrid>
            <Field label="配置类型">
              <SelectInput  value={form.config_type} disabled={!!editing} onChange={e => setForm({ ...form, config_type: e.target.value })}>
                {Object.entries(types).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </SelectInput>
            </Field>
            <Field label="编码 *"><TextInput  value={form.code} disabled={!!editing} onChange={e => setForm({ ...form, code: e.target.value })} /></Field>
            <Field label="名称 *"><TextInput  value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} /></Field>
            <Field label="排序"><NumberInput type="number"  value={form.sort_order} onChange={e => setForm({ ...form, sort_order: e.target.value })} /></Field>
            <Field label="状态">
              <SelectInput  value={form.enabled ? '1' : '0'} onChange={e => setForm({ ...form, enabled: e.target.value === '1' })}>
                <option value="1">启用</option>
                <option value="0">停用</option>
              </SelectInput>
            </Field>
            <Field label="说明"><TextInput  value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} /></Field>
          </FormGrid>
        </Modal>
      ) : null}
    </div>
  )
}
