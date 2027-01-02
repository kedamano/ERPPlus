import { useState, useEffect, useCallback } from 'react'
import api from '../utils/api'
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, PieChart, Pie, Cell, Legend } from 'recharts'
import DataTable from '../components/ui/DataTable'
import Modal from '../components/ui/Modal'
import { EmptyState } from '../components/ui/StateView'
import ImportWizard from '../components/ImportWizard'
import { useQueryState } from '../hooks/useQueryState'
import { notifyError, notifySuccess } from '../utils/feedback'
import { NumberInput, SearchInput, SelectInput, TextArea, TextInput } from '../components/ui/FormControls'

const COLORS = ['#4f46e5', '#6366f1', '#0ea5e9', '#f59e0b', '#ef4444', '#8b5cf6']
const STAGE_LABEL = { lead: '线索', qualified: '意向客户', proposal: '方案制定', negotiation: '商务谈判', won: '赢单', lost: '失单' }
const STAGE_COLOR = { lead: 'badge-secondary', qualified: 'badge-info', proposal: 'badge-primary', negotiation: 'badge-warning', won: 'badge-success', lost: 'badge-danger' }
const TYPE_LABEL = { support: '技术支持', complaint: '投诉', consult: '咨询' }
const CUSTOMER_TYPE_LABEL = { enterprise: '企业', individual: '个人', '大型企业': '大型企业', '中型企业': '中型企业', '小微企业': '小微企业' }
const CUSTOMER_TYPE_BADGE = { enterprise: 'badge-info', individual: 'badge-secondary', '大型企业': 'badge-info', '中型企业': 'badge-info', '小微企业': 'badge-secondary' }
const PRIORITY_LABEL = { high: '高', medium: '中', low: '低' }
const PRIORITY_COLOR = { high: 'badge-danger', medium: 'badge-warning', low: 'badge-secondary' }
const STATUS_LABEL = { open: '待处理', in_progress: '处理中', resolved: '已解决', closed: '已关闭' }
const STATUS_COLOR = { open: 'badge-primary', in_progress: 'badge-warning', resolved: 'badge-success', closed: 'badge-secondary' }

const TABS = [
  { id: 'customers', label: '客户列表', icon: 'fa-solid fa-handshake' },
  { id: 'leads', label: '销售线索', icon: 'fa-solid fa-filter' },
  { id: 'service', label: '服务请求', icon: 'fa-solid fa-screwdriver-wrench' },
  { id: 'analysis', label: '数据分析', icon: 'fa-solid fa-chart-pie' },
]

