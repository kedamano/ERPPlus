import { useState, useEffect } from 'react'
import api from '../utils/api'
import './SharedPages.css'

const TABS = [
  { key: 'audit', label: '审计日志', icon: 'fa-clipboard-list', api: '/system/logs/audit', columns: [
    { key: 'user_name', label: '操作人', width: 100 },
    { key: 'module', label: '模块', width: 80 },
    { key: 'action', label: '操作', width: 140 },
    { key: 'target_id', label: '目标ID', width: 120 },
    { key: 'ip', label: 'IP地址', width: 120 },
    { key: 'created_at', label: '时间', width: 160 },
  ]},
  { key: 'api', label: 'API日志', icon: 'fa-globe', api: '/system/logs/api', columns: [
    { key: 'user_name', label: '用户', width: 80 },
    { key: 'method', label: '方法', width: 60 },
    { key: 'path', label: '路径', width: 180 },
    { key: 'status_code', label: '状态', width: 60 },
    { key: 'duration_ms', label: '耗时(ms)', width: 80 },
    { key: 'ip', label: 'IP', width: 120 },
    { key: 'created_at', label: '时间', width: 160 },
  ]},
  { key: 'login', label: '登录日志', icon: 'fa-right-to-bracket', api: '/system/logs/login', columns: [
    { key: 'username', label: '用户名', width: 100 },
    { key: 'user_name', label: '姓名', width: 80 },
    { key: 'ip', label: 'IP地址', width: 120 },
    { key: 'status', label: '状态', width: 60 },
    { key: 'fail_reason', label: '失败原因', width: 140 },
    { key: 'created_at', label: '时间', width: 160 },
  ]},
]

