import { useState, useEffect, useCallback } from 'react'
import api from '../utils/api'
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, PieChart, Pie, Cell } from 'recharts'
import DataTable from '../components/ui/DataTable'
import Modal from '../components/ui/Modal'
import ImportWizard from '../components/ImportWizard'
import { useQueryState } from '../hooks/useQueryState'
import { notifyError, notifySuccess } from '../utils/feedback'
import DocumentOcrModal from '../components/DocumentOcrModal'
import { matchByName, matchOcrItems } from '../utils/ocrMatch'
import { formatMoney, normalizeCurrencyList } from '../utils/currency'
import { NumberInput, SearchInput, SelectInput, TextInput } from '../components/ui/FormControls'

const COLORS = ['#4f46e5','#6366f1','#0ea5e9','#f59e0b','#ef4444','#8b5cf6']

const STATUS_COLORS = { draft:'badge-secondary', pending:'badge-warning', approved:'badge-primary', received:'badge-success', cancelled:'badge-danger' }
const STATUS_LABELS = { draft:'草稿', pending:'待审批', approved:'已审批', received:'已收货', cancelled:'已取消' }
const PAYMENT_TERMS_LABEL = { net15: '15天', net30: '30天', net60: '60天', net90: '90天' }

const TABS = [
  { id: 'products', label: '产品库存', icon: 'fa-solid fa-boxes-stacked' },
  { id: 'suppliers', label: '供应商', icon: 'fa-solid fa-industry' },
  { id: 'orders', label: '采购订单', icon: 'fa-solid fa-cart-shopping' },
  { id: 'analysis', label: '库存分析', icon: 'fa-solid fa-chart-bar' },
]

