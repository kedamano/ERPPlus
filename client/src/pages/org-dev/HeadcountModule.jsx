import { useEffect, useState } from 'react'
import api from '../../utils/api'
import Modal from '../../components/ui/Modal'
import { notifyError, notifySuccess } from '../../utils/feedback'
import {
  Kpi, Section, Badge, useLoad, ErrorBox, Table, SubTabs, Field,
  UNIT_TYPES, STATUS_META, RULE_TYPES, useCanManage, listOf, headcountMeta, headcountTotalsMeta,
} from './shared'
import { NumberInput, SearchInput, SelectInput, TextArea, TextInput } from '../../components/ui/FormControls'
import { useQueryState } from '../../hooks/useQueryState'

const currentYear = new Date().getFullYear()

export default function HeadcountModule() {
  const canManage = useCanManage('headcount')
  const { values, setParams } = useQueryState({ tab: 'usage', year: currentYear })
  const tab = values.tab
  const year = Number(values.year) || currentYear
  const [yearInput, setYearInput] = useState(String(year))
  const [keyword, setKeyword] = useState('')
  const [modal, setModal] = useState(null)
  const [form, setForm] = useState({})
  const [saving, setSaving] = useState(false)

  useEffect(() => { setYearInput(String(year)) }, [year])

  const overview = useLoad(() => api.get('/org-dev/headcount/overview', { params: { year } }), [year], { cacheKey: `org-dev:headcount:overview:${year}` })
  const plans = useLoad(() => api.get('/org-dev/headcount/plans', { params: { year } }), [year], { cacheKey: `org-dev:headcount:plans:${year}` })
  const rules = useLoad(() => api.get('/org-dev/headcount/rules'), [], { cacheKey: 'org-dev:headcount:rules' })
  const units = useLoad(() => api.get('/org-dev/units'), [], { cacheKey: 'org-dev:units' })

  const setTab = (next) => setParams({ tab: next }, { replace: false })
  const setYear = (next) => setParams({ year: next }, { replace: false })

  const reloadAll = () => { overview.reload(); plans.reload(); rules.reload() }
  const unitList = listOf(units.data)
  const usageRows = (overview.data?.rows || []).filter(r => {
    if (!keyword) return true
    const q = keyword.toLowerCase()
    return [r.org_unit_name, r.code].some(v => String(v || '').toLowerCase().includes(q))
  })
  const planRows = listOf(plans.data)
  const ruleRows = listOf(rules.data)
  const totals = overview.data?.totals || {}
  const totalMeta = headcountTotalsMeta(totals, overview.data?.rows || [])

  const openPlanModal = (row = null) => {
    setForm(row ? {
      id: row.id, org_unit_id: row.org_unit_id, year: row.year,
      planned_headcount: row.planned_headcount, approved_headcount: row.approved_headcount, notes: row.notes || '',
    } : { org_unit_id: '', year, planned_headcount: 0, approved_headcount: 0, notes: '' })
    setModal('plan')
  }

  const applyYearInput = () => {
    const next = Number(yearInput)
    if (Number.isInteger(next) && next >= 2000 && next <= 2100) {
      setYear(next)
      setYearInput(String(next))
    } else {
      setYearInput(String(year))
    }
  }

  const savePlan = async () => {
    if (!form.org_unit_id) { notifyError(null, '请选择组织单元'); return }
    const planned = Number(form.planned_headcount)
    const approved = Number(form.approved_headcount)
    if (!Number.isFinite(planned) || !Number.isFinite(approved) || planned < 0 || approved < 0) { notifyError(null, '编制人数必须为不小于 0 的数字'); return }
    if (approved > planned) { notifyError(null, '已批准编制不能超过计划编制'); return }
    setSaving(true)
    try {
      const payload = {
        org_unit_id: form.org_unit_id, year: Number(form.year) || currentYear,
        planned_headcount: Number(form.planned_headcount) || 0,
        approved_headcount: Number(form.approved_headcount) || 0,
        notes: form.notes || null,
      }
      if (form.id) {
        await api.put(`/org-dev/headcount/plans/${form.id}`, payload)
        notifySuccess('编制计划已更新')
      } else {
        await api.post('/org-dev/headcount/plans', payload)
        notifySuccess('编制计划已保存')
      }
      setModal(null)
      reloadAll()
    } catch (e) { notifyError(e, '保存失败') } finally { setSaving(false) }
  }

  const approvePlan = async (row) => {
    try {
      await api.post(`/org-dev/headcount/plans/${row.id}/approve`, {})
      notifySuccess('编制计划已审批')
      reloadAll()
    } catch (e) { notifyError(e, '审批失败') }
  }

  const openRuleModal = (row = null) => {
    setForm(row ? {
      id: row.id, name: row.name, rule_type: row.rule_type, org_unit_id: row.org_unit_id || '',
      max_occupancy: row.max_occupancy ?? 0, enabled: !!row.enabled, description: row.description || '',
      conditionText: JSON.stringify(row.condition || {}, null, 2),
    } : {
      name: '', rule_type: 'control_strategy', org_unit_id: '', max_occupancy: 0,
      enabled: true, description: '', conditionText: '{}',
    })
    setModal('rule')
  }

  const saveRule = async () => {
    if (!form.name?.trim()) { notifyError(null, '请填写规则名称'); return }
    const maxOccupancy = Number(form.max_occupancy)
    if (!Number.isFinite(maxOccupancy) || maxOccupancy < 0) { notifyError(null, '最大占用人数必须为不小于 0 的数字'); return }
    let condition = {}
    try { condition = JSON.parse(form.conditionText || '{}') } catch { notifyError(null, '规则条件不是合法 JSON'); return }
    setSaving(true)
    try {
      const payload = {
        name: form.name.trim(), rule_type: form.rule_type, org_unit_id: form.org_unit_id || null,
        max_occupancy: Number(form.max_occupancy) || 0, enabled: !!form.enabled,
        description: form.description || null, condition,
      }
      if (form.id) {
        await api.put(`/org-dev/headcount/rules/${form.id}`, payload)
        notifySuccess('编制规则已更新')
      } else {
        await api.post('/org-dev/headcount/rules', payload)
        notifySuccess('编制规则已创建')
      }
      setModal(null)
      reloadAll()
    } catch (e) { notifyError(e, '保存失败') } finally { setSaving(false) }
  }

  const removeRule = async (row) => {
    if (!window.confirm(`确定删除编制规则「${row.name}」吗？`)) return
    try {
      await api.delete(`/org-dev/headcount/rules/${row.id}`)
      notifySuccess('编制规则已删除')
      reloadAll()
    } catch (e) { notifyError(e, '删除失败') }
  }

  return (
    <div className="fs-module">
      <div className="fs-kpi-grid">
        <Kpi label="计划编制" value={totalMeta.hasPlan ? (totals.planned_headcount ?? 0) : '—'} hint={totalMeta.hasPlan ? `${year} 年度计划` : '尚未制定年度编制计划'} icon="fa-solid fa-clipboard-list" />
        <Kpi label="批准编制" value={totalMeta.approvedDisplay} hint={totalMeta.hasPlan ? `可用 ${totalMeta.availableDisplay}` : '尚未制定编制计划'} icon="fa-solid fa-circle-check" tone="info" />
        <Kpi label="已用编制" value={totals.used_headcount ?? 0} hint="占编任职人数（独立展示）" icon="fa-solid fa-user-group" tone="success" />
        <Kpi label="编制利用率" value={totalMeta.usageDisplay} hint={totalMeta.hasDenominator ? `超编组织 ${totalMeta.overLimitUnits} 个` : `${totalMeta.usageReason}；超编组织 ${totalMeta.overLimitUnits} 个`} icon="fa-solid fa-gauge-high" tone={totalMeta.overLimitUnits ? 'danger' : 'warning'} />
      </div>

      <SubTabs
        active={tab}
        onChange={setTab}
        tabs={[
          { id: 'usage', label: '编制总览', icon: 'fa-solid fa-chart-simple' },
          { id: 'plans', label: '编制计划', icon: 'fa-solid fa-clipboard-list' },
          { id: 'rules', label: '编制规则', icon: 'fa-solid fa-scale-balanced' },
        ]}
      />

      {tab === 'usage' ? (
        <Section
          title="编制使用情况"
          subtitle={`${year} 年度 · 按组织展示计划、批准、已用与使用率`}
          actions={(
            <div className="fs-row-actions">
              <SearchInput style={{ width: 180 }} value={keyword} onChange={e => setKeyword(e.target.value)} placeholder="筛选当前范围内的组织" aria-label="筛选当前范围内的组织" />
              <button type="button" className="btn btn-secondary btn-sm" onClick={overview.reload} title="刷新当前表格" aria-label="刷新当前表格"><i className="fa-solid fa-rotate-right" /> 刷新当前表格</button>
            </div>
          )}
        >
          {overview.error ? <ErrorBox error={overview.error} onRetry={overview.reload} updatedAt={overview.updatedAt} /> : null}
          {overview.error && !overview.data ? null : (
            <Table
              loading={overview.loading}
              rows={usageRows}
              empty="暂无编制数据"
              columns={[
                { key: 'org_unit_name', title: '组织单元', render: r => (
                  <div>
                    <div style={{ fontWeight: 600 }}>{r.org_unit_name}</div>
                    <div className="fs-muted">{r.code} · {(UNIT_TYPES[r.unit_type] || {}).label || r.unit_type}</div>
                  </div>
                ) },
                { key: 'planned_headcount', title: '计划', align: 'right', render: r => headcountMeta(r).plannedDisplay },
                { key: 'approved_headcount', title: '批准', align: 'right', render: r => headcountMeta(r).approvedDisplay },
                { key: 'used_headcount', title: '已用', align: 'right', render: r => r.used_headcount ?? 0 },
                { key: 'available_headcount', title: '可用', align: 'right', render: r => { const meta = headcountMeta(r); return <span style={{ color: meta.hasPlan && meta.available < 0 ? 'var(--danger)' : undefined }}>{meta.availableDisplay}</span> } },
                { key: 'usage_rate', title: '使用率', width: 190, render: r => {
                  const meta = headcountMeta(r)
                  if (!meta.hasDenominator) return <div className="fs-muted" title={meta.usageReason}><span>—</span><div style={{ fontSize: 11 }}>{meta.usageReason}</div></div>
                  return (
                    <div className="od-progress-label">
                      <div className="od-progress"><div className={`od-progress-bar ${r.over_limit ? 'danger' : r.usage_rate >= 90 ? 'warning' : ''}`.trim()} style={{ width: `${Math.max(0, Math.min(100, Number(r.usage_rate) || 0))}%` }} /></div>
                      <span>{meta.usageDisplay}</span>
                    </div>
                  )
                } },
                { key: 'status', title: '状态', width: 100, render: r => { const meta = headcountMeta(r); return <Badge tone={meta.tone}>{meta.label}</Badge> } },
                { key: 'rules', title: '适用规则', render: r => (r.rules || []).length ? (
                  <div className="fs-tag-row">{r.rules.map(rule => <span className="fs-tag" key={rule.id}>{rule.name}</span>)}</div>
                ) : <span className="fs-muted">-</span> },
              ]}
            />
          )}
        </Section>
      ) : null}

      {tab === 'plans' ? (
        <Section
          title="年度编制计划"
          subtitle={`${year} 年度 · 支持新增、调整与审批`}
          actions={(
            <div className="fs-row-actions">
              <NumberInput
                type="number"
                style={{ width: 100 }}
                value={yearInput}
                onChange={e => setYearInput(e.target.value)}
                onBlur={applyYearInput}
                onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); applyYearInput() } }}
                aria-label="编制年度"
              />
              {canManage ? <button type="button" className="btn btn-primary btn-sm" onClick={() => openPlanModal()}><i className="fa-solid fa-plus" /> 新增编制计划</button> : null}
            </div>
          )}
        >
          {plans.error ? <ErrorBox error={plans.error} onRetry={plans.reload} updatedAt={plans.updatedAt} /> : null}
          {plans.error && !plans.data ? null : (
            <Table
              loading={plans.loading}
              rows={planRows}
              empty="暂无编制计划"
              columns={[
                { key: 'org_unit_name', title: '组织单元', render: r => <div><div style={{ fontWeight: 600 }}>{r.org_unit_name}</div><div className="fs-muted">{r.org_unit_code}</div></div> },
                { key: 'year', title: '年度', width: 80 },
                { key: 'planned_headcount', title: '计划编制', align: 'right' },
                { key: 'approved_headcount', title: '批准编制', align: 'right' },
                { key: 'used_headcount', title: '已用', align: 'right' },
                { key: 'available_headcount', title: '可用', align: 'right', render: r => <span style={{ color: r.available_headcount < 0 ? 'var(--danger)' : undefined }}>{r.available_headcount}</span> },
                { key: 'status', title: '状态', width: 90, render: r => { const st = STATUS_META[r.status] || { label: r.status, tone: 'neutral' }; return <Badge tone={st.tone}>{st.label}</Badge> } },
                { key: 'actions', title: '操作', width: 160, render: r => canManage ? (
                  <div className="fs-row-actions">
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => openPlanModal(r)}>编辑</button>
                    {r.status !== 'approved' ? <button type="button" className="btn btn-primary btn-sm" onClick={() => approvePlan(r)}>审批</button> : null}
                  </div>
                ) : <span className="fs-muted">只读</span> },
              ]}
            />
          )}
        </Section>
      ) : null}

      {tab === 'rules' ? (
        <Section
          title="编制规则"
          subtitle="总量控制策略与特殊占编规则"
          actions={canManage ? <button type="button" className="btn btn-primary btn-sm" onClick={() => openRuleModal()}><i className="fa-solid fa-plus" /> 新增规则</button> : null}
        >
          {rules.error ? <ErrorBox error={rules.error} onRetry={rules.reload} updatedAt={rules.updatedAt} /> : null}
          {rules.error && !rules.data ? null : (
            <Table
              loading={rules.loading}
              rows={ruleRows}
              empty="暂无编制规则"
              columns={[
                { key: 'name', title: '规则名称', render: r => <div><div style={{ fontWeight: 600 }}>{r.name}</div><div className="fs-muted">{r.description || '-'}</div></div> },
                { key: 'rule_type', title: '规则类型', width: 130, render: r => <Badge tone={r.rule_type === 'control_strategy' ? 'primary' : 'info'}>{RULE_TYPES[r.rule_type] || r.rule_type}</Badge> },
                { key: 'org_unit_name', title: '适用组织', render: r => r.org_unit_name || '全集团' },
                { key: 'max_occupancy', title: '上限', align: 'right' },
                { key: 'enabled', title: '状态', width: 80, render: r => r.enabled ? <Badge tone="success">启用</Badge> : <Badge tone="neutral">停用</Badge> },
                { key: 'actions', title: '操作', width: 140, render: r => canManage ? (
                  <div className="fs-row-actions">
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => openRuleModal(r)}>编辑</button>
                    <button type="button" className="btn btn-danger btn-sm" onClick={() => removeRule(r)}>删除</button>
                  </div>
                ) : <span className="fs-muted">只读</span> },
              ]}
            />
          )}
        </Section>
      ) : null}

      {modal === 'plan' ? (
        <Modal
          title={form.id ? '编辑编制计划' : '新增编制计划'}
          size={560}
          onClose={() => setModal(null)}
          footer={(
            <>
              <button type="button" className="btn btn-secondary" onClick={() => setModal(null)}>取消</button>
              <button type="button" className="btn btn-primary" disabled={saving} onClick={savePlan}>{saving ? '保存中...' : '保存'}</button>
            </>
          )}
        >
          <div className="fs-form-grid">
            <Field label="组织单元 *">
              <SelectInput  value={form.org_unit_id || ''} disabled={!!form.id} onChange={e => setForm({ ...form, org_unit_id: e.target.value })}>
                <option value="">请选择组织</option>
                {unitList.map(u => <option key={u.id} value={u.id}>{u.name}（{u.code}）</option>)}
              </SelectInput>
            </Field>
            <Field label="年度">
              <NumberInput  type="number" value={form.year ?? year} onChange={e => setForm({ ...form, year: e.target.value })} />
            </Field>
            <Field label="计划编制">
              <NumberInput  type="number" value={form.planned_headcount ?? 0} onChange={e => setForm({ ...form, planned_headcount: e.target.value })} />
            </Field>
            <Field label="批准编制">
              <NumberInput  type="number" value={form.approved_headcount ?? 0} onChange={e => setForm({ ...form, approved_headcount: e.target.value })} />
            </Field>
            <Field label="备注">
              <TextInput  value={form.notes || ''} onChange={e => setForm({ ...form, notes: e.target.value })} placeholder="编制说明" />
            </Field>
          </div>
        </Modal>
      ) : null}

      {modal === 'rule' ? (
        <Modal
          title={form.id ? '编辑编制规则' : '新增编制规则'}
          size={600}
          onClose={() => setModal(null)}
          footer={(
            <>
              <button type="button" className="btn btn-secondary" onClick={() => setModal(null)}>取消</button>
              <button type="button" className="btn btn-primary" disabled={saving} onClick={saveRule}>{saving ? '保存中...' : '保存'}</button>
            </>
          )}
        >
          <div className="fs-form-grid">
            <Field label="规则名称 *">
              <TextInput  value={form.name || ''} onChange={e => setForm({ ...form, name: e.target.value })} placeholder="例如：研发中心编制上限" />
            </Field>
            <Field label="规则类型">
              <SelectInput  value={form.rule_type || 'control_strategy'} onChange={e => setForm({ ...form, rule_type: e.target.value })}>
                {Object.entries(RULE_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </SelectInput>
            </Field>
            <Field label="适用组织">
              <SelectInput  value={form.org_unit_id || ''} onChange={e => setForm({ ...form, org_unit_id: e.target.value })}>
                <option value="">全集团</option>
                {unitList.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
              </SelectInput>
            </Field>
            <Field label="上限值">
              <NumberInput  type="number" value={form.max_occupancy ?? 0} onChange={e => setForm({ ...form, max_occupancy: e.target.value })} />
            </Field>
            <Field label="规则条件（JSON）">
              <TextArea  rows={4} value={form.conditionText || '{}'} onChange={e => setForm({ ...form, conditionText: e.target.value })} />
            </Field>
            <Field label="描述">
              <TextInput  value={form.description || ''} onChange={e => setForm({ ...form, description: e.target.value })} placeholder="规则说明" />
            </Field>
            <label className="od-checkbox-row">
              <input type="checkbox" checked={!!form.enabled} onChange={e => setForm({ ...form, enabled: e.target.checked })} />
              启用该规则
            </label>
          </div>
        </Modal>
      ) : null}
    </div>
  )
}
