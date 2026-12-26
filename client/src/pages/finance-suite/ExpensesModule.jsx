import { useState } from 'react'
import api from '../../utils/api'
import Modal from '../../components/ui/Modal'
import { notifyError, notifySuccess } from '../../utils/feedback'
import { normalizeCurrencyList } from '../../utils/currency'
import { Kpi, Section, Badge, Money, useLoad, ErrorBox, Table, SubTabs, Field } from './shared'

const STATUS = {
  draft: { label: '草稿', tone: 'neutral' },
  submitted: { label: '待审批', tone: 'warning' },
  approved: { label: '已审批', tone: 'info' },
  paid: { label: '已付款', tone: 'success' },
  rejected: { label: '已退回', tone: 'danger' },
}

const CATEGORY = {
  travel: '差旅费',
  office: '办公费',
  entertainment: '业务招待',
  it: '信息技术',
  transport: '交通费',
  meal: '餐饮费',
  other: '其他',
}

const currentPeriod = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

export default function ExpensesModule() {
  const [tab, setTab] = useState('claims')
  const [modal, setModal] = useState(null)
  const [payTarget, setPayTarget] = useState(null)
  const [saving, setSaving] = useState(false)
  const [form, setForm] = useState({ title: '', category: 'travel', department_id: '', amount: '', currency: 'CNY', expense_date: new Date().toISOString().slice(0, 10), description: '' })
  const [budgetForm, setBudgetForm] = useState({ department_id: '', category: 'travel', period: currentPeriod(), budget_amount: '' })
  const [payAccount, setPayAccount] = useState('')

  const summary = useLoad(() => api.get('/finance/expenses/summary'))
  const claims = useLoad(() => api.get('/finance/expenses/claims', { params: { limit: 50 } }))
  const budgets = useLoad(() => api.get('/finance/expenses/budgets'))
  const departments = useLoad(() => api.get('/users/departments/list').then(r => r.data || r || []).catch(() => []))
  const accounts = useLoad(() => api.get('/finance/cash/accounts').catch(() => []))
  const currencies = useLoad(() => api.get('/currencies').then(r => normalizeCurrencyList(r)).catch(() => []))

  const reloadAll = () => { summary.reload(); claims.reload(); budgets.reload(); accounts.reload() }

  const saveClaim = async () => {
    if (!form.title.trim()) { notifyError(null, '请输入报销事由'); return }
    if (!(Number(form.amount) > 0)) { notifyError(null, '请输入有效的报销金额'); return }
    setSaving(true)
    try {
      const res = await api.post('/finance/expenses/claims', {
        title: form.title.trim(), category: form.category, department_id: form.department_id || null,
        amount: Number(form.amount), currency: form.currency, expense_date: form.expense_date,
        description: form.description || null,
        items: [{ category: form.category, description: form.title.trim(), amount: Number(form.amount), expense_date: form.expense_date }],
      })
      notifySuccess(res.budget_warning ? `报销单已创建（${res.budget_warning}）` : '费用报销单创建成功')
      setModal(null)
      setForm({ title: '', category: 'travel', department_id: '', amount: '', currency: 'CNY', expense_date: new Date().toISOString().slice(0, 10), description: '' })
      reloadAll()
    } catch (e) { notifyError(e, '创建失败') } finally { setSaving(false) }
  }

  const saveBudget = async () => {
    if (!budgetForm.department_id) { notifyError(null, '请选择部门'); return }
    if (!(Number(budgetForm.budget_amount) > 0)) { notifyError(null, '请输入有效的预算金额'); return }
    setSaving(true)
    try {
      await api.post('/finance/expenses/budgets', { ...budgetForm, budget_amount: Number(budgetForm.budget_amount) })
      notifySuccess('预算保存成功')
      setModal(null)
      setBudgetForm({ department_id: '', category: 'travel', period: currentPeriod(), budget_amount: '' })
      reloadAll()
    } catch (e) { notifyError(e, '保存失败') } finally { setSaving(false) }
  }

  const claimAction = async (id, action, body = {}) => {
    try {
      await api.post(`/finance/expenses/claims/${id}/${action}`, body)
      notifySuccess('报销单操作成功')
      reloadAll()
    } catch (e) { notifyError(e, '操作失败') }
  }

  const confirmPay = async () => {
    if (!payTarget) return
    setSaving(true)
    try {
      await api.post(`/finance/expenses/claims/${payTarget.id}/pay`, { payment_method: 'bank', account_id: payAccount || undefined })
      notifySuccess('报销单已付款')
      setPayTarget(null)
      setPayAccount('')
      reloadAll()
    } catch (e) { notifyError(e, '付款失败') } finally { setSaving(false) }
  }

  const s = summary.data || {}
  const deptList = Array.isArray(departments.data) ? departments.data : []
  const accountList = Array.isArray(accounts.data) ? accounts.data : []
  const currencyList = Array.isArray(currencies.data) ? currencies.data : []

  return (
    <div className="fs-module">
      <div className="fs-kpi-grid">
        <Kpi label="报销总额" value={<Money value={s.total_amount || 0} />} hint={`共 ${s.total_count ?? 0} 笔`} icon="fa-solid fa-receipt" />
        <Kpi label="待审批" value={<Money value={s.pending_amount || 0} />} hint={`${s.pending_count ?? 0} 笔待处理`} icon="fa-solid fa-hourglass-half" tone="warning" />
        <Kpi label="已付款" value={<Money value={s.paid_amount || 0} />} hint={`${s.paid_count ?? 0} 笔已支付`} icon="fa-solid fa-circle-check" tone="success" />
        <Kpi label="预算使用率" value={`${s.budget_usage_rate ?? 0}%`} hint={`预算 ${(s.budget_total || 0).toLocaleString()} · 已用 ${(s.budget_used || 0).toLocaleString()}`} icon="fa-solid fa-chart-pie" tone="info" />
      </div>

      <div className="fs-toolbar">
        <button type="button" className="btn btn-primary" onClick={() => setModal('claim')}><i className="fa-solid fa-plus" /> 新建报销</button>
        <button type="button" className="btn btn-secondary" onClick={() => setModal('budget')}><i className="fa-solid fa-chart-pie" /> 设置预算</button>
        <button type="button" className="btn btn-secondary" onClick={reloadAll}><i className="fa-solid fa-rotate-right" /> 刷新</button>
      </div>

      <SubTabs
        active={tab}
        onChange={setTab}
        tabs={[
          { id: 'claims', label: '费用报销', icon: 'fa-solid fa-receipt' },
          { id: 'budgets', label: '费用预算', icon: 'fa-solid fa-chart-pie' },
        ]}
      />

      {tab === 'claims' ? (
        <Section title="费用报销单" subtitle="报销申请、审批、付款与预算控制一体化">
          {claims.error ? <ErrorBox error={claims.error} onRetry={claims.reload} /> : (
            <Table
              loading={claims.loading}
              rows={claims.data?.data || []}
              empty="暂无报销单"
              columns={[
                { key: 'claim_no', title: '单号', width: 150 },
                { key: 'title', title: '报销事由' },
                { key: 'category', title: '类别', width: 90, render: r => CATEGORY[r.category] || r.category },
                { key: 'applicant_name', title: '申请人', width: 90 },
                { key: 'department_name', title: '部门', width: 100 },
                { key: 'amount', title: '金额', align: 'right', render: r => <Money value={r.amount} currency={r.currency} /> },
                { key: 'base_amount', title: '本位币', align: 'right', render: r => <Money value={r.base_amount} /> },
                { key: 'status', title: '状态', width: 90, render: r => { const st = STATUS[r.status] || { label: r.status, tone: 'neutral' }; return <Badge tone={st.tone}>{st.label}</Badge> } },
                { key: 'actions', title: '操作', width: 190, render: r => (
                  <div className="fs-row-actions">
                    {['draft', 'rejected'].includes(r.status) ? <button type="button" className="btn btn-primary btn-sm" onClick={() => claimAction(r.id, 'submit')}>提交</button> : null}
                    {r.status === 'submitted' ? (
                      <>
                        <button type="button" className="btn btn-primary btn-sm" onClick={() => claimAction(r.id, 'approve')}>审批</button>
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => claimAction(r.id, 'reject')}>退回</button>
                      </>
                    ) : null}
                    {r.status === 'approved' ? <button type="button" className="btn btn-primary btn-sm" onClick={() => { setPayTarget(r); setPayAccount('') }}>付款</button> : null}
                  </div>
                ) },
              ]}
            />
          )}
        </Section>
      ) : null}

      {tab === 'budgets' ? (
        <Section title="部门费用预算" subtitle="按部门与费用类别控制预算执行">
          {budgets.error ? <ErrorBox error={budgets.error} onRetry={budgets.reload} /> : (
            <Table
              loading={budgets.loading}
              rows={budgets.data || []}
              empty="暂无预算数据"
              columns={[
                { key: 'period', title: '期间', width: 90 },
                { key: 'department_name', title: '部门' },
                { key: 'category', title: '费用类别', width: 100, render: r => CATEGORY[r.category] || r.category },
                { key: 'budget_amount', title: '预算金额', align: 'right', render: r => <Money value={r.budget_amount} /> },
                { key: 'used_amount', title: '已使用', align: 'right', render: r => <Money value={r.used_amount} /> },
                { key: 'usage_rate', title: '使用率', width: 110, render: r => <Badge tone={r.usage_rate > 100 ? 'danger' : r.usage_rate > 80 ? 'warning' : 'success'}>{r.usage_rate}%</Badge> },
              ]}
            />
          )}
        </Section>
      ) : null}

      {modal === 'claim' ? (
        <Modal
          title="新建费用报销"
          size={560}
          onClose={() => setModal(null)}
          footer={(
            <>
              <button type="button" className="btn btn-secondary" onClick={() => setModal(null)}>取消</button>
              <button type="button" className="btn btn-primary" disabled={saving} onClick={saveClaim}>{saving ? '保存中...' : '保存'}</button>
            </>
          )}
        >
          <div className="fs-form-grid">
            <Field label="报销事由 *"><input className="input" value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} placeholder="例如：客户拜访差旅费" /></Field>
            <Field label="费用类别">
              <select className="input" value={form.category} onChange={e => setForm({ ...form, category: e.target.value })}>
                {Object.entries(CATEGORY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </Field>
            <Field label="所属部门">
              <select className="input" value={form.department_id} onChange={e => setForm({ ...form, department_id: e.target.value })}>
                <option value="">请选择部门</option>
                {deptList.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </Field>
            <Field label="报销金额 *"><input className="input" type="number" value={form.amount} onChange={e => setForm({ ...form, amount: e.target.value })} placeholder="0.00" /></Field>
            <Field label="币种">
              <select className="input" value={form.currency} onChange={e => setForm({ ...form, currency: e.target.value })}>
                {(currencyList.length ? currencyList : [{ code: 'CNY' }, { code: 'USD' }]).map(c => <option key={c.code} value={c.code}>{c.code}</option>)}
              </select>
            </Field>
            <Field label="费用日期"><input className="input" type="date" value={form.expense_date} onChange={e => setForm({ ...form, expense_date: e.target.value })} /></Field>
            <Field label="说明"><input className="input" value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} /></Field>
          </div>
        </Modal>
      ) : null}

      {modal === 'budget' ? (
        <Modal
          title="设置费用预算"
          onClose={() => setModal(null)}
          footer={(
            <>
              <button type="button" className="btn btn-secondary" onClick={() => setModal(null)}>取消</button>
              <button type="button" className="btn btn-primary" disabled={saving} onClick={saveBudget}>{saving ? '保存中...' : '保存'}</button>
            </>
          )}
        >
          <Field label="部门 *">
            <select className="input" value={budgetForm.department_id} onChange={e => setBudgetForm({ ...budgetForm, department_id: e.target.value })}>
              <option value="">请选择部门</option>
              {deptList.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </Field>
          <Field label="费用类别">
            <select className="input" value={budgetForm.category} onChange={e => setBudgetForm({ ...budgetForm, category: e.target.value })}>
              {Object.entries(CATEGORY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
          <Field label="预算期间"><input className="input" type="month" value={budgetForm.period} onChange={e => setBudgetForm({ ...budgetForm, period: e.target.value })} /></Field>
          <Field label="预算金额 *"><input className="input" type="number" value={budgetForm.budget_amount} onChange={e => setBudgetForm({ ...budgetForm, budget_amount: e.target.value })} placeholder="0.00" /></Field>
        </Modal>
      ) : null}

      {payTarget ? (
        <Modal
          title={`报销付款 · ${payTarget.claim_no}`}
          onClose={() => setPayTarget(null)}
          footer={(
            <>
              <button type="button" className="btn btn-secondary" onClick={() => setPayTarget(null)}>取消</button>
              <button type="button" className="btn btn-primary" disabled={saving} onClick={confirmPay}>{saving ? '付款中...' : '确认付款'}</button>
            </>
          )}
        >
          <p className="fs-detail-notes">付款金额：<Money value={payTarget.base_amount} />（{payTarget.currency} {payTarget.amount}）</p>
          <Field label="付款账户" hint="选择出纳账户后将自动生成现金银行流水">
            <select className="input" value={payAccount} onChange={e => setPayAccount(e.target.value)}>
              <option value="">不关联出纳账户</option>
              {accountList.map(a => <option key={a.id} value={a.id}>{a.name}（余额 {a.balance.toLocaleString()}）</option>)}
            </select>
          </Field>
        </Modal>
      ) : null}
    </div>
  )
}