export default function InventoryPage() {
  // Tab / 页码 / 搜索词写入 URL，刷新后仍停留在原位置
  const { values, setParams } = useQueryState({ tab: 'products', page: 1, q: '', category: '', low_stock: '' })
  const { tab, page, q: search, category: categoryFilter, low_stock: lowStock } = values
  const limit = 20

  const [products, setProducts] = useState([])
  const [suppliers, setSuppliers] = useState([])
  const [orders, setOrders] = useState([])
  const [stats, setStats] = useState({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [searchInput, setSearchInput] = useState(search)
  const [modal, setModal] = useState(null)
  const [form, setForm] = useState({})
  const [orderItems, setOrderItems] = useState([{ product_id: '', quantity: 1, unit_price: 0 }])
  const [totalPages, setTotalPages] = useState(1)
  const [total, setTotal] = useState(0)
  // 当前打开的批量导入实体（null 表示未打开）
  const [importEntity, setImportEntity] = useState(null)
  // 弹窗下拉数据（不分页）
  const [allProducts, setAllProducts] = useState([])
  const [allSuppliers, setAllSuppliers] = useState([])
  const [ocrOpen, setOcrOpen] = useState(false)
  const [currencies, setCurrencies] = useState([])

  const refreshStats = () => api.get('/inventory/stats').then(setStats).catch(() => {})

  useEffect(() => {
    api.get('/inventory/stats').then(setStats).catch(() => {})
    api.get('/currencies').then(r => setCurrencies(normalizeCurrencyList(r))).catch(() => {})
  }, [])
  // URL 中的 q 变化（刷新、前进后退）时同步回输入框
  useEffect(() => { setSearchInput(search) }, [search])

  const loadTab = useCallback((t, p) => {
    setLoading(true)
    setError('')
    const params = { page: p, limit }
    if (search) params.search = search
    if (t === 'products' && categoryFilter) params.category = categoryFilter
    if (t === 'products' && lowStock === '1') params.low_stock = '1'
    const calls = {
      products: () => api.get('/inventory/products', { params }),
      suppliers: () => api.get('/inventory/suppliers', { params }),
      // 采购订单同样支持按单号 / 供应商名称搜索（服务端过滤 + 分页）
      orders: () => api.get('/inventory/purchase-orders', { params }),
    }
    return (calls[t] || (() => Promise.resolve({ data: [], total: 0 })))()
      .then(r => {
        const rows = r.data || []
        if (t === 'products') setProducts(rows)
        else if (t === 'suppliers') setSuppliers(rows)
        else if (t === 'orders') setOrders(rows)
        setTotal(r.total || 0)
        setTotalPages(r.totalPages || 1)
      })
      .catch(e => setError(e.error || e.message || '加载失败'))
      .finally(() => setLoading(false))
  }, [search, limit, categoryFilter, lowStock])

  useEffect(() => { if (tab !== 'analysis') loadTab(tab, page) }, [tab, page, search, loadTab])

  const switchTab = (t) => setParams({ tab: t, page: 1, q: '', category: '', low_stock: '' }, { replace: false })

  const submitSearch = () => setParams({ q: searchInput, page: 1 }, { replace: false })

  const openModal = (type, data = {}) => {
    setModal(type)
    setForm(data)
    setOrderItems([{ product_id: '', quantity: 1, unit_price: 0 }])
  }
  const closeModal = () => { setModal(null); setForm({}) }

  const saveProduct = async () => {
    if (!form.code?.trim()) return notifyError(null, '请填写产品编码')
    if (!form.name?.trim()) return notifyError(null, '请填写产品名称')
    for (const [key, label] of [['cost_price', '成本价'], ['sale_price', '销售价'], ['min_stock', '最低库存'], ['max_stock', '最高库存']]) {
      if (form[key] !== '' && form[key] != null && Number(form[key]) < 0) return notifyError(null, label + '不能为负数')
    }
    if (form.min_stock !== '' && form.min_stock != null && form.max_stock !== '' && form.max_stock != null && Number(form.min_stock) > Number(form.max_stock)) {
      return notifyError(null, '最低库存不能高于最高库存')
    }
    try {
      const payload = { ...form, code: form.code.trim(), name: form.name.trim() }
      if (form.id) await api.put(`/inventory/products/${form.id}`, payload)
      else await api.post('/inventory/products', payload)
      notifySuccess(form.id ? '产品已更新' : '产品已创建')
      closeModal()
      loadTab('products', page); refreshStats()
    } catch (e) { notifyError(e, '保存失败') }
  }

  const saveSupplier = async () => {
    if (!form.name?.trim()) return notifyError(null, '请填写供应商名称')
    if (form.contact_email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.contact_email.trim())) return notifyError(null, '请输入有效的邮箱地址')
    try {
      const payload = { ...form, name: form.name.trim(), contact_email: form.contact_email?.trim() || form.contact_email }
      if (form.id) await api.put(`/inventory/suppliers/${form.id}`, payload)
      else await api.post('/inventory/suppliers', payload)
      notifySuccess(form.id ? '供应商已更新' : '供应商已创建')
      closeModal()
      loadTab('suppliers', page)
    } catch (e) { notifyError(e, '保存失败') }
  }

  const deleteSupplier = async (id) => {
    if (!confirm('确定要删除该供应商吗？此操作不可撤销。')) return
    try {
      await api.delete(`/inventory/suppliers/${id}`)
      notifySuccess('供应商已删除')
      loadTab('suppliers', page)
    } catch (e) { notifyError(e, '删除失败') }
  }

  const saveOrder = async () => {
    if (!form.supplier_id) { notifyError(null, '请选择供应商'); return }
    const valid = orderItems.filter(i => i.product_id)
    if (valid.length === 0) { notifyError(null, '请至少添加一条采购明细'); return }
    if (valid.length !== orderItems.length) { notifyError(null, '存在未选择产品的明细行，请先补齐或删除'); return }
    if (valid.some(i => !(Number(i.quantity) > 0))) { notifyError(null, '采购数量必须大于 0'); return }
    if (valid.some(i => Number(i.unit_price) < 0)) { notifyError(null, '采购单价不能为负数'); return }
    try {
      await api.post('/inventory/purchase-orders', { ...form, currency: form.currency || 'CNY', items: valid })
      notifySuccess('采购订单已创建')
      closeModal()
      loadTab('orders', page); refreshStats()
    } catch (e) { notifyError(e, '保存失败') }
  }

  const updateOrderStatus = async (id, status) => {
    if (status === 'received' && !confirm('确认收货？库存将按明细数量增加，且不可撤销。')) return
    try {
      await api.put(`/inventory/purchase-orders/${id}/status`, { status })
      notifySuccess(status === 'received' ? '已收货，库存已更新' : '状态已更新')
      loadTab('orders', page)
      refreshStats()
    } catch (e) { notifyError(e, '操作失败') }
  }

  const loadDropdowns = () => Promise.all([
    api.get('/inventory/products', { params: { limit: 100 } })
      .then(r => { const rows = r.data || []; setAllProducts(rows); return rows })
      .catch(() => { setAllProducts([]); return [] }),
    api.get('/inventory/suppliers', { params: { limit: 100 } })
      .then(r => { const rows = r.data || []; setAllSuppliers(rows); return rows })
      .catch(() => { setAllSuppliers([]); return [] }),
  ])

  const applyOcrOrder = async (result) => {
    const [productList, supplierList] = await loadDropdowns()
    const supplier = matchByName(supplierList, result.counterparty)
    const matchedItems = matchOcrItems(productList, result.items || [], 'cost_price')
    setForm({
      supplier_id: supplier?.id || '',
      expected_date: result.dueDate || result.date || '',
      currency: result.currency || 'CNY',
    })
    setOrderItems(matchedItems.length ? matchedItems : [{ product_id: '', quantity: 1, unit_price: 0 }])
    setModal('order')
    notifySuccess(matchedItems.length
      ? `已填入识别结果并匹配 ${matchedItems.length} 条采购明细，请核对后提交`
      : '已填入识别结果；未匹配到产品明细，请手动选择产品')
    if (!supplier) notifyError(null, '未匹配到供应商，请手动选择')
  }

  // ======== 列定义 ========
  const productColumns = [
    { key: 'code', title: '产品编码', sortable: true, render: p => <span style={{ fontFamily: 'monospace', fontSize: 13 }}>{p.code || '-'}</span> },
    { key: 'name', title: '产品名称', render: p => <span style={{ fontWeight: 500 }}>{p.name || '-'}</span> },
    { key: 'category', title: '分类', render: p => <span className="badge badge-info">{p.category || '未分类'}</span> },
    {
      key: 'stock_qty', title: '当前库存', sortable: true, align: 'right',
      render: p => {
        const qty = p.stock_qty ?? 0
        const min = p.min_stock ?? 0
        return (
          <span style={{ fontWeight: 600, color: qty <= min ? 'var(--danger)' : qty <= min * 1.5 ? 'var(--warning)' : 'var(--success)' }}>
            {qty} {p.unit || ''}
          </span>
        )
      },
    },
    { key: 'min_stock', title: '最低库存', render: p => <span style={{ color: 'var(--text-muted)' }}>{p.min_stock ?? 0} {p.unit || ''}</span> },
    { key: 'cost_price', title: '成本价', sortable: true, align: 'right', render: p => `¥${Number(p.cost_price || 0).toLocaleString()}` },
    { key: 'sale_price', title: '销售价', sortable: true, align: 'right', render: p => <span style={{ fontWeight: 500 }}>¥{Number(p.sale_price || 0).toLocaleString()}</span> },
    { key: 'supplier_name', title: '供应商', render: p => <span style={{ fontSize: 13 }}>{p.supplier_name || '-'}</span> },
    {
      key: 'stock_state', title: '库存状态',
      render: p => (
        (p.stock_qty ?? 0) <= 0 ? <span className="badge badge-danger">断货</span>
          : (p.stock_qty ?? 0) <= (p.min_stock ?? 0) ? <span className="badge badge-warning">低库存</span>
            : <span className="badge badge-success">正常</span>
      ),
    },
    {
      key: 'actions', title: '操作', width: 90,
      render: p => <button className="btn btn-secondary btn-sm" onClick={() => openModal('product', p)}>编辑</button>,
    },
  ]

  const supplierColumns = [
    {
      key: 'name', title: '供应商名称',
      render: s => (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <div style={{ width: 32, height: 32, borderRadius: 8, background: 'var(--primary-light)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, color: 'var(--primary)', fontSize: 14 }}>
            {(s.name || '?')[0]}
          </div>
          <div style={{ fontWeight: 500 }}>{s.name || '-'}</div>
        </div>
      ),
    },
    { key: 'category', title: '分类', render: s => s.category || '-' },
    { key: 'contact_person', title: '联系人', render: s => s.contact_person || '-' },
    { key: 'contact_phone', title: '联系电话', render: s => <span style={{ fontSize: 13 }}>{s.contact_phone || '-'}</span> },
    { key: 'contact_email', title: '邮箱', render: s => <span style={{ fontSize: 13 }}>{s.contact_email || '-'}</span> },
    { key: 'payment_terms', title: '账期', render: s => PAYMENT_TERMS_LABEL[s.payment_terms] || s.payment_terms || '-' },
    {
      key: 'credit_rating', title: '信用评级',
      render: s => <span className={`badge ${s.credit_rating === 'A' ? 'badge-success' : s.credit_rating === 'B' ? 'badge-warning' : 'badge-secondary'}`}>{s.credit_rating ? `${s.credit_rating}级` : '-'}</span>,
    },
    {
      key: 'status', title: '状态',
      render: s => <span className={`badge ${s.status === 'active' ? 'badge-success' : 'badge-secondary'}`}>{s.status === 'active' ? '合作中' : '停用'}</span>,
    },
    {
      key: 'actions', title: '操作', width: 130,
      render: s => (
        <div style={{ display: 'flex', gap: 6 }}>
          <button className="btn btn-secondary btn-sm" onClick={() => openModal('supplier', s)}>编辑</button>
          <button className="btn btn-sm" style={{ background: 'var(--danger-soft)', color: 'var(--danger)', border: 'none' }} onClick={() => deleteSupplier(s.id)} aria-label="删除供应商">
            <i className="fa-solid fa-trash-can" />
          </button>
        </div>
      ),
    },
  ]

  const orderColumns = [
    { key: 'order_no', title: '订单号', sortable: true, render: o => <span style={{ fontFamily: 'monospace', fontSize: 13 }}>{o.order_no || '-'}</span> },
    { key: 'supplier_name', title: '供应商', render: o => <span style={{ fontWeight: 500 }}>{o.supplier_name || '-'}</span> },
    {
      key: 'total_amount', title: '订单金额', sortable: true, align: 'right',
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
    { key: 'expected_date', title: '预计到货', render: o => <span style={{ fontSize: 13 }}>{o.expected_date || '-'}</span> },
    {
      key: 'status', title: '状态',
      render: o => <span className={`badge ${STATUS_COLORS[o.status] || 'badge-secondary'}`}>{STATUS_LABELS[o.status] || o.status || '-'}</span>,
    },
    {
      key: 'actions', title: '操作', width: 170,
      render: o => (
        <div style={{ display: 'flex', gap: 6 }}>
          {o.status === 'draft' && <button className="btn btn-secondary btn-sm" onClick={() => updateOrderStatus(o.id, 'approved')}>审批</button>}
          {['draft', 'approved'].includes(o.status) && (
            <button className="btn btn-success btn-sm" onClick={() => updateOrderStatus(o.id, 'received')}>确认收货</button>
          )}
        </div>
      ),
    },
  ]

  const currentRows = tab === 'products' ? products : tab === 'suppliers' ? suppliers : orders
  const currentColumns = tab === 'products' ? productColumns : tab === 'suppliers' ? supplierColumns : orderColumns

  return (
    <div>
      <div className="page-header">
        <h1><i className="fa-solid fa-boxes-stacked" style={{ marginRight: 10, color: 'var(--primary)' }} />供应链管理</h1>
        <p>产品库存监控、供应商管理、采购订单全流程管理</p>
      </div>

      <div className="stats-grid">
        <div className="stat-card"><div className="stat-icon" style={{ background: 'var(--primary-light)', color: 'var(--primary)' }}><i className="fa-solid fa-boxes-stacked" /></div><div className="stat-content"><div className="stat-value">{stats.totalProducts ?? 0}</div><div className="stat-label">产品总数</div></div></div>
        <div className="stat-card"><div className="stat-icon" style={{ background: 'var(--danger-soft)', color: 'var(--danger)' }}><i className="fa-solid fa-triangle-exclamation" /></div><div className="stat-content"><div className="stat-value" style={{ color: (stats.lowStock ?? 0) > 0 ? 'var(--danger)' : 'inherit' }}>{stats.lowStock ?? 0}</div><div className="stat-label">库存预警</div></div></div>
        <div className="stat-card"><div className="stat-icon" style={{ background: 'var(--primary-light)', color: 'var(--primary)' }}><i className="fa-solid fa-coins" /></div><div className="stat-content"><div className="stat-value">¥{stats.totalValue ? (stats.totalValue / 10000).toFixed(0) + '万' : '0'}</div><div className="stat-label">库存总值</div></div></div>
        <div className="stat-card"><div className="stat-icon" style={{ background: 'var(--warning-soft)', color: 'var(--warning)' }}><i className="fa-solid fa-industry" /></div><div className="stat-content"><div className="stat-value">{stats.totalSuppliers ?? 0}</div><div className="stat-label">供应商数</div></div></div>
      </div>

      <div className="tabs" role="tablist">
        {TABS.map(t => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => switchTab(t.id)}
            className={`tab ${tab === t.id ? 'active' : ''}`}>
            <i className={t.icon} />{t.label}
          </button>
        ))}
      </div>

      {tab !== 'analysis' && (
        <div className="search-bar">
          <SearchInput
            className="search-input"
            placeholder={tab === 'products' ? '搜索产品名称 / 编码，回车确认' : tab === 'suppliers' ? '搜索供应商名称 / 联系人，回车确认' : '搜索采购单号 / 供应商，回车确认'}
            value={searchInput}
            onChange={e => setSearchInput(e.target.value)}
            onSearch={submitSearch}
            aria-label={tab === 'products' ? '搜索产品' : tab === 'suppliers' ? '搜索供应商' : '搜索采购订单'}
          />
          {tab === 'products' && (
            <>
              <SelectInput value={categoryFilter} onChange={e => setParams({ category: e.target.value, page: 1 }, { replace: false })} aria-label="按产品分类筛选" style={{ width: 140 }}>
                <option value="">全部分类</option>
                {(stats.categoryStats || []).map(item => <option key={item.category || 'none'} value={item.category || ''}>{item.category || '未分类'}</option>)}
              </SelectInput>
              <button type="button" className={`btn btn-sm ${lowStock === '1' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setParams({ low_stock: lowStock === '1' ? '' : '1', page: 1 }, { replace: false })} aria-pressed={lowStock === '1'} title="仅显示库存低于最低库存的产品">仅看库存预警</button>
            </>
          )}
          {tab === 'products' && <button className="btn btn-primary" onClick={() => openModal('product')}><i className="fa-solid fa-plus" />新增产品</button>}
          {tab === 'suppliers' && <button className="btn btn-primary" onClick={() => openModal('supplier')}><i className="fa-solid fa-plus" />新增供应商</button>}
          {tab === 'orders' && <button className="btn btn-secondary" onClick={() => setOcrOpen(true)}><i className="fa-solid fa-wand-magic-sparkles" />AI 识别单据</button>}
          {tab === 'orders' && <button className="btn btn-primary" onClick={() => { loadDropdowns(); openModal('order') }}><i className="fa-solid fa-plus" />新建采购单</button>}
          {tab === 'products' && <button className="btn btn-secondary" onClick={() => setImportEntity({ entity: 'products', label: '产品' })}><i className="fa-solid fa-file-import" />批量导入</button>}
          {tab === 'suppliers' && <button className="btn btn-secondary" onClick={() => setImportEntity({ entity: 'suppliers', label: '供应商' })}><i className="fa-solid fa-file-import" />批量导入</button>}
        </div>
      )}

      {tab !== 'analysis' && (
        <DataTable
          columns={currentColumns}
          rows={currentRows}
          loading={loading}
          error={error}
          onRetry={() => loadTab(tab, page)}
          empty={{
            icon: tab === 'products' ? 'fa-solid fa-box-open' : tab === 'suppliers' ? 'fa-solid fa-industry' : 'fa-solid fa-cart-shopping',
            title: tab === 'products' ? '暂无产品' : tab === 'suppliers' ? '暂无供应商' : '暂无采购订单',
            hint: search
              ? `没有匹配「${search}」的记录，可尝试更换关键词`
              : tab === 'orders'
                ? '点击「新建采购单」或「AI 识别单据」创建第一张采购订单'
                : '可点击上方按钮新增，或使用批量导入',
          }}
          pagination={{ page, limit, total, totalPages, onChange: p => setParams({ page: p }, { replace: false }) }}
        />
      )}

      {tab === 'analysis' && (
        <div className="grid-2">
          <div className="card">
            <div className="card-header"><h3>按类别库存分布</h3></div>
            <div className="card-body">
              <div className="chart-container">
                {(stats.categoryStats || []).length > 0 ? (
                  <ResponsiveContainer>
                    <PieChart>
                      <Pie data={stats.categoryStats || []} dataKey="total_qty" nameKey="category" cx="50%" cy="50%" outerRadius={100}>
                        {(stats.categoryStats || []).map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
                      </Pie>
                      <Tooltip formatter={(v, name) => [v + ' 件', name]} />
                    </PieChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="chart-empty">
                    <i className="fa-solid fa-chart-pie" />暂无库存分类数据
                  </div>
                )}
              </div>
            </div>
          </div>
          <div className="card">
            <div className="card-header"><h3>最近入库记录</h3></div>
            <div className="card-body" style={{ padding: 0 }}>
              <DataTable
                card={false}
                columns={[
                  { key: 'product_name', title: '产品', render: tx => <span style={{ fontWeight: 500 }}>{tx.product_name || '-'}</span> },
                  { key: 'type', title: '类型', render: tx => <span className={`badge ${tx.type === 'in' ? 'badge-success' : 'badge-danger'}`}>{tx.type === 'in' ? '入库' : '出库'}</span> },
                  { key: 'quantity', title: '数量', align: 'right' },
                  { key: 'created_at', title: '时间', render: tx => <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{tx.created_at?.slice(0, 16) || '-'}</span> },
                ]}
                rows={(stats.recentTx || []).slice(0, 8)}
                empty={{ icon: 'fa-solid fa-clock-rotate-left', title: '暂无库存流水' }}
              />
            </div>
          </div>
          <div className="card" style={{ gridColumn: '1/-1' }}>
            <div className="card-header"><h3>库存金额分布</h3></div>
            <div className="card-body">
              <div className="chart-container">
                {(stats.categoryStats || []).length > 0 ? (
                  <ResponsiveContainer>
                    <BarChart data={stats.categoryStats || []}>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                      <XAxis dataKey="category" tick={{ fontSize: 12 }} />
                      <YAxis tick={{ fontSize: 12 }} />
                      <Tooltip formatter={(v) => ['¥' + Number(v || 0).toLocaleString(), '库存金额']} />
                      <Bar dataKey="total_value" fill="#4f46e5" radius={[4, 4, 0, 0]} name="库存金额" />
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="chart-empty">
                    <i className="fa-solid fa-chart-column" />暂无库存金额数据
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 产品弹窗 */}
      <Modal
        open={modal === 'product'}
        title={form.id ? '编辑产品' : '新增产品'}
        size={520}
        onClose={closeModal}
        footer={(
          <>
            <button className="btn btn-secondary" onClick={closeModal}>取消</button>
            <button className="btn btn-primary" onClick={saveProduct}>保存</button>
          </>
        )}
      >
        <div className="grid-2">
          <div className="form-group"><label className="form-label">产品编码 *</label><TextInput  value={form.code || ''} onChange={e => setForm(f => ({ ...f, code: e.target.value }))} /></div>
          <div className="form-group"><label className="form-label">产品名称 *</label><TextInput  value={form.name || ''} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} /></div>
          <div className="form-group"><label className="form-label">产品分类</label><TextInput  value={form.category || ''} onChange={e => setForm(f => ({ ...f, category: e.target.value }))} /></div>
          <div className="form-group"><label className="form-label">单位</label>
            <SelectInput  value={form.unit || '件'} onChange={e => setForm(f => ({ ...f, unit: e.target.value }))}>
              {['件', '套', '个', '台', '箱', '桶', '吨', '千克'].map(u => <option key={u}>{u}</option>)}
            </SelectInput>
          </div>
          <div className="form-group"><label className="form-label">成本价</label><NumberInput  type="number" value={form.cost_price || ''} onChange={e => setForm(f => ({ ...f, cost_price: e.target.value }))} /></div>
          <div className="form-group"><label className="form-label">销售价</label><NumberInput  type="number" value={form.sale_price || ''} onChange={e => setForm(f => ({ ...f, sale_price: e.target.value }))} /></div>
          <div className="form-group"><label className="form-label">最低库存</label><NumberInput  type="number" value={form.min_stock || ''} onChange={e => setForm(f => ({ ...f, min_stock: e.target.value }))} /></div>
          <div className="form-group"><label className="form-label">最高库存</label><NumberInput  type="number" value={form.max_stock || ''} onChange={e => setForm(f => ({ ...f, max_stock: e.target.value }))} /></div>
        </div>
      </Modal>

      {/* 供应商弹窗 */}
      <Modal
        open={modal === 'supplier'}
        title={form.id ? '编辑供应商' : '新增供应商'}
        size={520}
        onClose={closeModal}
        footer={(
          <>
            <button className="btn btn-secondary" onClick={closeModal}>取消</button>
            <button className="btn btn-primary" onClick={saveSupplier}>保存</button>
          </>
        )}
      >
        <div className="grid-2">
          <div className="form-group" style={{ gridColumn: '1/-1' }}><label className="form-label">供应商名称 *</label><TextInput  value={form.name || ''} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} /></div>
          <div className="form-group"><label className="form-label">分类</label>
            <SelectInput  value={form.category || ''} onChange={e => setForm(f => ({ ...f, category: e.target.value }))}>
              <option value="">请选择</option>
              {['原材料', '零部件', '设备', '办公用品', '技术服务', '物流', '其他'].map(c => <option key={c} value={c}>{c}</option>)}
            </SelectInput>
          </div>
          <div className="form-group"><label className="form-label">信用评级</label>
            <SelectInput  value={form.credit_rating || 'B'} onChange={e => setForm(f => ({ ...f, credit_rating: e.target.value }))}>
              <option value="A">A级 - 优秀</option><option value="B">B级 - 良好</option><option value="C">C级 - 一般</option>
            </SelectInput>
          </div>
          <div className="form-group"><label className="form-label">联系人</label><TextInput  value={form.contact_person || ''} onChange={e => setForm(f => ({ ...f, contact_person: e.target.value }))} /></div>
          <div className="form-group"><label className="form-label">联系电话</label><TextInput  value={form.contact_phone || ''} onChange={e => setForm(f => ({ ...f, contact_phone: e.target.value }))} /></div>
          <div className="form-group"><label className="form-label">邮箱</label><TextInput  type="email" value={form.contact_email || ''} onChange={e => setForm(f => ({ ...f, contact_email: e.target.value }))} /></div>
          <div className="form-group"><label className="form-label">账期</label>
            <SelectInput  value={form.payment_terms || 'net30'} onChange={e => setForm(f => ({ ...f, payment_terms: e.target.value }))}>
              <option value="net15">15天</option><option value="net30">30天</option><option value="net60">60天</option><option value="net90">90天</option>
            </SelectInput>
          </div>
          <div className="form-group" style={{ gridColumn: '1/-1' }}><label className="form-label">地址</label><TextInput  value={form.address || ''} onChange={e => setForm(f => ({ ...f, address: e.target.value }))} /></div>
          {form.id && (
            <div className="form-group"><label className="form-label">状态</label>
              <SelectInput  value={form.status || 'active'} onChange={e => setForm(f => ({ ...f, status: e.target.value }))}>
                <option value="active">合作中</option><option value="inactive">停用</option>
              </SelectInput>
            </div>
          )}
        </div>
      </Modal>

      {/* 采购单弹窗 */}
      <Modal
        open={modal === 'order'}
        title="新建采购订单"
        size={680}
        onClose={closeModal}
        footer={(
          <>
            <button className="btn btn-secondary" onClick={closeModal}>取消</button>
            <button className="btn btn-primary" onClick={saveOrder}>提交</button>
          </>
        )}
      >
        <div className="grid-2">
          <div className="form-group"><label className="form-label">供应商 *</label>
            <SelectInput  value={form.supplier_id || ''} onChange={e => setForm(f => ({ ...f, supplier_id: e.target.value }))}>
              <option value="">请选择</option>
              {allSuppliers.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
            </SelectInput>
          </div>
          <div className="form-group"><label className="form-label">预计到货</label><TextInput  type="date" value={form.expected_date || ''} onChange={e => setForm(f => ({ ...f, expected_date: e.target.value }))} /></div>
          <div className="form-group"><label className="form-label" htmlFor="po-currency">币种</label>
            <SelectInput id="po-currency"  value={form.currency || 'CNY'} onChange={e => setForm(f => ({ ...f, currency: e.target.value }))}>
              {(currencies.length > 0 ? currencies : [{ code: 'CNY', name: '人民币' }]).map(c => (
                <option key={c.code} value={c.code}>{c.code} · {c.name}</option>
              ))}
            </SelectInput>
          </div>
        </div>
        <div style={{ marginBottom: 12 }}>
          <label className="form-label">采购明细</label>
          {orderItems.map((item, i) => (
            <div key={i} style={{ display: 'grid', gridTemplateColumns: '1fr auto auto auto', gap: 8, marginBottom: 8, alignItems: 'center' }}>
              <SelectInput  value={item.product_id} onChange={e => {
                const p = allProducts.find(x => x.id === e.target.value)
                const ni = [...orderItems]; ni[i] = { ...ni[i], product_id: e.target.value, unit_price: p?.cost_price || 0 }; setOrderItems(ni)
              }}>
                <option value="">选择产品</option>
                {allProducts.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              </SelectInput>
              <NumberInput  type="number" placeholder="数量" style={{ width: 80 }} value={item.quantity}
                onChange={e => { const ni = [...orderItems]; ni[i] = { ...ni[i], quantity: Number(e.target.value) }; setOrderItems(ni) }} />
              <NumberInput  type="number" placeholder="单价" style={{ width: 100 }} value={item.unit_price}
                onChange={e => { const ni = [...orderItems]; ni[i] = { ...ni[i], unit_price: Number(e.target.value) }; setOrderItems(ni) }} />
              <button className="btn btn-danger-ghost btn-sm" onClick={() => setOrderItems(items => items.filter((_, j) => j !== i))} aria-label="删除明细">
                <i className="fa-solid fa-xmark" />
              </button>
            </div>
          ))}
          <button className="btn btn-secondary btn-sm" onClick={() => setOrderItems(items => [...items, { product_id: '', quantity: 1, unit_price: 0 }])}>+ 添加明细</button>
        </div>
        <div style={{ textAlign: 'right', fontWeight: 600, color: 'var(--primary)' }}>
          合计金额：¥{orderItems.reduce((s, i) => s + (Number(i.quantity) || 0) * (Number(i.unit_price) || 0), 0).toLocaleString()}
        </div>
      </Modal>

      <DocumentOcrModal
        open={ocrOpen}
        onClose={() => setOcrOpen(false)}
        defaultDocType="purchase_order"
        onApply={applyOcrOrder}
      />

      {importEntity && (
        <ImportWizard
          entity={importEntity.entity}
          label={importEntity.label}
          onClose={() => setImportEntity(null)}
          onDone={() => { loadTab(tab, page); api.get('/inventory/stats').then(setStats).catch(() => {}) }}
        />
      )}
    </div>
  )
}
