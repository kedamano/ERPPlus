import { useState } from 'react'
import { useQueryState } from '../../hooks/useQueryState'
import api from '../../utils/api'
import { notifyError, notifySuccess } from '../../utils/feedback'
import { Kpi, Section, useLoad, ErrorBox, Table, Field, Loading, SubTabs, Badge } from '../finance-suite/shared'
import { Modal, FormGrid, RISK_TYPES, RISK_SEVERITY, formatDateTime } from './shared'
import { SelectInput, TextInput } from '../../components/ui/FormControls'
import FieldValue from '../../components/ui/FieldValue'

export default function RiskModule() {
  const { values, setParams } = useQueryState({ tab: 'risk' })
  const tab = values.tab
  const setTab = (next) => setParams({ tab: next }, { replace: false })
  const risk = useLoad(() => api.get('/core-hr/risk'))
  const [riskOpen, setRiskOpen] = useState(false)
  const [riskForm, setRiskForm] = useState({ risk_type: 'compliance', severity: 'medium', title: '', detail: '' })
  const [blackOpen, setBlackOpen] = useState(false)
  const [blackForm, setBlackForm] = useState({ name: '', id_card: '', phone: '', reason: '', source: '手工录入' })
  const [saving, setSaving] = useState(false)

  const d = risk.data || {}
  const summary = d.summary || {}
  const rows = d.data || []
  const blacklist = d.blacklist || []

  const saveRisk = async () => {
    if (!riskForm.title.trim()) { notifyError('请填写风险标题'); return }
    setSaving(true)
    try {
      await api.post('/core-hr/risk', riskForm)
      notifySuccess('风险事件已创建')
      setRiskOpen(false)
      setRiskForm({ risk_type: 'compliance', severity: 'medium', title: '', detail: '' })
      risk.reload()
    } catch (e) { notifyError(e, '创建风险事件失败') } finally { setSaving(false) }
  }

  const resolve = async (row) => {
    try {
      await api.post(`/core-hr/risk/${row.id}/resolve`, {})
      notifySuccess('风险事件已处理')
      risk.reload()
    } catch (e) { notifyError(e, '处理风险事件失败') }
  }

  const saveBlack = async () => {
    if (!blackForm.name.trim()) { notifyError('请填写黑名单姓名'); return }
    setSaving(true)
    try {
      await api.post('/core-hr/blacklist', blackForm)
      notifySuccess('黑名单已添加')
      setBlackOpen(false)
      setBlackForm({ name: '', id_card: '', phone: '', reason: '', source: '手工录入' })
      risk.reload()
    } catch (e) { notifyError(e, '添加黑名单失败') } finally { setSaving(false) }
  }

  const removeBlack = async (row) => {
    try {
      await api.delete(`/core-hr/blacklist/${row.id}`)
      notifySuccess('黑名单已移除')
      risk.reload()
    } catch (e) { notifyError(e, '移除黑名单失败') }
  }

  if (risk.loading && !risk.data) return <Loading text="加载用工风控..." />
  if (risk.error && !risk.data) return <ErrorBox error={risk.error} onRetry={risk.reload} updatedAt={risk.updatedAt} />

  return (
    <div className="fs-module">
      {risk.error ? <ErrorBox error={risk.error} onRetry={risk.reload} updatedAt={risk.updatedAt} /> : null}
      <div className="fs-kpi-grid">
        <Kpi label="风险事件总数" value={summary.total ?? 0} hint={`待处理 ${summary.open ?? 0} 项`} icon="fa-solid fa-shield-halved" />
        <Kpi label="高风险" value={summary.high ?? 0} hint="需优先处理" icon="fa-solid fa-triangle-exclamation" tone="danger" />
        <Kpi label="中风险" value={summary.medium ?? 0} hint="需持续关注" icon="fa-solid fa-circle-exclamation" tone="warning" />
        <Kpi label="黑名单" value={summary.blacklist_count ?? 0} hint="招聘与入职风险拦截" icon="fa-solid fa-user-slash" tone="info" />
      </div>

      <SubTabs
        active={tab}
        onChange={setTab}
        tabs={[
          { id: 'risk', label: '风险事件', icon: 'fa-solid fa-shield-halved' },
          { id: 'blacklist', label: '黑名单', icon: 'fa-solid fa-user-slash' },
        ]}
      />

      {tab === 'risk' ? (
        <>
          <Section title="风险类型分布" subtitle="用工合规、数据隐私、黑名单与事务预警">
            <div className="chr-risk-type-grid">
              {Object.entries(RISK_TYPES).map(([key, label]) => (
                <div className="chr-risk-type-card" key={key}>
                  <span>{label}</span>
                  <strong>{summary.by_type?.[key] ?? 0}</strong>
                </div>
              ))}
            </div>
          </Section>
          <Section
            title="用工风控"
            subtitle="合同到期、试用期到期、自助申请积压、黑名单命中与手工登记风险"
            actions={<button type="button" className="btn btn-primary btn-sm" onClick={() => setRiskOpen(true)}><i className="fa-solid fa-plus" /> 登记风险</button>}
          >
            <Table
              rows={rows}
              empty="暂无风险事件"
              columns={[
                { key: 'severity', title: '等级', render: r => { const meta = RISK_SEVERITY[r.severity] || { label: r.severity, tone: 'neutral' }; return <Badge tone={meta.tone}>{meta.label}</Badge> } },
                { key: 'title', title: '风险事项', render: r => <div><div style={{ fontWeight: 600 }}>{r.title}</div><div className="fs-muted">{r.detail || '-'}</div></div> },
                { key: 'risk_type', title: '类型', render: r => RISK_TYPES[r.risk_type] || r.risk_type },
                { key: 'employee_name', title: '关联员工', render: r => r.employee_name || '-' },
                { key: 'status', title: '状态', render: r => <Badge tone={r.status === 'open' ? 'danger' : 'success'}>{r.status === 'open' ? '待处理' : '已处理'}</Badge> },
                { key: 'created_at', title: '时间', render: r => r.computed ? '系统预警' : formatDateTime(r.created_at) },
                {
                  key: 'actions', title: '操作', render: r => r.computed ? <span className="fs-muted">自动预警</span> : r.status === 'open' ? <button type="button" className="btn btn-primary btn-sm" onClick={() => resolve(r)}>标记处理</button> : <span className="fs-muted">已处理</span>,
                },
              ]}
            />
          </Section>
        </>
      ) : null}

      {tab === 'blacklist' ? (
        <Section
          title="招聘黑名单"
          subtitle="记录严重违纪、诚信问题等人员，入职与招聘环节自动预警"
          actions={<button type="button" className="btn btn-primary btn-sm" onClick={() => setBlackOpen(true)}><i className="fa-solid fa-plus" /> 添加黑名单</button>}
        >
          <Table
            rows={blacklist}
            empty="暂无黑名单记录"
            columns={[
              { key: 'name', title: '姓名', render: r => <span style={{ fontWeight: 600 }}>{r.name}</span> },
              { key: 'id_card', title: '身份证号', render: r => <FieldValue value={r.id_card} type="idcard" /> },
              { key: 'phone', title: '手机号', render: r => <FieldValue value={r.phone} type="phone" /> },
              { key: 'reason', title: '原因', render: r => r.reason || '-' },
              { key: 'source', title: '来源', render: r => r.source || '-' },
              { key: 'created_at', title: '登记时间', render: r => formatDateTime(r.created_at) },
              { key: 'actions', title: '操作', render: r => <button type="button" className="btn btn-danger btn-sm" onClick={() => removeBlack(r)}>移除</button> },
            ]}
          />
        </Section>
      ) : null}

      {riskOpen ? (
        <Modal
          title="登记风险事件"
          onClose={() => setRiskOpen(false)}
          footer={<><button type="button" className="btn btn-secondary" onClick={() => setRiskOpen(false)}>取消</button><button type="button" className="btn btn-primary" disabled={saving} onClick={saveRisk}>保存</button></>}
        >
          <FormGrid>
            <Field label="风险类型">
              <SelectInput  value={riskForm.risk_type} onChange={e => setRiskForm({ ...riskForm, risk_type: e.target.value })}>
                {Object.entries(RISK_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </SelectInput>
            </Field>
            <Field label="风险等级">
              <SelectInput  value={riskForm.severity} onChange={e => setRiskForm({ ...riskForm, severity: e.target.value })}>
                {Object.entries(RISK_SEVERITY).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
              </SelectInput>
            </Field>
            <Field label="风险标题 *"><TextInput  value={riskForm.title} onChange={e => setRiskForm({ ...riskForm, title: e.target.value })} /></Field>
            <Field label="风险说明"><TextInput  value={riskForm.detail} onChange={e => setRiskForm({ ...riskForm, detail: e.target.value })} /></Field>
          </FormGrid>
        </Modal>
      ) : null}

      {blackOpen ? (
        <Modal
          title="添加黑名单"
          onClose={() => setBlackOpen(false)}
          footer={<><button type="button" className="btn btn-secondary" onClick={() => setBlackOpen(false)}>取消</button><button type="button" className="btn btn-primary" disabled={saving} onClick={saveBlack}>保存</button></>}
        >
          <FormGrid>
            <Field label="姓名 *"><TextInput  value={blackForm.name} onChange={e => setBlackForm({ ...blackForm, name: e.target.value })} /></Field>
            <Field label="身份证号"><TextInput  value={blackForm.id_card} onChange={e => setBlackForm({ ...blackForm, id_card: e.target.value })} /></Field>
            <Field label="手机号"><TextInput  value={blackForm.phone} onChange={e => setBlackForm({ ...blackForm, phone: e.target.value })} /></Field>
            <Field label="来源"><TextInput  value={blackForm.source} onChange={e => setBlackForm({ ...blackForm, source: e.target.value })} /></Field>
            <Field label="原因"><TextInput  value={blackForm.reason} onChange={e => setBlackForm({ ...blackForm, reason: e.target.value })} /></Field>
          </FormGrid>
        </Modal>
      ) : null}
    </div>
  )
}
