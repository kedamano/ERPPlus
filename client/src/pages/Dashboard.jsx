import { useState, useEffect, useContext, useMemo } from 'react'
import { Link } from 'react-router-dom'
import api from '../utils/api'
import {
  LineChart, Line, PieChart, Pie, Cell,
  XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer,
} from 'recharts'
import InsightsPanel from '../components/InsightsPanel'
import { CopilotContext } from '../context/CopilotContext'
import { AuthContext } from '../App'
import { hasPermission } from '../utils/permissions'
import './Dashboard.css'

const COLORS = ['#4f46e5', '#6366f1', '#0ea5e9', '#f59e0b', '#ef4444', '#8b5cf6']
const fmt = n => n >= 10000 ? `${(n / 10000).toFixed(1)}万` : n?.toLocaleString() || '0'
const PROJECT_STATUS = { planning: ['规划中', 'badge-warning'], in_progress: ['进行中', 'badge-primary'], completed: ['已完成', 'badge-success'], on_hold: ['暂停', 'badge-secondary'], cancelled: ['已取消', 'badge-danger'] }

function KpiCard({ icon, label, value, color, sub, subTone, prefix = '', to }) {
  const displayValue = value === null || value === undefined || value === ''
    ? '-'
    : typeof value === 'number'
      ? (Number.isFinite(value) ? `${prefix}${fmt(value)}` : '-')
      : `${prefix}${value}`
  const inner = (
    <>
      <div className="stat-icon" style={{ background: `${color}18`, color }}>
        <i className={icon} />
      </div>
      <div className="stat-content">
        <div className="stat-value">{displayValue}</div>
        <div className="stat-label">{label}</div>
        {sub && <div className={`stat-sub ${subTone || ''}`}>{sub}</div>}
      </div>
    </>
  )
  return to
    ? <Link to={to} className="stat-card stat-card-link">{inner}</Link>
    : <div className="stat-card">{inner}</div>
}

function greeting() {
  const h = new Date().getHours()
  if (h < 6) return '夜深了'
  if (h < 12) return '早上好'
  if (h < 14) return '中午好'
  if (h < 18) return '下午好'
  return '晚上好'
}

function DashboardSkeleton() {
  return (
    <div className="dashboard-skeleton">
      <div className="skeleton skeleton-hero" />
      <div className="stats-grid">
        {Array.from({ length: 8 }).map((_, i) => <div key={i} className="skeleton skeleton-kpi" />)}
      </div>
      <div className="skeleton skeleton-panel" />
      <div className="grid-2">
        <div className="skeleton skeleton-chart" />
        <div className="skeleton skeleton-chart" />
      </div>
    </div>
  )
}

