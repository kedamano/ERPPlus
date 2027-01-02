import { useMemo, useState } from 'react'
import { useQueryState } from '../../hooks/useQueryState'
import api from '../../utils/api'
import { notifyError, notifySuccess } from '../../utils/feedback'
import Modal from '../../components/ui/Modal'
import { FormField, NumberInput, SelectInput, TextArea, TextInput } from '../../components/ui/FormControls'
import {
  Badge, Empty, ErrorBox, Field, Kpi, Loading, Section, Table, useCanManage, useLoad,
  RISK_LEVEL, CHECK_RESULT, POLICY_STATUS, formatDate, listOf,
} from './shared'

const TABS = [
  { id: 'overview', label: '合规概览', icon: 'fa-solid fa-shield-halved' },
  { id: 'policies', label: '合规制度', icon: 'fa-solid fa-scale-balanced' },
  { id: 'risks', label: '风险评估', icon: 'fa-solid fa-triangle-exclamation' },
  { id: 'checks', label: '合规检查', icon: 'fa-solid fa-clipboard-check' },
]

const emptyPolicy = { title: '', category: 'internal', regulation: '', description: '', owner_id: '', effective_date: '', review_date: '', status: 'active', risk_level: 'medium' }
const emptyRisk = { title: '', department_id: '', category: '', likelihood: 3, impact: 3, owner_id: '', mitigation: '', status: 'open', assessed_at: '' }
const emptyCheck = { policy_id: '', title: '', check_date: '', result: 'pending', findings: '', rectification: '', status: 'open', inspector_id: '' }

const CATEGORY_LABELS = { internal: '内部制度', data: '数据合规', anti_bribery: '廉洁从业', finance: '财务合规', supply_chain: '供应链', production: '生产安全', other: '其他' }
const RISK_STATUS = { open: { label: '待处理', tone: 'danger' }, mitigating: { label: '缓解中', tone: 'warning' }, closed: { label: '已关闭', tone: 'success' } }
const CHECK_STATUS = { open: { label: '待整改', tone: 'danger' }, rectifying: { label: '整改中', tone: 'warning' }, closed: { label: '已闭环', tone: 'success' } }

