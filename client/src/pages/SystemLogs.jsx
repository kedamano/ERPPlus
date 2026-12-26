import { useState, useEffect, useCallback, useMemo } from 'react'
import api from '../utils/api'
import DataTable from '../components/ui/DataTable'
import { SearchInput } from '../components/ui/FormControls'
import './SharedPages.css'

const TABS = [
  { key: 'audit', label: '审计日志', icon: 'fa-clipboard-list', api: '/system/logs/audit', columns: [
    { key: 'user_name', label: '操作人', width: 110 },
    { key: 'module', label: '模块', width: 90 },
    { key: 'action', label: '操作', width: 160 },
    { key: 'target_id', label: '目标ID', width: 140 },
    { key: 'ip', label: 'IP地址', width: 130 },
    { key: 'created_at', label: '时间', width: 170 },
  ]},
  { key: 'api', label: 'API日志', icon: 'fa-globe', api: '/system/logs/api', columns: [
    { key: 'user_name', label: '用户', width: 90 },
    { key: 'method', label: '方法', width: 70 },
    { key: 'path', label: '路径', width: 220 },
    { key: 'status_code', label: '状态', width: 70 },
    { key: 'duration_ms', label: '耗时(ms)', width: 90 },
    { key: 'ip', label: 'IP', width: 130 },
    { key: 'created_at', label: '时间', width: 170 },
  ]},
  { key: 'login', label: '登录日志', icon: 'fa-right-to-bracket', api: '/system/logs/login', columns: [
    { key: 'username', label: '用户名', width: 110 },
    { key: 'user_name', label: '姓名', width: 90 },
    { key: 'ip', label: 'IP地址', width: 130 },
    { key: 'status', label: '状态', width: 70 },
    { key: 'fail_reason', label: '失败原因', width: 160 },
    { key: 'created_at', label: '时间', width: 170 },
  ]},
]

const PAGE_SIZE = 20

