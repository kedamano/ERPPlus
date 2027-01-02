import { useState } from 'react'
import { useQueryState } from '../../hooks/useQueryState'
import api from '../../utils/api'
import Modal from '../../components/ui/Modal'
import { notifyError, notifySuccess } from '../../utils/feedback'
import { normalizeCurrencyList } from '../../utils/currency'
import { Kpi, Section, Badge, Money, useLoad, ErrorBox, Table, SubTabs, Field } from './shared'
import { MasterDataSelect, NumberInput, SelectInput, TextInput } from '../../components/ui/FormControls'
import { Link } from 'react-router-dom'

const STATUS = {
  open: { label: '未付款', tone: 'warning' },
  partial: { label: '部分付款', tone: 'info' },
  paid: { label: '已付清', tone: 'success' },
}

const currentPeriod = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

export default function ApModule() {
  const { values, setParams } = useQueryState({ tab: 'documents' })
  const tab = values.tab
  const setTab = (next) => setParams({ tab: next }, { replace: false })
  const [modal, setModal] = useState(null)
  const [saving, setSaving] = useState(false)
  const [docForm, setDocForm] = useState({ supplier_id: '', amount: '', tax_rate: '0.13', currency: 'CNY', invoice_no: '', issue_date: new Date().toISOString().slice(0, 10), due_date: '', notes: '' })
  const [payForm, setPayForm] = useState({ supplier_id: '', amount: '', currency: 'CNY', payment_date: new Date().toISOString().slice(0, 10), method: 'bank', notes: '' })
  const [recForm, setRecForm] = useState({ supplier_id: '', period: currentPeriod(), statement_amount: '', notes: '' })
  const [agingOpen, setAgingOpen] = useState(true)

  const summary = useLoad(() => api.get('/finance/ap/summary'), [], { cacheKey: 'finance:ap:summary' })
  const documents = useLoad(() => api.get('/finance/ap/documents', { params: { limit: 50 } }), [], { cacheKey: 'finance:ap:documents' })
  const payments = useLoad(() => api.get('/finance/ap/payments', { params: { limit: 50 } }), [], { cacheKey: 'finance:ap:payments' })
  const reconciliations = useLoad(() => api.get('/finance/ap/reconciliations', { params: { limit: 50 } }), [], { cacheKey: 'finance:ap:reconciliations' })
  const suppliers = useLoad(() => api.get('/inventory/suppliers', { params: { limit: 100 } }).then(r => r.data || r || []).catch(() => []))
  const currencies = useLoad(() => api.get('/currencies').then(r => normalizeCurrencyList(r)).catch(() => []))

  const reloadAll = () => { summary.reload(); documents.reload(); payments.reload(); reconciliations.reload() }

  const saveDoc = async () => {
    if (!docForm.supplier_id) { notifyError(null, '请选择供应商'); return }
    if (!(Number(docForm.amount) > 0)) { notifyError(null, '请输入有效的金额'); return }
    if (docForm.issue_date && docForm.due_date && docForm.due_date < docForm.issue_date) { notifyError(null, '到期日不能早于开票日期'); return }
    setSaving(true)
    try {
      await api.post('/finance/ap/documents', {
        supplier_id: docForm.supplier_id, amount: Number(docForm.amount), tax_rate: Number(docForm.tax_rate),
        currency: docForm.currency, invoice_no: docForm.invoice_no || null, issue_date: docForm.issue_date,
        due_date: docForm.due_date || null, notes: docForm.notes || null,
      })
      notifySuccess('应付单据创建成功')
      setModal(null)
      setDocForm({ supplier_id: '', amount: '', tax_rate: '0.13', currency: 'CNY', invoice_no: '', issue_date: new Date().toISOString().slice(0, 10), due_date: '', notes: '' })
      reloadAll()
    } catch (e) { notifyError(e, '创建失败') } finally { setSaving(false) }
  }

  const savePayment = async () => {
    if (!payForm.supplier_id) { notifyError(null, '请选择供应商'); return }
    if (!(Number(payForm.amount) > 0)) { notifyError(null, '请输入有效的付款金额'); return }
    setSaving(true)
    try {
      const res = await api.post('/finance/ap/payments', {
        supplier_id: payForm.supplier_id, amount: Number(payForm.amount), currency: payForm.currency,
        payment_date: payForm.payment_date, method: payForm.method, notes: payForm.notes || null,
      })
      notifySuccess(res.allocations?.length ? `付款成功，已核销 ${res.allocations.length} 张单据` : '付款单创建成功')
      setModal(null)
      setPayForm({ supplier_id: '', amount: '', currency: 'CNY', payment_date: new Date().toISOString().slice(0, 10), method: 'bank', notes: '' })
      reloadAll()
    } catch (e) { notifyError(e, '付款失败') } finally { setSaving(false) }
  }

  const saveRec = async () => {
    if (!recForm.supplier_id) { notifyError(null, '请选择供应商'); return }
    if (recForm.statement_amount !== '' && recForm.statement_amount != null && Number(recForm.statement_amount) < 0) { notifyError(null, '对账单金额不能为负数'); return }
    setSaving(true)
    try {
      await api.post('/finance/ap/reconciliations', {
        supplier_id: recForm.supplier_id, period: recForm.period, statement_amount: Number(recForm.statement_amount) || 0, notes: recForm.notes || null,
      })
      notifySuccess('应付对账单创建成功')
      setModal(null)
      setRecForm({ supplier_id: '', period: currentPeriod(), statement_amount: '', notes: '' })
      reloadAll()
    } catch (e) { notifyError(e, '创建失败') } finally { setSaving(false) }
  }

  const confirmRec = async (id) => {
    try {
      await api.post(`/finance/ap/reconciliations/${id}/confirm`)
      notifySuccess('应付对账已确认')
      reloadAll()
    } catch (e) { notifyError(e, '确认失败') }
  }

  const s = summary.data || {}
  const summaryUnavailable = summary.error && !summary.data
  const summaryLoading = summary.loading && !summary.data
  const supplierList = Array.isArray(suppliers.data) ? suppliers.data : []
  const currencyList = Array.isArray(currencies.data) ? currencies.data : []
  const aging = s.aging || {}

  return (
    <div className="fs-module">
      {summary.error ? <ErrorBox error={summary.error} onRetry={summary.reload} updatedAt={summary.updatedAt} /> : null}
      <div className="fs-kpi-grid">
        <Kpi label="应付单据余额" value={summaryUnavailable ? '—' : summaryLoading ? '…' : <Money value={s.payable_amount || 0} />} hint={summaryUnavailable ? '数据暂不可用' : summaryLoading ? '加载中' : `${s.payable_count ?? 0} 张未付清单据（ap_documents）`} icon="fa-solid fa-file-invoice-dollar" />
        <Kpi label="逾期应付" value={summaryUnavailable ? '—' : summaryLoading ? '…' : <Money value={s.overdue_amount || 0} />} hint={summaryUnavailable ? '数据暂不可用' : summaryLoading ? '加载中' : `${s.overdue_count ?? 0} 张已逾期`} icon="fa-solid fa-triangle-exclamation" tone={(s.overdue_count || 0) > 0 ? 'danger' : 'success'} />
        <Kpi label="本月付款" value={summaryUnavailable ? '—' : summaryLoading ? '…' : <Money value={s.paid_this_month || 0} />} hint={summaryUnavailable ? '数据暂不可用' : summaryLoading ? '加载中' : `累计付款 ${(s.paid_base || 0).toLocaleString()}`} icon="fa-solid fa-money-check-dollar" tone="success" />
        <Kpi label="供应商数量" value={summaryUnavailable ? '—' : summaryLoading ? '…' : (s.suppliers_count ?? 0)} hint={summaryUnavailable ? '数据暂不可用' : summaryLoading ? '加载中' : `应付单据 ${s.documents_count ?? 0} 张`} icon="fa-solid fa-truck-field" tone="info" />
      </div>
      <div className="fs-muted">
        本页统计应付单据余额（ap_documents）；财务管理 <Link to="/finance?tab=purchase">未付发票余额</Link> 统计采购发票未付余额（invoices），两者口径不同。
      </div>

      <Section
        title="应付账龄分析"
        subtitle="按到期日划分未付清应付余额"
        actions={<button type="button" className="btn btn-secondary btn-sm" onClick={() => setAgingOpen(v => !v)} aria-expanded={agingOpen}>{agingOpen ? '收起账龄分布' : '展开账龄分布'}</button>}
      >
        {agingOpen ? (
          <div className="fs-aging-grid">
            <div className="fs-aging-item"><span>未到期</span><strong><Money value={aging.current || 0} /></strong></div>
            <div className="fs-aging-item"><span>逾期 1-30 天</span><strong><Money value={aging.d1_30 || 0} /></strong></div>
            <div className="fs-aging-item"><span>逾期 31-60 天</span><strong><Money value={aging.d31_60 || 0} /></strong></div>
            <div className="fs-aging-item"><span>逾期 61-90 天</span><strong><Money value={aging.d61_90 || 0} /></strong></div>
            <div className="fs-aging-item fs-aging-danger"><span>逾期 90 天以上</span><strong><Money value={aging.d90_plus || 0} /></strong></div>
          </div>
        ) : <div className="fs-muted">账龄分布已收起，点击右上角“展开账龄分布”查看。</div>}
      </Section>

      <div className="fs-toolbar">
        <button type="button" className="btn btn-primary" onClick={() => setModal('doc')}><i className="fa-solid fa-plus" /> 新增应付单据</button>
        <button type="button" className="btn btn-secondary" onClick={() => setModal('pay')}><i className="fa-solid fa-money-check-dollar" /> 登记付款</button>
        <button type="button" className="btn btn-secondary" onClick={() => setModal('rec')}><i className="fa-solid fa-handshake" /> 新增对账</button>
        <button type="button" className="btn btn-secondary" onClick={reloadAll} title="刷新应付数据" aria-label="刷新应付数据"><i className="fa-solid fa-rotate-right" /> 刷新应付数据</button>
      </div>

      <SubTabs
        active={tab}
        onChange={setTab}
        tabs={[
          { id: 'documents', label: '应付单据', icon: 'fa-solid fa-file-invoice' },
          { id: 'payments', label: '付款记录', icon: 'fa-solid fa-money-check-dollar' },
          { id: 'reconciliations', label: '供应商对账', icon: 'fa-solid fa-handshake' },
        ]}
      />

      {tab === 'documents' ? (
        <Section title="应付单据" subtitle="采购发票与应付单据管理，支持多币种折算">
          {documents.error ? <ErrorBox error={documents.error} onRetry={documents.reload} updatedAt={documents.updatedAt} /> : (
            <Table
              loading={documents.loading}
              rows={documents.data?.data || []}
              empty="暂无应付单据"
              columns={[
                { key: 'doc_no', title: '单据编号', width: 150 },
                { key: 'supplier_name', title: '供应商' },
                { key: 'invoice_no', title: '发票号', width: 120 },
                { key: 'total', title: '金额', align: 'right', render: r => <Money value={r.total} currency={r.currency} /> },
                { key: 'base_total', title: '本位币', align: 'right', render: r => <Money value={r.base_total} /> },
                { key: 'paid_amount', title: '已付款', align: 'right', render: r => <Money value={r.paid_amount} currency={r.currency} /> },
                { key: 'remaining', title: '未付', align: 'right', render: r => <Money value={r.remaining} currency={r.currency} /> },
                { key: 'due_date', title: '到期日', width: 110 },
                { key: 'status', title: '状态', width: 90, render: r => { const st = STATUS[r.status] || { label: r.status, tone: 'neutral' }; return <Badge tone={st.tone}>{st.label}</Badge> } },
              ]}
            />
          )}
        </Section>
      ) : null}

      {tab === 'payments' ? (
        <Section title="付款记录" subtitle="付款单与应付单据核销记录">
          {payments.error ? <ErrorBox error={payments.error} onRetry={payments.reload} updatedAt={payments.updatedAt} /> : (
            <Table
              loading={payments.loading}
              rows={payments.data?.data || []}
              empty="暂无付款记录"
              columns={[
                { key: 'payment_no', title: '付款单号', width: 150 },
                { key: 'supplier_name', title: '供应商' },
                { key: 'amount', title: '付款金额', align: 'right', render: r => <Money value={r.amount} currency={r.currency} /> },
                { key: 'base_amount', title: '本位币', align: 'right', render: r => <Money value={r.base_amount} /> },
                { key: 'payment_date', title: '付款日期', width: 110 },
                { key: 'method', title: '方式', width: 80, render: r => r.method === 'bank' ? '银行' : '现金' },
                { key: 'notes', title: '备注' },
              ]}
            />
          )}
        </Section>
      ) : null}

      {tab === 'reconciliations' ? (
        <Section title="供应商对账" subtitle="核对供应商对账单与账面应付金额">
          {reconciliations.error ? <ErrorBox error={reconciliations.error} onRetry={reconciliations.reload} updatedAt={reconciliations.updatedAt} /> : (
            <Table
              loading={reconciliations.loading}
              rows={reconciliations.data?.data || []}
              empty="暂无对账记录"
              columns={[
                { key: 'period', title: '期间', width: 90 },
                { key: 'supplier_name', title: '供应商' },
                { key: 'statement_amount', title: '对账单金额', align: 'right', render: r => <Money value={r.statement_amount} /> },
                { key: 'book_amount', title: '账面金额', align: 'right', render: r => <Money value={r.book_amount} /> },
                { key: 'difference', title: '差异', align: 'right', render: r => <Money value={r.difference} /> },
                { key: 'status', title: '状态', width: 90, render: r => <Badge tone={r.status === 'confirmed' ? 'success' : 'warning'}>{r.status === 'confirmed' ? '已确认' : '草稿'}</Badge> },
                { key: 'actions', title: '操作', width: 100, render: r => r.status === 'draft' ? <button type="button" className="btn btn-primary btn-sm" onClick={() => confirmRec(r.id)}>确认</button> : <span className="fs-muted">已确认</span> },
              ]}
            />
          )}
        </Section>
      ) : null}

      {modal === 'doc' ? (
        <Modal
          title="新增应付单据"
          size={560}
          onClose={() => setModal(null)}
          footer={(
            <>
              <button type="button" className="btn btn-secondary" onClick={() => setModal(null)}>取消</button>
              <button type="button" className="btn btn-primary" disabled={saving} onClick={saveDoc}>{saving ? '保存中...' : '保存'}</button>
            </>
          )}
        >
          <div className="fs-form-grid">
            <Field label="供应商 *">
              <MasterDataSelect
                value={docForm.supplier_id}
                onChange={value => setDocForm({ ...docForm, supplier_id: value })}
                options={supplierList.map(sup => ({ value: sup.id, label: sup.name, code: sup.code || sup.supplier_no || '', description: sup.contact_person || sup.phone || '' }))}
                placeholder="请选择供应商"
                searchPlaceholder="搜索供应商名称 / 编码"
              />
            </Field>
            <Field label="发票号"><TextInput  value={docForm.invoice_no} onChange={e => setDocForm({ ...docForm, invoice_no: e.target.value })} /></Field>
            <Field label="不含税金额 *"><NumberInput  type="number" value={docForm.amount} onChange={e => setDocForm({ ...docForm, amount: e.target.value })} placeholder="0.00" /></Field>
            <Field label="税率"><NumberInput  type="number" step="0.01" value={docForm.tax_rate} onChange={e => setDocForm({ ...docForm, tax_rate: e.target.value })} /></Field>
            <Field label="币种">
              <SelectInput  value={docForm.currency} onChange={e => setDocForm({ ...docForm, currency: e.target.value })}>
                {(currencyList.length ? currencyList : [{ code: 'CNY' }, { code: 'USD' }]).map(c => <option key={c.code} value={c.code}>{c.code}</option>)}
              </SelectInput>
            </Field>
            <Field label="开票日期"><TextInput  type="date" value={docForm.issue_date} onChange={e => setDocForm({ ...docForm, issue_date: e.target.value })} /></Field>
            <Field label="到期日"><TextInput  type="date" value={docForm.due_date} onChange={e => setDocForm({ ...docForm, due_date: e.target.value })} /></Field>
            <Field label="备注"><TextInput  value={docForm.notes} onChange={e => setDocForm({ ...docForm, notes: e.target.value })} /></Field>
          </div>
        </Modal>
      ) : null}

      {modal === 'pay' ? (
        <Modal
          title="登记付款"
          size={560}
          onClose={() => setModal(null)}
          footer={(
            <>
              <button type="button" className="btn btn-secondary" onClick={() => setModal(null)}>取消</button>
              <button type="button" className="btn btn-primary" disabled={saving} onClick={savePayment}>{saving ? '提交中...' : '确认付款'}</button>
            </>
          )}
        >
          <div className="fs-form-grid">
            <Field label="供应商 *">
              <MasterDataSelect
                value={payForm.supplier_id}
                onChange={value => setPayForm({ ...payForm, supplier_id: value })}
                options={supplierList.map(sup => ({ value: sup.id, label: sup.name, code: sup.code || sup.supplier_no || '', description: sup.contact_person || sup.phone || '' }))}
                placeholder="请选择供应商"
                searchPlaceholder="搜索供应商名称 / 编码"
              />
            </Field>
            <Field label="付款金额 *"><NumberInput  type="number" value={payForm.amount} onChange={e => setPayForm({ ...payForm, amount: e.target.value })} placeholder="0.00" /></Field>
            <Field label="币种">
              <SelectInput  value={payForm.currency} onChange={e => setPayForm({ ...payForm, currency: e.target.value })}>
                {(currencyList.length ? currencyList : [{ code: 'CNY' }, { code: 'USD' }]).map(c => <option key={c.code} value={c.code}>{c.code}</option>)}
              </SelectInput>
            </Field>
            <Field label="付款日期"><TextInput  type="date" value={payForm.payment_date} onChange={e => setPayForm({ ...payForm, payment_date: e.target.value })} /></Field>
            <Field label="付款方式">
              <SelectInput  value={payForm.method} onChange={e => setPayForm({ ...payForm, method: e.target.value })}>
                <option value="bank">银行转账</option>
                <option value="cash">现金</option>
              </SelectInput>
            </Field>
            <Field label="备注" hint="系统将按到期日自动核销未付单据"><TextInput  value={payForm.notes} onChange={e => setPayForm({ ...payForm, notes: e.target.value })} /></Field>
          </div>
        </Modal>
      ) : null}

      {modal === 'rec' ? (
        <Modal
          title="新增供应商对账"
          onClose={() => setModal(null)}
          footer={(
            <>
              <button type="button" className="btn btn-secondary" onClick={() => setModal(null)}>取消</button>
              <button type="button" className="btn btn-primary" disabled={saving} onClick={saveRec}>{saving ? '保存中...' : '保存'}</button>
            </>
          )}
        >
          <Field label="供应商 *">
            <MasterDataSelect
              value={recForm.supplier_id}
              onChange={value => setRecForm({ ...recForm, supplier_id: value })}
              options={supplierList.map(sup => ({ value: sup.id, label: sup.name, code: sup.code || sup.supplier_no || '', description: sup.contact_person || sup.phone || '' }))}
              placeholder="请选择供应商"
              searchPlaceholder="搜索供应商名称 / 编码"
            />
          </Field>
          <Field label="对账期间"><TextInput  type="month" value={recForm.period} onChange={e => setRecForm({ ...recForm, period: e.target.value })} /></Field>
          <Field label="供应商对账单金额"><NumberInput  type="number" value={recForm.statement_amount} onChange={e => setRecForm({ ...recForm, statement_amount: e.target.value })} placeholder="0.00" /></Field>
          <Field label="备注"><TextInput  value={recForm.notes} onChange={e => setRecForm({ ...recForm, notes: e.target.value })} /></Field>
        </Modal>
      ) : null}
    </div>
  )
}
