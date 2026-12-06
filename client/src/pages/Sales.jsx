import { useState, useEffect, useCallback } from 'react'
import api from '../utils/api'
import Pagination from '../components/Pagination'
import { SALES_ORDER_STATUS_MAP, SALES_ORDER_STATUS_COLOR } from '../utils/constants'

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
  const [status, setStatus] = useState('')
  const [search, setSearch] = useState('')   // 输入框实时值
  const [query, setQuery] = useState('')     // 回车后才生效的查询词
  const [page, setPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)
  const [total, setTotal] = useState(0)
  const [limit] = useState(20)
  const [modal, setModal] = useState(false)
  const [form, setForm] = useState({})
  const [items, setItems] = useState([{ ...EMPTY_ITEM }])
  const [customers, setCustomers] = useState([])
  const [products, setProducts] = useState([])
  const [detail, setDetail] = useState(null)
  const [error, setError] = useState('')       // 列表级错误
  const [modalError, setModalError] = useState('')  // 弹窗内错误，与列表错误分开

  // 列表加载只依赖生效中的筛选条件；page 变化由下面的 effect 触发
  const load = useCallback((p) => {
    setLoading(true)
    api.get('/sales/sales-orders', { params: { page: p, limit, status, search: query } })
      .then(r => {
        setOrders(r.data || [])
        setTotal(r.total || 0)
        setTotalPages(r.totalPages || 1)
        setError('')
      })
      .catch(e => setError(e.error || '加载销售订单失败'))
      .finally(() => setLoading(false))
  }, [limit, status, query])

  useEffect(() => { load(page) }, [page, load])

  const applyFilter = (patch) => {
    if (patch.status !== undefined) setStatus(patch.status)
    if (patch.query !== undefined) setQuery(patch.query)
    setPage(1)
  }

  // 下拉数据：客户与产品（不分页）
  useEffect(() => {
    api.get('/crm/customers', { params: { limit: 999 } }).then(r => setCustomers(r.data || [])).catch(() => {})
    api.get('/inventory/products', { params: { limit: 999 } }).then(r => setProducts(r.data || [])).catch(() => {})
  }, [])

  const openCreate = () => {
    setForm({ customer_id: '', order_date: new Date().toISOString().slice(0, 10), expected_date: '', notes: '' })
    setItems([{ ...EMPTY_ITEM }])
    setModalError('')
    setModal(true)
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

    setModalError('')
    try {
      // 只提交需要的字段，避免把前端状态（如临时 key）写进库
      const payload = {
        customer_id: form.customer_id,
        order_date: form.order_date || undefined,
        expected_date: form.expected_date || null,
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
      if (page === 1) load(1)
      else setPage(1)
    } catch (e) { setModalError(e.error || '保存失败') }
  }

  const changeStatus = async (id, next) => {
    // 发货与取消都有不可逆的副作用，二次确认后再提交
    if (next === 'shipped' && !confirm('确认发货？将从库存扣减对应数量，且发货后不可撤销。')) return
    if (next === 'cancelled' && !confirm('确认取消该销售订单？')) return
    try {
      await api.put(`/sales/sales-orders/${id}/status`, { status: next })
      load(page)
    } catch (e) { alert(e.error || '操作失败') }
  }

  const createInvoice = async (id) => {
    if (!confirm('按订单金额开具应收发票？')) return
    try {
      const r = await api.post(`/sales/sales-orders/${id}/invoice`, {})
      alert(`开票成功：${r.invoice_no}，金额 ¥${r.total}`)
      load(page)
    } catch (e) { alert(e.error || '开票失败') }
  }

  const openDetail = async (id) => {
    try { setDetail(await api.get(`/sales/sales-orders/${id}`)) }
    catch (e) { alert(e.error || '加载详情失败') }
  }

  const stats = {
    total: total,
    shipped: orders.filter(o => o.status === 'shipped').length,
    pending: orders.filter(o => ['draft', 'pending', 'confirmed'].includes(o.status)).length,
    amount: orders.reduce((s, o) => s + (Number(o.total_amount) || 0), 0),
  }

  return (
    <div>
      <div className="page-header">
        <h1><i className="fa-solid fa-file-invoice-dollar" style={{ marginRight: 10, color: 'var(--primary)' }} />销售订单</h1>
        <p>销售订单 → 发货出库 → 开具应收发票 → 财务收款核销</p>
      </div>

      <div className="stats-grid" style={{ gridTemplateColumns: 'repeat(4,1fr)' }}>
        <div className="stat-card"><div className="stat-icon" style={{ background: '#dbeafe', color: '#2563eb' }}><i className="fa-solid fa-file-lines" /></div><div className="stat-content"><div className="stat-value">{stats.total}</div><div className="stat-label">订单总数</div></div></div>
        <div className="stat-card"><div className="stat-icon" style={{ background: '#fef3c7', color: '#b45309' }}><i className="fa-solid fa-hourglass-half" /></div><div className="stat-content"><div className="stat-value">{stats.pending}</div><div className="stat-label">待发货</div></div></div>
        <div className="stat-card"><div className="stat-icon" style={{ background: '#dcfce7', color: '#16a34a' }}><i className="fa-solid fa-truck-fast" /></div><div className="stat-content"><div className="stat-value">{stats.shipped}</div><div className="stat-label">已发货</div></div></div>
        <div className="stat-card"><div className="stat-icon" style={{ background: '#ede9fe', color: '#7c3aed' }}><i className="fa-solid fa-coins" /></div><div className="stat-content"><div className="stat-value">¥{stats.amount.toLocaleString()}</div><div className="stat-label">本页订单金额</div></div></div>
      </div>

      {error && <div className="card"><div className="card-body" style={{ color: 'var(--danger)' }}>{error}</div></div>}

      <div className="card">
        <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <h3>订单列表</h3>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <select className="form-control" value={status} onChange={e => applyFilter({ status: e.target.value })} style={{ width: 130 }}>
              <option value="">全部状态</option>
              {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            <input className="form-control" placeholder="搜索单号 / 客户，回车确认" value={search}
              onChange={e => setSearch(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') applyFilter({ query: search }) }}
              style={{ width: 210 }} />
            <button className="btn btn-primary" onClick={openCreate}><i className="fa-solid fa-plus" style={{ marginRight: 6 }} />新建订单</button>
          </div>
        </div>
        <div className="card-body" style={{ padding: 0 }}>
          {loading ? (
            <div style={{ padding: 40, textAlign: 'center', color: '#94a3b8' }}>加载中...</div>
          ) : orders.length === 0 ? (
            <div style={{ padding: 40, textAlign: 'center', color: '#94a3b8' }}>暂无销售订单</div>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th>订单号</th><th>客户</th><th>金额</th><th>下单日期</th><th>预计交付</th><th>状态</th><th>操作</th></tr>
                </thead>
                <tbody>
                  {orders.map(o => (
                    <tr key={o.id}>
                      <td style={{ fontFamily: 'monospace', fontSize: 13 }}>{o.order_no}</td>
                      <td style={{ fontWeight: 500 }}>{o.customer_name || '-'}</td>
                      <td style={{ fontWeight: 600, color: 'var(--primary)' }}>¥{Number(o.total_amount || 0).toLocaleString()}</td>
                      <td style={{ fontSize: 13 }}>{o.order_date}</td>
                      <td style={{ fontSize: 13 }}>{o.expected_date || '-'}</td>
                      <td><span className={`badge ${STATUS_COLOR[o.status] || 'badge-secondary'}`}>{STATUS_LABEL[o.status] || o.status}</span></td>
                      <td>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          <button className="btn btn-secondary btn-sm" onClick={() => openDetail(o.id)}>详情</button>
                          {o.status === 'draft' && <button className="btn btn-secondary btn-sm" onClick={() => changeStatus(o.id, 'confirmed')}>确认</button>}
                          {['draft', 'confirmed'].includes(o.status) && (
                            <button className="btn btn-success btn-sm" onClick={() => changeStatus(o.id, 'shipped')}>发货</button>
                          )}
                          {['shipped', 'closed'].includes(o.status) && (
                            <button className="btn btn-primary btn-sm" onClick={() => createInvoice(o.id)}>开票</button>
                          )}
                          {o.status === 'shipped' && <button className="btn btn-secondary btn-sm" onClick={() => changeStatus(o.id, 'closed')}>关闭</button>}
                          {['draft', 'pending', 'confirmed'].includes(o.status) && (
                            <button className="btn btn-sm" style={{ background: '#fee2e2', color: '#ef4444', border: 'none' }} onClick={() => changeStatus(o.id, 'cancelled')}>取消</button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div style={{ padding: '0 16px 12px' }}>
            <Pagination total={total} page={page} limit={limit} totalPages={totalPages} onChange={setPage} />
          </div>
        </div>
      </div>

      {/* 新建订单 */}
      {modal && (
        <div className="modal-overlay" onClick={e => { if (e.target === e.currentTarget) setModal(false) }}>
          <div className="modal" style={{ maxWidth: 760 }}>
            <div className="modal-header">
              <h3>新建销售订单</h3>
              <button className="modal-close" onClick={() => setModal(false)}>&times;</button>
            </div>
            <div className="modal-body">
              {modalError && <div style={{ color: 'var(--danger)', marginBottom: 10 }}>{modalError}</div>}
              <div className="form-row">
                <div className="form-group">
                  <label>客户 <span style={{ color: 'var(--danger)' }}>*</span></label>
                  <select className="form-control" value={form.customer_id || ''}
                    onChange={e => setForm({ ...form, customer_id: e.target.value })}>
                    <option value="">请选择客户</option>
                    {customers.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </div>
                <div className="form-group">
                  <label>下单日期</label>
                  <input type="date" className="form-control" value={form.order_date || ''}
                    onChange={e => setForm({ ...form, order_date: e.target.value })} />
                </div>
                <div className="form-group">
                  <label>预计交付</label>
                  <input type="date" className="form-control" value={form.expected_date || ''}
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
                          <select className="form-control" value={it.product_id}
                            onChange={e => updateItem(idx, { product_id: e.target.value })}>
                            <option value="">请选择产品</option>
                            {products.map(p => (
                              <option key={p.id} value={p.id}>{p.name}（库存 {p.stock_qty}）</option>
                            ))}
                          </select>
                        </td>
                        <td>
                          <input type="number" min="1" className="form-control" value={it.quantity}
                            onChange={e => updateItem(idx, { quantity: e.target.value })} />
                        </td>
                        <td>
                          <input type="number" min="0" step="0.01" className="form-control" value={it.unit_price}
                            onChange={e => updateItem(idx, { unit_price: e.target.value })} />
                        </td>
                        <td style={{ fontWeight: 600 }}>
                          ¥{((Number(it.quantity) || 0) * (Number(it.unit_price) || 0)).toLocaleString()}
                        </td>
                        <td>
                          {items.length > 1 && (
                            <button className="btn btn-sm" style={{ background: '#fee2e2', color: '#ef4444', border: 'none' }}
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

              <div style={{ marginTop: 16, textAlign: 'right', fontSize: 16 }}>
                订单总额：<strong style={{ color: 'var(--primary)' }}>¥{orderTotal.toLocaleString()}</strong>
              </div>

              <div className="form-group" style={{ marginTop: 12 }}>
                <label>备注</label>
                <textarea className="form-control" rows={2} value={form.notes || ''}
                  onChange={e => setForm({ ...form, notes: e.target.value })} />
              </div>
            </div>
            <div className="modal-footer">
              <button className="btn btn-secondary" onClick={() => setModal(false)}>取消</button>
              <button className="btn btn-primary" onClick={save}>保存订单</button>
            </div>
          </div>
        </div>
      )}

      {/* 订单详情 */}
      {detail && (
        <div className="modal-overlay" onClick={e => { if (e.target === e.currentTarget) setDetail(null) }}>
          <div className="modal" style={{ maxWidth: 720 }}>
            <div className="modal-header">
              <h3>订单详情 · {detail.order_no}</h3>
              <button className="modal-close" onClick={() => setDetail(null)}>&times;</button>
            </div>
            <div className="modal-body">
              <div className="form-row">
                <div><label style={{ fontSize: 12, color: '#64748b' }}>客户</label><div style={{ fontWeight: 600 }}>{detail.customer_name || '-'}</div></div>
                <div><label style={{ fontSize: 12, color: '#64748b' }}>状态</label><div><span className={`badge ${STATUS_COLOR[detail.status]}`}>{STATUS_LABEL[detail.status]}</span></div></div>
                <div><label style={{ fontSize: 12, color: '#64748b' }}>订单金额</label><div style={{ fontWeight: 600, color: 'var(--primary)' }}>¥{Number(detail.total_amount || 0).toLocaleString()}</div></div>
                <div><label style={{ fontSize: 12, color: '#64748b' }}>发货时间</label><div>{detail.shipped_at || '-'}</div></div>
              </div>
              <div className="table-wrap" style={{ marginTop: 16 }}>
                <table>
                  <thead><tr><th>产品</th><th>数量</th><th>单价</th><th>小计</th></tr></thead>
                  <tbody>
                    {(detail.items || []).map(it => (
                      <tr key={it.id}>
                        <td style={{ fontWeight: 500 }}>{it.product_name}</td>
                        <td>{it.quantity} {it.unit || ''}</td>
                        <td>¥{Number(it.unit_price).toLocaleString()}</td>
                        <td style={{ fontWeight: 600 }}>¥{Number(it.amount).toLocaleString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {detail.notes && <div style={{ marginTop: 12, fontSize: 13, color: '#64748b' }}>备注：{detail.notes}</div>}
            </div>
            <div className="modal-footer">
              <button className="btn btn-secondary" onClick={() => setDetail(null)}>关闭</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
