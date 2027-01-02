import { useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  AreaChart, Area, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer,
} from 'recharts'
import api from '../utils/api'
import InsightsPanel from '../components/InsightsPanel'
import NLQueryPanel from '../components/NLQueryPanel'
import { CopilotContext } from '../context/CopilotContext'
import './Insights.css'
import { SelectInput } from '../components/ui/FormControls'

const fmtMoney = (v) => `¥${Number(v || 0).toLocaleString('zh-CN', { maximumFractionDigits: 0 })}`
const fmtWan = (v) => `${(Number(v || 0) / 10000).toFixed(1)}万`
const fmtDateTime = (v) => v ? String(v).slice(0, 16) : '-'

const AGING_LABELS = [
  ['current', '未到期', '#10b981'],
  ['1_30', '逾期 1-30 天', '#f59e0b'],
  ['31_60', '逾期 31-60 天', '#f97316'],
  ['61_90', '逾期 61-90 天', '#ef4444'],
  ['90_plus', '逾期 90 天以上', '#b91c1c'],
]

const STAGE_LABELS = { lead: '线索', qualified: '意向', proposal: '方案', negotiation: '商谈', won: '赢单', lost: '失单' }
const SUB_SEVERITY_LABEL = { critical: '仅紧急', warning: '风险及以上', all: '全部洞察' }

