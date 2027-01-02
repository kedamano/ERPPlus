import { useState, useEffect, useCallback, useRef } from 'react'
import api from '../utils/api'
import DataTable from '../components/ui/DataTable'
import Modal from '../components/ui/Modal'
import { LoadingState } from '../components/ui/StateView'
import { useQueryState } from '../hooks/useQueryState'
import { notifyError, notifySuccess } from '../utils/feedback'
import { SALES_ORDER_STATUS_MAP, SALES_ORDER_STATUS_COLOR } from '../utils/constants'
import DocumentOcrModal from '../components/DocumentOcrModal'
import { matchByName, matchOcrItems } from '../utils/ocrMatch'
import { formatMoney, normalizeCurrencyList } from '../utils/currency'
import { NumberInput, SearchInput, SelectInput, TextArea, TextInput } from '../components/ui/FormControls'

/**
 * 销售订单 —— 销售侧业务闭环
 *
 * 链路：草稿 → 确认 → 发货（扣库存）→ 开票（应收）→ 财务收款核销
 * 页面上每个操作都对应后端状态机，不可用的操作直接不渲染按钮，
 * 这样即使有人绕过界面直接调接口，后端也会再拦一次（双保险）。
 */
const STATUS_COLOR = SALES_ORDER_STATUS_COLOR
const STATUS_LABEL = SALES_ORDER_STATUS_MAP

const EMPTY_ITEM = { product_id: '', quantity: 1, unit_price: 0 }