export default function ComplianceModule() {
  const canManage = useCanManage('compliance')
  const { values, setParams } = useQueryState({ tab: 'overview' })
  const tab = values.tab
  const setTab = (next) => setParams({ tab: next }, { replace: false })
  const [policyModal, setPolicyModal] = useState(null)
  const [riskModal, setRiskModal] = useState(null)
  const [checkModal, setCheckModal] = useState(null)
  const [saving, setSaving] = useState(false)

  const { data, loading, error, reload } = useLoad(async () => {
    const [summary, policies, risks, checks, users, departments] = await Promise.all([
      api.get('/operations/compliance/summary'),
      api.get('/operations/compliance/policies?limit=100'),
      api.get('/operations/compliance/risks?limit=100'),
      api.get('/operations/compliance/checks?limit=100'),
      api.get('/users?limit=100'),
      api.get('/users/departments/list'),
    ])
    return { summary, policies: listOf(policies), risks: listOf(risks), checks: listOf(checks), users: listOf(users), departments: listOf(departments) }
  }, [])

  const userOptions = useMemo(() => (data?.users || []).map(u => ({ value: u.id, label: u.full_name || u.username })), [data])
  const deptOptions = useMemo(() => (data?.departments || []).map(d => ({ value: d.id, label: d.name })), [data])
  const policyOptions = useMemo(() => (data?.policies || []).map(p => ({ value: p.id, label: p.title })), [data])

  const submitPolicy = async (e) => {
    e.preventDefault()
    setSaving(true)
    try {
      if (policyModal.id) await api.put(`/operations/compliance/policies/${policyModal.id}`, policyModal.form)
      else await api.post('/operations/compliance/policies', policyModal.form)
      notifySuccess(policyModal.id ? '合规制度已更新' : '合规制度已创建')
      setPolicyModal(null)
      reload()
    } catch (err) { notifyError(err, '保存合规制度失败') } finally { setSaving(false) }
  }

  const submitRisk = async (e) => {
    e.preventDefault()
    setSaving(true)
    try {
      if (riskModal.id) await api.put(`/operations/compliance/risks/${riskModal.id}`, riskModal.form)
      else await api.post('/operations/compliance/risks', riskModal.form)
      notifySuccess(riskModal.id ? '风险评估已更新' : '风险评估已创建')
      setRiskModal(null)
      reload()
    } catch (err) { notifyError(err, '保存风险评估失败') } finally { setSaving(false) }
  }

  const submitCheck = async (e) => {
    e.preventDefault()
    setSaving(true)
    try {
      if (checkModal.id) await api.put(`/operations/compliance/checks/${checkModal.id}`, checkModal.form)
      else await api.post('/operations/compliance/checks', checkModal.form)
      notifySuccess(checkModal.id ? '合规检查已更新' : '合规检查已创建')
      setCheckModal(null)
      reload()
    } catch (err) { notifyError(err, '保存合规检查失败') } finally { setSaving(false) }
  }

  const remove = async (url, label) => {
    if (!window.confirm(`确定删除该${label}吗？`)) return
    try {
      await api.delete(url)
      notifySuccess(`${label}已删除`)
      reload()
    } catch (err) { notifyError(err, `删除${label}失败`) }
  }

  if (loading) return <Loading text="正在加载合规风控数据..." />
  if (error) return <ErrorBox error={error} onRetry={reload} />

  const summary = data?.summary || {}
  const policies = data?.policies || []
  const risks = data?.risks || []
  const checks = data?.checks || []
  const riskScore = (Number(riskModal?.form?.likelihood) || 0) * (Number(riskModal?.form?.impact) || 0)

  return (
    <div className="ops-module">
      <div className="ops-tabs" role="tablist" aria-label="合规风控模块">
        {TABS.map(item => (
          <button key={item.id} type="button" role="tab" aria-selected={tab === item.id} className={`ops-tab ${tab === item.id ? 'active' : ''}`.trim()} onClick={() => setTab(item.id)}>
            <i className={item.icon} aria-hidden="true" /> {item.label}
          </button>
        ))}
      </div>

      {tab === 'overview' ? (
        <>
          <div className="fs-kpi-grid">
            <Kpi label="合规制度" value={summary.policies?.total || 0} hint={`生效 ${summary.policies?.active || 0} · 30 天内复审 ${summary.policies?.due_review || 0}`} icon="fa-solid fa-scale-balanced" />
            <Kpi label="未关闭风险" value={summary.risks?.open || 0} hint={`重大 ${summary.risks?.critical || 0} · 高 ${summary.risks?.high || 0}`} icon="fa-solid fa-triangle-exclamation" tone={(summary.risks?.critical || 0) > 0 ? 'danger' : 'primary'} />
            <Kpi label="合规检查" value={summary.checks?.total || 0} hint={`通过 ${summary.checks?.passed || 0} · 不通过 ${summary.checks?.failed || 0}`} icon="fa-solid fa-clipboard-check" />
            <Kpi label="检查通过率" value={`${summary.checks?.pass_rate || 0}%`} hint={`待整改 ${summary.checks?.open || 0} 项`} icon="fa-solid fa-chart-simple" />
          </div>
          <div className="ops-grid-2">
            <Section title="高风险事项" subtitle="按风险分值排序，优先处理重大与高风险" actions={<button type="button" className="btn btn-secondary btn-sm" onClick={() => setTab('risks')}>查看全部</button>}>
              {(summary.high_risks || []).length === 0 ? <Empty text="暂无高风险事项" icon="fa-solid fa-shield-halved" /> : (
                <div className="ops-list">
                  {summary.high_risks.map(risk => {
                    const meta = RISK_LEVEL[risk.level] || { label: risk.level, tone: 'neutral' }
                    return (
                      <div className="ops-list-item" key={risk.id}>
                        <div className="ops-list-main">
                          <div className="ops-list-title">{risk.title} <Badge tone={meta.tone}>{meta.label}</Badge></div>
                          <div className="ops-list-sub">{risk.department_name || '全公司'} · 负责人 {risk.owner_name || '-'} · 缓解措施：{risk.mitigation || '待制定'}</div>
                        </div>
                        <div className="ops-list-side ops-risk-score">{risk.risk_score}</div>
                      </div>
                    )
                  })}
                </div>
              )}
            </Section>
            <Section title="制度复审提醒" subtitle="按复审日期排序，提前 30 天提醒" actions={<button type="button" className="btn btn-secondary btn-sm" onClick={() => setTab('policies')}>查看全部</button>}>
              {(summary.upcoming_reviews || []).length === 0 ? <Empty text="暂无待复审制度" /> : (
                <div className="ops-list">
                  {summary.upcoming_reviews.map(policy => (
                    <div className="ops-list-item" key={policy.id}>
                      <div className="ops-list-main">
                        <div className="ops-list-title">{policy.title}</div>
                        <div className="ops-list-sub">{CATEGORY_LABELS[policy.category] || policy.category} · 负责人 {policy.owner_name || '-'}</div>
                      </div>
                      <div className="ops-list-side">复审 {formatDate(policy.review_date)}</div>
                    </div>
                  ))}
                </div>
              )}
            </Section>
          </div>
        </>
      ) : null}

      {tab === 'policies' ? (
        <Section
          title="合规制度"
          subtitle="维护法规依据、责任人、生效与复审日期"
          actions={canManage ? <button type="button" className="btn btn-primary btn-sm" onClick={() => setPolicyModal({ id: null, form: { ...emptyPolicy } })}><i className="fa-solid fa-plus" /> 新建制度</button> : null}
        >
          <Table
            columns={[
              { key: 'title', title: '制度名称', render: row => <strong>{row.title}</strong> },
              { key: 'category', title: '分类', render: row => CATEGORY_LABELS[row.category] || row.category },
              { key: 'regulation', title: '法规依据', render: row => row.regulation || '-' },
              { key: 'owner_name', title: '负责人', render: row => row.owner_name || '-' },
              { key: 'effective_date', title: '生效日期', render: row => formatDate(row.effective_date) },
              { key: 'review_date', title: '复审日期', render: row => formatDate(row.review_date) },
              { key: 'risk_level', title: '风险等级', render: row => { const meta = RISK_LEVEL[row.risk_level] || { label: row.risk_level, tone: 'neutral' }; return <Badge tone={meta.tone}>{meta.label}</Badge> } },
              { key: 'status', title: '状态', render: row => { const meta = POLICY_STATUS[row.status] || { label: row.status, tone: 'neutral' }; return <Badge tone={meta.tone}>{meta.label}</Badge> } },
              ...(canManage ? [{ key: 'actions', title: '操作', render: row => (
                <div className="fs-row-actions">
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPolicyModal({ id: row.id, form: { ...emptyPolicy, ...row } })}>编辑</button>
                  <button type="button" className="btn btn-danger-ghost btn-sm" onClick={() => remove(`/operations/compliance/policies/${row.id}`, '合规制度')}>删除</button>
                </div>
              ) }] : []),
            ]}
            rows={policies}
            empty="暂无合规制度"
          />
        </Section>
      ) : null}

      {tab === 'risks' ? (
        <Section
          title="风险评估"
          subtitle="按发生可能性 × 影响程度自动计算风险分值与等级"
          actions={canManage ? <button type="button" className="btn btn-primary btn-sm" onClick={() => setRiskModal({ id: null, form: { ...emptyRisk } })}><i className="fa-solid fa-plus" /> 新建评估</button> : null}
        >
          <Table
            columns={[
              { key: 'title', title: '风险事项', render: row => <strong>{row.title}</strong> },
              { key: 'department_name', title: '责任部门', render: row => row.department_name || '-' },
              { key: 'category', title: '分类', render: row => CATEGORY_LABELS[row.category] || row.category || '-' },
              { key: 'likelihood', title: '可能性', align: 'right', render: row => row.likelihood },
              { key: 'impact', title: '影响', align: 'right', render: row => row.impact },
              { key: 'risk_score', title: '风险分', align: 'right', render: row => <strong className="ops-risk-score">{row.risk_score}</strong> },
              { key: 'level', title: '等级', render: row => { const meta = RISK_LEVEL[row.level] || { label: row.level, tone: 'neutral' }; return <Badge tone={meta.tone}>{meta.label}</Badge> } },
              { key: 'owner_name', title: '负责人', render: row => row.owner_name || '-' },
              { key: 'status', title: '状态', render: row => { const meta = RISK_STATUS[row.status] || { label: row.status, tone: 'neutral' }; return <Badge tone={meta.tone}>{meta.label}</Badge> } },
              ...(canManage ? [{ key: 'actions', title: '操作', render: row => (
                <div className="fs-row-actions">
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setRiskModal({ id: row.id, form: { ...emptyRisk, ...row } })}>编辑</button>
                  <button type="button" className="btn btn-danger-ghost btn-sm" onClick={() => remove(`/operations/compliance/risks/${row.id}`, '风险评估')}>删除</button>
                </div>
              ) }] : []),
            ]}
            rows={risks}
            empty="暂无风险评估"
          />
        </Section>
      ) : null}

      {tab === 'checks' ? (
        <Section
          title="合规检查"
          subtitle="记录检查结果、发现的问题与整改闭环情况"
          actions={canManage ? <button type="button" className="btn btn-primary btn-sm" onClick={() => setCheckModal({ id: null, form: { ...emptyCheck } })}><i className="fa-solid fa-plus" /> 新建检查</button> : null}
        >
          <Table
            columns={[
              { key: 'title', title: '检查事项', render: row => <strong>{row.title}</strong> },
              { key: 'policy_title', title: '关联制度', render: row => row.policy_title || '-' },
              { key: 'check_date', title: '检查日期', render: row => formatDate(row.check_date) },
              { key: 'result', title: '结果', render: row => { const meta = CHECK_RESULT[row.result] || { label: row.result, tone: 'neutral' }; return <Badge tone={meta.tone}>{meta.label}</Badge> } },
              { key: 'findings', title: '发现问题', render: row => row.findings || '-' },
              { key: 'rectification', title: '整改措施', render: row => row.rectification || '-' },
              { key: 'status', title: '整改状态', render: row => { const meta = CHECK_STATUS[row.status] || { label: row.status, tone: 'neutral' }; return <Badge tone={meta.tone}>{meta.label}</Badge> } },
              { key: 'inspector_name', title: '检查人', render: row => row.inspector_name || '-' },
              ...(canManage ? [{ key: 'actions', title: '操作', render: row => (
                <div className="fs-row-actions">
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setCheckModal({ id: row.id, form: { ...emptyCheck, ...row } })}>编辑</button>
                  <button type="button" className="btn btn-danger-ghost btn-sm" onClick={() => remove(`/operations/compliance/checks/${row.id}`, '合规检查')}>删除</button>
                </div>
              ) }] : []),
            ]}
            rows={checks}
            empty="暂无合规检查"
          />
        </Section>
      ) : null}

      {policyModal ? (
        <Modal open size={620} title={policyModal.id ? '编辑合规制度' : '新建合规制度'} onClose={() => setPolicyModal(null)} footer={(
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setPolicyModal(null)}>取消</button>
            <button type="submit" form="policy-form" className="btn btn-primary" disabled={saving}>{saving ? '保存中...' : '保存'}</button>
          </>
        )}>
          <form id="policy-form" className="fs-form-grid" onSubmit={submitPolicy}>
            <Field label="制度名称" className="ops-span-2"><TextInput value={policyModal.form.title || ''} onChange={e => setPolicyModal(m => ({ ...m, form: { ...m.form, title: e.target.value } }))} required /></Field>
            <Field label="分类"><SelectInput value={policyModal.form.category || 'internal'} onChange={e => setPolicyModal(m => ({ ...m, form: { ...m.form, category: e.target.value } }))} options={Object.entries(CATEGORY_LABELS).map(([value, label]) => ({ value, label }))} /></Field>
            <Field label="风险等级"><SelectInput value={policyModal.form.risk_level || 'medium'} onChange={e => setPolicyModal(m => ({ ...m, form: { ...m.form, risk_level: e.target.value } }))} options={Object.entries(RISK_LEVEL).map(([value, meta]) => ({ value, label: meta.label }))} /></Field>
            <Field label="法规依据" className="ops-span-2"><TextInput value={policyModal.form.regulation || ''} onChange={e => setPolicyModal(m => ({ ...m, form: { ...m.form, regulation: e.target.value } }))} /></Field>
            <Field label="负责人"><SelectInput value={policyModal.form.owner_id || ''} onChange={e => setPolicyModal(m => ({ ...m, form: { ...m.form, owner_id: e.target.value } }))} options={userOptions} placeholder="请选择负责人" /></Field>
            <Field label="状态"><SelectInput value={policyModal.form.status || 'active'} onChange={e => setPolicyModal(m => ({ ...m, form: { ...m.form, status: e.target.value } }))} options={Object.entries(POLICY_STATUS).map(([value, meta]) => ({ value, label: meta.label }))} /></Field>
            <Field label="生效日期"><TextInput type="date" value={policyModal.form.effective_date || ''} onChange={e => setPolicyModal(m => ({ ...m, form: { ...m.form, effective_date: e.target.value } }))} /></Field>
            <Field label="复审日期"><TextInput type="date" value={policyModal.form.review_date || ''} onChange={e => setPolicyModal(m => ({ ...m, form: { ...m.form, review_date: e.target.value } }))} /></Field>
            <Field label="制度说明" className="ops-span-2"><TextArea value={policyModal.form.description || ''} onChange={e => setPolicyModal(m => ({ ...m, form: { ...m.form, description: e.target.value } }))} /></Field>
          </form>
        </Modal>
      ) : null}

      {riskModal ? (
        <Modal open size={620} title={riskModal.id ? '编辑风险评估' : '新建风险评估'} onClose={() => setRiskModal(null)} footer={(
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setRiskModal(null)}>取消</button>
            <button type="submit" form="risk-form" className="btn btn-primary" disabled={saving}>{saving ? '保存中...' : '保存'}</button>
          </>
        )}>
          <form id="risk-form" className="fs-form-grid" onSubmit={submitRisk}>
            <Field label="风险事项" className="ops-span-2"><TextInput value={riskModal.form.title || ''} onChange={e => setRiskModal(m => ({ ...m, form: { ...m.form, title: e.target.value } }))} required /></Field>
            <Field label="责任部门"><SelectInput value={riskModal.form.department_id || ''} onChange={e => setRiskModal(m => ({ ...m, form: { ...m.form, department_id: e.target.value } }))} options={deptOptions} placeholder="请选择部门" /></Field>
            <Field label="风险分类"><SelectInput value={riskModal.form.category || ''} onChange={e => setRiskModal(m => ({ ...m, form: { ...m.form, category: e.target.value } }))} options={Object.entries(CATEGORY_LABELS).map(([value, label]) => ({ value, label }))} placeholder="请选择分类" /></Field>
            <Field label="发生可能性（1-5）"><NumberInput min="1" max="5" value={riskModal.form.likelihood || 3} onChange={e => setRiskModal(m => ({ ...m, form: { ...m.form, likelihood: e.target.value } }))} /></Field>
            <Field label="影响程度（1-5）"><NumberInput min="1" max="5" value={riskModal.form.impact || 3} onChange={e => setRiskModal(m => ({ ...m, form: { ...m.form, impact: e.target.value } }))} /></Field>
            <Field label="风险分值预览"><div className="ops-score-preview"><strong>{riskScore}</strong><Badge tone={(RISK_LEVEL[riskScore >= 16 ? 'critical' : riskScore >= 12 ? 'high' : riskScore >= 6 ? 'medium' : 'low'] || {}).tone || 'neutral'}>{(RISK_LEVEL[riskScore >= 16 ? 'critical' : riskScore >= 12 ? 'high' : riskScore >= 6 ? 'medium' : 'low'] || {}).label}</Badge></div></Field>
            <Field label="负责人"><SelectInput value={riskModal.form.owner_id || ''} onChange={e => setRiskModal(m => ({ ...m, form: { ...m.form, owner_id: e.target.value } }))} options={userOptions} placeholder="请选择负责人" /></Field>
            <Field label="处理状态"><SelectInput value={riskModal.form.status || 'open'} onChange={e => setRiskModal(m => ({ ...m, form: { ...m.form, status: e.target.value } }))} options={Object.entries(RISK_STATUS).map(([value, meta]) => ({ value, label: meta.label }))} /></Field>
            <Field label="评估日期"><TextInput type="date" value={riskModal.form.assessed_at || ''} onChange={e => setRiskModal(m => ({ ...m, form: { ...m.form, assessed_at: e.target.value } }))} /></Field>
            <Field label="缓解措施" className="ops-span-2"><TextArea value={riskModal.form.mitigation || ''} onChange={e => setRiskModal(m => ({ ...m, form: { ...m.form, mitigation: e.target.value } }))} /></Field>
          </form>
        </Modal>
      ) : null}

      {checkModal ? (
        <Modal open size={620} title={checkModal.id ? '编辑合规检查' : '新建合规检查'} onClose={() => setCheckModal(null)} footer={(
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setCheckModal(null)}>取消</button>
            <button type="submit" form="check-form" className="btn btn-primary" disabled={saving}>{saving ? '保存中...' : '保存'}</button>
          </>
        )}>
          <form id="check-form" className="fs-form-grid" onSubmit={submitCheck}>
            <Field label="检查事项" className="ops-span-2"><TextInput value={checkModal.form.title || ''} onChange={e => setCheckModal(m => ({ ...m, form: { ...m.form, title: e.target.value } }))} required /></Field>
            <Field label="关联制度"><SelectInput value={checkModal.form.policy_id || ''} onChange={e => setCheckModal(m => ({ ...m, form: { ...m.form, policy_id: e.target.value } }))} options={policyOptions} placeholder="可选" /></Field>
            <Field label="检查日期"><TextInput type="date" value={checkModal.form.check_date || ''} onChange={e => setCheckModal(m => ({ ...m, form: { ...m.form, check_date: e.target.value } }))} /></Field>
            <Field label="检查结果"><SelectInput value={checkModal.form.result || 'pending'} onChange={e => setCheckModal(m => ({ ...m, form: { ...m.form, result: e.target.value } }))} options={Object.entries(CHECK_RESULT).map(([value, meta]) => ({ value, label: meta.label }))} /></Field>
            <Field label="整改状态"><SelectInput value={checkModal.form.status || 'open'} onChange={e => setCheckModal(m => ({ ...m, form: { ...m.form, status: e.target.value } }))} options={Object.entries(CHECK_STATUS).map(([value, meta]) => ({ value, label: meta.label }))} /></Field>
            <Field label="检查人"><SelectInput value={checkModal.form.inspector_id || ''} onChange={e => setCheckModal(m => ({ ...m, form: { ...m.form, inspector_id: e.target.value } }))} options={userOptions} placeholder="请选择检查人" /></Field>
            <Field label="发现问题" className="ops-span-2"><TextArea value={checkModal.form.findings || ''} onChange={e => setCheckModal(m => ({ ...m, form: { ...m.form, findings: e.target.value } }))} /></Field>
            <Field label="整改措施" className="ops-span-2"><TextArea value={checkModal.form.rectification || ''} onChange={e => setCheckModal(m => ({ ...m, form: { ...m.form, rectification: e.target.value } }))} /></Field>
          </form>
        </Modal>
      ) : null}
    </div>
  )
}
