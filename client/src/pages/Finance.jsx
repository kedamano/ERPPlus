import { useState, useEffect, useCallback, useRef } from 'react'
import api from '../utils/api'
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend } from 'recharts'
import DataTable from '../components/ui/DataTable'
import Modal from '../components/ui/Modal'
import { EmptyState } from '../components/ui/StateView'
import { useQueryState } from '../hooks/useQueryState'
import { notifyError, notifySuccess } from '../utils/feedback'
import DocumentOcrModal from '../components/DocumentOcrModal'
import { matchByName } from '../utils/ocrMatch'
import { formatMoney, normalizeCurrencyList } from '../utils/currency'
import { NumberInput, SelectInput, TextInput } from '../components/ui/FormControls'
import { Link } from 'react-router-dom'
import { ErrorBox, Loading } from './finance-suite/shared'

const ACCOUNT_TYPE = {
  asset: { label: '资产', cls: 'badge-primary' },
  liability: { label: '负债', cls: 'badge-warning' },
  income: { label: '收入', cls: 'badge-success' },
  revenue: { label: '收入', cls: 'badge-success' },
  cost: { label: '成本', cls: 'badge-danger' },
  equity: { label: '权益', cls: 'badge-info' },
  expense: { label: '费用', cls: 'badge-danger' },
}

const VOUCHER_TYPES = {
  general: '普通凭证',
  payment: '付款凭证',
  receipt: '收款凭证',
  purchase: '采购凭证',
  sales: '销售凭证',
  transfer: '转账凭证',
  adjustment: '调整凭证',
}

const INVOICE_STATUS = {
  paid: { sales: '已收清', purchase: '已付清', cls: 'badge-success' },
  partial: { sales: '部分收款', purchase: '部分付款', cls: 'badge-warning' },
  unpaid: { sales: '未收款', purchase: '未付款', cls: 'badge-danger' },
  overdue: { sales: '已逾期', purchase: '已逾期', cls: 'badge-danger' },
}

const TABS = [
  { id: 'dashboard', label: '财务概览', icon: 'fa-solid fa-coins' },
  { id: 'vouchers', label: '凭证管理', icon: 'fa-solid fa-file-invoice' },
  { id: 'sales', label: '应收账款', icon: 'fa-solid fa-file-invoice-dollar' },
  { id: 'purchase', label: '应付账款', icon: 'fa-solid fa-arrow-up-from-bracket' },
  { id: 'accounts', label: '会计科目', icon: 'fa-solid fa-book' },
]