export default function SystemLogs() {
  const [activeTab, setActiveTab] = useState('audit')
  const [data, setData] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [page, setPage] = useState(1)
  const [total, setTotal] = useState(0)
  const [search, setSearch] = useState('')
  const [summary, setSummary] = useState(null)

  const currentTab = TABS.find(t => t.key === activeTab)

  useEffect(() => {
    api.get('/system/logs/summary').then(setSummary).catch(() => {})
  }, [])

  const loadPage = useCallback((tabKey, p) => {
    const tab = TABS.find(t => t.key === tabKey)
    setLoading(true)
    setError('')
    api.get(`${tab.api}?page=${p}&limit=${PAGE_SIZE}`).then(res => {
      setData(res.data || [])
      setTotal(res.total || 0)
    }).catch(e => {
      setData([])
      setTotal(0)
      setError(e?.error || e?.message || '加载日志失败')
    }).finally(() => setLoading(false))
  }, [])

  useEffect(() => {
    setPage(1)
    setSearch('')
    loadPage(activeTab, 1)
  }, [activeTab, loadPage])

  const handlePageChange = (p) => {
    setPage(p)
    loadPage(activeTab, p)
  }

  const filteredData = useMemo(() => {
    if (!search) return data
    const kw = search.toLowerCase()
    return data.filter(row => Object.values(row).some(v => String(v ?? '').toLowerCase().includes(kw)))
  }, [data, search])

  const columns = useMemo(
    () => currentTab.columns.map(col => ({
      key: col.key,
      title: col.label,
      width: col.width,
      render: row => formatCellValue(row[col.key], col.key, activeTab),
    })),
    [currentTab, activeTab]
  )

  return (
    <div>
      <div className="page-header">
        <h2><i className="fa-solid fa-shield-halved" />系统日志管理</h2>
        <p className="page-subtitle">查看所有操作记录、API 请求日志和登录历史</p>
      </div>

      {summary && (
        <div className="stats-grid" style={{ gridTemplateColumns: 'repeat(4, 1fr)' }}>
          <div className="stat-card">
            <div className="stat-card-content">
              <span className="stat-card-label">今日请求</span>
              <span className="stat-card-value">{summary.today}</span>
            </div>
            <div className="stat-card-icon" style={{ background: 'var(--primary-light)', color: 'var(--primary)' }}>
              <i className="fa-solid fa-globe" />
            </div>
          </div>
          <div className="stat-card">
            <div className="stat-card-content">
              <span className="stat-card-label">今日错误</span>
              <span className="stat-card-value" style={{ color: summary.errors > 0 ? 'var(--danger)' : undefined }}>{summary.errors}</span>
            </div>
            <div className="stat-card-icon" style={{ background: 'var(--danger-soft)', color: 'var(--danger)' }}>
              <i className="fa-solid fa-bug" />
            </div>
          </div>
          <div className="stat-card">
            <div className="stat-card-content">
              <span className="stat-card-label">今日登录</span>
              <span className="stat-card-value">{summary.logins}</span>
            </div>
            <div className="stat-card-icon" style={{ background: 'var(--success-soft)', color: 'var(--success)' }}>
              <i className="fa-solid fa-right-to-bracket" />
            </div>
          </div>
          <div className="stat-card">
            <div className="stat-card-content">
              <span className="stat-card-label">登录失败</span>
              <span className="stat-card-value" style={{ color: summary.loginFails > 0 ? 'var(--warning)' : undefined }}>{summary.loginFails}</span>
            </div>
            <div className="stat-card-icon" style={{ background: 'var(--warning-soft)', color: 'var(--warning)' }}>
              <i className="fa-solid fa-triangle-exclamation" />
            </div>
          </div>
        </div>
      )}

      <div className="tabs" role="tablist">
        {TABS.map(tab => (
          <button
            key={tab.key}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.key}
            className={`tab ${activeTab === tab.key ? 'active' : ''}`}
            onClick={() => setActiveTab(tab.key)}
          >
            <i className={`fa-solid ${tab.icon}`} />
            {tab.label}
          </button>
        ))}
      </div>

      <div className="search-bar">
        <SearchInput
          placeholder="搜索关键词..."
          value={search}
          onChange={e => setSearch(e.target.value)}
          aria-label="搜索日志"
        />
      </div>

      <DataTable
        columns={columns}
        rows={filteredData}
        loading={loading}
        error={error}
        onRetry={() => loadPage(activeTab, page)}
        empty={{ icon: 'fa-solid fa-inbox', title: '暂无日志', hint: '当前筛选条件下没有日志记录' }}
        pagination={total > 0 ? { page, limit: PAGE_SIZE, total, totalPages: Math.ceil(total / PAGE_SIZE), onChange: handlePageChange } : undefined}
      />
    </div>
  )
}

function formatCellValue(value, key, tabKey) {
  if (!value && value !== 0) return <span style={{ color: 'var(--text-muted)' }}>-</span>

  if (key === 'status' && tabKey === 'login') {
    return value === 'success'
      ? <span className="badge badge-success">成功</span>
      : <span className="badge badge-danger">失败</span>
  }
  if (key === 'method') {
    const colors = { GET: '#16a34a', POST: '#4f46e5', PUT: '#d97706', PATCH: '#d97706', DELETE: '#dc2626' }
    return <span className="badge" style={{ background: colors[value] || '#71717a', color: 'white' }}>{value}</span>
  }
  if (key === 'status_code') {
    const num = parseInt(value, 10)
    const color = num < 300 ? 'var(--success)' : num < 400 ? 'var(--warning)' : 'var(--danger)'
    return <span style={{ color, fontWeight: 600 }}>{value}</span>
  }
  if (key === 'duration_ms') {
    const num = parseInt(value, 10)
    const color = num < 200 ? 'var(--success)' : num < 1000 ? 'var(--warning)' : 'var(--danger)'
    return <span style={{ color, fontWeight: 600 }}>{value}</span>
  }
  if (key === 'module') {
    const moduleNames = { crm: 'CRM', sales: '销售', finance: '财务', inventory: '库存', hr: '人事', projects: '项目', users: '用户', system: '系统', insights: '洞察', ai: 'AI', auth: '认证' }
    return moduleNames[value] || value
  }
  if (key === 'created_at' || key === 'target_id' || key === 'ip') {
    return <span className="mono" style={{ color: key === 'created_at' ? 'var(--text-muted)' : undefined }}>{String(value)}</span>
  }
  return String(value)
}