export default function SystemLogs() {
  const [activeTab, setActiveTab] = useState('audit')
  const [data, setData] = useState([])
  const [loading, setLoading] = useState(true)
  const [page, setPage] = useState(1)
  const [total, setTotal] = useState(0)
  const [search, setSearch] = useState('')
  const [summary, setSummary] = useState(null)

  const currentTab = TABS.find(t => t.key === activeTab)
  const pageSize = 20

  useEffect(() => {
    // 加载统计摘要
    api.get('/system/logs/summary').then(setSummary).catch(() => {})
  }, [])

  useEffect(() => {
    setLoading(true)
    setPage(1)
    api.get(currentTab.api + '?page=1&limit=' + pageSize).then(res => {
      setData(res.list || res.items || [])
      setTotal(res.total || 0)
    }).catch(() => {
      setData([])
      setTotal(0)
    }).finally(() => setLoading(false))
  }, [activeTab])

  const loadPage = (p) => {
    setPage(p)
    setLoading(true)
    api.get(`${currentTab.api}?page=${p}&limit=${pageSize}`).then(res => {
      setData(res.list || res.items || [])
    }).finally(() => setLoading(false))
  }

  const totalPages = Math.ceil(total / pageSize)

  const filteredData = search
    ? data.filter(row =>
        Object.values(row).some(v =>
          String(v ?? '').toLowerCase().includes(search.toLowerCase())
        )
      )
    : data

  return (
    <div>
      <div className="page-header">
        <h2><i className="fa-solid fa-shield-halved" style={{ marginRight: 8 }} />系统日志管理</h2>
        <p className="page-subtitle">查看所有操作记录、API请求日志和登录历史</p>
      </div>

      {/* 统计卡片 */}
      {summary && (
        <div className="stats-grid" style={{ gridTemplateColumns: 'repeat(4, 1fr)' }}>
          <div className="stat-card">
            <div className="stat-card-content">
              <span className="stat-card-label">今日请求</span>
              <span className="stat-card-value">{summary.today}</span>
            </div>
            <div className="stat-card-icon" style={{ background: '#eff6ff', color: '#2563eb' }}>
              <i className="fa-solid fa-globe" />
            </div>
          </div>
          <div className="stat-card">
            <div className="stat-card-content">
              <span className="stat-card-label">今日错误</span>
              <span className="stat-card-value" style={{ color: summary.errors > 0 ? '#ef4444' : undefined }}>{summary.errors}</span>
            </div>
            <div className="stat-card-icon" style={{ background: '#fef2f2', color: '#ef4444' }}>
              <i className="fa-solid fa-bug" />
            </div>
          </div>
          <div className="stat-card">
            <div className="stat-card-content">
              <span className="stat-card-label">今日登录</span>
              <span className="stat-card-value">{summary.logins}</span>
            </div>
            <div className="stat-card-icon" style={{ background: '#f0fdf4', color: '#16a34a' }}>
              <i className="fa-solid fa-right-to-bracket" />
            </div>
          </div>
          <div className="stat-card">
            <div className="stat-card-content">
              <span className="stat-card-label">登录失败</span>
              <span className="stat-card-value" style={{ color: summary.loginFails > 0 ? '#f59e0b' : undefined }}>{summary.loginFails}</span>
            </div>
            <div className="stat-card-icon" style={{ background: '#fffbeb', color: '#f59e0b' }}>
              <i className="fa-solid fa-triangle-exclamation" />
            </div>
          </div>
        </div>
      )}

      {/* 标签页 */}
      <div className="card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
          <div className="tabs">
            {TABS.map(tab => (
              <button
                key={tab.key}
                className={`tab ${activeTab === tab.key ? 'active' : ''}`}
                onClick={() => setActiveTab(tab.key)}
              >
                <i className={`fa-solid ${tab.icon}`} style={{ marginRight: 6 }} />
                {tab.label}
              </button>
            ))}
          </div>
          <input
            className="form-control search-input"
            placeholder="搜索关键词..."
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
        </div>

        {/* 表格 */}
        {loading ? (
          <div className="empty-cell">
            <div className="spinner" style={{ margin: '0 auto 12px' }} />
            加载中...
          </div>
        ) : (
          <>
            <div className="table-container">
              <table className="data-table">
                <thead>
                  <tr>
                    {currentTab.columns.map(col => (
                      <th key={col.key} style={{ width: col.width }}>{col.label}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {filteredData.length === 0 ? (
                    <tr><td colSpan={currentTab.columns.length} className="empty-cell">
                      <i className="fa-solid fa-inbox" />暂无数据
                    </td></tr>
                  ) : filteredData.map((row, i) => (
                    <tr key={row.id || i}>
                      {currentTab.columns.map(col => (
                        <td key={col.key}>
                          {formatCellValue(row[col.key], col.key, activeTab)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* 分页 */}
            {totalPages > 1 && (
              <div style={{ display: 'flex', justifyContent: 'center', marginTop: 16 }}>
                <div className="pagination">
                  <button className="page-btn" disabled={page <= 1} onClick={() => loadPage(page - 1)}>
                    <i className="fa-solid fa-chevron-left" />
                  </button>
                  {Array.from({ length: Math.min(totalPages, 5) }, (_, i) => {
                    const p = page <= 3 ? i + 1 : page + i - 2
                    if (p < 1 || p > totalPages) return null
                    return (
                      <button key={p} className={`page-btn ${p === page ? 'active' : ''}`} onClick={() => loadPage(p)}>{p}</button>
                    )
                  })}
                  <button className="page-btn" disabled={page >= totalPages} onClick={() => loadPage(page + 1)}>
                    <i className="fa-solid fa-chevron-right" />
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}

function formatCellValue(value, key, tabKey) {
  if (!value && value !== 0) return <span style={{ color: '#cbd5e1' }}>-</span>
  
  if (key === 'status') {
    if (tabKey === 'login') {
      return value === 'success'
        ? <span className="badge badge-success">成功</span>
        : <span className="badge badge-danger">失败</span>
    }
  }
  if (key === 'method') {
    const colors = { GET: '#16a34a', POST: '#2563eb', PUT: '#f59e0b', PATCH: '#f59e0b', DELETE: '#ef4444' }
    return <span className="badge" style={{ background: colors[value] || '#64748b', color: 'white' }}>{value}</span>
  }
  if (key === 'status_code') {
    const num = parseInt(value)
    const color = num < 300 ? '#16a34a' : num < 400 ? '#f59e0b' : '#ef4444'
    return <span style={{ color, fontWeight: 600 }}>{value}</span>
  }
  if (key === 'duration_ms') {
    const num = parseInt(value)
    const color = num < 200 ? '#16a34a' : num < 1000 ? '#f59e0b' : '#ef4444'
    return <span style={{ color, fontWeight: 600 }}>{value}</span>
  }
  if (key === 'module') {
    const moduleNames = { crm: 'CRM', finance: '财务', inventory: '库存', hr: '人事', projects: '项目', users: '用户', system: '系统' }
    return moduleNames[value] || value
  }
  return String(value)
}