export default function Insights() {
  const { ask } = useContext(CopilotContext)
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [replenishLoading, setReplenishLoading] = useState(false)
  const [replenishResult, setReplenishResult] = useState(null)
  const [replenishError, setReplenishError] = useState('')
  const [actions, setActions] = useState([])
  const [actionBusy, setActionBusy] = useState('')
  const [actionNotice, setActionNotice] = useState(null)
  const [actionError, setActionError] = useState('')
  const [subscription, setSubscription] = useState({ enabled: false, min_severity: 'warning', channels: ['in_app'], last_notified_at: null })
  const [subBusy, setSubBusy] = useState(false)
  const [subNotice, setSubNotice] = useState(null)

  const load = useCallback(() => {
    setLoading(true)
    setError('')
    api.get('/insights')
      .then(res => setData(res))
      .catch(e => setError(e?.error || e?.message || '加载经营洞察失败'))
      .finally(() => setLoading(false))
  }, [])

  const loadActions = useCallback(() => {
    api.get('/insights/actions')
      .then(res => setActions(res.actions || []))
      .catch(() => setActions([]))
  }, [])

  const loadSubscription = useCallback(() => {
    api.get('/insights/subscription')
      .then(res => {
        const s = res?.subscription
        if (s && typeof s === 'object' && 'enabled' in s) setSubscription(s)
      })
      .catch(() => {})
  }, [])

  useEffect(() => { load(); loadActions(); loadSubscription() }, [load, loadActions, loadSubscription])

  const updateSubscription = async (patch) => {
    setSubBusy(true)
    setSubNotice(null)
    try {
      const res = await api.put('/insights/subscription', { ...subscription, ...patch })
      if (res?.subscription) setSubscription(res.subscription)
      setSubNotice({ tone: 'success', text: patch.enabled === false ? '已关闭洞察订阅' : '订阅设置已保存' })
    } catch (e) {
      setSubNotice({ tone: 'error', text: e?.error || e?.message || '保存订阅失败' })
    } finally {
      setSubBusy(false)
    }
  }

  const pushDigest = async () => {
    setSubBusy(true)
    setSubNotice(null)
    try {
      const res = await api.post('/insights/subscription/digest', {})
      setSubNotice({
        tone: res?.sent ? 'success' : 'info',
        text: res?.sent ? `已推送摘要：${res.matched ?? 0} 条洞察（${res.title || '经营洞察摘要'}）` : (res?.message || '当前没有可推送的洞察'),
      })
      loadSubscription()
    } catch (e) {
      setSubNotice({ tone: 'error', text: e?.error || e?.message || '推送失败' })
    } finally {
      setSubBusy(false)
    }
  }

  const createReplenishOrders = async () => {
    setReplenishLoading(true)
    setReplenishError('')
    try {
      const res = await api.post('/insights/replenish', {})
      setReplenishResult(res)
      load()
      loadActions()
    } catch (e) {
      setReplenishError(e?.error || e?.message || '生成采购草稿失败')
    } finally {
      setReplenishLoading(false)
    }
  }

  const submitReplenishApproval = async () => {
    setActionBusy('create')
    setActionError('')
    setActionNotice(null)
    try {
      const res = await api.post('/insights/actions', { type: 'replenish' })
      setActionNotice({ tone: 'info', text: `已提交审批：${res.action?.title || '生成补货采购草稿'}（${res.action?.summary || ''}）` })
      loadActions()
    } catch (e) {
      setActionError(e?.error || e?.message || '提交审批失败')
    } finally {
      setActionBusy('')
    }
  }

  const approveAction = async (id) => {
    setActionBusy(id)
    setActionError('')
    setActionNotice(null)
    try {
      const res = await api.post(`/insights/actions/${id}/approve`, {})
      const result = res.result || {}
      const detail = result.message
        || (result.notified ? `已通知 ${result.notified} 人` : '行动已执行')
      setActionNotice({ tone: 'success', text: `行动已执行：${detail}` })
      loadActions()
      load()
    } catch (e) {
      setActionError(e?.error || e?.message || '审批失败')
    } finally {
      setActionBusy('')
    }
  }

  const rejectAction = async (id) => {
    setActionBusy(id)
    setActionError('')
    setActionNotice(null)
    try {
      await api.post(`/insights/actions/${id}/reject`, { note: '审批人拒绝' })
      setActionNotice({ tone: 'info', text: '已拒绝该行动' })
      loadActions()
    } catch (e) {
      setActionError(e?.error || e?.message || '拒绝失败')
    } finally {
      setActionBusy('')
    }
  }

  const chartData = useMemo(() => {
    if (!data?.finance) return []
    const actual = (data.finance.monthly || []).slice(-6).map(m => ({
      month: String(m.month || '').slice(5),
      income: m.income,
      expense: m.expense,
      forecastIncome: null,
      forecastExpense: null,
    }))
    const last = actual[actual.length - 1]
    if (last) {
      last.forecastIncome = last.income
      last.forecastExpense = last.expense
    }
    const forecast = (data.finance.forecast || []).map(f => ({
      month: String(f.month || '').slice(5),
      income: null,
      expense: null,
      forecastIncome: f.income,
      forecastExpense: f.expense,
    }))
    return [...actual, ...forecast]
  }, [data])

  const historyChartData = useMemo(
    () => (data?.history?.snapshots || []).map(s => ({ date: s.date.slice(5), score: s.score })),
    [data]
  )

  if (loading) {
    return (
      <div className="insights-page">
        <div className="page-header">
          <h1><i className="fa-solid fa-brain" /> AI 经营洞察</h1>
          <p>正在分析实时经营数据…</p>
        </div>
        <div className="insights-page-skeleton">
          <div className="skeleton skeleton-block" />
          <div className="skeleton skeleton-block" />
        </div>
      </div>
    )
  }

  if (error || !data) {
    return (
      <div className="insights-page">
        <div className="page-header">
          <h1><i className="fa-solid fa-brain" /> AI 经营洞察</h1>
        </div>
        <div className="insights-page-error">
          <i className="fa-solid fa-triangle-exclamation" />
          <p>{error || '暂无洞察数据'}</p>
          <button className="btn btn-primary btn-sm" onClick={load}>重新加载</button>
        </div>
      </div>
    )
  }

  const finance = data.finance || {}
  const inventory = data.inventory || {}
  const crm = data.crm || {}
  const projects = data.projects || {}
  const hr = data.hr || {}
  const trend = data.history?.trend
  const scoreChange = trend?.scoreChange ?? 0
  const dimensionChanges = trend?.dimensionChanges || []
  const topDebtors = finance.topDebtors || []
  const reorder = inventory.reorder || []
  const atRisk = projects.atRisk || []
  const stages = crm.stages || []
  const creditRisk = crm.creditRisk || []

  return (
    <div className="insights-page">
      <div className="page-header insights-page-header">
        <div>
          <h1><i className="fa-solid fa-brain" /> AI 经营洞察</h1>
          <p>实时分析财务、库存、销售、项目与组织数据，自动识别风险与增长机会</p>
        </div>
        <div className="insights-page-actions">
          <button className="btn btn-secondary btn-sm" onClick={load}>
            <i className="fa-solid fa-rotate" /> 刷新数据
          </button>
          <button className="btn btn-primary btn-sm" onClick={() => ask('请基于当前经营洞察，给出未来 30 天最优先的三项行动建议。')}>
            <i className="fa-solid fa-wand-magic-sparkles" /> 问 AI
          </button>
        </div>
      </div>

      <div className="insight-sub-card">
        <div className="insight-sub-main">
          <div className="insight-sub-icon"><i className="fa-solid fa-bell" /></div>
          <div>
            <div className="insight-sub-title">洞察订阅与推送</div>
            <div className="insight-sub-desc">
              {subscription.enabled
                ? `已开启 · 新增「${SUB_SEVERITY_LABEL[subscription.min_severity] || subscription.min_severity}」洞察时推送站内通知与 Webhook 事件`
                : '开启后，当出现新的高优先级经营洞察时自动推送站内通知与 Webhook 事件'}
              {subscription.last_notified_at ? ` · 上次推送 ${fmtDateTime(subscription.last_notified_at)}` : ''}
            </div>
            {subNotice && <div className={`insight-sub-notice ${subNotice.tone}`}>{subNotice.text}</div>}
          </div>
        </div>
        <div className="insight-sub-controls">
          <SelectInput
            className="insight-sub-select"
            value={subscription.min_severity}
            onChange={e => updateSubscription({ min_severity: e.target.value })}
            disabled={subBusy}
            aria-label="订阅最低级别"
          >
            <option value="critical">仅紧急</option>
            <option value="warning">风险及以上</option>
            <option value="all">全部洞察</option>
          </SelectInput>
          <button type="button" className="btn btn-secondary btn-sm" onClick={pushDigest} disabled={subBusy}>
            <i className="fa-solid fa-paper-plane" /> 立即推送摘要
          </button>
          <button
            type="button"
            role="switch"
            aria-checked={subscription.enabled}
            aria-label="开启洞察订阅"
            className={`switch ${subscription.enabled ? 'on' : ''}`}
            onClick={() => updateSubscription({ enabled: !subscription.enabled })}
            disabled={subBusy}
          >
            <span className="switch-thumb" />
          </button>
        </div>
      </div>

      <InsightsPanel data={data} loading={false} onAskAI={ask} onRefresh={load} />

      {trend && historyChartData.length > 1 && (
        <div className="card insights-history-card">
          <div className="card-header">
            <h3><i className="fa-solid fa-chart-line header-icon-inline" /> 健康度趋势</h3>
            <div className="history-trend-stats">
              <span className={`history-delta ${scoreChange > 0 ? 'up' : scoreChange < 0 ? 'down' : 'flat'}`}>
                <i className={`fa-solid ${scoreChange > 0 ? 'fa-arrow-trend-up' : scoreChange < 0 ? 'fa-arrow-trend-down' : 'fa-minus'}`} />
                较 7 天前 {scoreChange > 0 ? '+' : ''}{scoreChange} 分
              </span>
              {trend.resolutionRate != null && (
                <span className="history-rate">风险关闭率 {trend.resolutionRate}%</span>
              )}
              <span className="history-rate">已关闭 {trend.resolvedCount ?? 0} 项 · 新增 {trend.newCount ?? 0} 项</span>
            </div>
          </div>
          <div className="card-body">
            <div className="history-chart-wrap">
              <ResponsiveContainer width="100%" height={220}>
                <LineChart data={historyChartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                  <XAxis dataKey="date" tick={{ fontSize: 11, fill: 'var(--text-muted)' }} />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: 'var(--text-muted)' }} />
                  <Tooltip formatter={(v) => [`${v} 分`, '健康度']} />
                  <Line type="monotone" dataKey="score" name="健康度" stroke="#4f46e5" strokeWidth={2.5} dot={{ r: 3 }} />
                </LineChart>
              </ResponsiveContainer>
            </div>
            <div className="history-dims">
              {dimensionChanges.map(d => (
                <div key={d.key} className="history-dim">
                  <span>{d.label}</span>
                  <strong>{d.score}</strong>
                  {d.change !== null && d.change !== 0 && (
                    <em className={d.change > 0 ? 'up' : 'down'}>{d.change > 0 ? '+' : ''}{d.change}</em>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {finance && (
        <>
          <div className="insights-kpi-row">
            <div className="insight-kpi">
              <span className="insight-kpi-label"><i className="fa-solid fa-building-columns" /> 现金及银行存款</span>
              <strong>{fmtMoney(finance.cashPosition)}</strong>
              <span className="insight-kpi-sub">{finance.runwayMonths != null ? `可支撑 ${finance.runwayMonths.toFixed(1)} 个月` : '支出数据不足'}</span>
            </div>
            <div className="insight-kpi">
              <span className="insight-kpi-label"><i className="fa-solid fa-file-invoice-dollar" /> 未收发票余额</span>
              <strong>{fmtMoney(finance.receivables)}</strong>
              <span className="insight-kpi-sub">{finance.overdueReceivables > 0 ? `其中逾期 ${fmtMoney(finance.overdueReceivables)}` : '无逾期'}</span>
            </div>
            <div className="insight-kpi">
              <span className="insight-kpi-label"><i className="fa-solid fa-arrow-up-from-bracket" /> 未付发票余额</span>
              <strong>{fmtMoney(finance.payables)}</strong>
              <span className="insight-kpi-sub">{finance.payablesCount ?? 0} 张待付发票</span>
            </div>
            <div className="insight-kpi">
              <span className="insight-kpi-label"><i className="fa-solid fa-scale-balanced" /> 净头寸</span>
              <strong>{fmtMoney(finance.netPosition)}</strong>
              <span className="insight-kpi-sub">近 12 个月净利率 {finance.netMargin != null ? `${finance.netMargin}%` : '-'}</span>
            </div>
          </div>

          <div className="grid-2 insights-charts">
            <div className="card">
              <div className="card-header">
                <h3><i className="fa-solid fa-chart-line header-icon-inline" /> 收支趋势与 3 个月预测</h3>
                <span className="insights-chart-hint">虚线为线性回归预测</span>
              </div>
              <div className="card-body">
                <div className="chart-container">
                  <ResponsiveContainer>
                    <AreaChart data={chartData}>
                      <defs>
                        <linearGradient id="insIncome" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#4f46e5" stopOpacity={0.28} />
                          <stop offset="100%" stopColor="#4f46e5" stopOpacity={0.02} />
                        </linearGradient>
                        <linearGradient id="insExpense" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#ef4444" stopOpacity={0.22} />
                          <stop offset="100%" stopColor="#ef4444" stopOpacity={0.02} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                      <XAxis dataKey="month" tick={{ fontSize: 12, fill: 'var(--text-muted)' }} />
                      <YAxis tick={{ fontSize: 11, fill: 'var(--text-muted)' }} tickFormatter={fmtWan} />
                      <Tooltip formatter={(v, name) => [fmtMoney(v), name]} />
                      <Legend />
                      <Area type="monotone" dataKey="income" name="实际收入" stroke="#4f46e5" fill="url(#insIncome)" strokeWidth={2} connectNulls={false} />
                      <Area type="monotone" dataKey="expense" name="实际支出" stroke="#ef4444" fill="url(#insExpense)" strokeWidth={2} connectNulls={false} />
                      <Area type="monotone" dataKey="forecastIncome" name="预测收入" stroke="#4f46e5" strokeDasharray="5 4" fill="none" strokeWidth={2} connectNulls />
                      <Area type="monotone" dataKey="forecastExpense" name="预测支出" stroke="#ef4444" strokeDasharray="5 4" fill="none" strokeWidth={2} connectNulls />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>

            <div className="card">
              <div className="card-header">
                <h3><i className="fa-solid fa-hourglass-half header-icon-inline" /> 应收账龄分布</h3>
                <Link to="/finance?tab=sales" className="insights-card-link">查看应收 <i className="fa-solid fa-arrow-right" /></Link>
              </div>
              <div className="card-body">
                <div className="aging-list">
                  {AGING_LABELS.map(([key, label, color]) => {
                    const bucket = finance.aging?.[key] || { amount: 0, count: 0 }
                    const amount = bucket.amount || 0
                    const total = finance.receivables || 1
                    const pct = Math.min(100, (amount / total) * 100)
                    return (
                      <div key={key} className="aging-row">
                        <div className="aging-row-head">
                          <span><i className="aging-dot" style={{ background: color }} /> {label}</span>
                          <span className="aging-amount">{fmtMoney(amount)} <em>{bucket.count ?? 0} 张</em></span>
                        </div>
                        <div className="aging-bar"><div style={{ width: `${pct}%`, background: color }} /></div>
                      </div>
                    )
                  })}
                </div>
                {topDebtors.length > 0 && (
                  <div className="debtor-list">
                    <div className="debtor-title">逾期欠款 Top 客户</div>
                    {topDebtors.map(d => (
                      <div key={d.id} className="debtor-row">
                        <span className="debtor-name">{d.name} <em>信用 {d.credit_level || '-'}</em></span>
                        <span className="debtor-amount">{fmtMoney(d.amount)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </>
      )}

      <div className="grid-2 insights-charts">
        {inventory && (
          <div className="card">
            <div className="card-header">
              <h3><i className="fa-solid fa-boxes-stacked header-icon-inline" /> 智能补货建议</h3>
              <div className="replenish-head-actions">
                <span className="badge badge-warning">{reorder.length} 个 SKU</span>
                {reorder.length > 0 && (
                  <>
                    <button
                      className="btn btn-secondary btn-sm"
                      onClick={submitReplenishApproval}
                      disabled={actionBusy === 'create'}
                      title="创建待审批行动，由审批人确认后执行"
                    >
                      {actionBusy === 'create' ? <span className="btn-spinner btn-spinner-dark" /> : <i className="fa-solid fa-paper-plane" />}
                      提交审批
                    </button>
                    <button
                      className="btn btn-primary btn-sm"
                      onClick={createReplenishOrders}
                      disabled={replenishLoading}
                    >
                      {replenishLoading ? <span className="btn-spinner" /> : <i className="fa-solid fa-wand-magic-sparkles" />}
                      {replenishLoading ? '生成中…' : '一键生成采购草稿'}
                    </button>
                  </>
                )}
              </div>
            </div>
            {replenishError && <div className="replenish-banner is-error"><i className="fa-solid fa-circle-exclamation" /> {replenishError}</div>}
            {replenishResult && (
              <div className="replenish-banner">
                <i className="fa-solid fa-circle-check" />
                <span>
                  {replenishResult.message || `已生成 ${replenishResult.created?.length || 0} 张采购草稿`}
                  {replenishResult.created?.length > 0 && `：${replenishResult.created.map(o => o.order_no).join('、')}`}
                  {replenishResult.skipped?.length > 0 && `（${replenishResult.skipped.length} 个产品因未关联供应商被跳过）`}
                </span>
                <Link to="/inventory?tab=orders">查看采购订单 <i className="fa-solid fa-arrow-right" /></Link>
              </div>
            )}
            <div className="card-body card-body-no-padding">
              {reorder.length === 0 ? (
                <div className="insights-inline-empty"><i className="fa-solid fa-circle-check" /> 库存充足，暂无补货建议</div>
              ) : (
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr><th>产品</th><th>当前 / 安全库存</th><th>建议补货</th><th>预计成本</th></tr>
                    </thead>
                    <tbody>
                      {reorder.map(item => (
                        <tr key={item.id}>
                          <td>
                            <div style={{ fontWeight: 500 }}>{item.name}</div>
                            <div className="cell-code">{item.code}{item.supplier_name ? ` · ${item.supplier_name}` : ''}</div>
                          </td>
                          <td>
                            <span className={(item.stock_qty ?? 0) <= 0 ? 'cell-stock-danger' : 'cell-stock-warn'}>
                              {item.stock_qty ?? 0} {item.unit || ''}
                            </span>
                            <span className="cell-muted"> / {item.min_stock ?? 0}</span>
                          </td>
                          <td><strong>{item.suggested_qty ?? 0} {item.unit || ''}</strong></td>
                          <td>{fmtMoney(item.estimated_cost)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {projects && (
          <div className="card">
            <div className="card-header">
              <h3><i className="fa-solid fa-diagram-project header-icon-inline" /> 项目风险雷达</h3>
              <Link to="/projects" className="insights-card-link">查看项目 <i className="fa-solid fa-arrow-right" /></Link>
            </div>
            <div className="card-body">
              <div className="risk-summary">
                <div><strong>{projects.activeCount ?? 0}</strong><span>进行中项目</span></div>
                <div><strong className={(projects.atRiskCount ?? 0) > 0 ? 'text-danger' : ''}>{projects.atRiskCount ?? 0}</strong><span>风险项目</span></div>
                <div><strong className={(projects.overdueTasks ?? 0) > 0 ? 'text-warning' : ''}>{projects.overdueTasks ?? 0}</strong><span>逾期任务</span></div>
                <div><strong>{projects.budgetUsage ?? 0}%</strong><span>预算使用率</span></div>
              </div>
              {atRisk.length === 0 ? (
                <div className="insights-inline-empty"><i className="fa-solid fa-circle-check" /> 所有项目进度与成本均在计划内</div>
              ) : (
                <div className="risk-list">
                  {atRisk.map(p => (
                    <div key={p.id} className="risk-item">
                      <div className="risk-item-head">
                        <span className="risk-item-name">{p.name}</span>
                        <span className="risk-item-progress">{p.progress ?? 0}%</span>
                      </div>
                      <div className="progress-bar"><div className="progress-fill" style={{ width: `${p.progress ?? 0}%` }} /></div>
                      <div className="risk-item-reasons">
                        {(p.reasons || []).map((r, i) => <span key={i} className="risk-reason"><i className="fa-solid fa-triangle-exclamation" /> {r}</span>)}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      <div className="grid-2 insights-charts">
        {crm && (
          <div className="card">
            <div className="card-header">
              <h3><i className="fa-solid fa-filter header-icon-inline" /> 销售漏斗与转化</h3>
              <span className="insights-chart-hint">整体转化率 {crm.conversionRate ?? 0}%</span>
            </div>
            <div className="card-body">
              {stages.every(s => (s.count ?? 0) === 0) ? (
                <div className="insights-inline-empty"><i className="fa-solid fa-inbox" /> 暂无线索数据</div>
              ) : (
                <div className="funnel-list">
                  {stages.map((s, i) => {
                    const max = Math.max(...stages.map(x => x.count ?? 0), 1)
                    const isBottleneck = crm.bottleneck && crm.bottleneck.from === s.stage
                    return (
                      <div key={s.stage} className="funnel-item">
                        <div className="funnel-item-head">
                          <span>{STAGE_LABELS[s.stage] || s.stage} {isBottleneck && <em className="bottleneck-tag">瓶颈</em>}</span>
                          <span>{s.count ?? 0} 条 · {fmtMoney(s.amount)}</span>
                        </div>
                        <div className="progress-bar">
                          <div className="progress-fill" style={{ width: `${((s.count ?? 0) / max) * 100}%`, background: ['#6366f1', '#0891b2', '#4f46e5', '#d97706', '#16a34a'][i] }} />
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
              {creditRisk.length > 0 && (
                <div className="debtor-list">
                  <div className="debtor-title">低信用客户欠款</div>
                  {creditRisk.map(c => (
                    <div key={c.id} className="debtor-row">
                      <span className="debtor-name">{c.name} <em>信用 {c.credit_level || '-'}</em></span>
                      <span className="debtor-amount">{fmtMoney(c.amount)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {hr && (
          <div className="card">
            <div className="card-header">
              <h3><i className="fa-solid fa-users header-icon-inline" /> 组织效能</h3>
              <Link to="/hr" className="insights-card-link">查看人力 <i className="fa-solid fa-arrow-right" /></Link>
            </div>
            <div className="card-body">
              <div className="risk-summary">
                <div><strong>{hr.totalEmployees ?? 0}</strong><span>在职员工</span></div>
                <div><strong>{hr.newHires ?? 0}</strong><span>本月新入职</span></div>
                <div><strong>{hr.openJobs ?? 0}</strong><span>在招职位</span></div>
                <div><strong>{hr.activeCandidates ?? 0}</strong><span>流程中候选人</span></div>
              </div>
              <div className="insights-inline-empty" style={{ marginTop: 14 }}>
                <i className="fa-solid fa-circle-info" /> 计划招聘 {hr.openHeadcount ?? 0} 人，建议关注关键岗位到岗周期
              </div>
            </div>
          </div>
        )}
      </div>

      <section className="ai-actions-card">
        <div className="ai-actions-head">
          <div>
            <h3><i className="fa-solid fa-bolt" /> AI 行动中心</h3>
            <p>把洞察变成可审批、可执行、可追溯的行动；执行结果写入审计日志并触发 Webhook 事件</p>
          </div>
          <span className="ai-actions-count">{actions.filter(a => a.status === 'pending').length} 项待审批</span>
        </div>
        {actionError && <div className="replenish-banner is-error"><i className="fa-solid fa-circle-exclamation" /> {actionError}</div>}
        {actionNotice && (
          <div className={`replenish-banner ${actionNotice.tone === 'success' ? '' : 'is-info'}`}>
            <i className={`fa-solid ${actionNotice.tone === 'success' ? 'fa-circle-check' : 'fa-circle-info'}`} /> {actionNotice.text}
          </div>
        )}
        {actions.length === 0 ? (
          <div className="insights-inline-empty"><i className="fa-solid fa-inbox" /> 暂无 AI 行动记录，可在补货建议中提交审批或直接执行</div>
        ) : (
          <div className="ai-actions-list">
            {actions.slice(0, 8).map(action => (
              <div key={action.id} className={`ai-action-item ai-action-${action.status}`}>
                <span className="ai-action-icon"><i className={action.icon} /></span>
                <div className="ai-action-main">
                  <div className="ai-action-title-row">
                    <span className="ai-action-title">{action.title}</span>
                    <span className={`ai-action-status status-${action.status}`}>
                      {action.status === 'pending' ? '待审批' : action.status === 'executed' ? '已执行' : action.status === 'rejected' ? '已拒绝' : action.status}
                    </span>
                    <span className="ai-action-type">{action.typeLabel || action.type}</span>
                  </div>
                  <div className="ai-action-summary">{action.summary}</div>
                  <div className="ai-action-meta">
                    <span><i className="fa-solid fa-user" /> {action.requester_name || '系统'}</span>
                    <span><i className="fa-regular fa-clock" /> {fmtDateTime(action.created_at)}</span>
                    {action.status === 'executed' && action.result?.message && (
                      <span className="ai-action-result"><i className="fa-solid fa-circle-check" /> {action.result.message}</span>
                    )}
                    {action.status === 'executed' && action.result?.notified && (
                      <span className="ai-action-result"><i className="fa-solid fa-bell" /> 已通知 {action.result.notified} 人</span>
                    )}
                    {action.status === 'rejected' && action.decision_note && (
                      <span className="ai-action-result"><i className="fa-solid fa-ban" /> {action.decision_note}</span>
                    )}
                  </div>
                </div>
                {action.status === 'pending' && (
                  <div className="ai-action-buttons">
                    <button
                      className="btn btn-primary btn-sm"
                      onClick={() => approveAction(action.id)}
                      disabled={actionBusy === action.id}
                    >
                      {actionBusy === action.id ? <span className="btn-spinner" /> : <i className="fa-solid fa-check" />}
                      批准执行
                    </button>
                    <button
                      className="btn btn-secondary btn-sm"
                      onClick={() => rejectAction(action.id)}
                      disabled={actionBusy === action.id}
                    >
                      拒绝
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      <NLQueryPanel />
    </div>
  )
}