export default function CRMPage() {
  // tab / 页码 / 关键词 / 线索阶段均写入 URL，刷新与分享后停在原处
  const { values, setParams } = useQueryState({ tab: 'customers', page: 1, q: '', stage: '' })
  const { tab, page, q: query, stage } = values
  const limit = 20

  const [customers, setCustomers] = useState([])
  const [leads, setLeads] = useState([])
  const [service, setService] = useState([])
  const [stats, setStats] = useState({})
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [search, setSearch] = useState(query)
  const [modal, setModal] = useState(null)
  const [form, setForm] = useState({})
  const [modalError, setModalError] = useState('')
  const [users, setUsers] = useState([])
  const [customerOptions, setCustomerOptions] = useState([])
  const [saving, setSaving] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
  const [totalPages, setTotalPages] = useState(1)
  const [total, setTotal] = useState(0)

  const refreshStats = () => api.get('/crm/stats').then(setStats).catch(() => {})

  useEffect(() => {
    refreshStats()
    api.get('/users/', { params: { limit: 100, status: 'active' } }).then(r => setUsers(r.data || [])).catch(() => {})
    // 工单弹窗的客户下拉需要全量选项，不能只依赖列表当前页
    api.get('/crm/customers', { params: { limit: 100 } }).then(r => setCustomerOptions(r.data || [])).catch(() => {})
  }, [])

  const loadTab = useCallback((t, p, keyword = '', leadStage = '') => {
    if (t === 'analysis') return Promise.resolve()
    setLoading(true)
    setError('')
    const call = t === 'customers'
      ? api.get('/crm/customers', { params: { page: p, limit, search: keyword } })
      : t === 'leads'
        ? api.get('/crm/leads', { params: { page: p, limit, stage: leadStage } })
        : api.get('/crm/service', { params: { page: p, limit } })
    return call
      .then(r => {
        const rows = r.data || []
        if (t === 'customers') setCustomers(rows)
        else if (t === 'leads') setLeads(rows)
        else setService(rows)
        setTotal(r.total || 0)
        setTotalPages(r.totalPages || 1)
      })
      .catch(e => setError(e.error || e.message || '加载失败'))
      .finally(() => setLoading(false))
  }, [limit])

  useEffect(() => { loadTab(tab, page, query, stage) }, [tab, page, query, stage, loadTab])
  useEffect(() => { setSearch(query) }, [query])

  const switchTab = (t) => setParams({ tab: t, page: 1, q: '', stage: '' }, { replace: false })
  const openModal = (type, data = {}) => { setModal(type); setForm(data); setModalError('') }
  const closeModal = () => { setModal(null); setForm({}); setModalError('') }

  const applySearch = (value) => setParams({ q: value, page: 1 }, { replace: false })
  const handlePageChange = (p) => setParams({ page: p }, { replace: false })

  const saveCustomer = async () => {
    if (!form.name?.trim()) { setModalError('请输入客户名称'); return }
    if (form.contact_email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.contact_email.trim())) { setModalError('请输入有效的邮箱地址'); return }
    if (form.annual_value !== '' && form.annual_value != null && Number(form.annual_value) < 0) { setModalError('年度价值不能为负数'); return }
    setModalError('')
    try {
      const payload = { ...form, name: form.name.trim(), contact_email: form.contact_email?.trim() || form.contact_email }
      if (form.id) await api.put(`/crm/customers/${form.id}`, payload)
      else await api.post('/crm/customers', payload)
      notifySuccess(form.id ? '客户已更新' : '客户已创建')
      closeModal()
      loadTab('customers', page, query)
      refreshStats()
    } catch (e) { setModalError(e.error || e.message || '保存失败') }
  }

  const saveLead = async () => {
    if (!form.title?.trim()) { setModalError('请输入线索标题'); return }
    const probability = Number(form.probability ?? 20)
    if (!Number.isFinite(probability) || probability < 0 || probability > 100) { setModalError('赢单率需在 0-100 之间'); return }
    if (form.amount !== '' && form.amount != null && Number(form.amount) < 0) { setModalError('预计金额不能为负数'); return }
    setModalError('')
    try {
      const payload = { ...form, title: form.title.trim() }
      if (form.id) await api.put(`/crm/leads/${form.id}`, payload)
      else await api.post('/crm/leads', payload)
      notifySuccess('线索已保存')
      closeModal()
      loadTab('leads', page, query, stage)
    } catch (e) { setModalError(e.error || e.message || '保存失败') }
  }

  const saveService = async () => {
    if (!form.title?.trim()) { setModalError('请输入工单标题'); return }
    setModalError('')
    setSaving(true)
    try {
      const payload = { ...form, title: form.title.trim() }
      if (form.id) await api.put(`/crm/service/${form.id}`, payload)
      else await api.post('/crm/service', payload)
      notifySuccess(form.id ? '工单已更新' : '工单已创建')
      closeModal()
      loadTab('service', page)
      refreshStats()
    } catch (e) { setModalError(e.error || e.message || '保存失败') }
    finally { setSaving(false) }
  }

  const deleteService = async (id) => {
    if (!confirm('确定要删除该工单吗？此操作不可撤销。')) return
    try {
      await api.delete(`/crm/service/${id}`)
      notifySuccess('工单已删除')
      loadTab('service', page)
      refreshStats()
    } catch (e) { notifyError(e, '删除失败') }
  }

  const updateServiceStatus = async (id, next) => {
    try {
      await api.patch(`/crm/service/${id}/status`, { status: next })
      notifySuccess('工单状态已更新')
      loadTab('service', page)
      refreshStats()
      if (modal === 'serviceDetail') closeModal()
    } catch (e) { notifyError(e, '更新失败') }
  }

  // ======== 列定义 ========
  const customerColumns = [
    {
      key: 'name', title: '客户名称', sortable: true,
      render: c => (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <div style={{ width: 36, height: 36, borderRadius: 8, background: 'var(--primary-light)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: 14, color: 'var(--primary)', flexShrink: 0 }}>
            {(c.name || '?')[0]}
          </div>
          <div>
            <div style={{ fontWeight: 500 }}>{c.name || '-'}</div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{c.contact_email || '-'}</div>
          </div>
        </div>
      ),
    },
    { key: 'type', title: '类型', render: c => <span className={`badge ${CUSTOMER_TYPE_BADGE[c.type] || 'badge-info'}`}>{CUSTOMER_TYPE_LABEL[c.type] || c.type || '企业'}</span> },
    { key: 'industry', title: '行业', render: c => c.industry || '-' },
    { key: 'contact_person', title: '联系人', render: c => c.contact_person || '-' },
    { key: 'contact_phone', title: '联系电话', render: c => <span style={{ fontSize: 13 }}>{c.contact_phone || '-'}</span> },
    { key: 'province', title: '省份', render: c => c.province || '-' },
    {
      key: 'credit_level', title: '信用等级',
      render: c => (
        <span className={`badge ${c.credit_level === 'A' ? 'badge-success' : c.credit_level === 'B' ? 'badge-warning' : 'badge-secondary'}`}>
          {c.credit_level ? `${c.credit_level}级` : '-'}
        </span>
      ),
    },
    {
      key: 'annual_value', title: '年度价值', sortable: true, align: 'right',
      render: c => <span style={{ fontWeight: 600, color: 'var(--primary)' }}>¥{Number(c.annual_value || 0).toLocaleString()}</span>,
    },
    {
      key: 'actions', title: '操作', width: 90,
      render: c => <button className="btn btn-secondary btn-sm" onClick={() => openModal('customer', c)}>编辑</button>,
    },
  ]

  const leadColumns = [
    { key: 'title', title: '线索标题', sortable: true, render: l => <span style={{ fontWeight: 500 }}>{l.title || '-'}</span> },
    { key: 'customer', title: '客户', render: l => l.customer_full_name || l.customer_name || '-' },
    { key: 'amount', title: '金额', sortable: true, align: 'right', render: l => <span style={{ fontWeight: 600, color: 'var(--primary)' }}>¥{Number(l.amount || 0).toLocaleString()}</span> },
    { key: 'stage', title: '阶段', render: l => <span className={`badge ${STAGE_COLOR[l.stage] || 'badge-secondary'}`}>{STAGE_LABEL[l.stage] || l.stage || '-'}</span> },
    {
      key: 'probability', title: '赢单率',
      render: l => (
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <div className="progress-bar" style={{ width: 60 }}>
            <div className="progress-fill" style={{ width: `${l.probability || 0}%`, background: (l.probability || 0) >= 70 ? 'var(--success)' : 'var(--primary)' }} />
          </div>
          <span style={{ fontSize: 12 }}>{l.probability || 0}%</span>
        </div>
      ),
    },
    { key: 'expected_close', title: '预计成交', render: l => <span style={{ fontSize: 13 }}>{l.expected_close || '-'}</span> },
    { key: 'owner_name', title: '负责人', render: l => l.owner_name || '-' },
    { key: 'actions', title: '操作', width: 90, render: l => <button className="btn btn-secondary btn-sm" onClick={() => openModal('lead', l)}>跟进</button> },
  ]

  const serviceColumns = [
    {
      key: 'title', title: '工单标题', sortable: true,
      render: s => (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }} onClick={() => openModal('serviceDetail', s)}>
          <div style={{ width: 36, height: 36, borderRadius: 8, background: s.status === 'resolved' || s.status === 'closed' ? 'var(--success-light, #ecfdf5)' : 'var(--primary-light)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            <i className={`fa-solid ${s.type === 'complaint' ? 'fa-triangle-exclamation' : s.type === 'consult' ? 'fa-comments' : 'fa-screwdriver-wrench'}`} style={{ fontSize: 14, color: s.type === 'complaint' ? 'var(--danger, #ef4444)' : 'var(--primary)' }} />
          </div>
          <div>
            <div style={{ fontWeight: 500 }}>{s.title || '-'}</div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', maxWidth: 200, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.description || '—'}</div>
          </div>
        </div>
      ),
    },
    { key: 'customer_name', title: '客户', render: s => s.customer_name || '—' },
    { key: 'type', title: '类型', render: s => <span className="badge badge-info">{TYPE_LABEL[s.type] || s.type || '-'}</span> },
    {
      key: 'priority', title: '优先级',
      render: s => (
        <span className={`badge ${PRIORITY_COLOR[s.priority] || 'badge-secondary'}`}>
          {s.priority === 'high' && <i className="fa-solid fa-arrow-up" style={{ marginRight: 3, fontSize: 10 }} />}
          {PRIORITY_LABEL[s.priority] || s.priority || '-'}
        </span>
      ),
    },
    {
      key: 'assignee_name', title: '负责人',
      render: s => s.assignee_name ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <div style={{ width: 24, height: 24, borderRadius: '50%', background: 'var(--primary-light)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, fontWeight: 600, color: 'var(--primary)' }}>{s.assignee_name[0]}</div>
          {s.assignee_name}
        </div>
      ) : <span style={{ color: 'var(--text-muted)' }}>未分配</span>,
    },
    { key: 'status', title: '状态', render: s => <span className={`badge ${STATUS_COLOR[s.status] || 'badge-secondary'}`}>{STATUS_LABEL[s.status] || s.status || '-'}</span> },
    { key: 'created_at', title: '创建时间', sortable: true, render: s => <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>{s.created_at?.slice(0, 16) || '-'}</span> },
    {
      key: 'actions', title: '操作', width: 200,
      render: s => (
        <div style={{ display: 'flex', gap: 4 }}>
          <button className="btn btn-secondary btn-sm" onClick={() => openModal('serviceDetail', s)} title="查看详情" aria-label={`查看工单 ${s.title}`}><i className="fa-solid fa-eye" /></button>
          <button className="btn btn-secondary btn-sm" onClick={() => openModal('service', s)} title="编辑" aria-label={`编辑工单 ${s.title}`}><i className="fa-solid fa-pen" /></button>
          {s.status === 'open' && <button className="btn btn-sm" style={{ background: 'var(--primary-light)', color: 'var(--primary)', border: 'none' }} onClick={() => updateServiceStatus(s.id, 'in_progress')} title="开始处理" aria-label="开始处理"><i className="fa-solid fa-play" /></button>}
          {s.status === 'in_progress' && <button className="btn btn-sm" style={{ background: 'var(--success-soft)', color: 'var(--success)', border: 'none' }} onClick={() => updateServiceStatus(s.id, 'resolved')} title="标记解决" aria-label="标记解决"><i className="fa-solid fa-check" /></button>}
          <button className="btn btn-sm" style={{ background: 'var(--danger-soft)', color: 'var(--danger)', border: 'none' }} onClick={() => deleteService(s.id)} title="删除" aria-label={`删除工单 ${s.title}`}><i className="fa-solid fa-trash-can" /></button>
        </div>
      ),
    },
  ]

  const listConfig = {
    customers: {
      columns: customerColumns,
      rows: customers,
      empty: { icon: 'fa-solid fa-handshake', title: '暂无客户', hint: query ? '没有匹配的客户，试试更换关键词' : '点击「新增客户」或「批量导入」建立客户档案' },
    },
    leads: {
      columns: leadColumns,
      rows: leads,
      empty: { icon: 'fa-solid fa-filter', title: '暂无销售线索', hint: stage ? '当前阶段下没有线索，试试切换阶段' : '点击「新建线索」录入第一条商机' },
    },
    service: {
      columns: serviceColumns,
      rows: service,
      empty: { icon: 'fa-solid fa-screwdriver-wrench', title: '暂无服务请求', hint: '点击「新建工单」记录客户问题' },
    },
  }

  return (
    <div>
      <div className="page-header">
        <h1><i className="fa-solid fa-handshake" style={{ marginRight: 10, color: 'var(--primary)' }} />客户关系管理</h1>
        <p>客户档案、销售线索跟踪、服务请求处理全面管理</p>
      </div>

      <div className="stats-grid">
        <div className="stat-card"><div className="stat-icon" style={{ background: 'var(--primary-light)', color: 'var(--primary)' }}><i className="fa-solid fa-building" /></div><div className="stat-content"><div className="stat-value">{stats.totalCustomers ?? 0}</div><div className="stat-label">客户总数</div></div></div>
        <div className="stat-card"><div className="stat-icon" style={{ background: 'var(--primary-light)', color: 'var(--primary)' }}><i className="fa-solid fa-coins" /></div><div className="stat-content"><div className="stat-value">¥{stats.wonDeals?.total ? (stats.wonDeals.total / 10000).toFixed(0) + '万' : '0'}</div><div className="stat-label">已赢单金额</div></div></div>
        <div className="stat-card"><div className="stat-icon" style={{ background: 'var(--warning-soft)', color: 'var(--warning)' }}><i className="fa-solid fa-chart-line" /></div><div className="stat-content"><div className="stat-value">¥{stats.totalLeadValue ? (stats.totalLeadValue / 10000).toFixed(0) + '万' : '0'}</div><div className="stat-label">商机总值</div></div></div>
        <div className="stat-card"><div className="stat-icon" style={{ background: 'var(--danger-soft)', color: 'var(--danger)' }}><i className="fa-solid fa-headset" /></div><div className="stat-content"><div className="stat-value">{stats.openService ?? 0}</div><div className="stat-label">待处理工单</div></div></div>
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
          {tab === 'customers' && (
            <SearchInput className="search-input" placeholder="搜索客户名称 / 联系人 / 电话，回车确认" value={search}
              onChange={e => setSearch(e.target.value)}
              onSearch={() => applySearch(search)}
              aria-label="搜索客户" />
          )}
          {tab === 'leads' && (
            <SelectInput  style={{ width: 150 }} value={stage} onChange={e => setParams({ stage: e.target.value, page: 1 }, { replace: false })} aria-label="按阶段筛选">
              <option value="">全部阶段</option>
              {Object.entries(STAGE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </SelectInput>
          )}
          <div style={{ flex: 1 }} />
          {tab === 'customers' && <button className="btn btn-secondary" onClick={() => setImportOpen(true)}><i className="fa-solid fa-file-import" style={{ marginRight: 6 }} />批量导入</button>}
          {tab === 'customers' && <button className="btn btn-primary" onClick={() => openModal('customer')}><i className="fa-solid fa-plus" style={{ marginRight: 6 }} />新增客户</button>}
          {tab === 'leads' && <button className="btn btn-primary" onClick={() => openModal('lead')}><i className="fa-solid fa-plus" style={{ marginRight: 6 }} />新建线索</button>}
          {tab === 'service' && <button className="btn btn-primary" onClick={() => openModal('service')}><i className="fa-solid fa-plus" style={{ marginRight: 6 }} />新建工单</button>}
        </div>
      )}

      {tab !== 'analysis' && (
        <DataTable
          columns={listConfig[tab].columns}
          rows={listConfig[tab].rows}
          loading={loading}
          error={error}
          onRetry={() => loadTab(tab, page, query, stage)}
          empty={listConfig[tab].empty}
          pagination={{ page, limit, total, totalPages, onChange: handlePageChange }}
        />
      )}

      {tab === 'analysis' && (
        <div>
          <div className="grid-2">
            <div className="card">
              <div className="card-header"><h3>销售阶段分布</h3></div>
              <div className="card-body">
                {(stats.stageStats || []).length === 0 ? (
                  <EmptyState icon="fa-solid fa-chart-column" title="暂无阶段数据" hint="创建销售线索后会按阶段统计" />
                ) : (
                  <div className="chart-container">
                    <ResponsiveContainer>
                      <BarChart data={(stats.stageStats || []).map(s => ({ ...s, name: STAGE_LABEL[s.stage] || s.stage }))}>
                        <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                        <XAxis dataKey="name" tick={{ fontSize: 12, fill: 'var(--text-muted)' }} />
                        <YAxis tick={{ fontSize: 11, fill: 'var(--text-muted)' }} />
                        <Tooltip formatter={(v, n) => [v, n]} />
                        <Legend />
                        <Bar dataKey="count" name="数量" fill="#4f46e5" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>
            </div>

            <div className="card">
              <div className="card-header"><h3>客户地区分布</h3></div>
              <div className="card-body">
                {(stats.topCustomers || []).length === 0 ? (
                  <EmptyState icon="fa-solid fa-chart-pie" title="暂无客户分布数据" hint="客户年度价值达标后会进入分布统计" />
                ) : (
                  <div className="chart-container">
                    <ResponsiveContainer>
                      <PieChart>
                        <Pie data={stats.topCustomers.map(c => ({ name: c.name?.slice(0, 6), value: c.annual_value }))} dataKey="value" cx="50%" cy="50%" outerRadius={100}>
                          {stats.topCustomers.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
                        </Pie>
                        <Tooltip formatter={(v, name) => [v >= 10000 ? `¥${(v / 10000).toFixed(1)}万` : `¥${Number(v || 0).toLocaleString()}`, name]} />
                        <Legend />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="card" style={{ marginTop: 20 }}>
            <div className="card-header"><h3><i className="fa-solid fa-trophy header-icon-inline" /> TOP5 重要客户</h3></div>
            <DataTable
              card={false}
              columns={[
                {
                  key: 'rank', title: '排名', width: 70,
                  render: (c, i) => (
                    <span style={{ width: 28, height: 28, borderRadius: '50%', background: i < 3 ? ['#f59e0b', '#a1a1aa', '#b45309'][i] : 'var(--bg)', color: i < 3 ? 'white' : 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: 13 }}>{i + 1}</span>
                  ),
                },
                { key: 'name', title: '客户名称', render: c => <span style={{ fontWeight: 500 }}>{c.name}</span> },
                { key: 'annual_value', title: '年度价值', align: 'right', render: c => <span style={{ fontWeight: 600, color: 'var(--primary)' }}>¥{Number(c.annual_value || 0).toLocaleString()}</span> },
                { key: 'credit_level', title: '信用等级', render: c => <span className={`badge ${c.credit_level === 'A' ? 'badge-success' : c.credit_level === 'B' ? 'badge-warning' : 'badge-secondary'}`}>{c.credit_level ? `${c.credit_level}级` : '-'}</span> },
              ]}
              rows={stats.topCustomers || []}
              rowKey="name"
              empty={{ icon: 'fa-solid fa-trophy', title: '暂无重要客户' }}
            />
          </div>
        </div>
      )}

      {/* 客户弹窗 */}
      <Modal
        open={modal === 'customer'}
        title={form.id ? '编辑客户' : '新增客户'}
        size={560}
        onClose={closeModal}
        footer={(
          <>
            <button className="btn btn-secondary" onClick={closeModal}>取消</button>
            <button className="btn btn-primary" onClick={saveCustomer}>保存</button>
          </>
        )}
      >
        {modalError && <div role="alert" style={{ color: 'var(--danger)', marginBottom: 10 }}>{modalError}</div>}
        <div className="grid-2">
          <div className="form-group" style={{ gridColumn: '1/-1' }}><label className="form-label" htmlFor="cust-name">客户名称 *</label><TextInput id="cust-name"  value={form.name || ''} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} /></div>
          <div className="form-group"><label className="form-label" htmlFor="cust-industry">行业</label><TextInput id="cust-industry"  value={form.industry || ''} onChange={e => setForm(f => ({ ...f, industry: e.target.value }))} /></div>
          <div className="form-group"><label className="form-label" htmlFor="cust-credit">信用等级</label>
            <SelectInput id="cust-credit"  value={form.credit_level || 'B'} onChange={e => setForm(f => ({ ...f, credit_level: e.target.value }))}>
              <option value="A">A级</option><option value="B">B级</option><option value="C">C级</option>
            </SelectInput>
          </div>
          <div className="form-group"><label className="form-label" htmlFor="cust-contact">联系人</label><TextInput id="cust-contact"  value={form.contact_person || ''} onChange={e => setForm(f => ({ ...f, contact_person: e.target.value }))} /></div>
          <div className="form-group"><label className="form-label" htmlFor="cust-phone">联系电话</label><TextInput id="cust-phone"  value={form.contact_phone || ''} onChange={e => setForm(f => ({ ...f, contact_phone: e.target.value }))} /></div>
          <div className="form-group"><label className="form-label" htmlFor="cust-province">省份</label><TextInput id="cust-province"  value={form.province || ''} onChange={e => setForm(f => ({ ...f, province: e.target.value }))} /></div>
          <div className="form-group"><label className="form-label" htmlFor="cust-city">城市</label><TextInput id="cust-city"  value={form.city || ''} onChange={e => setForm(f => ({ ...f, city: e.target.value }))} /></div>
          <div className="form-group"><label className="form-label" htmlFor="cust-value">年度价值</label><NumberInput id="cust-value"  type="number" value={form.annual_value || ''} onChange={e => setForm(f => ({ ...f, annual_value: e.target.value }))} /></div>
        </div>
      </Modal>

      {/* 线索弹窗 */}
      <Modal
        open={modal === 'lead'}
        title={form.id ? '跟进线索' : '新建线索'}
        size={480}
        onClose={closeModal}
        footer={(
          <>
            <button className="btn btn-secondary" onClick={closeModal}>取消</button>
            <button className="btn btn-primary" onClick={saveLead}>保存</button>
          </>
        )}
      >
        {modalError && <div role="alert" style={{ color: 'var(--danger)', marginBottom: 10 }}>{modalError}</div>}
        <div className="form-group"><label className="form-label" htmlFor="lead-title">线索标题 *</label><TextInput id="lead-title"  value={form.title || ''} onChange={e => setForm(f => ({ ...f, title: e.target.value }))} /></div>
        <div className="form-group"><label className="form-label" htmlFor="lead-customer">客户名称</label><TextInput id="lead-customer"  value={form.customer_name || ''} onChange={e => setForm(f => ({ ...f, customer_name: e.target.value }))} /></div>
        <div className="grid-2">
          <div className="form-group"><label className="form-label" htmlFor="lead-amount">金额</label><NumberInput id="lead-amount"  type="number" value={form.amount || ''} onChange={e => setForm(f => ({ ...f, amount: e.target.value }))} /></div>
          <div className="form-group"><label className="form-label" htmlFor="lead-stage">阶段</label>
            <SelectInput id="lead-stage"  value={form.stage || 'lead'} onChange={e => setForm(f => ({ ...f, stage: e.target.value }))}>
              {Object.entries(STAGE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </SelectInput>
          </div>
          <div className="form-group"><label className="form-label" htmlFor="lead-probability">赢单率(%)</label><NumberInput id="lead-probability"  type="number" min={0} max={100} value={form.probability ?? 20} onChange={e => setForm(f => ({ ...f, probability: e.target.value }))} /></div>
          <div className="form-group"><label className="form-label" htmlFor="lead-date">预计成交</label><TextInput id="lead-date"  type="date" value={form.expected_close || ''} onChange={e => setForm(f => ({ ...f, expected_close: e.target.value }))} /></div>
        </div>
        <div className="form-group"><label className="form-label" htmlFor="lead-notes">备注</label><TextArea id="lead-notes"  rows={2} value={form.notes || ''} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} /></div>
      </Modal>

      {/* 新建/编辑工单弹窗 */}
      <Modal
        open={modal === 'service'}
        title={form.id ? '编辑工单' : '新建工单'}
        size={580}
        onClose={closeModal}
        footer={(
          <>
            <button className="btn btn-secondary" onClick={closeModal} disabled={saving}>取消</button>
            <button className="btn btn-primary" onClick={saveService} disabled={saving}>
              {saving ? <><i className="fa-solid fa-spinner fa-spin" style={{ marginRight: 6 }} />保存中...</> : form.id ? '保存修改' : '创建工单'}
            </button>
          </>
        )}
      >
        {modalError && <div role="alert" style={{ color: 'var(--danger)', marginBottom: 10 }}>{modalError}</div>}
        <div className="form-group">
          <label className="form-label" htmlFor="svc-title">工单标题 *</label>
          <TextInput id="svc-title"  placeholder="请简要描述问题或需求" value={form.title || ''} onChange={e => setForm(f => ({ ...f, title: e.target.value }))} />
        </div>
        <div className="grid-2">
          <div className="form-group">
            <label className="form-label" htmlFor="svc-customer">关联客户</label>
            <SelectInput id="svc-customer"  value={form.customer_id || ''} onChange={e => setForm(f => ({ ...f, customer_id: e.target.value }))}>
              <option value="">-- 请选择客户 --</option>
              {customerOptions.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </SelectInput>
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="svc-type">工单类型</label>
            <SelectInput id="svc-type"  value={form.type || 'support'} onChange={e => setForm(f => ({ ...f, type: e.target.value }))}>
              <option value="support">技术支持</option>
              <option value="complaint">投诉</option>
              <option value="consult">咨询</option>
            </SelectInput>
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="svc-priority">优先级</label>
            <SelectInput id="svc-priority"  value={form.priority || 'medium'} onChange={e => setForm(f => ({ ...f, priority: e.target.value }))}>
              <option value="low">低</option>
              <option value="medium">中</option>
              <option value="high">高</option>
            </SelectInput>
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="svc-assignee">指派负责人</label>
            <SelectInput id="svc-assignee"  value={form.assignee_id || ''} onChange={e => setForm(f => ({ ...f, assignee_id: e.target.value }))}>
              <option value="">-- 请选择负责人 --</option>
              {users.filter(u => u.status === 'active').map(u => <option key={u.id} value={u.id}>{u.full_name} ({u.role_name || u.username})</option>)}
            </SelectInput>
          </div>
        </div>
        {form.id && (
          <div className="form-group">
            <label className="form-label" htmlFor="svc-status">当前状态</label>
            <SelectInput id="svc-status"  value={form.status || 'open'} onChange={e => setForm(f => ({ ...f, status: e.target.value }))}>
              {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </SelectInput>
          </div>
        )}
        <div className="form-group">
          <label className="form-label" htmlFor="svc-desc">问题描述</label>
          <TextArea id="svc-desc"  rows={4} placeholder="请详细描述问题现象、影响范围、期望解决方式等" value={form.description || ''} onChange={e => setForm(f => ({ ...f, description: e.target.value }))} />
        </div>
      </Modal>

      {/* 工单详情弹窗 */}
      <Modal
        open={modal === 'serviceDetail'}
        title={form.title || '工单详情'}
        size={620}
        onClose={closeModal}
        footer={(
          <>
            {form.status !== 'closed' && form.status !== 'resolved' && (
              <button className="btn btn-secondary" onClick={() => { setModalError(''); setModal('service') }}><i className="fa-solid fa-pen" style={{ marginRight: 4 }} />编辑</button>
            )}
            <button className="btn btn-primary" onClick={closeModal}>关闭</button>
          </>
        )}
      >
        <div style={{ display: 'flex', gap: 8, marginBottom: 20, flexWrap: 'wrap' }}>
          <span className={`badge ${STATUS_COLOR[form.status] || 'badge-secondary'}`} style={{ fontSize: 13, padding: '6px 14px' }}>{STATUS_LABEL[form.status] || form.status || '-'}</span>
          <span className={`badge ${PRIORITY_COLOR[form.priority] || 'badge-secondary'}`} style={{ fontSize: 13, padding: '6px 14px' }}>{PRIORITY_LABEL[form.priority] || form.priority || '-'}优先级</span>
          <span className="badge badge-info" style={{ fontSize: 13, padding: '6px 14px' }}>{TYPE_LABEL[form.type] || form.type || '-'}</span>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 16, marginBottom: 20 }}>
          {[
            { label: '关联客户', value: form.customer_name || '未关联' },
            { label: '负责人', value: form.assignee_name || '未分配' },
            { label: '创建时间', value: form.created_at?.slice(0, 16) || '-' },
            { label: '解决时间', value: form.resolved_at?.slice(0, 16) || '—' },
          ].map(item => (
            <div key={item.label} style={{ padding: '12px 16px', background: 'var(--bg)', borderRadius: 10 }}>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 4 }}>{item.label}</div>
              <div style={{ fontWeight: 500 }}>{item.value}</div>
            </div>
          ))}
        </div>

        <div style={{ marginBottom: 20 }}>
          <h4 style={{ fontSize: 14, color: 'var(--text-secondary)', marginBottom: 8 }}>问题描述</h4>
          <div style={{ padding: 16, background: 'var(--bg)', borderRadius: 10, lineHeight: 1.7, fontSize: 14, color: 'var(--text)', whiteSpace: 'pre-wrap' }}>
            {form.description || '暂无描述'}
          </div>
        </div>

        <div style={{ borderTop: '1px solid var(--border)', paddingTop: 16 }}>
          <h4 style={{ fontSize: 14, color: 'var(--text-secondary)', marginBottom: 10 }}>快捷操作</h4>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {form.status === 'open' && (
              <button className="btn btn-sm" style={{ background: 'var(--primary-light)', color: 'var(--primary)', border: 'none', padding: '8px 16px' }} onClick={() => updateServiceStatus(form.id, 'in_progress')}>
                <i className="fa-solid fa-play" style={{ marginRight: 6 }} />开始处理
              </button>
            )}
            {form.status === 'in_progress' && (
              <button className="btn btn-sm" style={{ background: 'var(--success-soft)', color: 'var(--success)', border: 'none', padding: '8px 16px' }} onClick={() => updateServiceStatus(form.id, 'resolved')}>
                <i className="fa-solid fa-check" style={{ marginRight: 6 }} />标记已解决
              </button>
            )}
            {(form.status === 'open' || form.status === 'in_progress') && (
              <button className="btn btn-sm" style={{ background: 'var(--bg-subtle)', color: 'var(--text-muted)', border: 'none', padding: '8px 16px' }} onClick={() => updateServiceStatus(form.id, 'closed')}>
                <i className="fa-solid fa-xmark" style={{ marginRight: 6 }} />关闭工单
              </button>
            )}
            {(form.status === 'resolved' || form.status === 'closed') && (
              <button className="btn btn-sm" style={{ background: 'var(--primary-light)', color: 'var(--primary)', border: 'none', padding: '8px 16px' }} onClick={() => updateServiceStatus(form.id, 'open')}>
                <i className="fa-solid fa-rotate-left" style={{ marginRight: 6 }} />重新打开
              </button>
            )}
          </div>
        </div>
      </Modal>

      {importOpen && (
        <ImportWizard
          entity="customers"
          label="客户"
          onClose={() => setImportOpen(false)}
          onDone={() => { loadTab('customers', page, query); refreshStats() }}
        />
      )}
    </div>
  )
}
