import { useState } from 'react'
import { useQueryState } from '../../hooks/useQueryState'
import api from '../../utils/api'
import Modal from '../../components/ui/Modal'
import { notifyError, notifySuccess } from '../../utils/feedback'
import { Kpi, Section, Badge, Money, useLoad, ErrorBox, Table, SubTabs, Field } from './shared'
import { SelectInput, TextInput } from '../../components/ui/FormControls'

const TEMPLATE_TYPE = { general: '通用', receipt: '收款', payment: '付款', expense: '费用' }

const STATUS = {
  open: { label: '未结账', tone: 'warning' },
  closed: { label: '已结账', tone: 'success' },
  draft: { label: '草稿', tone: 'warning' },
  posted: { label: '已过账', tone: 'success' },
}

export default function GlModule() {
  const { values, setParams } = useQueryState({ tab: 'trial' })
  const tab = values.tab
  const setTab = (next) => setParams({ tab: next }, { replace: false })
  const [modal, setModal] = useState(null)
  const [form, setForm] = useState({ name: '', type: 'general', description: '' })
  const [saving, setSaving] = useState(false)

  const summary = useLoad(() => api.get('/finance/gl/summary'))
  const periods = useLoad(() => api.get('/finance/gl/periods'))
  const trial = useLoad(() => api.get('/finance/gl/trial-balance'))
  const vouchers = useLoad(() => api.get('/finance/gl/vouchers', { params: { limit: 20 } }))
  const templates = useLoad(() => api.get('/finance/gl/templates'))

  const reloadAll = () => {
    summary.reload(); periods.reload(); trial.reload(); vouchers.reload(); templates.reload()
  }

  const closePeriod = async (period) => {
    try {
      await api.post(`/finance/gl/periods/${period}/close`)
      notifySuccess(`期间 ${period} 已结账`)
      reloadAll()
    } catch (e) { notifyError(e, '结账失败') }
  }

  const reopenPeriod = async (period) => {
    try {
      await api.post(`/finance/gl/periods/${period}/reopen`)
      notifySuccess(`期间 ${period} 已反结账`)
      reloadAll()
    } catch (e) { notifyError(e, '反结账失败') }
  }

  const postVoucher = async (id) => {
    try {
      await api.post(`/finance/gl/vouchers/${id}/post`)
      notifySuccess('凭证已过账')
      reloadAll()
    } catch (e) { notifyError(e, '过账失败') }
  }

  const saveTemplate = async () => {
    if (!form.name.trim()) { notifyError(null, '请输入模板名称'); return }
    setSaving(true)
    try {
      await api.post('/finance/gl/templates', {
        name: form.name.trim(), type: form.type, description: form.description,
        entries: [
          { account_code: '1002', description: '借方科目', debit: 1000, credit: 0 },
          { account_code: '1122', description: '贷方科目', debit: 0, credit: 1000 },
        ],
      })
      notifySuccess('凭证模板创建成功')
      setModal(null)
      setForm({ name: '', type: 'general', description: '' })
      templates.reload()
    } catch (e) { notifyError(e, '创建失败') } finally { setSaving(false) }
  }

  const s = summary.data || {}
  const periodList = periods.data || []
  const trialRows = trial.data?.rows || []
  const voucherRows = vouchers.data?.data || []
  const templateRows = templates.data || []

  return (
    <div className="fs-module">
      <div className="fs-kpi-grid">
        <Kpi label="当前会计期间" value={s.current_period || '-'} hint={s.current_period_status === 'closed' ? '已结账' : '未结账'} icon="fa-solid fa-calendar-days" />
        <Kpi label="凭证总数" value={s.vouchers_total ?? 0} hint={`已过账 ${s.vouchers_posted ?? 0} · 草稿 ${s.vouchers_draft ?? 0}`} icon="fa-solid fa-file-invoice" tone="info" />
        <Kpi label="本期借方发生额" value={<Money value={s.total_debit || 0} />} hint="试算平衡表合计" icon="fa-solid fa-scale-balanced" tone="success" />
        <Kpi label="凭证模板" value={s.templates_count ?? 0} hint="常用业务一键生成" icon="fa-solid fa-layer-group" tone="warning" />
      </div>

      <div className="fs-toolbar">
        <Field label="当前账套"><span className="fs-toolbar-context">当前账套（顶栏切换）</span></Field>
        <Field label="会计期间"><span className="fs-toolbar-context">{s.current_period || '-'}</span></Field>
        <Field label="结账状态"><span className="fs-toolbar-context">{s.current_period_status === 'closed' ? '已结账' : '未结账'}</span></Field>
      </div>

      <SubTabs
        active={tab}
        onChange={setTab}
        tabs={[
          { id: 'trial', label: '试算平衡', icon: 'fa-solid fa-scale-balanced' },
          { id: 'vouchers', label: '凭证', icon: 'fa-solid fa-file-invoice' },
          { id: 'periods', label: '会计期间', icon: 'fa-solid fa-calendar-check' },
          { id: 'templates', label: '凭证模板', icon: 'fa-solid fa-layer-group' },
        ]}
      />

      {tab === 'trial' ? (
        <Section
          title="试算平衡表"
          subtitle={`期间 ${trial.data?.period || s.current_period || '-'} · 借贷合计 ${trial.data?.balanced ? '平衡' : '不平衡'}`}
          actions={<button type="button" className="btn btn-secondary btn-sm" onClick={trial.reload} title="刷新试算平衡" aria-label="刷新试算平衡"><i className="fa-solid fa-rotate-right" /> 刷新试算平衡</button>}
        >
          {trial.error ? <ErrorBox error={trial.error} onRetry={trial.reload} updatedAt={trial.updatedAt} /> : (
            <Table
              loading={trial.loading}
              rows={trialRows}
              empty="本期暂无凭证发生额"
              columns={[
                { key: 'code', title: '科目编码', width: 110 },
                { key: 'name', title: '科目名称' },
                { key: 'debit', title: '借方发生额', align: 'right', render: r => <Money value={r.debit} /> },
                { key: 'credit', title: '贷方发生额', align: 'right', render: r => <Money value={r.credit} /> },
                { key: 'balance', title: '余额', align: 'right', render: r => <Money value={r.balance} /> },
              ]}
            />
          )}
          <div className="fs-total-row">
            <span>借方合计 <Money value={trial.data?.total_debit || 0} /></span>
            <span>贷方合计 <Money value={trial.data?.total_credit || 0} /></span>
            <Badge tone={trial.data?.balanced ? 'success' : 'danger'}>{trial.data?.balanced ? '借贷平衡' : <>借贷不平衡 · 差额 <Money value={Math.abs(Number(trial.data?.total_debit || 0) - Number(trial.data?.total_credit || 0))} /></>}</Badge>
          </div>
        </Section>
      ) : null}

      {tab === 'vouchers' ? (
        <Section title="记账凭证" subtitle="查看凭证分录并执行过账">
          {vouchers.error ? <ErrorBox error={vouchers.error} onRetry={vouchers.reload} updatedAt={vouchers.updatedAt} /> : (
            <Table
              loading={vouchers.loading}
              rows={voucherRows}
              empty="暂无凭证"
              columns={[
                { key: 'voucher_no', title: '凭证号', width: 170 },
                { key: 'date', title: '日期', width: 110 },
                { key: 'description', title: '摘要' },
                { key: 'total_debit', title: '金额', align: 'right', render: r => <Money value={r.total_debit} /> },
                { key: 'status', title: '状态', width: 90, render: r => { const st = STATUS[r.status] || { label: r.status, tone: 'neutral' }; return <Badge tone={st.tone}>{st.label}</Badge> } },
                { key: 'actions', title: '操作', width: 100, render: r => r.status === 'draft' ? (
                  <button type="button" className="btn btn-primary btn-sm" onClick={() => postVoucher(r.id)}>过账</button>
                ) : <span className="fs-muted">已过账</span> },
              ]}
            />
          )}
        </Section>
      ) : null}

      {tab === 'periods' ? (
        <Section title="会计期间" subtitle="按月结账与反结账，控制凭证记账期间">
          {periods.error ? <ErrorBox error={periods.error} onRetry={periods.reload} updatedAt={periods.updatedAt} /> : (
            <Table
              loading={periods.loading}
              rows={periodList}
              empty="暂无会计期间"
              columns={[
                { key: 'period', title: '期间', width: 120 },
                { key: 'status', title: '状态', width: 110, render: r => { const st = STATUS[r.status] || { label: r.status, tone: 'neutral' }; return <Badge tone={st.tone}>{st.label}</Badge> } },
                { key: 'closed_at', title: '结账时间', render: r => r.closed_at || '-' },
                { key: 'actions', title: '操作', width: 120, render: r => r.status === 'closed'
                  ? <button type="button" className="btn btn-secondary btn-sm" onClick={() => reopenPeriod(r.period)}>反结账</button>
                  : <button type="button" className="btn btn-primary btn-sm" onClick={() => closePeriod(r.period)}>结账</button> },
              ]}
            />
          )}
        </Section>
      ) : null}

      {tab === 'templates' ? (
        <Section
          title="凭证模板"
          subtitle="沉淀高频业务分录，快速生成凭证"
          actions={<button type="button" className="btn btn-primary btn-sm" onClick={() => setModal('template')}><i className="fa-solid fa-plus" /> 新增模板</button>}
        >
          {templates.error ? <ErrorBox error={templates.error} onRetry={templates.reload} updatedAt={templates.updatedAt} /> : (
            <Table
              loading={templates.loading}
              rows={templateRows}
              empty="暂无凭证模板"
              columns={[
                { key: 'name', title: '模板名称' },
                { key: 'type', title: '类型', width: 110, render: r => TEMPLATE_TYPE[r.type] || r.type },
                { key: 'description', title: '说明' },
                { key: 'entries', title: '分录数', width: 90, render: r => (r.entries || []).length },
              ]}
            />
          )}
        </Section>
      ) : null}

      {modal === 'template' ? (
        <Modal
          title="新增凭证模板"
          onClose={() => setModal(null)}
          footer={(
            <>
              <button type="button" className="btn btn-secondary" onClick={() => setModal(null)}>取消</button>
              <button type="button" className="btn btn-primary" disabled={saving} onClick={saveTemplate}>{saving ? '保存中...' : '保存'}</button>
            </>
          )}
        >
          <Field label="模板名称 *">
            <TextInput  value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} placeholder="例如：收到客户货款" />
          </Field>
          <Field label="模板类型">
            <SelectInput  value={form.type} onChange={e => setForm({ ...form, type: e.target.value })}>
              <option value="general">通用</option>
              <option value="receipt">收款</option>
              <option value="payment">付款</option>
              <option value="expense">费用</option>
            </SelectInput>
          </Field>
          <Field label="说明">
            <TextInput  value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} placeholder="模板用途说明" />
          </Field>
        </Modal>
      ) : null}
    </div>
  )
}