export default function FinancePage() {
  // Tab / 页码 / 筛选写入 URL：刷新后保持原位置
  const { values, setParams } = useQueryState({ tab: 'dashboard', page: 1, vstatus: '', istatus: '', action: '' })
  const { tab, page, vstatus, istatus, action } = values
  const limit = 20
  const loadSeq = useRef(0)

  const [vouchers, setVouchers] = useState([])
  const [invoices, setInvoices] = useState([])
  const [accounts, setAccounts] = useState([])
  const [stats, setStats] = useState({})
  const [statsError, setStatsError] = useState(null)
  const [statsReady, setStatsReady] = useState(false)
  const [statsUpdatedAt, setStatsUpdatedAt] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [modal, setModal] = useState(null)
  const [modalError, setModalError] = useState('')
  const [form, setForm] = useState({})
  const [voucherItems, setVoucherItems] = useState([
    { account_id: '', description: '', debit: 0, credit: 0 },
    { account_id: '', description: '', debit: 0, credit: 0 },
  ])
  const [invoiceType, setInvoiceType] = useState('sales')
  const [customers, setCustomers] = useState([])
  const [suppliers, setSuppliers] = useState([])
  const [totalPages, setTotalPages] = useState(1)
  const [total, setTotal] = useState(0)
  // 付款弹窗：目标发票与本次付款金额
  const [payTarget, setPayTarget] = useState(null)
  const [payAmount, setPayAmount] = useState('')
  const [payError, setPayError] = useState('')
  const [ocrOpen, setOcrOpen] = useState(false)
  const [currencies, setCurrencies] = useState([])

  const refreshStats = () => {
    setStatsError(null)
    return api.get('/finance/stats')
      .then(res => { setStats(res || {}); setStatsReady(true); setStatsUpdatedAt(Date.now()); setStatsError(null) })
      .catch(err => setStatsError(err))
  }

  useEffect(() => {
    refreshStats()
    api.get('/finance/accounts').then(setAccounts).catch(() => {})
    api.get('/currencies').then(r => setCurrencies(normalizeCurrencyList(r))).catch(() => {})
  }, [])

  useEffect(() => {
    if (action !== 'ocr') return
    setOcrOpen(true)
    setParams({ action: '' }, { replace: true })
  }, [action, setParams])

  // 发票弹窗需要客户/供应商下拉，用于提交真实 ID 而非自由文本
  const loadInvoiceParties = () => Promise.all([
    api.get('/crm/customers', { params: { limit: 100 } })
      .then(r => { const rows = r.data || []; setCustomers(rows); return rows })
      .catch(() => { setCustomers([]); return [] }),
    api.get('/inventory/suppliers', { params: { limit: 100 } })
      .then(r => { const rows = r.data || []; setSuppliers(rows); return rows })
      .catch(() => { setSuppliers([]); return [] }),
  ])

  const applyOcrInvoice = async (result) => {
    const nextType = result.docType === 'purchase_order' ? 'purchase'
      : result.docType === 'sales_order' ? 'sales'
        : (tab === 'purchase' ? 'purchase' : 'sales')
    const [customerList, supplierList] = await loadInvoiceParties()
    const party = matchByName(nextType === 'sales' ? customerList : supplierList, result.counterparty)
    const amount = Number(result.amount) || Number(result.total) || 0
    const tax = Number(result.tax) || 0
    const taxRate = amount > 0 && tax > 0 ? Math.round((tax / amount) * 100) / 100 : 0.13
    setInvoiceType(nextType)
    setForm({
      customer_id: nextType === 'sales' ? (party?.id || '') : null,
      supplier_id: nextType === 'purchase' ? (party?.id || '') : null,
      amount,
      tax_rate: taxRate,
      currency: result.currency || 'CNY',
      due_date: result.dueDate || result.date || '',
      notes: [
        result.documentNo ? `单据号 ${result.documentNo}` : '',
        result.counterparty ? `对方 ${result.counterparty}` : '',
        result.notes || '',
      ].filter(Boolean).join(' · '),
    })
    setModalError('')
    setModal('invoice')
    notifySuccess('已填入识别结果，请核对后保存')
    if (!party) notifyError(null, `未匹配到${nextType === 'sales' ? '客户' : '供应商'}，请手动选择`)
  }

  /**
   * 列表加载。tab 与接口的映射集中在这里：
   * vouchers → 凭证；sales → 应收；purchase → 应付。
   * （历史上把 tab 直接当接口键用，导致应收/应付页签始终取不到数据。）
   */
  const loadTab = useCallback(async (t, p) => {
    if (t === 'dashboard' || t === 'accounts') return Promise.resolve()
    const seq = ++loadSeq.current
    setLoading(true)
    setError('')
    try {
      if (t === 'vouchers') {
        const r = await api.get('/finance/vouchers', { params: { page: p, limit, ...(vstatus ? { status: vstatus } : {}) } })
        if (seq !== loadSeq.current) return
        setVouchers(r.data || [])
        setTotal(r.total || 0)
        setTotalPages(r.totalPages || 1)
        return
      }
      if (t === 'sales' && istatus === 'overdue') {
        const fetchAll = async (status) => {
          const first = await api.get('/finance/invoices', { params: { page: 1, limit: 100, type: 'sales', status } })
          const pages = first.totalPages || 1
          if (pages <= 1) return first.data || []
          const rest = await Promise.all(Array.from({ length: pages - 1 }, (_, i) => api.get('/finance/invoices', { params: { page: i + 2, limit: 100, type: 'sales', status } })))
          return [...(first.data || []), ...rest.flatMap(r => r.data || [])]
        }
        const [unpaid, partial] = await Promise.all([fetchAll('unpaid'), fetchAll('partial')])
        if (seq !== loadSeq.current) return
        const today = new Date().toISOString().slice(0, 10)
        const overdueRows = [...unpaid, ...partial]
          .filter(inv => inv.due_date && inv.due_date < today)
          .sort((a, b) => String(a.due_date).localeCompare(String(b.due_date)))
        const start = (p - 1) * limit
        setInvoices(overdueRows.slice(start, start + limit))
        setTotal(overdueRows.length)
        setTotalPages(Math.max(1, Math.ceil(overdueRows.length / limit)))
        return
      }
      const r = await api.get('/finance/invoices', { params: { page: p, limit, type: t, ...(istatus ? { status: istatus } : {}) } })
      if (seq !== loadSeq.current) return
      setInvoices(r.data || [])
      setTotal(r.total || 0)
      setTotalPages(r.totalPages || 1)
    } catch (e) {
      if (seq === loadSeq.current) setError(e.error || e.message || '加载失败')
    } finally {
      if (seq === loadSeq.current) setLoading(false)
    }
  }, [vstatus, istatus, limit])

  useEffect(() => { loadTab(tab, page) }, [tab, page, vstatus, istatus, loadTab])

  const switchTab = (t) => setParams({ tab: t, page: 1, vstatus: '', istatus: '' }, { replace: false })
  const openModal = (type) => { setModal(type); setForm({}); setModalError('') }
  const closeModal = () => { setModal(null); setForm({}); setModalError('') }
  const handlePageChange = (p) => setParams({ page: p }, { replace: false })

  const saveVoucher = async () => {
    if (!voucherItems.length) { setModalError('请添加至少一条凭证明细'); return }
    for (const item of voucherItems) {
      if (!item.account_id) { setModalError('每条明细必须选择会计科目'); return }
      if (Number(item.debit) < 0 || Number(item.credit) < 0) { setModalError('借贷金额不能为负数'); return }
      if (!item.debit && !item.credit) { setModalError('每条明细的借方或贷方金额不能都为零'); return }
    }
    if (Math.abs(voucherItems.reduce((s, i) => s + i.debit - i.credit, 0)) > 0.01) {
      setModalError('借贷不平衡，请检查')
      return
    }
    setModalError('')
    try {
      await api.post('/finance/vouchers', { ...form, date: form.date || new Date().toISOString().slice(0, 10), items: voucherItems })
      notifySuccess('凭证已创建')
      closeModal()
      loadTab('vouchers', 1)
      refreshStats()
    } catch (e) { notifyError(e, '保存失败') }
  }

  const saveInvoice = async () => {
    // 提交真实关联 ID；应收挂客户，应付挂供应商，另一个字段清空
    const partyId = invoiceType === 'sales' ? form.customer_id : form.supplier_id
    if (!partyId) { setModalError(invoiceType === 'sales' ? '请选择关联客户' : '请选择关联供应商'); return }
    const amount = Number(form.amount)
    if (!Number.isFinite(amount) || amount <= 0) { setModalError('发票金额必须大于 0'); return }
    const payload = {
      type: invoiceType,
      amount,
      tax_rate: form.tax_rate ?? 0.13,
      currency: form.currency || 'CNY',
      due_date: form.due_date,
      notes: form.notes,
      customer_id: invoiceType === 'sales' ? partyId : null,
      supplier_id: invoiceType === 'purchase' ? partyId : null,
    }
    setModalError('')
    try {
      await api.post('/finance/invoices', payload)
      notifySuccess('发票已创建')
      closeModal()
      loadTab(invoiceType, 1)
      refreshStats()
    } catch (e) { notifyError(e, '保存失败') }
  }

  const openPay = (inv) => {
    setPayTarget(inv)
    setPayAmount('')
    setPayError('')
  }

  const submitPay = async () => {
    if (!payTarget) return
    const remaining = Number(payTarget.total || 0) - Number(payTarget.paid_amount || 0)
    const amt = payAmount === '' ? remaining : Number(payAmount)
    if (!Number.isFinite(amt) || amt <= 0) { setPayError('付款金额必须大于 0'); return }
    if (amt > remaining + 1e-9) { setPayError(`付款金额不能超过未付金额 ¥${remaining.toLocaleString()}`); return }
    try {
      const r = await api.patch(`/finance/invoices/${payTarget.id}/pay`, { amount: payAmount === '' ? null : amt })
      notifySuccess(r.message || '付款成功')
      setPayTarget(null)
      loadTab(tab, page)
      refreshStats()
    } catch (e) { setPayError(e.error || e.message || '付款失败') }
  }

  const deleteInvoice = async (id) => {
    if (!confirm(tab === 'sales' ? '确定要删除该发票吗？已发生收款的发票无法删除。' : '确定要删除该发票吗？已发生付款的发票无法删除。')) return
    try {
      await api.delete(`/finance/invoices/${id}`)
      notifySuccess('发票已删除')
      loadTab(tab, page)
      refreshStats()
    } catch (e) { notifyError(e, '删除失败') }
  }

  // ======== 列定义 ========
  const voucherColumns = [
    { key: 'voucher_no', title: '凭证号', sortable: true, render: v => <span style={{ fontFamily: 'monospace', fontSize: 13, color: 'var(--primary)', fontWeight: 600 }}>{v.voucher_no || '-'}</span> },
    { key: 'date', title: '日期', sortable: true, render: v => <span style={{ fontSize: 13 }}>{v.date || '-'}</span> },
    { key: 'type', title: '类型', render: v => <span className="badge badge-info">{VOUCHER_TYPES[v.type] || v.type || '-'}</span> },
    { key: 'description', title: '摘要', render: v => <span style={{ display: 'inline-block', maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', verticalAlign: 'bottom' }}>{v.description || '-'}</span> },
    { key: 'total_debit', title: '借方合计', sortable: true, align: 'right', render: v => <span style={{ fontWeight: 600 }}>¥{Number(v.total_debit || 0).toLocaleString()}</span> },
    { key: 'total_credit', title: '贷方合计', align: 'right', render: v => <span style={{ fontWeight: 600 }}>¥{Number(v.total_credit || 0).toLocaleString()}</span> },
    { key: 'status', title: '状态', render: v => <span className={`badge ${v.status === 'posted' ? 'badge-success' : 'badge-warning'}`}>{v.status === 'posted' ? '已过账' : '草稿'}</span> },
    { key: 'creator_name', title: '制单人', render: v => <span style={{ fontSize: 13 }}>{v.creator_name || '-'}</span> },
  ]

  const today = new Date().toISOString().slice(0, 10)
  const invoiceColumns = [
    { key: 'invoice_no', title: '发票号', sortable: true, render: inv => <span style={{ fontFamily: 'monospace', fontSize: 13 }}>{inv.invoice_no || '-'}</span> },
    { key: 'party', title: tab === 'sales' ? '客户' : '供应商', render: inv => <span style={{ fontWeight: 500 }}>{inv.customer_name || inv.supplier_name || '-'}</span> },
    { key: 'amount', title: '金额', sortable: true, align: 'right', render: inv => formatMoney(inv.amount, inv.currency) },
    { key: 'tax', title: '税额', align: 'right', render: inv => <span style={{ color: 'var(--text-muted)' }}>{formatMoney(inv.tax, inv.currency)}</span> },
    {
      key: 'total', title: '合计', sortable: true, align: 'right',
      render: inv => (
        <span style={{ fontWeight: 600, color: 'var(--primary)' }}>
          {formatMoney(inv.total, inv.currency)}
          {inv.currency && inv.currency !== 'CNY' && (
            <span style={{ display: 'block', fontSize: 11, fontWeight: 400, color: 'var(--text-muted)' }}>
              ≈ {formatMoney(inv.base_total, 'CNY')}
            </span>
          )}
        </span>
      ),
    },
    {
      key: 'due_date', title: '到期日',
      render: inv => {
        const overdue = inv.due_date && inv.due_date < today && inv.status !== 'paid'
        return <span style={{ fontSize: 13, color: overdue ? 'var(--danger)' : 'var(--text-muted)' }}>{inv.due_date || '-'}</span>
      },
    },
    { key: 'paid_amount', title: tab === 'sales' ? '已收金额' : '已付金额', align: 'right', render: inv => formatMoney(inv.paid_amount, inv.currency) },
    {
      key: 'status', title: '状态',
      render: inv => {
        const s = INVOICE_STATUS[inv.status]
        const label = s ? (s[tab] || s.purchase) : inv.status || '-'
        return <span className={'badge ' + (s?.cls || 'badge-secondary')}>{label}</span>
      },
    },
    {
      key: 'actions', title: '操作', width: 110,
      render: inv => (
        <div style={{ display: 'flex', gap: 6 }}>
          {inv.status !== 'paid' && (
            <button className="btn btn-sm" style={{ background: 'var(--success-soft)', color: 'var(--success)', border: 'none' }} onClick={() => openPay(inv)} aria-label={`付款 ${inv.invoice_no}`} title="付款">
              <i className="fa-solid fa-credit-card" />
            </button>
          )}
          <button className="btn btn-sm" style={{ background: 'var(--danger-soft)', color: 'var(--danger)', border: 'none' }} onClick={() => deleteInvoice(inv.id)} aria-label={`删除发票 ${inv.invoice_no}`} title="删除">
            <i className="fa-solid fa-trash-can" />
          </button>
        </div>
      ),
    },
  ]

  const accountColumns = [
    { key: 'code', title: '科目编码', sortable: true, render: a => <span style={{ fontFamily: 'monospace', fontWeight: 600, color: 'var(--primary)' }}>{a.code || '-'}</span> },
    { key: 'name', title: '科目名称', render: a => <span style={{ fontWeight: 500 }}>{a.name || '-'}</span> },
    {
      key: 'type', title: '科目类型',
      render: a => {
        const t = ACCOUNT_TYPE[a.type] || { label: a.type || '-', cls: 'badge-secondary' }
        return <span className={`badge ${t.cls}`}>{t.label}</span>
      },
    },
    { key: 'balance', title: '余额', sortable: true, align: 'right', render: a => <span style={{ fontWeight: 600 }}>¥{Number(a.balance || 0).toLocaleString()}</span> },
    { key: 'description', title: '说明', render: a => <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>{a.description || '-'}</span> },
  ]

  const trendData = (stats.monthlyIncome || []).map((m, i) => ({
    month: m.month,
    income: m.total,
    expense: stats.monthlyExpense?.[i]?.total || 0,
  }))

  return (
    <div>
      <div className="page-header">
        <h1><i className="fa-solid fa-coins" style={{ marginRight: 10, color: 'var(--primary)' }} />财务管理</h1>
        <p>凭证管理、应收应付、账款分析、财务报表全面支持</p>
      </div>

      <div className="tabs" role="tablist">
        {TABS.map(t => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => switchTab(t.id)}
            className={`tab ${tab === t.id ? 'active' : ''}`}>
            <i className={t.icon} />{t.label}
          </button>
        ))}
      </div>

      {tab === 'dashboard' && (
        <div>
          {statsError ? <ErrorBox error={statsError} onRetry={refreshStats} updatedAt={statsUpdatedAt} /> : null}
          {!statsReady && !statsError ? <Loading text="加载财务概览..." /> : null}
          {statsReady ? (
          <div className="stats-grid">
            <div className="stat-card">
              <div className="stat-icon" style={{ background: 'var(--primary-light)', color: 'var(--primary)' }}><i className="fa-solid fa-building-columns" /></div>
              <div className="stat-content">
                <div className="stat-value">¥{((stats.bankBalance || 0) / 10000).toFixed(0)}万</div>
                <div className="stat-label">银行余额</div>
              </div>
            </div>
            <div className="stat-card">
              <div className="stat-icon" style={{ background: 'var(--primary-light)', color: 'var(--primary)' }}><i className="fa-solid fa-file-invoice-dollar" /></div>
              <div className="stat-content">
                <div className="stat-value">¥{((stats.receivables || 0) / 10000).toFixed(0)}万</div>
                <div className="stat-label">未收发票余额</div>
                <div className="stat-sub">销售发票未收余额（财务管理口径）</div>
                {stats.overdueReceivables > 0 && <div className="stat-change down">逾期 {stats.overdueReceivables} 笔</div>}
              </div>
            </div>
            <div className="stat-card">
              <div className="stat-icon" style={{ background: 'var(--danger-soft)', color: 'var(--danger)' }}><i className="fa-solid fa-arrow-up-from-bracket" /></div>
              <div className="stat-content">
                <div className="stat-value">¥{((stats.payables || 0) / 10000).toFixed(0)}万</div>
                <div className="stat-label">未付发票余额</div>
                <div className="stat-sub">采购发票未付余额（财务管理口径）</div>
              </div>
            </div>
            <div className="stat-card">
              <div className="stat-icon" style={{ background: 'var(--warning-soft)', color: 'var(--warning)' }}><i className="fa-solid fa-gem" /></div>
              <div className="stat-content">
                <div className="stat-value">¥{((stats.totalAssets || 0) / 10000).toFixed(0)}万</div>
                <div className="stat-label">总资产</div>
              </div>
            </div>
          </div>
          ) : null}
          <div className="fs-muted" style={{ marginTop: 8 }}>
            本页「未收发票余额」统计销售发票未收余额；财务云 <Link to="/finance-suite/ar">应收管理</Link> 统计应收单据余额，两者口径不同。概览与简化资产负债表仅汇总银行余额、未收/未付发票与总资产，不含完整科目余额。
          </div>

          <div className="grid-2">
            <div className="card">
              <div className="card-header"><h3><i className="fa-solid fa-chart-bar" style={{ marginRight: 8, color: 'var(--primary)' }} />收支趋势</h3></div>
              <div className="card-body">
                {trendData.length === 0 ? (
                  <EmptyState icon="fa-solid fa-chart-column" title="暂无收支数据" hint="开具发票并发生收付款后，这里会按月份展示趋势" />
                ) : (
                  <div className="chart-container">
                    <ResponsiveContainer>
                      <BarChart data={trendData}>
                        <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                        <XAxis dataKey="month" tick={{ fontSize: 12, fill: 'var(--text-muted)' }} />
                        <YAxis tick={{ fontSize: 11, fill: 'var(--text-muted)' }} tickFormatter={v => `${(v / 10000).toFixed(0)}万`} />
                        <Tooltip formatter={(v, name) => [`¥${Number(v).toLocaleString()}`, name]} />
                        <Legend />
                        <Bar dataKey="income" name="收入" fill="#4f46e5" radius={[4, 4, 0, 0]} />
                        <Bar dataKey="expense" name="支出" fill="#ef4444" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>
            </div>

            <div className="card">
              <div className="card-header"><h3><i className="fa-solid fa-book" style={{ marginRight: 8, color: 'var(--primary)' }} />主要科目余额</h3></div>
              <DataTable
                card={false}
                columns={accountColumns}
                rows={accounts.slice(0, 8)}
                empty={{ icon: 'fa-solid fa-book', title: '暂无科目数据' }}
              />
            </div>
          </div>

          {/* 资产负债简表 */}
          <div className="card" style={{ marginTop: 20 }}>
            <div className="card-header"><h3><i className="fa-solid fa-scale-balanced" style={{ marginRight: 8, color: 'var(--primary)' }} />简化资产负债表</h3><span style={{ fontSize: 13, color: 'var(--text-muted)' }}>截至今日</span></div>
            <div className="card-body">
              <div className="grid-2">
                <div>
                  <h4 style={{ marginBottom: 12, color: 'var(--primary)' }}>资产</h4>
                  {[
                    { name: '库存现金', val: stats.cashBalance },
                    { name: '银行存款', val: stats.bankBalance },
                    { name: '未收发票余额', val: stats.receivables },
                  ].map(item => (
                    <div key={item.name} style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0', borderBottom: '1px solid var(--border)', fontSize: 14 }}>
                      <span>{item.name}</span>
                      <span style={{ fontWeight: 600 }}>¥{(item.val || 0).toLocaleString()}</span>
                    </div>
                  ))}
                  <div style={{ display: 'flex', justifyContent: 'space-between', padding: '12px 0', fontWeight: 700, color: 'var(--primary)', fontSize: 15 }}>
                    <span>资产合计</span>
                    <span>¥{((stats.cashBalance || 0) + (stats.bankBalance || 0) + (stats.receivables || 0)).toLocaleString()}</span>
                  </div>
                </div>
                <div>
                  <h4 style={{ marginBottom: 12, color: 'var(--danger)' }}>负债</h4>
                  {[
                    { name: '应付账款', val: stats.payables },
                    { name: '应交税费', val: stats.taxPayable },
                  ].map(item => (
                    <div key={item.name} style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0', borderBottom: '1px solid var(--border)', fontSize: 14 }}>
                      <span>{item.name}</span>
                      <span style={{ fontWeight: 600 }}>¥{(item.val || 0).toLocaleString()}</span>
                    </div>
                  ))}
                  <div style={{ display: 'flex', justifyContent: 'space-between', padding: '12px 0', fontWeight: 700, color: 'var(--danger)', fontSize: 15 }}>
                    <span>负债合计</span>
                    <span>¥{((stats.payables || 0) + (stats.taxPayable || 0)).toLocaleString()}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {tab === 'vouchers' && (
        <>
          <div className="search-bar">
            <SelectInput  style={{ width: 150 }} value={vstatus} onChange={e => setParams({ vstatus: e.target.value, page: 1 }, { replace: false })} aria-label="按凭证状态筛选">
              <option value="">全部状态</option>
              <option value="draft">草稿</option>
              <option value="posted">已过账</option>
            </SelectInput>
            <div style={{ flex: 1 }} />
            <button className="btn btn-primary" onClick={() => openModal('voucher')}><i className="fa-solid fa-plus" />新增凭证</button>
          </div>
          <DataTable
            columns={voucherColumns}
            rows={vouchers}
            loading={loading}
            error={error}
            onRetry={() => loadTab('vouchers', page)}
            empty={{ icon: 'fa-solid fa-file-invoice', title: '暂无凭证', hint: '点击「新增凭证」录入第一张记账凭证' }}
            pagination={{ page, limit, total, totalPages, onChange: handlePageChange }}
          />
        </>
      )}

      {(tab === 'sales' || tab === 'purchase') && (
        <>
          <div className="search-bar">
            <SelectInput  style={{ width: 150 }} value={istatus} onChange={e => setParams({ istatus: e.target.value, page: 1 }, { replace: false })} aria-label="按发票状态筛选">
              <option value="">全部状态</option>
              <option value="unpaid">{tab === 'sales' ? '未收款' : '未付款'}</option>
              <option value="partial">{tab === 'sales' ? '部分收款' : '部分付款'}</option>
              <option value="paid">{tab === 'sales' ? '已收清' : '已付清'}</option>
              <option value="overdue">逾期（未结清）</option>
            </SelectInput>
            <div style={{ flex: 1 }} />
            <button className="btn btn-secondary" onClick={() => setOcrOpen(true)}>
              <i className="fa-solid fa-wand-magic-sparkles" /> AI 识别单据
            </button>
            <button className="btn btn-primary" onClick={() => { setInvoiceType(tab); loadInvoiceParties(); openModal('invoice') }}>
              <i className="fa-solid fa-plus" style={{ marginRight: 6 }} />{`新增${tab === 'sales' ? '应收' : '应付'}发票`}
            </button>
          </div>
          {tab === 'sales' && istatus === 'overdue' ? (
            <div className="fs-muted" style={{ marginBottom: 8 }}>逾期筛选：到期日早于今天且未收清的销售发票（跨全部页汇总）。</div>
          ) : null}
          <DataTable
            columns={invoiceColumns}
            rows={invoices}
            loading={loading}
            error={error}
            onRetry={() => loadTab(tab, page)}
            empty={{ icon: 'fa-solid fa-file-invoice-dollar', title: tab === 'sales' ? '暂无应收发票' : '暂无应付发票', hint: '点击右上角按钮开具发票' }}
            pagination={{ page, limit, total, totalPages, onChange: handlePageChange }}
          />
        </>
      )}

      {tab === 'accounts' && (
        <DataTable
          columns={accountColumns}
          rows={accounts}
          empty={{ icon: 'fa-solid fa-book', title: '暂无会计科目' }}
          caption="会计科目表"
        />
      )}

      {/* 凭证弹窗 */}
      <Modal
        open={modal === 'voucher'}
        title="新增记账凭证"
        size={700}
        onClose={closeModal}
        footer={(
          <>
            <button className="btn btn-secondary" onClick={closeModal}>取消</button>
            <button className="btn btn-primary" onClick={saveVoucher}>保存凭证</button>
          </>
        )}
      >
        {modalError && <div role="alert" style={{ color: 'var(--danger)', marginBottom: 10 }}>{modalError}</div>}
        <div className="grid-2">
          <div className="form-group"><label className="form-label">日期</label><TextInput  type="date" value={form.date || ''} onChange={e => setForm(f => ({ ...f, date: e.target.value }))} /></div>
          <div className="form-group"><label className="form-label">凭证类型</label>
            <SelectInput  value={form.type || 'general'} onChange={e => setForm(f => ({ ...f, type: e.target.value }))}>
              <option value="general">普通凭证</option><option value="payment">付款凭证</option><option value="receipt">收款凭证</option>
            </SelectInput>
          </div>
          <div className="form-group" style={{ gridColumn: '1/-1' }}><label className="form-label">摘要</label><TextInput  value={form.description || ''} onChange={e => setForm(f => ({ ...f, description: e.target.value }))} /></div>
        </div>

        <label className="form-label">凭证明细（借贷平衡）</label>
        <table style={{ width: '100%', marginBottom: 12 }}>
          <thead><tr><th style={{ padding: '8px', background: 'var(--bg)', borderRadius: 4 }}>科目</th><th>摘要</th><th>借方</th><th>贷方</th><th /></tr></thead>
          <tbody>
            {voucherItems.map((item, i) => (
              <tr key={i}>
                <td style={{ padding: '4px 4px' }}>
                  <SelectInput  value={item.account_id} onChange={e => { const ni = [...voucherItems]; ni[i] = { ...ni[i], account_id: e.target.value }; setVoucherItems(ni) }}>
                    <option value="">选择科目</option>
                    {accounts.map(a => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}
                  </SelectInput>
                </td>
                <td style={{ padding: '4px 4px' }}>
                  <TextInput  placeholder="摘要" value={item.description} onChange={e => { const ni = [...voucherItems]; ni[i] = { ...ni[i], description: e.target.value }; setVoucherItems(ni) }} />
                </td>
                <td style={{ padding: '4px 4px' }}>
                  <NumberInput  type="number" placeholder="0.00" value={item.debit || ''} onChange={e => { const ni = [...voucherItems]; ni[i] = { ...ni[i], debit: Number(e.target.value), credit: 0 }; setVoucherItems(ni) }} />
                </td>
                <td style={{ padding: '4px 4px' }}>
                  <NumberInput  type="number" placeholder="0.00" value={item.credit || ''} onChange={e => { const ni = [...voucherItems]; ni[i] = { ...ni[i], credit: Number(e.target.value), debit: 0 }; setVoucherItems(ni) }} />
                </td>
                <td><button className="btn btn-danger btn-sm" onClick={() => setVoucherItems(items => items.filter((_, j) => j !== i))} aria-label="删除明细"><i className="fa-solid fa-xmark" /></button></td>
              </tr>
            ))}
          </tbody>
        </table>
        <button className="btn btn-secondary btn-sm" onClick={() => setVoucherItems(items => [...items, { account_id: '', description: '', debit: 0, credit: 0 }])}>+ 添加行</button>
        <div style={{ textAlign: 'right', marginTop: 12, fontWeight: 600 }}>
          借方：¥{voucherItems.reduce((s, i) => s + (i.debit || 0), 0).toLocaleString()} &nbsp;&nbsp;
          贷方：¥{voucherItems.reduce((s, i) => s + (i.credit || 0), 0).toLocaleString()}
          {voucherItems.reduce((s, i) => s + i.debit - i.credit, 0) !== 0 && (
            <span style={{ color: 'var(--danger)', marginLeft: 8 }}><i className="fa-solid fa-triangle-exclamation" /> 借贷不平衡</span>
          )}
        </div>
      </Modal>

      {/* 发票弹窗 */}
      <Modal
        open={modal === 'invoice'}
        title={`新增${invoiceType === 'sales' ? '应收' : '应付'}发票`}
        size={480}
        onClose={closeModal}
        footer={(
          <>
            <button className="btn btn-secondary" onClick={closeModal}>取消</button>
            <button className="btn btn-primary" onClick={saveInvoice}>保存</button>
          </>
        )}
      >
        {modalError && <div role="alert" style={{ color: 'var(--danger)', marginBottom: 10 }}>{modalError}</div>}
        <div className="grid-2">
          <div className="form-group" style={{ gridColumn: '1/-1' }}>
            <label className="form-label" htmlFor="invoice-party">{invoiceType === 'sales' ? '关联客户' : '关联供应商'}</label>
            <SelectInput
              id="invoice-party"
              aria-required="true"
              value={invoiceType === 'sales' ? (form.customer_id || '') : (form.supplier_id || '')}
              onChange={e => setForm(f => invoiceType === 'sales'
                ? { ...f, customer_id: e.target.value, supplier_id: null }
                : { ...f, supplier_id: e.target.value, customer_id: null })}
            >
              <option value="">-- 请选择{invoiceType === 'sales' ? '客户' : '供应商'} --</option>
              {(invoiceType === 'sales' ? customers : suppliers).map(p => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </SelectInput>
            {(invoiceType === 'sales' ? customers : suppliers).length === 0 && (
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>
                暂无可选{invoiceType === 'sales' ? '客户，请先在 CRM 模块新增客户' : '供应商，请先在供应链模块新增供应商'}
              </div>
            )}
          </div>
          <div className="form-group"><label className="form-label" htmlFor="invoice-amount">发票金额 *</label><NumberInput id="invoice-amount"  type="number" min="0" step="0.01" value={form.amount || ''} onChange={e => setForm(f => ({ ...f, amount: e.target.value }))} /></div>
          <div className="form-group"><label className="form-label" htmlFor="invoice-currency">币种</label>
            <SelectInput id="invoice-currency"  value={form.currency || 'CNY'} onChange={e => setForm(f => ({ ...f, currency: e.target.value }))}>
              {(currencies.length > 0 ? currencies : [{ code: 'CNY', name: '人民币' }]).map(c => (
                <option key={c.code} value={c.code}>{c.code} · {c.name}</option>
              ))}
            </SelectInput>
          </div>
          <div className="form-group"><label className="form-label" htmlFor="invoice-tax-rate">税率</label>
            <SelectInput id="invoice-tax-rate"  value={form.tax_rate ?? 0.13} onChange={e => setForm(f => ({ ...f, tax_rate: Number(e.target.value) }))}>
              <option value={0.13}>13%</option><option value={0.09}>9%</option><option value={0.06}>6%</option><option value={0.03}>3%</option><option value={0}>0%</option>
            </SelectInput>
          </div>
          <div className="form-group"><label className="form-label" htmlFor="invoice-due-date">到期日</label><TextInput id="invoice-due-date"  type="date" value={form.due_date || ''} onChange={e => setForm(f => ({ ...f, due_date: e.target.value }))} /></div>
        </div>
        {Number(form.amount) > 0 && (() => {
          const cur = form.currency || 'CNY'
          const rate = Number(currencies.find(c => c.code === cur)?.rate_to_base) || 1
          const tax = Number(form.amount) * (form.tax_rate ?? 0.13)
          const total = Number(form.amount) * (1 + (form.tax_rate ?? 0.13))
          return (
            <div style={{ padding: '12px', background: 'var(--bg)', borderRadius: 8, fontSize: 14 }}>
              税额：{formatMoney(tax, cur)} &nbsp; 含税合计：{formatMoney(total, cur)}
              {cur !== 'CNY' && (
                <div style={{ marginTop: 4, fontSize: 12.5, color: 'var(--text-muted)' }}>
                  按汇率 {rate} 折算本位币：{formatMoney(total * rate, 'CNY')}
                </div>
              )}
            </div>
          )
        })()}
      </Modal>

      <DocumentOcrModal
        open={ocrOpen}
        onClose={() => setOcrOpen(false)}
        defaultDocType="invoice"
        onApply={applyOcrInvoice}
        onManual={() => {
          setOcrOpen(false)
          setInvoiceType(tab === 'purchase' ? 'purchase' : 'sales')
          loadInvoiceParties()
          openModal('invoice')
        }}
      />

      {/* 付款弹窗 */}
      <Modal
        open={!!payTarget}
        title={`发票付款 · ${payTarget?.invoice_no || ''}`}
        size={420}
        onClose={() => setPayTarget(null)}
        footer={(
          <>
            <button className="btn btn-secondary" onClick={() => setPayTarget(null)}>取消</button>
            <button className="btn btn-primary" onClick={submitPay}>确认付款</button>
          </>
        )}
      >
        {payTarget && (
          <>
            {payError && <div role="alert" style={{ color: 'var(--danger)', marginBottom: 10 }}>{payError}</div>}
            <div style={{ marginBottom: 12, fontSize: 14, color: 'var(--text-muted)' }}>
              发票合计 {formatMoney(payTarget.total, payTarget.currency)}，已付 {formatMoney(payTarget.paid_amount, payTarget.currency)}，
              未付 <strong style={{ color: 'var(--text)' }}>{formatMoney(Number(payTarget.total || 0) - Number(payTarget.paid_amount || 0), payTarget.currency)}</strong>
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="pay-amount">本次付款金额（留空表示全部付清）</label>
              <NumberInput id="pay-amount"  type="number" min="0" step="0.01" value={payAmount} onChange={e => setPayAmount(e.target.value)} placeholder="留空 = 全部付清" />
            </div>
          </>
        )}
      </Modal>
    </div>
  )
}
