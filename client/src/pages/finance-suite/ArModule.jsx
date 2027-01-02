import { useState } from 'react'
import api from '../../utils/api'
import Modal from '../../components/ui/Modal'
import { notifyError, notifySuccess } from '../../utils/feedback'
import { normalizeCurrencyList } from '../../utils/currency'
import { Kpi, Section, Badge, Money, useLoad, ErrorBox, Table, SubTabs, Field } from './shared'
import { MasterDataSelect, NumberInput, SelectInput, TextInput } from '../../components/ui/FormControls'
import { Link } from 'react-router-dom'
import { useQueryState } from '../../hooks/useQueryState'

const STATUS = {
  open: { label: '未收款', tone: 'warning' },
  partial: { label: '部分收款', tone: 'info' },
  paid: { label: '已收清', tone: 'success' },
  written_off: { label: '已核销', tone: 'neutral' },
}

const currentPeriod = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

export default function ArModule() {
  const { values, setParams } = useQueryState({ tab: 'documents' })
  const tab = values.tab
  const setTab = (next) => setParams({ tab: next }, { replace: false })
  const [modal, setModal] = useState(null)
  const [saving, setSaving] = useState(false)
  const [docForm, setDocForm] = useState({ customer_id: '', amount: '', tax_rate: '0.13', currency: 'CNY', invoice_no: '', issue_date: new Date().toISOString().slice(0, 10), due_date: '', notes: '' })
  const [receiptForm, setReceiptForm] = useState({ customer_id: '', amount: '', currency: 'CNY', receipt_date: new Date().toISOString().slice(0, 10), method: 'bank', notes: '' })
  const [collectionForm, setCollectionForm] = useState({ document_id: '', action_type: 'call', result: '', promised_date: '', promised_amount: '', notes: '' })
  const [recForm, setRecForm] = useState({ customer_id: '', period: currentPeriod(), statement_amount: '', notes: '' })
  const [writeOffForm, setWriteOffForm] = useState({ document_id: '', amount: '', reason: '' })
  const [docKeyword, setDocKeyword] = useState('')
  const [docAging, setDocAging] = useState('')
  const [docMinRemaining, setDocMinRemaining] = useState('')

  const summary = useLoad(() => api.get('/finance/ar/summary'), [], { cacheKey: 'finance:ar:summary' })
  const documents = useLoad(() => api.get('/finance/ar/documents', { params: { limit: 50 } }), [], { cacheKey: 'finance:ar:documents' })
  const receipts = useLoad(() => api.get('/finance/ar/receipts', { params: { limit: 50 } }), [], { cacheKey: 'finance:ar:receipts' })
  const collections = useLoad(() => api.get('/finance/ar/collections', { params: { limit: 50 } }), [], { cacheKey: 'finance:ar:collections' })
  const reconciliations = useLoad(() => api.get('/finance/ar/reconciliations', { params: { limit: 50 } }), [], { cacheKey: 'finance:ar:reconciliations' })
  const writeOffs = useLoad(() => api.get('/finance/ar/write-offs', { params: { limit: 50 } }), [], { cacheKey: 'finance:ar:writeoffs' })
  const aging = useLoad(() => api.get('/finance/ar/aging'), [], { cacheKey: 'finance:ar:aging' })
  const customers = useLoad(() => api.get('/crm/customers', { params: { limit: 100 } }).then(r => r.data || r || []).catch(() => []))
  const currencies = useLoad(() => api.get('/currencies').then(r => normalizeCurrencyList(r)).catch(() => []))

  const reloadAll = () => {
    summary.reload(); documents.reload(); receipts.reload(); collections.reload()
    reconciliations.reload(); writeOffs.reload(); aging.reload()
  }

  const saveDoc = async () => {
    if (!docForm.customer_id) { notifyError(null, '请选择客户'); return }
    if (!(Number(docForm.amount) > 0)) { notifyError(null, '请输入有效的金额'); return }
    if (docForm.issue_date && docForm.due_date && docForm.due_date < docForm.issue_date) { notifyError(null, '到期日不能早于开票日期'); return }
    setSaving(true)
    try {
      await api.post('/finance/ar/documents', {
        customer_id: docForm.customer_id, amount: Number(docForm.amount), tax_rate: Number(docForm.tax_rate),
        currency: docForm.currency, invoice_no: docForm.invoice_no || null, issue_date: docForm.issue_date,
        due_date: docForm.due_date || null, notes: docForm.notes || null,
      })
      notifySuccess('应收单据创建成功')
      setModal(null)
      setDocForm({ customer_id: '', amount: '', tax_rate: '0.13', currency: 'CNY', invoice_no: '', issue_date: new Date().toISOString().slice(0, 10), due_date: '', notes: '' })
      reloadAll()
    } catch (e) { notifyError(e, '创建失败') } finally { setSaving(false) }
  }

  const saveReceipt = async () => {
    if (!receiptForm.customer_id) { notifyError(null, '请选择客户'); return }
    if (!(Number(receiptForm.amount) > 0)) { notifyError(null, '请输入有效的收款金额'); return }
    setSaving(true)
    try {
      const res = await api.post('/finance/ar/receipts', {
        customer_id: receiptForm.customer_id, amount: Number(receiptForm.amount), currency: receiptForm.currency,
        receipt_date: receiptForm.receipt_date, method: receiptForm.method, notes: receiptForm.notes || null,
      })
      notifySuccess(res.allocations?.length ? `收款成功，已核销 ${res.allocations.length} 张单据` : '收款单创建成功')
      setModal(null)
      setReceiptForm({ customer_id: '', amount: '', currency: 'CNY', receipt_date: new Date().toISOString().slice(0, 10), method: 'bank', notes: '' })
      reloadAll()
    } catch (e) { notifyError(e, '收款失败') } finally { setSaving(false) }
  }

  const saveCollection = async () => {
    if (!collectionForm.document_id) { notifyError(null, '请选择应收单据'); return }
    if (collectionForm.promised_amount !== '' && collectionForm.promised_amount != null && Number(collectionForm.promised_amount) < 0) { notifyError(null, '承诺金额不能为负数'); return }
    setSaving(true)
    try {
      await api.post('/finance/ar/collections', {
        document_id: collectionForm.document_id, action_type: collectionForm.action_type, result: collectionForm.result || null,
        promised_date: collectionForm.promised_date || null, promised_amount: Number(collectionForm.promised_amount) || 0, notes: collectionForm.notes || null,
      })
      notifySuccess('催收记录创建成功')
      setModal(null)
      setCollectionForm({ document_id: '', action_type: 'call', result: '', promised_date: '', promised_amount: '', notes: '' })
      reloadAll()
    } catch (e) { notifyError(e, '创建失败') } finally { setSaving(false) }
  }

  const saveRec = async () => {
    if (!recForm.customer_id) { notifyError(null, '请选择客户'); return }
    if (recForm.statement_amount !== '' && recForm.statement_amount != null && Number(recForm.statement_amount) < 0) { notifyError(null, '对账单金额不能为负数'); return }
    setSaving(true)
    try {
      await api.post('/finance/ar/reconciliations', {
        customer_id: recForm.customer_id, period: recForm.period, statement_amount: Number(recForm.statement_amount) || 0, notes: recForm.notes || null,
      })
      notifySuccess('应收对账单创建成功')
      setModal(null)
      setRecForm({ customer_id: '', period: currentPeriod(), statement_amount: '', notes: '' })
      reloadAll()
    } catch (e) { notifyError(e, '创建失败') } finally { setSaving(false) }
  }

  const saveWriteOff = async () => {
    if (!writeOffForm.document_id) { notifyError(null, '请选择应收单据'); return }
    if (!(Number(writeOffForm.amount) > 0)) { notifyError(null, '请输入有效的核销金额'); return }
    setSaving(true)
    try {
      await api.post('/finance/ar/write-offs', {
        document_id: writeOffForm.document_id, amount: Number(writeOffForm.amount), reason: writeOffForm.reason || null,
      })
      notifySuccess('应收核销成功')
      setModal(null)
      setWriteOffForm({ document_id: '', amount: '', reason: '' })
      reloadAll()
    } catch (e) { notifyError(e, '核销失败') } finally { setSaving(false) }
  }

  const confirmRec = async (id) => {
    try {
      await api.post(`/finance/ar/reconciliations/${id}/confirm`)
      notifySuccess('应收对账已确认')
      reloadAll()
    } catch (e) { notifyError(e, '确认失败') }
  }

  const s = summary.data || {}
  const summaryUnavailable = summary.error && !summary.data
  const summaryLoading = summary.loading && !summary.data
  const customerList = Array.isArray(customers.data) ? customers.data : []
  const currencyList = Array.isArray(currencies.data) ? currencies.data : []
  const docRows = documents.data?.data || []
  const agingBuckets = aging.data?.buckets || s.aging || {}
  const agingUnavailable = aging.error && !aging.data
  const todayStr = new Date().toISOString().slice(0, 10)
  const agingKeyOf = (dueDate) => {
    if (!dueDate) return 'current'
    if (dueDate >= todayStr) return 'current'
    const days = Math.floor((new Date(todayStr) - new Date(dueDate)) / 86400000)
    if (days <= 30) return 'd1_30'
    if (days <= 60) return 'd31_60'
    if (days <= 90) return 'd61_90'
    return 'd90_plus'
  }
  const filteredDocs = docRows.filter(row => {
    if (docKeyword) {
      const q = docKeyword.toLowerCase()
      if (![row.doc_no, row.customer_name, row.invoice_no].some(v => String(v || '').toLowerCase().includes(q))) return false
    }
    if (docAging && agingKeyOf(row.due_date) !== docAging) return false
    if (docMinRemaining && !(Number(row.remaining) >= Number(docMinRemaining))) return false
    return true
  })
  const docFilterActive = Boolean(docKeyword || docAging || docMinRemaining)

  return (
    <div className="fs-module">
      {summary.error ? <ErrorBox error={summary.error} onRetry={summary.reload} updatedAt={summary.updatedAt} /> : null}
      <div className="fs-kpi-grid">
        <Kpi label="应收单据余额" value={summaryUnavailable ? '—' : summaryLoading ? '…' : <Money value={s.receivable_amount || 0} />} hint={summaryUnavailable ? '数据暂不可用' : summaryLoading ? '加载中' : `${s.receivable_count ?? 0} 张未收清单据（ar_documents）`} icon="fa-solid fa-file-invoice-dollar" />
        <Kpi label="逾期应收" value={summaryUnavailable ? '—' : summaryLoading ? '…' : <Money value={s.overdue_amount || 0} />} hint={summaryUnavailable ? '数据暂不可用' : summaryLoading ? '加载中' : `${s.overdue_count ?? 0} 张已逾期`} icon="fa-solid fa-triangle-exclamation" tone={(s.overdue_count || 0) > 0 ? 'danger' : 'success'} />
        <Kpi label="本月回款" value={summaryUnavailable ? '—' : summaryLoading ? '…' : <Money value={s.received_this_month || 0} />} hint={summaryUnavailable ? '数据暂不可用' : summaryLoading ? '加载中' : `累计回款 ${(s.received_base || 0).toLocaleString()}`} icon="fa-solid fa-hand-holding-dollar" tone="success" />
        <Kpi label="核销金额" value={summaryUnavailable ? '—' : summaryLoading ? '…' : <Money value={s.write_offs_amount || 0} />} hint={summaryUnavailable ? '数据暂不可用' : summaryLoading ? '加载中' : `催收跟进 ${s.collection_actions_count ?? 0} 次`} icon="fa-solid fa-file-circle-xmark" tone="warning" />
      </div>
      <div className="fs-muted">
        本页统计应收单据余额（ar_documents）；财务管理 <Link to="/finance?tab=sales">未收发票余额</Link> 统计销售发票未收余额（invoices），两者口径不同。
      </div>

      {aging.error ? <ErrorBox error={aging.error} onRetry={aging.reload} updatedAt={aging.updatedAt} /> : null}
      {agingUnavailable ? null : (
        <Section title="应收账龄分析" subtitle="按到期日划分未收清应收余额">
          <div className="fs-aging-grid">
            <div className="fs-aging-item"><span>未到期</span><strong><Money value={agingBuckets.current || 0} /></strong></div>
            <div className="fs-aging-item"><span>逾期 1-30 天</span><strong><Money value={agingBuckets.d1_30 || 0} /></strong></div>
            <div className="fs-aging-item"><span>逾期 31-60 天</span><strong><Money value={agingBuckets.d31_60 || 0} /></strong></div>
            <div className="fs-aging-item"><span>逾期 61-90 天</span><strong><Money value={agingBuckets.d61_90 || 0} /></strong></div>
            <div className="fs-aging-item fs-aging-danger"><span>逾期 90 天以上</span><strong><Money value={agingBuckets.d90_plus || 0} /></strong></div>
          </div>
        </Section>
      )}

      <div className="fs-toolbar">
        <button type="button" className="btn btn-primary" onClick={() => setModal('doc')}><i className="fa-solid fa-plus" /> 新增应收单据</button>
        <button type="button" className="btn btn-secondary" onClick={() => setModal('receipt')}><i className="fa-solid fa-hand-holding-dollar" /> 登记收款</button>
        <button type="button" className="btn btn-secondary" onClick={() => setModal('collection')}><i className="fa-solid fa-phone" /> 新增催收</button>
        <button type="button" className="btn btn-secondary" onClick={() => setModal('rec')}><i className="fa-solid fa-handshake" /> 新增对账</button>
        <button type="button" className="btn btn-secondary" onClick={() => setModal('writeoff')}><i className="fa-solid fa-file-circle-xmark" /> 应收核销</button>
        <button type="button" className="btn btn-secondary" onClick={reloadAll} title="刷新应收数据" aria-label="刷新应收数据"><i className="fa-solid fa-rotate-right" /> 刷新应收数据</button>
      </div>

      <SubTabs
        active={tab}
        onChange={setTab}
        tabs={[
          { id: 'documents', label: '应收单据', icon: 'fa-solid fa-file-invoice' },
          { id: 'receipts', label: '收款记录', icon: 'fa-solid fa-hand-holding-dollar' },
          { id: 'collections', label: '催收跟进', icon: 'fa-solid fa-phone' },
          { id: 'reconciliations', label: '客户对账', icon: 'fa-solid fa-handshake' },
          { id: 'writeoffs', label: '核销记录', icon: 'fa-solid fa-file-circle-xmark' },
        ]}
      />

      {tab === 'documents' ? (
        <Section title="应收单据" subtitle={docFilterActive ? `筛选当前已加载单据：${filteredDocs.length} / ${docRows.length} 张` : '销售发票与应收单据管理，支持多币种折算'}>
          <div className="fs-toolbar">
            <Field label="客户 / 单据号">
              <TextInput value={docKeyword} onChange={e => setDocKeyword(e.target.value)} placeholder="客户、单据号或发票号" aria-label="按客户或单据号筛选" />
            </Field>
            <Field label="账龄">
              <SelectInput value={docAging} onChange={e => setDocAging(e.target.value)} aria-label="按账龄筛选">
                <option value="">全部账龄</option>
                <option value="current">未到期</option>
                <option value="d1_30">逾期 1-30 天</option>
                <option value="d31_60">逾期 31-60 天</option>
                <option value="d61_90">逾期 61-90 天</option>
                <option value="d90_plus">逾期 90 天以上</option>
              </SelectInput>
            </Field>
            <Field label="未收金额不低于">
              <NumberInput value={docMinRemaining} onChange={e => setDocMinRemaining(e.target.value)} placeholder="0" aria-label="按未收金额筛选" />
            </Field>
            {docFilterActive ? <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setDocKeyword(''); setDocAging(''); setDocMinRemaining('') }}>清空筛选</button> : null}
          </div>
          {documents.error ? <ErrorBox error={documents.error} onRetry={documents.reload} updatedAt={documents.updatedAt} /> : (
            <Table
              loading={documents.loading}
              rows={filteredDocs}
              empty={docFilterActive ? '当前筛选条件下暂无应收单据' : '暂无应收单据'}
              columns={[
                { key: 'doc_no', title: '单据编号', width: 150 },
                { key: 'customer_name', title: '客户' },
                { key: 'invoice_no', title: '发票号', width: 120 },
                { key: 'total', title: '金额', align: 'right', render: r => <Money value={r.total} currency={r.currency} /> },
                { key: 'base_total', title: '本位币', align: 'right', render: r => <Money value={r.base_total} /> },
                { key: 'received_amount', title: '已收款', align: 'right', render: r => <Money value={r.received_amount} currency={r.currency} /> },
                { key: 'remaining', title: '未收', align: 'right', render: r => <Money value={r.remaining} currency={r.currency} /> },
                { key: 'due_date', title: '到期日', width: 110 },
                { key: 'status', title: '状态', width: 90, render: r => { const st = STATUS[r.status] || { label: r.status, tone: 'neutral' }; return <Badge tone={st.tone}>{st.label}</Badge> } },
              ]}
            />
          )}
        </Section>
      ) : null}

      {tab === 'receipts' ? (
        <Section title="收款记录" subtitle="收款单与应收单据核销记录">
          {receipts.error ? <ErrorBox error={receipts.error} onRetry={receipts.reload} updatedAt={receipts.updatedAt} /> : (
            <Table
              loading={receipts.loading}
              rows={receipts.data?.data || []}
              empty="暂无收款记录"
              columns={[
                { key: 'receipt_no', title: '收款单号', width: 150 },
                { key: 'customer_name', title: '客户' },
                { key: 'amount', title: '收款金额', align: 'right', render: r => <Money value={r.amount} currency={r.currency} /> },
                { key: 'base_amount', title: '本位币', align: 'right', render: r => <Money value={r.base_amount} /> },
                { key: 'receipt_date', title: '收款日期', width: 110 },
                { key: 'method', title: '方式', width: 80, render: r => r.method === 'bank' ? '银行' : '现金' },
                { key: 'notes', title: '备注' },
              ]}
            />
          )}
        </Section>
      ) : null}

      {tab === 'collections' ? (
        <Section title="催收跟进" subtitle="记录催收动作、客户承诺与回款计划">
          {collections.error ? <ErrorBox error={collections.error} onRetry={collections.reload} updatedAt={collections.updatedAt} /> : (
            <Table
              loading={collections.loading}
              rows={collections.data?.data || []}
              empty="暂无催收记录"
              columns={[
                { key: 'created_at', title: '时间', width: 150 },
                { key: 'customer_name', title: '客户' },
                { key: 'doc_no', title: '单据', width: 140 },
                { key: 'action_type', title: '方式', width: 80, render: r => ({ call: '电话', email: '邮件', visit: '拜访', letter: '函件' }[r.action_type] || r.action_type) },
                { key: 'result', title: '结果' },
                { key: 'promised_date', title: '承诺日期', width: 110 },
                { key: 'promised_amount', title: '承诺金额', align: 'right', render: r => <Money value={r.promised_amount} /> },
              ]}
            />
          )}
        </Section>
      ) : null}

      {tab === 'reconciliations' ? (
        <Section title="客户对账" subtitle="核对客户对账单与账面应收金额">
          {reconciliations.error ? <ErrorBox error={reconciliations.error} onRetry={reconciliations.reload} updatedAt={reconciliations.updatedAt} /> : (
            <Table
              loading={reconciliations.loading}
              rows={reconciliations.data?.data || []}
              empty="暂无对账记录"
              columns={[
                { key: 'period', title: '期间', width: 90 },
                { key: 'customer_name', title: '客户' },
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

      {tab === 'writeoffs' ? (
        <Section title="核销记录" subtitle="坏账核销与尾差核销记录">
          {writeOffs.error ? <ErrorBox error={writeOffs.error} onRetry={writeOffs.reload} updatedAt={writeOffs.updatedAt} /> : (
            <Table
              loading={writeOffs.loading}
              rows={writeOffs.data?.data || []}
              empty="暂无核销记录"
              columns={[
                { key: 'created_at', title: '时间', width: 150 },
                { key: 'customer_name', title: '客户' },
                { key: 'doc_no', title: '单据', width: 140 },
                { key: 'amount', title: '核销金额', align: 'right', render: r => <Money value={r.amount} /> },
                { key: 'reason', title: '原因' },
                { key: 'approver_name', title: '审批人', width: 90 },
              ]}
            />
          )}
        </Section>
      ) : null}

      {modal === 'doc' ? (
        <Modal
          title="新增应收单据"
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
            <Field label="客户 *">
              <MasterDataSelect
                value={docForm.customer_id}
                onChange={value => setDocForm({ ...docForm, customer_id: value })}
                options={customerList.map(c => ({ value: c.id, label: c.name, code: c.code || c.customer_no || '', description: c.contact_person || c.contact_phone || '' }))}
                placeholder="请选择客户"
                searchPlaceholder="搜索客户名称 / 编码"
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

      {modal === 'receipt' ? (
        <Modal
          title="登记收款"
          size={560}
          onClose={() => setModal(null)}
          footer={(
            <>
              <button type="button" className="btn btn-secondary" onClick={() => setModal(null)}>取消</button>
              <button type="button" className="btn btn-primary" disabled={saving} onClick={saveReceipt}>{saving ? '提交中...' : '确认收款'}</button>
            </>
          )}
        >
          <div className="fs-form-grid">
            <Field label="客户 *">
              <MasterDataSelect
                value={receiptForm.customer_id}
                onChange={value => setReceiptForm({ ...receiptForm, customer_id: value })}
                options={customerList.map(c => ({ value: c.id, label: c.name, code: c.code || c.customer_no || '', description: c.contact_person || c.contact_phone || '' }))}
                placeholder="请选择客户"
                searchPlaceholder="搜索客户名称 / 编码"
              />
            </Field>
            <Field label="收款金额 *"><NumberInput  type="number" value={receiptForm.amount} onChange={e => setReceiptForm({ ...receiptForm, amount: e.target.value })} placeholder="0.00" /></Field>
            <Field label="币种">
              <SelectInput  value={receiptForm.currency} onChange={e => setReceiptForm({ ...receiptForm, currency: e.target.value })}>
                {(currencyList.length ? currencyList : [{ code: 'CNY' }, { code: 'USD' }]).map(c => <option key={c.code} value={c.code}>{c.code}</option>)}
              </SelectInput>
            </Field>
            <Field label="收款日期"><TextInput  type="date" value={receiptForm.receipt_date} onChange={e => setReceiptForm({ ...receiptForm, receipt_date: e.target.value })} /></Field>
            <Field label="收款方式">
              <SelectInput  value={receiptForm.method} onChange={e => setReceiptForm({ ...receiptForm, method: e.target.value })}>
                <option value="bank">银行转账</option>
                <option value="cash">现金</option>
              </SelectInput>
            </Field>
            <Field label="备注" hint="系统将按到期日自动核销未收单据"><TextInput  value={receiptForm.notes} onChange={e => setReceiptForm({ ...receiptForm, notes: e.target.value })} /></Field>
          </div>
        </Modal>
      ) : null}

      {modal === 'collection' ? (
        <Modal
          title="新增催收记录"
          onClose={() => setModal(null)}
          footer={(
            <>
              <button type="button" className="btn btn-secondary" onClick={() => setModal(null)}>取消</button>
              <button type="button" className="btn btn-primary" disabled={saving} onClick={saveCollection}>{saving ? '保存中...' : '保存'}</button>
            </>
          )}
        >
          <Field label="应收单据 *">
            <SelectInput  value={collectionForm.document_id} onChange={e => setCollectionForm({ ...collectionForm, document_id: e.target.value })}>
              <option value="">请选择单据</option>
              {docRows.filter(d => ['open', 'partial'].includes(d.status)).map(d => <option key={d.id} value={d.id}>{d.doc_no} · {d.customer_name} · 未收 {d.remaining}</option>)}
            </SelectInput>
          </Field>
          <Field label="催收方式">
            <SelectInput  value={collectionForm.action_type} onChange={e => setCollectionForm({ ...collectionForm, action_type: e.target.value })}>
              <option value="call">电话</option>
              <option value="email">邮件</option>
              <option value="visit">拜访</option>
              <option value="letter">函件</option>
            </SelectInput>
          </Field>
          <Field label="催收结果"><TextInput  value={collectionForm.result} onChange={e => setCollectionForm({ ...collectionForm, result: e.target.value })} placeholder="例如：客户确认本周付款" /></Field>
          <Field label="承诺日期"><TextInput  type="date" value={collectionForm.promised_date} onChange={e => setCollectionForm({ ...collectionForm, promised_date: e.target.value })} /></Field>
          <Field label="承诺金额"><NumberInput  type="number" value={collectionForm.promised_amount} onChange={e => setCollectionForm({ ...collectionForm, promised_amount: e.target.value })} /></Field>
          <Field label="备注"><TextInput  value={collectionForm.notes} onChange={e => setCollectionForm({ ...collectionForm, notes: e.target.value })} /></Field>
        </Modal>
      ) : null}

      {modal === 'rec' ? (
        <Modal
          title="新增客户对账"
          onClose={() => setModal(null)}
          footer={(
            <>
              <button type="button" className="btn btn-secondary" onClick={() => setModal(null)}>取消</button>
              <button type="button" className="btn btn-primary" disabled={saving} onClick={saveRec}>{saving ? '保存中...' : '保存'}</button>
            </>
          )}
        >
          <Field label="客户 *">
            <SelectInput  value={recForm.customer_id} onChange={e => setRecForm({ ...recForm, customer_id: e.target.value })}>
              <option value="">请选择客户</option>
              {customerList.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </SelectInput>
          </Field>
          <Field label="对账期间"><TextInput  type="month" value={recForm.period} onChange={e => setRecForm({ ...recForm, period: e.target.value })} /></Field>
          <Field label="客户对账单金额"><NumberInput  type="number" value={recForm.statement_amount} onChange={e => setRecForm({ ...recForm, statement_amount: e.target.value })} placeholder="0.00" /></Field>
          <Field label="备注"><TextInput  value={recForm.notes} onChange={e => setRecForm({ ...recForm, notes: e.target.value })} /></Field>
        </Modal>
      ) : null}

      {modal === 'writeoff' ? (
        <Modal
          title="应收核销"
          onClose={() => setModal(null)}
          footer={(
            <>
              <button type="button" className="btn btn-secondary" onClick={() => setModal(null)}>取消</button>
              <button type="button" className="btn btn-primary" disabled={saving} onClick={saveWriteOff}>{saving ? '提交中...' : '确认核销'}</button>
            </>
          )}
        >
          <Field label="应收单据 *">
            <SelectInput  value={writeOffForm.document_id} onChange={e => setWriteOffForm({ ...writeOffForm, document_id: e.target.value })}>
              <option value="">请选择单据</option>
              {docRows.filter(d => ['open', 'partial'].includes(d.status)).map(d => <option key={d.id} value={d.id}>{d.doc_no} · {d.customer_name} · 未收 {d.remaining}</option>)}
            </SelectInput>
          </Field>
          <Field label="核销金额 *"><NumberInput  type="number" value={writeOffForm.amount} onChange={e => setWriteOffForm({ ...writeOffForm, amount: e.target.value })} placeholder="0.00" /></Field>
          <Field label="核销原因"><TextInput  value={writeOffForm.reason} onChange={e => setWriteOffForm({ ...writeOffForm, reason: e.target.value })} placeholder="例如：小额尾差核销" /></Field>
        </Modal>
      ) : null}
    </div>
  )
}
