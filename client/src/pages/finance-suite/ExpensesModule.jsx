import { useEffect, useState } from 'react'
import { useQueryState } from '../../hooks/useQueryState'
import api from '../../utils/api'
import Modal from '../../components/ui/Modal'
import { notifyError, notifySuccess } from '../../utils/feedback'
import { normalizeCurrencyList } from '../../utils/currency'
import { Kpi, Section, Badge, Money, useLoad, ErrorBox, Table, SubTabs, Field } from './shared'
import { NumberInput, SelectInput, TextInput } from '../../components/ui/FormControls'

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
  const { values, setParams } = useQueryState({ tab: 'claims' })
  const tab = values.tab
  const setTab = (next) => setParams({ tab: next }, { replace: false })
  const [modal, setModal] = useState(null)
  const [payTarget, setPayTarget] = useState(null)
  const [saving, setSaving] = useState(false)
  const [form, setForm] = useState({ title: '', category: 'travel', department_id: '', amount: '', currency: 'CNY', expense_date: new Date().toISOString().slice(0, 10), description: '' })
  const [budgetForm, setBudgetForm] = useState({ department_id: '', category: 'travel', period: currentPeriod(), budget_amount: '' })
  const [payAccount, setPayAccount] = useState('')
  const [claimKeyword, setClaimKeyword] = useState('')
  const [claimCategory, setClaimCategory] = useState('')
  const [claimStatus, setClaimStatus] = useState('')
  const [budgetPeriod, setBudgetPeriod] = useState('')
  const [budgetDept, setBudgetDept] = useState('')
  const [budgetCategory, setBudgetCategory] = useState('')
  const [appliedClaimKeyword, setAppliedClaimKeyword] = useState('')

  // 关键词输入做 250ms 防抖，避免逐字敲击触发整表重新查询
  useEffect(() => {
    const t = setTimeout(() => setAppliedClaimKeyword(claimKeyword.trim()), 250)
    return () => clearTimeout(t)
  }, [claimKeyword])

  const summary = useLoad(() => api.get('/finance/expenses/summary'))
  const claimParams = {
    limit: 50,
    ...(claimCategory ? { category: claimCategory } : {}),
    ...(claimStatus ? { status: claimStatus } : {}),
    ...(appliedClaimKeyword ? { keyword: appliedClaimKeyword } : {}),
  }
  // 报销单筛选（类别 / 状态 / 关键词）与预算筛选（期间 / 部门 / 类别）均交服务端过滤，
  // 缓存键包含筛选条件，避免命中上一次不同筛选的缓存数据。
  const claims = useLoad(() => api.get('/finance/expenses/claims', { params: claimParams }), [claimCategory, claimStatus, appliedClaimKeyword], { cacheKey: `finance:expenses:claims:${claimCategory}:${claimStatus}:${appliedClaimKeyword}` })
  const budgetParams = {
    ...(budgetPeriod ? { period: budgetPeriod } : {}),
    ...(budgetDept ? { department_id: budgetDept } : {}),
    ...(budgetCategory ? { category: budgetCategory } : {}),
  }
  const budgets = useLoad(() => api.get('/finance/expenses/budgets', { params: budgetParams }), [budgetPeriod, budgetDept, budgetCategory], { cacheKey: `finance:expenses:budgets:${budgetPeriod}:${budgetDept}:${budgetCategory}` })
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
  const claimRows = claims.data?.data || []
  const claimTotal = claims.data?.total ?? claimRows.length
  const budgetRows = budgets.data || []
  const claimFilterActive = Boolean(claimKeyword || claimCategory || claimStatus)
  const budgetFilterActive = Boolean(budgetPeriod || budgetDept || budgetCategory)

  return (
    <div className="fs-module">
      <div className="fs-kpi-grid">
        <Kpi label="报销总额" value={<Money value={s.total_amount || 0} />} hint={`共 ${s.total_count ?? 0} 笔`} icon="fa-solid fa-receipt" />
        <Kpi label="待审批" value={<Money value={s.pending_amount || 0} />} hint={`${s.pending_count ?? 0} 笔待处理`} icon="fa-solid fa-hourglass-half" tone="warning" />
        <Kpi label="已付款" value={<Money value={s.paid_amount || 0} />} hint={`${s.paid_count ?? 0} 笔已支付`} icon="fa-solid fa-circle-check" tone="success" />
        <Kpi label="预算使用率" value={s.budget_total > 0 ? `${s.budget_usage_rate ?? 0}%` : '—'} hint={s.budget_total > 0 ? `预算 ${(s.budget_total || 0).toLocaleString()} · 已用 ${(s.budget_used || 0).toLocaleString()}` : '未设置预算，无法计算使用率'} icon="fa-solid fa-chart-pie" tone="info" />
      </div>

      <div className="fs-toolbar">
        <button type="button" className="btn btn-primary" onClick={() => setModal('claim')}><i className="fa-solid fa-plus" /> 新建报销</button>
        <button type="button" className="btn btn-secondary" onClick={() => setModal('budget')}><i className="fa-solid fa-chart-pie" /> 设置预算</button>
        <button type="button" className="btn btn-secondary" onClick={reloadAll} title="刷新费用数据" aria-label="刷新费用数据"><i className="fa-solid fa-rotate-right" /> 刷新费用数据</button>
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
        <Section title="费用报销单" subtitle={claimFilterActive ? `按筛选条件共 ${claimTotal} 笔（服务端筛选）` : '报销申请、审批、付款与预算控制一体化'}>
          <div className="fs-toolbar">
            <Field label="单号 / 申请人 / 事由">
              <TextInput value={claimKeyword} onChange={e => setClaimKeyword(e.target.value)} placeholder="单号、申请人或事由" aria-label="按单号或申请人筛选报销单" />
            </Field>
            <Field label="费用类别">
              <SelectInput value={claimCategory} onChange={e => setClaimCategory(e.target.value)} aria-label="按费用类别筛选">
                <option value="">全部类别</option>
                {Object.entries(CATEGORY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </SelectInput>
            </Field>
            <Field label="状态">
              <SelectInput value={claimStatus} onChange={e => setClaimStatus(e.target.value)} aria-label="按报销状态筛选">
                <option value="">全部状态</option>
                {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
              </SelectInput>
            </Field>
            {claimFilterActive ? <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setClaimKeyword(''); setClaimCategory(''); setClaimStatus('') }}>清空筛选</button> : null}
          </div>
          {claims.error ? <ErrorBox error={claims.error} onRetry={claims.reload} updatedAt={claims.updatedAt} /> : (
            <Table
              loading={claims.loading}
              rows={claimRows}
              empty={claimFilterActive ? '当前筛选条件下暂无报销单' : '暂无报销单'}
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
        <Section title="部门费用预算" subtitle={budgetFilterActive ? `按筛选条件共 ${budgetRows.length} 条（服务端筛选）` : '按部门与费用类别控制预算执行'}>
          <div className="fs-toolbar">
            <Field label="期间">
              <TextInput type="month" value={budgetPeriod} onChange={e => setBudgetPeriod(e.target.value)} aria-label="按预算期间筛选" />
            </Field>
            <Field label="部门">
              <SelectInput value={budgetDept} onChange={e => setBudgetDept(e.target.value)} aria-label="按预算部门筛选">
                <option value="">全部部门</option>
                {deptList.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
              </SelectInput>
            </Field>
            <Field label="费用类别">
              <SelectInput value={budgetCategory} onChange={e => setBudgetCategory(e.target.value)} aria-label="按预算费用类别筛选">
                <option value="">全部类别</option>
                {Object.entries(CATEGORY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </SelectInput>
            </Field>
            {budgetFilterActive ? <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setBudgetPeriod(''); setBudgetDept(''); setBudgetCategory('') }}>清空筛选</button> : null}
          </div>
          {budgets.error ? <ErrorBox error={budgets.error} onRetry={budgets.reload} updatedAt={budgets.updatedAt} /> : (
            <Table
              loading={budgets.loading}
              rows={budgetRows}
              empty={budgetFilterActive ? '当前筛选条件下暂无预算数据' : '暂无预算数据'}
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
            <Field label="报销事由 *"><TextInput  value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} placeholder="例如：客户拜访差旅费" /></Field>
            <Field label="费用类别">
              <SelectInput  value={form.category} onChange={e => setForm({ ...form, category: e.target.value })}>
                {Object.entries(CATEGORY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </SelectInput>
            </Field>
            <Field label="所属部门">
              <SelectInput  value={form.department_id} onChange={e => setForm({ ...form, department_id: e.target.value })}>
                <option value="">请选择部门</option>
                {deptList.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
              </SelectInput>
            </Field>
            <Field label="报销金额 *"><NumberInput  type="number" value={form.amount} onChange={e => setForm({ ...form, amount: e.target.value })} placeholder="0.00" /></Field>
            <Field label="币种">
              <SelectInput  value={form.currency} onChange={e => setForm({ ...form, currency: e.target.value })}>
                {(currencyList.length ? currencyList : [{ code: 'CNY' }, { code: 'USD' }]).map(c => <option key={c.code} value={c.code}>{c.code}</option>)}
              </SelectInput>
            </Field>
            <Field label="费用日期"><TextInput  type="date" value={form.expense_date} onChange={e => setForm({ ...form, expense_date: e.target.value })} /></Field>
            <Field label="说明"><TextInput  value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} /></Field>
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
            <SelectInput  value={budgetForm.department_id} onChange={e => setBudgetForm({ ...budgetForm, department_id: e.target.value })}>
              <option value="">请选择部门</option>
              {deptList.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
            </SelectInput>
          </Field>
          <Field label="费用类别">
            <SelectInput  value={budgetForm.category} onChange={e => setBudgetForm({ ...budgetForm, category: e.target.value })}>
              {Object.entries(CATEGORY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </SelectInput>
          </Field>
          <Field label="预算期间"><TextInput  type="month" value={budgetForm.period} onChange={e => setBudgetForm({ ...budgetForm, period: e.target.value })} /></Field>
          <Field label="预算金额 *"><NumberInput  type="number" value={budgetForm.budget_amount} onChange={e => setBudgetForm({ ...budgetForm, budget_amount: e.target.value })} placeholder="0.00" /></Field>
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
            <SelectInput  value={payAccount} onChange={e => setPayAccount(e.target.value)}>
              <option value="">不关联出纳账户</option>
              {accountList.map(a => <option key={a.id} value={a.id}>{a.name}（余额 {a.balance.toLocaleString()}）</option>)}
            </SelectInput>
          </Field>
        </Modal>
      ) : null}
    </div>
  )
}