export default function SalesPage() {
  const [orders, setOrders] = useState([])
  const [loading, setLoading] = useState(true)
  // 状态/关键词/页码/每页条数写入 URL：刷新或分享链接后停留在原位置
  const { values, setParams } = useQueryState({ status: '', q: '', page: 1, limit: 20 })
  const { status, q: query, page, limit } = values
  const [search, setSearch] = useState(query) // 输入框实时值，回车后才写入 URL
  const [totalPages, setTotalPages] = useState(1)
  const [total, setTotal] = useState(0)
  const [modal, setModal] = useState(false)
  const [form, setForm] = useState({})
  const [items, setItems] = useState([{ ...EMPTY_ITEM }])
  const [customers, setCustomers] = useState([])
  const [products, setProducts] = useState([])
  const [detail, setDetail] = useState(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')       // 列表级错误
  const [modalError, setModalError] = useState('')  // 弹窗内错误，与列表错误分开
  const [ocrOpen, setOcrOpen] = useState(false)
  const [currencies, setCurrencies] = useState([])
  const loadSeq = useRef(0)

  // 列表加载只依赖生效中的筛选条件；page 变化由下面的 effect 触发
  const load = useCallback((p) => {
    const seq = ++loadSeq.current
    setLoading(true)
    api.get('/sales/sales-orders', { params: { page: p, limit, status, search: query } })
      .then(r => {
        if (seq !== loadSeq.current) return
        setOrders(r.data || [])
        setTotal(r.total || 0)
        setTotalPages(r.totalPages || 1)
        setError('')
      })
      .catch(e => { if (seq === loadSeq.current) setError(e?.error || e?.message || '加载销售订单失败') })
      .finally(() => { if (seq === loadSeq.current) setLoading(false) })
  }, [limit, status, query])

  useEffect(() => { load(page) }, [page, load])

  // URL 里的 q 变化时（前进/后退、外部链接）同步回输入框
  useEffect(() => { setSearch(query) }, [query])

  const applyFilter = (patch) => {
    const next = { ...patch, page: 1 }
    if (patch.query !== undefined) next.q = patch.query
    delete next.query
    setParams(next, { replace: false })
  }

  // 下拉数据：客户与产品（不分页）
  useEffect(() => {
    api.get('/crm/customers', { params: { limit: 100 } }).then(r => setCustomers(r.data || [])).catch(() => {})
    api.get('/inventory/products', { params: { limit: 100 } }).then(r => setProducts(r.data || [])).catch(() => {})
    api.get('/currencies').then(r => setCurrencies(normalizeCurrencyList(r))).catch(() => {})
  }, [])

  const openCreate = () => {
    setForm({ customer_id: '', order_date: new Date().toISOString().slice(0, 10), expected_date: '', currency: 'CNY', notes: '' })
    setItems([{ ...EMPTY_ITEM }])
    setModalError('')
    setModal(true)
  }

  const applyOcrOrder = (result) => {
    const customer = matchByName(customers, result.counterparty)
    const matchedItems = matchOcrItems(products, result.items || [], 'sale_price')
    setForm({
      customer_id: customer?.id || '',
      order_date: result.date || new Date().toISOString().slice(0, 10),
      expected_date: result.dueDate || '',
      currency: result.currency || 'CNY',
      notes: [
        result.documentNo ? `单据号 ${result.documentNo}` : '',
        result.notes || '',
      ].filter(Boolean).join(' · '),
    })
    setItems(matchedItems.length ? matchedItems : [{ ...EMPTY_ITEM }])
    setModalError('')
    setModal(true)
    notifySuccess(matchedItems.length
      ? `已填入识别结果并匹配 ${matchedItems.length} 条订单明细，请核对后保存`
      : '已填入识别结果；未匹配到产品明细，请手动选择产品')
    if (!customer) notifyError(null, '未匹配到客户，请手动选择')
  }

  const updateItem = (idx, patch) => {
    setItems(prev => prev.map((it, i) => {
      if (i !== idx) return it
      const next = { ...it, ...patch }
      // 选产品时自动带出售价，减少手工输入
      if (patch.product_id) {
        const p = products.find(x => x.id === patch.product_id)
        if (p) next.unit_price = p.sale_price || 0
      }
      return next
    }))
  }

  const orderTotal = items.reduce((s, i) => s + (Number(i.quantity) || 0) * (Number(i.unit_price) || 0), 0)

  const save = async () => {
    // 前端先拦明显错误，避免把空行/未选客户提交给后端
    if (!form.customer_id) { setModalError('请先选择客户，再提交订单'); return }
    const valid = items.filter(i => i.product_id)
    if (valid.length === 0) { setModalError('请至少添加一条产品明细'); return }
    if (valid.length !== items.length) { setModalError('存在未选择产品的明细行，请先补齐或删除'); return }
    if (valid.some(i => !(Number(i.quantity) > 0))) { setModalError('明细数量必须大于 0'); return }
    if (valid.some(i => !Number.isFinite(Number(i.unit_price)) || Number(i.unit_price) < 0)) { setModalError('明细单价必须为不小于 0 的数字'); return }
    if (form.order_date && form.expected_date && form.expected_date < form.order_date) { setModalError('预计交付日期不能早于下单日期'); return }

    setModalError('')
    setSaving(true)
    try {
      // 只提交需要的字段，避免把前端状态（如临时 key）写进库
      const payload = {
        customer_id: form.customer_id,
        order_date: form.order_date || undefined,
        expected_date: form.expected_date || null,
        currency: form.currency || 'CNY',
        notes: form.notes || null,
        items: valid.map(i => ({
          product_id: i.product_id,
          quantity: Number(i.quantity),
          unit_price: Number(i.unit_price),
        })),
      }
      await api.post('/sales/sales-orders', payload)
      setModal(false)
      // 已在第一页就直接刷新，否则回到第一页由 effect 触发加载（避免重复请求）
      notifySuccess('订单创建成功')
      if (page === 1) load(1)
      else setParams({ page: 1 })
    } catch (e) {
      setModalError(e?.error || e?.message || '保存失败')
    } finally {
      setSaving(false)
    }
  }

  const changeStatus = async (id, next) => {
    // 发货与取消都有不可逆的副作用，二次确认后再提交
    if (next === 'shipped' && !confirm('确认发货？将从库存扣减对应数量，且发货后不可撤销。')) return
    if (next === 'cancelled' && !confirm('确认取消该销售订单？')) return
    if (next === 'closed' && !confirm('确认关闭该销售订单？关闭后不可继续发货或开票。')) return
    try {
      await api.put(`/sales/sales-orders/${id}/status`, { status: next })
      notifySuccess('订单状态已更新')
      load(page)
    } catch (e) { notifyError(e, '操作失败') }
  }

  const createInvoice = async (id) => {
    if (!confirm('按订单金额开具应收发票？')) return
    try {
      const r = await api.post(`/sales/sales-orders/${id}/invoice`, {})
      notifySuccess(`开票成功：${r.invoice_no}，金额 ${formatMoney(r.total, r.currency || 'CNY')}`)
      load(page)
    } catch (e) { notifyError(e, '开票失败') }
  }

  const openDetail = async (id) => {
    if (detailLoading) return
    setDetail(null)
    setDetailLoading(true)
    try {
      setDetail(await api.get(`/sales/sales-orders/${id}`))
    } catch (e) {
      notifyError(e, '加载详情失败')
    } finally {
      setDetailLoading(false)
    }
  }

  const stats = {
    total: total,
    shipped: orders.filter(o => o.status === 'shipped').length,
    pending: orders.filter(o => ['draft', 'pending', 'confirmed'].includes(o.status)).length,
    amount: orders.reduce((s, o) => s + (Number(o.base_total) || Number(o.total_amount) || 0), 0),
  }

  // 列表列定义：操作按钮严格按状态机渲染，非法动作不出现在界面上
  const columns = [
    {
      key: 'order_no', title: '订单号', sortable: true, width: 170,
      render: o => <span style={{ fontFamily: 'monospace', fontSize: 13 }}>{o.order_no || '-'}</span>,
    },
    { key: 'customer_name', title: '客户', render: o => <span style={{ fontWeight: 500 }}>{o.customer_name || '-'}</span> },
    {
      key: 'total_amount', title: '金额', sortable: true, align: 'right', width: 150,
      render: o => (
        <span style={{ fontWeight: 600, color: 'var(--primary)' }}>
          {formatMoney(o.total_amount, o.currency)}
          {o.currency && o.currency !== 'CNY' && (
            <span style={{ display: 'block', fontSize: 11, fontWeight: 400, color: 'var(--text-muted)' }}>
              ≈ {formatMoney(o.base_total, 'CNY')}
            </span>
          )}
        </span>
      ),
    },
    { key: 'order_date', title: '下单日期', sortable: true, render: o => <span style={{ fontSize: 13 }}>{o.order_date || '-'}</span> },
    { key: 'expected_date', title: '预计交付', render: o => <span style={{ fontSize: 13 }}>{o.expected_date || '-'}</span> },
    {
      key: 'status', title: '状态',
      render: o => <span className={`badge ${STATUS_COLOR[o.status] || 'badge-secondary'}`}>{STATUS_LABEL[o.status] || o.status}</span>,
    },
    {
      key: 'actions', title: '操作', width: 260,
      render: o => (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <button className="btn btn-secondary btn-sm" onClick={() => openDetail(o.id)}>详情</button>
          {o.status === 'draft' && <button className="btn btn-secondary btn-sm" onClick={() => changeStatus(o.id, 'confirmed')}>确认</button>}
          {['draft', 'confirmed'].includes(o.status) && (
            <button className="btn btn-success btn-sm" onClick={() => changeStatus(o.id, 'shipped')}>发货</button>
          )}
          {['shipped', 'closed'].includes(o.status) && (
            <button className="btn btn-primary btn-sm" onClick={() => createInvoice(o.id)}>开票</button>
          )}
          {o.status === 'shipped' && <button className="btn btn-secondary btn-sm" onClick={() => changeStatus(o.id, 'closed')}>关闭订单</button>}
          {['draft', 'pending', 'confirmed'].includes(o.status) && (
            <button className="btn btn-sm" style={{ background: 'var(--danger-soft)', color: 'var(--danger)', border: 'none' }} onClick={() => changeStatus(o.id, 'cancelled')}>取消</button>
          )}
        </div>
      ),
    },
  ]

  return (
    <div>
      <div className="page-header">
        <h1><i className="fa-solid fa-file-invoice-dollar" style={{ marginRight: 10, color: 'var(--primary)' }} />销售订单</h1>
        <p>销售订单 → 发货出库 → 开具应收发票 → 财务收款核销</p>
      </div>

      <div className="stats-grid">
        <div className="stat-card"><div className="stat-icon" style={{ background: 'var(--primary-light)', color: 'var(--primary)' }}><i className="fa-solid fa-file-lines" /></div><div className="stat-content"><div className="stat-value">{stats.total}</div><div className="stat-label">订单总数</div></div></div>
        <div className="stat-card"><div className="stat-icon" style={{ background: 'var(--warning-soft)', color: 'var(--warning)' }}><i className="fa-solid fa-hourglass-half" /></div><div className="stat-content"><div className="stat-value">{stats.pending}</div><div className="stat-label">待发货</div></div></div>
        <div className="stat-card"><div className="stat-icon" style={{ background: 'var(--success-soft)', color: 'var(--success)' }}><i className="fa-solid fa-truck-fast" /></div><div className="stat-content"><div className="stat-value">{stats.shipped}</div><div className="stat-label">已发货</div></div></div>
        <div className="stat-card"><div className="stat-icon" style={{ background: '#ede9fe', color: '#7c3aed' }}><i className="fa-solid fa-coins" /></div><div className="stat-content"><div className="stat-value">{formatMoney(stats.amount, 'CNY')}</div><div className="stat-label">本页订单金额</div></div></div>
      </div>

      <div className="card">
        <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <h3>订单列表</h3>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', minWidth: 0 }}>
            <SelectInput  value={status} onChange={e => applyFilter({ status: e.target.value })} style={{ width: 130 }} aria-label="按状态筛选">
              <option value="">全部状态</option>
              {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </SelectInput>
            <SearchInput placeholder="搜索单号 / 客户，回车确认" value={search}
              onChange={e => setSearch(e.target.value)}
              onSearch={() => applyFilter({ query: search })}
              onClear={() => applyFilter({ query: '' })}
              style={{ width: 210 }} aria-label="搜索订单" />
            <button className="btn btn-secondary" onClick={() => setOcrOpen(true)}><i className="fa-solid fa-wand-magic-sparkles" style={{ marginRight: 6 }} />AI 识别单据</button>
            <button className="btn btn-primary" onClick={openCreate}><i className="fa-solid fa-plus" style={{ marginRight: 6 }} />新建订单</button>
          </div>
        </div>
        <DataTable
          card={false}
          columns={columns}
          rows={orders}
          loading={loading}
          error={error}
          onRetry={() => load(page)}
          empty={{
            icon: 'fa-solid fa-file-invoice',
            title: '暂无销售订单',
            hint: '点击右上角「新建订单」录入第一张订单',
          }}
          pagination={{ page, limit, total, totalPages, onChange: p => setParams({ page: p }, { replace: false }) }}
        />
      </div>

      <DocumentOcrModal
        open={ocrOpen}
        onClose={() => setOcrOpen(false)}
        defaultDocType="sales_order"
        onApply={applyOcrOrder}
      />

      {/* 新建订单 */}
      <Modal
        open={modal}
        title="新建销售订单"
        size={760}
        onClose={() => { if (!saving) setModal(false) }}
        footer={(
          <>
            <button className="btn btn-secondary" onClick={() => setModal(false)} disabled={saving}>取消</button>
            <button className="btn btn-primary" onClick={save} disabled={saving}>{saving ? '保存中…' : '保存订单'}</button>
          </>
        )}
      >
              {modalError && <div role="alert" style={{ color: 'var(--danger)', marginBottom: 10 }}>{modalError}</div>}
              <div className="form-row">
                <div className="form-group">
                  <label>客户 <span style={{ color: 'var(--danger)' }}>*</span></label>
                  <SelectInput  value={form.customer_id || ''}
                    onChange={e => setForm({ ...form, customer_id: e.target.value })}>
                    <option value="">请选择客户</option>
                    {customers.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </SelectInput>
                </div>
                <div className="form-group">
                  <label>下单日期</label>
                  <TextInput type="date"  value={form.order_date || ''}
                    onChange={e => setForm({ ...form, order_date: e.target.value })} />
                </div>
                <div className="form-group">
                  <label>预计交付</label>
                  <TextInput type="date"  value={form.expected_date || ''}
                    onChange={e => setForm({ ...form, expected_date: e.target.value })} />
                </div>
              </div>

              <div style={{ margin: '16px 0 8px', fontWeight: 600 }}>订单明细</div>
              <div className="table-wrap">
                <table>
                  <thead><tr><th style={{ width: '40%' }}>产品</th><th>数量</th><th>单价</th><th>小计</th><th style={{ width: 60 }} /></tr></thead>
                  <tbody>
                    {items.map((it, idx) => (
                      <tr key={idx}>
                        <td>
                          <SelectInput  value={it.product_id}
                            onChange={e => updateItem(idx, { product_id: e.target.value })}>
                            <option value="">请选择产品</option>
                            {products.map(p => (
                              <option key={p.id} value={p.id}>{p.name}（库存 {p.stock_qty ?? 0}）</option>
                            ))}
                          </SelectInput>
                        </td>
                        <td>
                          <NumberInput type="number" min="1"  value={it.quantity}
                            onChange={e => updateItem(idx, { quantity: e.target.value })} />
                        </td>
                        <td>
                          <NumberInput type="number" min="0" step="0.01"  value={it.unit_price}
                            onChange={e => updateItem(idx, { unit_price: e.target.value })} />
                        </td>
                        <td style={{ fontWeight: 600 }}>
                          {formatMoney((Number(it.quantity) || 0) * (Number(it.unit_price) || 0), form.currency || 'CNY')}
                        </td>
                        <td>
                          {items.length > 1 && (
                            <button className="btn btn-sm" style={{ background: 'var(--danger-soft)', color: 'var(--danger)', border: 'none' }}
                              onClick={() => setItems(prev => prev.filter((_, i) => i !== idx))}>
                              <i className="fa-solid fa-trash-can" />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <button className="btn btn-secondary btn-sm" style={{ marginTop: 8 }}
                onClick={() => setItems(prev => [...prev, { ...EMPTY_ITEM }])}>
                <i className="fa-solid fa-plus" style={{ marginRight: 6 }} />添加明细
              </button>

              <div className="form-group" style={{ marginTop: 12, maxWidth: 240 }}>
                <label htmlFor="sales-currency">币种</label>
                <SelectInput id="sales-currency"  value={form.currency || 'CNY'}
                  onChange={e => setForm({ ...form, currency: e.target.value })}>
                  {(currencies.length > 0 ? currencies : [{ code: 'CNY', name: '人民币' }]).map(c => (
                    <option key={c.code} value={c.code}>{c.code} · {c.name}</option>
                  ))}
                </SelectInput>
              </div>

              <div style={{ marginTop: 16, textAlign: 'right', fontSize: 16 }}>
                订单总额：<strong style={{ color: 'var(--primary)' }}>{formatMoney(orderTotal, form.currency || 'CNY')}</strong>
                {(form.currency || 'CNY') !== 'CNY' && (() => {
                  const rate = Number(currencies.find(c => c.code === form.currency)?.rate_to_base) || 1
                  return (
                    <div style={{ fontSize: 12.5, color: 'var(--text-muted)', marginTop: 2 }}>
                      按汇率 {rate} 折算本位币：{formatMoney(orderTotal * rate, 'CNY')}
                    </div>
                  )
                })()}
              </div>

              <div className="form-group" style={{ marginTop: 12 }}>
                <label>备注</label>
                <TextArea  rows={2} value={form.notes || ''}
                  onChange={e => setForm({ ...form, notes: e.target.value })} />
              </div>
      </Modal>

      {/* 订单详情 */}
      <Modal
        open={!!detail || detailLoading}
        title={`订单详情 · ${detail?.order_no || (detailLoading ? '加载中…' : '')}`}
        size={720}
        onClose={() => { if (!detailLoading) setDetail(null) }}
        footer={<button className="btn btn-secondary" onClick={() => setDetail(null)} disabled={detailLoading}>关闭详情</button>}
      >
        {detailLoading && <LoadingState text="正在加载订单详情…" />}
        {detail && (
          <>
              <div className="form-row">
                <div><label style={{ fontSize: 12, color: 'var(--text-muted)' }}>客户</label><div style={{ fontWeight: 600 }}>{detail.customer_name || '-'}</div></div>
                <div><label style={{ fontSize: 12, color: 'var(--text-muted)' }}>状态</label><div><span className={'badge ' + (STATUS_COLOR[detail.status] || 'badge-secondary')}>{STATUS_LABEL[detail.status] || detail.status || '-'}</span></div></div>
                <div><label style={{ fontSize: 12, color: 'var(--text-muted)' }}>订单金额</label><div style={{ fontWeight: 600, color: 'var(--primary)' }}>{formatMoney(detail.total_amount, detail.currency)}{detail.currency && detail.currency !== 'CNY' && <span style={{ display: 'block', fontSize: 11, fontWeight: 400, color: 'var(--text-muted)' }}>≈ {formatMoney(detail.base_total, 'CNY')}</span>}</div></div>
                <div><label style={{ fontSize: 12, color: 'var(--text-muted)' }}>发货时间</label><div>{detail.shipped_at || '-'}</div></div>
              </div>
              <div className="table-wrap" style={{ marginTop: 16 }}>
                <table>
                  <thead><tr><th>产品</th><th>数量</th><th>单价</th><th>小计</th></tr></thead>
                  <tbody>
                    {(detail.items || []).length === 0 ? (
                      <tr><td colSpan={4} className="empty-cell">暂无订单明细</td></tr>
                    ) : (detail.items || []).map(it => (
                      <tr key={it.id}>
                        <td style={{ fontWeight: 500 }}>{it.product_name || '-'}</td>
                        <td>{it.quantity ?? 0} {it.unit || ''}</td>
                        <td>{formatMoney(it.unit_price, detail.currency)}</td>
                        <td style={{ fontWeight: 600 }}>{formatMoney(it.amount, detail.currency)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {detail.notes && <div style={{ marginTop: 12, fontSize: 13, color: 'var(--text-muted)' }}>备注：{detail.notes}</div>}
          </>
        )}
      </Modal>
    </div>
  )
}