export default function Dashboard() {
  const { user } = useContext(AuthContext)
  const { ask } = useContext(CopilotContext)
  const can = (perm) => hasPermission(user?.permissions, perm)
  const canFinance = can('finance')
  const canHr = can('hr')
  const canCrm = can('crm')
  const canProjects = can('projects')
  const canInventory = can('inventory')
  const [data, setData] = useState(null)
  const [insights, setInsights] = useState(null)
  const [insightsLoading, setInsightsLoading] = useState(true)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    api.get('/dashboard').then(res => {
      if (!cancelled) { setData(res); setLoading(false) }
    }).catch(() => { if (!cancelled) setLoading(false) })
    api.get('/insights').then(res => {
      if (!cancelled) setInsights(res)
    }).catch(() => {}).finally(() => { if (!cancelled) setInsightsLoading(false) })
    return () => { cancelled = true }
  }, [])

  const today = useMemo(() => new Date().toLocaleDateString('zh-CN', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'long' }), [])

  if (loading) return <DashboardSkeleton />
  if (!data) {
    return (
      <div className="empty-state">
        <div className="icon"><i className="fa-solid fa-triangle-exclamation" /></div>
        <p>加载失败，请稍后重试</p>
      </div>
    )
  }

  const {
    kpis = {},
    revenueTrend = [],
    salesFunnel = [],
    deptDistribution = [],
    projectProgress = [],
    stockAlerts = [],
    notifications = [],
    recentTasks = [],
  } = data
  const fin = insights?.finance
  const inv = insights?.inventory
  const crm = insights?.crm
  const proj = insights?.projects
  const hr = insights?.hr

  return (
    <div className="dashboard-page">
      {/* 欢迎横幅 */}
      <div className="dashboard-hero">
        <div className="dashboard-hero-text">
          <div className="dashboard-hero-eyebrow">
            <i className="fa-solid fa-wand-magic-sparkles" /> 工作台 · AI 原生经营中枢
          </div>
          <h1>{greeting()}，{user?.full_name || user?.username || '管理员'}</h1>
          <p>{today} · 实时经营数据已就绪，AI 已为您梳理今日重点</p>
        </div>
        <div className="dashboard-hero-actions">
          <button className="btn btn-primary" onClick={() => ask('请总结今天的经营重点，并给出三条最优先的行动建议。')}>
            <i className="fa-solid fa-wand-magic-sparkles" /> 问 AI 今日重点
          </button>
          <Link to="/insights" className="btn btn-secondary">
            <i className="fa-solid fa-brain" /> 经营洞察
          </Link>
        </div>
      </div>

      {/* 快捷入口 */}
      <div className="quick-actions">
        {canCrm && <Link to="/sales" className="quick-action"><i className="fa-solid fa-file-invoice-dollar" /> 销售订单</Link>}
        {canInventory && <Link to="/inventory?tab=orders" className="quick-action"><i className="fa-solid fa-cart-flatbed" /> 采购订单</Link>}
        {canCrm && <Link to="/crm?tab=customers" className="quick-action"><i className="fa-solid fa-user-plus" /> 客户档案</Link>}
        {canFinance && <Link to="/finance?tab=sales" className="quick-action"><i className="fa-solid fa-coins" /> 应收账款</Link>}
        {canProjects && <Link to="/projects" className="quick-action"><i className="fa-solid fa-diagram-project" /> 项目看板</Link>}
        {canFinance && <Link to="/finance?tab=sales" className="quick-action"><i className="fa-solid fa-file-circle-check" /> AI 单据识别</Link>}
        <Link to="/ai" className="quick-action"><i className="fa-solid fa-robot" /> AI 助手</Link>
      </div>

      {/* KPI */}
      <div className="stats-grid">
        {canFinance && (
          <KpiCard
            icon="fa-solid fa-building-columns" label="银行余额" value={kpis.bankBalance} color="#4f46e5" prefix="¥"
            to="/finance?tab=dashboard"
            sub={fin?.runwayMonths != null ? `现金可支撑 ${fin.runwayMonths.toFixed(1)} 个月` : undefined}
            subTone={fin?.runwayMonths != null && fin.runwayMonths < 6 ? 'warn' : 'good'}
          />
        )}
        {canHr && (
          <KpiCard
            icon="fa-solid fa-users" label="在职员工" value={kpis.totalEmployees} color="#0ea5e9"
            to="/hr"
            sub={hr ? `本月新入职 ${hr.newHires ?? 0} 人` : undefined}
          />
        )}
        {canCrm && (
          <KpiCard
            icon="fa-solid fa-handshake" label="活跃客户" value={kpis.totalCustomers} color="#0891b2"
            to="/crm?tab=customers"
            sub={crm ? `线索转化率 ${crm.conversionRate ?? 0}%` : undefined}
          />
        )}
        {canProjects && (
          <KpiCard
            icon="fa-solid fa-diagram-project" label="进行中项目" value={kpis.activeProjects} color="#7c3aed"
            to="/projects"
            sub={proj ? ((proj.atRiskCount ?? 0) > 0 ? `${proj.atRiskCount} 个存在风险` : '全部按计划推进') : undefined}
            subTone={proj?.atRiskCount > 0 ? 'warn' : 'good'}
          />
        )}
        {canInventory && (
          <KpiCard
            icon="fa-solid fa-boxes-stacked" label="采购订单" value={kpis.totalOrders} color="#f59e0b"
            to="/inventory?tab=orders"
            sub={`${kpis.pendingOrders ?? 0} 个待处理`}
          />
        )}
        {canInventory && (
          <KpiCard
            icon="fa-solid fa-triangle-exclamation" label="库存预警" value={kpis.lowStockItems} color="#ef4444"
            to="/inventory?tab=products"
            sub={inv ? `${inv.outOfStock ?? 0} 个断货 · ${inv.lowStock ?? 0} 个低库存` : undefined}
            subTone={inv?.outOfStock > 0 ? 'danger' : inv?.lowStock > 0 ? 'warn' : 'good'}
          />
        )}
        {canInventory && (
          <KpiCard
            icon="fa-solid fa-clipboard-list" label="待处理订单" value={kpis.pendingOrders} color="#0891b2"
            to="/inventory?tab=orders"
            sub="草稿 / 待审批采购单"
          />
        )}
        {canFinance && (
          <KpiCard
            icon="fa-solid fa-credit-card" label="应收账款" value={kpis.receivables} color="#4f46e5" prefix="¥"
            to="/finance?tab=sales"
            sub={fin ? (fin.overdueReceivables > 0 ? `其中逾期 ¥${fmt(fin.overdueReceivables)}` : '无逾期应收') : undefined}
            subTone={fin?.overdueReceivables > 0 ? 'danger' : 'good'}
          />
        )}
      </div>

      {/* AI 经营洞察 */}
      {(canFinance || canHr || canCrm || canProjects || canInventory) && (
        <div className="dashboard-section">
          <InsightsPanel data={insights} loading={insightsLoading} compact onAskAI={ask} />
        </div>
      )}

      {/* 图表行1 */}
      {(canFinance || canHr) && (
      <div className="grid-2" style={{ marginBottom: 20 }}>
        {canFinance && (
        <div className="card">
          <div className="card-header">
            <h3><i className="fa-solid fa-chart-line header-icon-inline" />收支趋势（近6个月）</h3>
            {fin && (
              <span className={`trend-pill ${fin.incomeChangePct >= 0 ? 'up' : 'down'}`}>
                <i className={`fa-solid ${fin.incomeChangePct >= 0 ? 'fa-arrow-trend-up' : 'fa-arrow-trend-down'}`} />
                近3月收入 {fin.incomeChangePct >= 0 ? '+' : ''}{fin.incomeChangePct}%
              </span>
            )}
          </div>
          <div className="card-body">
            <div className="chart-container">
              {revenueTrend.length > 0 ? (
                <ResponsiveContainer>
                  <LineChart data={revenueTrend}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                    <XAxis dataKey="month" tick={{ fontSize: 12, fill: 'var(--text-muted)' }} />
                    <YAxis tick={{ fontSize: 11, fill: 'var(--text-muted)' }} tickFormatter={v => `${(v / 10000).toFixed(0)}万`} />
                    <Tooltip formatter={(v, name) => [`¥${Number(v).toLocaleString()}`, name]} />
                    <Legend />
                    <Line type="monotone" dataKey="income" name="收入" stroke="#4f46e5" strokeWidth={2} dot={{ r: 4 }} />
                    <Line type="monotone" dataKey="expense" name="支出" stroke="#ef4444" strokeWidth={2} dot={{ r: 4 }} />
                  </LineChart>
                </ResponsiveContainer>
              ) : (
                <div className="chart-empty">
                  <i className="fa-solid fa-chart-line" />暂无收支数据
                </div>
              )}
            </div>
          </div>
        </div>
        )}

        {canHr && (
        <div className="card">
          <div className="card-header">
            <h3><i className="fa-solid fa-building-user header-icon-inline" />部门人员分布</h3>
          </div>
          <div className="card-body">
            <div className="chart-container">
              {deptDistribution.length > 0 ? (
                <ResponsiveContainer>
                  <PieChart>
                    <Pie data={deptDistribution} dataKey="count" nameKey="name" cx="50%" cy="50%" innerRadius={60} outerRadius={90} paddingAngle={2}>
                      {deptDistribution.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
                    </Pie>
                    <Tooltip formatter={(v, name) => [v + ' 人', name]} />
                    <Legend />
                  </PieChart>
                </ResponsiveContainer>
              ) : (
                <div className="chart-empty">
                  <i className="fa-solid fa-users" />暂无部门人员数据
                </div>
              )}
            </div>
          </div>
        </div>
        )}
      </div>
      )}

      {/* 图表行2 */}
      {(canCrm || canInventory) && (
      <div className="grid-2" style={{ marginBottom: 20 }}>
        {canCrm && (
        <div className="card">
          <div className="card-header">
            <h3><i className="fa-solid fa-filter header-icon-inline" />销售漏斗</h3>
            <Link to="/crm?tab=leads" className="card-link">查看线索 <i className="fa-solid fa-arrow-right" /></Link>
          </div>
          <div className="card-body">
            {(() => {
              const stageMap = { lead: '线索', qualified: '意向', proposal: '方案', negotiation: '商谈', won: '赢单', lost: '失单' }
              const stageColors = { lead: '#6366f1', qualified: '#0891b2', proposal: '#4f46e5', negotiation: '#d97706', won: '#16a34a', lost: '#ef4444' }
              const stages = ['lead', 'qualified', 'proposal', 'negotiation', 'won']
              return stages.map(stage => {
                const d = salesFunnel.find(s => s.stage === stage)
                return (
                  <div key={stage} className="funnel-row">
                    <div className="funnel-labels">
                      <span>{stageMap[stage]}</span>
                      <span className="funnel-amount">{d?.count || 0} 条 · ¥{fmt(d?.amount || 0)}</span>
                    </div>
                    <div className="progress-bar">
                      <div className="progress-fill" style={{ width: `${Math.min((d?.count || 0) * 20, 100)}%`, background: stageColors[stage] }} />
                    </div>
                  </div>
                )
              })
            })()}
          </div>
        </div>
        )}

        {canInventory && (
        <div className="card">
          <div className="card-header">
            <h3><i className="fa-solid fa-triangle-exclamation header-icon-danger" />库存预警</h3>
            <span className="badge badge-danger">{stockAlerts.length} 项</span>
          </div>
          <div className="card-body card-body-no-padding">
            <div className="table-wrap">
              <table>
                <thead><tr><th>产品</th><th>当前库存</th><th>最低库存</th><th>状态</th></tr></thead>
                <tbody>
                  {stockAlerts.length === 0 ? (
                    <tr><td colSpan={4} className="empty-cell">库存充足，暂无预警</td></tr>
                  ) : stockAlerts.slice(0, 6).map((item, index) => (
                    <tr key={item.code || item.name || index}>
                      <td>
                        <div style={{ fontWeight: 500 }}>{item.name || '-'}</div>
                        <div className="cell-code">{item.code || '-'}</div>
                      </td>
                      <td className={'cell-num ' + ((item.stock_qty ?? 0) <= 0 ? 'cell-stock-danger' : 'cell-stock-warn')}>
                        {item.stock_qty ?? 0} {item.unit || ''}
                      </td>
                      <td>{item.min_stock ?? 0} {item.unit || ''}</td>
                      <td>
                        <span className={'badge ' + ((item.stock_qty ?? 0) <= 0 ? 'badge-danger' : 'badge-warning')}>
                          {(item.stock_qty ?? 0) <= 0 ? '断货' : '低库存'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
        )}
      </div>
      )}

      {/* 项目进度 & 任务 */}
      <div className="grid-2" style={{ marginBottom: 20 }}>
        {canProjects && (
        <div className="card">
          <div className="card-header">
            <h3><i className="fa-solid fa-diagram-project header-icon-inline" />项目进度</h3>
            <Link to="/projects" className="card-link">查看项目 <i className="fa-solid fa-arrow-right" /></Link>
          </div>
          <div className="card-body card-body-no-padding">
            <div className="table-wrap">
              <table>
                <thead><tr><th>项目</th><th>进度</th><th>状态</th><th>截止日</th></tr></thead>
                <tbody>
                  {projectProgress.length === 0 ? (
                    <tr><td colSpan={4} className="empty-cell">暂无项目数据</td></tr>
                  ) : projectProgress.map((p, index) => (
                    <tr key={p.name || p.id || index}>
                      <td className="cell-ellipsis">{p.name || '-'}</td>
                      <td style={{ width: 120 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <div className="progress-bar" style={{ flex: 1 }}>
                            <div className="progress-fill" style={{ width: (p.progress ?? 0) + '%' }} />
                          </div>
                          <span className="progress-text">{p.progress ?? 0}%</span>
                        </div>
                      </td>
                      <td>
                        <span className={'badge ' + (PROJECT_STATUS[p.status]?.[1] || 'badge-secondary')}>
                          {PROJECT_STATUS[p.status]?.[0] || p.status || '-'}
                        </span>
                      </td>
                      <td className="cell-state">{p.end_date || '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
        )}

        <div className="card">
          <div className="card-header">
            <h3><i className="fa-solid fa-bell header-icon-inline" />系统通知</h3>
            <Link to="/announcements" className="card-link">全部通知 <i className="fa-solid fa-arrow-right" /></Link>
          </div>
          <div className="card-body card-body-no-padding">
            {notifications.length === 0 && <div className="insights-inline-empty" style={{ margin: 16 }}><i className="fa-solid fa-inbox" /> 暂无通知</div>}
            {notifications.slice(0, 6).map((n, index) => (
              <div key={n.id || index} className={`notify-item ${!n.is_read ? 'notify-item-unread' : ''}`}>
                <span className="notify-icon">
                  {n.type === 'success'
                    ? <i className="fa-solid fa-circle-check" style={{ color: 'var(--primary)' }} />
                    : n.type === 'warning'
                    ? <i className="fa-solid fa-triangle-exclamation" style={{ color: 'var(--warning)' }} />
                    : n.type === 'error'
                    ? <i className="fa-solid fa-circle-xmark" style={{ color: 'var(--danger)' }} />
                    : <i className="fa-solid fa-circle-info" style={{ color: '#0ea5e9' }} />
                  }
                </span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="notify-title">{n.title || '系统通知'}</div>
                  <div className="notify-content">{n.content || '-'}</div>
                  <div className="notify-time">{n.created_at?.slice(0, 16) || '-'}</div>
                </div>
                {!n.is_read && <div className="notify-dot" />}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* 近期任务 */}
      {canProjects && (
      <div className="card">
        <div className="card-header">
          <h3><i className="fa-solid fa-list-check header-icon-inline" />近期任务</h3>
          <Link to="/projects" className="card-link">任务看板 <i className="fa-solid fa-arrow-right" /></Link>
        </div>
        <div className="card-body card-body-no-padding">
          <div className="table-wrap">
            <table>
              <thead><tr><th>任务</th><th>所属项目</th><th>负责人</th><th>优先级</th><th>截止日期</th><th>状态</th></tr></thead>
              <tbody>
                {recentTasks.length === 0 ? (
                  <tr><td colSpan={6} className="empty-cell">暂无近期任务</td></tr>
                ) : recentTasks.map((t, index) => {
                  const pMap = { high: ['高', 'badge-danger'], medium: ['中', 'badge-warning'], low: ['低', 'badge-secondary'] }
                  const sMap = { todo: ['待开始', 'badge-secondary'], in_progress: ['进行中', 'badge-primary'], done: ['已完成', 'badge-success'] }
                  const today = new Date().toISOString().slice(0, 10)
                  return (
                    <tr key={t.id || index}>
                      <td style={{ fontWeight: 500 }}>{t.title || '-'}</td>
                      <td className="cell-muted">{t.project_name || '-'}</td>
                      <td>{t.assignee_name || '未分配'}</td>
                      <td><span className={'badge ' + (pMap[t.priority]?.[1] || 'badge-secondary')}>{pMap[t.priority]?.[0] || t.priority || '-'}</span></td>
                      <td className={t.due_date && t.due_date < today ? 'cell-overdue' : 'cell-state'}>{t.due_date || '-'}</td>
                      <td><span className={'badge ' + (sMap[t.status]?.[1] || 'badge-secondary')}>{sMap[t.status]?.[0] || t.status || '-'}</span></td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
      )}
    </div>
  )
}
