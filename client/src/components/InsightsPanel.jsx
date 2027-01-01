import { useState } from 'react'
import { Link } from 'react-router-dom'
import api from '../utils/api'
import { renderSafeMarkdown } from '../utils/safeMarkdown'
import './InsightsPanel.css'

const SEVERITY_META = {
  critical: { label: '紧急', icon: 'fa-solid fa-circle-exclamation', color: 'var(--danger)' },
  warning: { label: '风险', icon: 'fa-solid fa-triangle-exclamation', color: 'var(--warning)' },
  opportunity: { label: '机会', icon: 'fa-solid fa-arrow-trend-up', color: '#10b981' },
  info: { label: '提示', icon: 'fa-solid fa-circle-info', color: '#6366f1' },
}

const MODULE_LABELS = {
  finance: '财务',
  inventory: '供应链',
  crm: '客户关系',
  sales: '销售',
  projects: '项目',
  hr: '人力资源',
  system: '系统',
}

const CATEGORY_ICON = {
  finance: 'fa-solid fa-coins',
  inventory: 'fa-solid fa-boxes-stacked',
  crm: 'fa-solid fa-handshake',
  projects: 'fa-solid fa-diagram-project',
  hr: 'fa-solid fa-users',
}

function scoreColor(score) {
  const n = Number(score)
  if (!Number.isFinite(n)) return '#94a3b8'
  if (n >= 85) return '#10b981'
  if (n >= 70) return '#4f46e5'
  if (n >= 55) return '#f59e0b'
  return '#ef4444'
}

function formatMetric(metric) {
  if (!metric || metric.value == null) return null
  const value = Number(metric.value)
  if (!Number.isFinite(value)) return null
  if (metric.unit === '¥') return `¥${value.toLocaleString()}`
  if (metric.unit === '%') return `${value}%`
  if (metric.unit === '月') return `${value} 个月`
  return `${value.toLocaleString()} ${metric.unit || ''}`.trim()
}

export function HealthRing({ health, size = 132 }) {
  const rawScore = Number(health?.score)
  const score = Number.isFinite(rawScore) ? Math.max(0, Math.min(100, rawScore)) : 0
  const radius = 46
  const circumference = 2 * Math.PI * radius
  const color = scoreColor(score)
  return (
    <div className="health-ring" style={{ width: size, height: size }}>
      <svg viewBox="0 0 120 120" width={size} height={size} aria-hidden="true">
        <circle cx="60" cy="60" r={radius} fill="none" stroke="var(--border)" strokeWidth="9" />
        <circle
          cx="60" cy="60" r={radius} fill="none" stroke={color} strokeWidth="9"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - Math.max(0, Math.min(100, score)) / 100)}
          transform="rotate(-90 60 60)"
          style={{ transition: 'stroke-dashoffset .8s cubic-bezier(.22,1,.36,1)' }}
        />
      </svg>
      <div className="health-ring-center">
        <div className="health-ring-score" style={{ color }}>{score}</div>
        <div className="health-ring-grade">{health?.grade || '-'}</div>
      </div>
    </div>
  )
}

export function InsightCard({ insight, onAskAI }) {
  const meta = SEVERITY_META[insight.severity] || SEVERITY_META.info
  const metricText = formatMetric(insight.metric)
  return (
    <article className={`insight-card insight-${insight.severity}`} style={{ '--insight-color': meta.color }}>
      <div className="insight-card-top">
        <span className="insight-severity" style={{ color: meta.color, background: `${meta.color}14` }}>
          <i className={meta.icon} /> {meta.label}
        </span>
        <span className="insight-category">
          <i className={CATEGORY_ICON[insight.category] || 'fa-solid fa-lightbulb'} /> {MODULE_LABELS[insight.module] || insight.module}
        </span>
        {metricText && (
          <span className="insight-metric">{metricText}</span>
        )}
      </div>
      <h4 className="insight-title">{insight.title}</h4>
      <p className="insight-summary">{insight.summary}</p>
      <div className="insight-recommendation">
        <i className="fa-solid fa-lightbulb" />
        <span>{insight.recommendation}</span>
      </div>
      <div className="insight-actions">
        {insight.action?.path && (
          <Link to={insight.action.path} className="insight-action-link">
            {insight.action.label || '查看详情'} <i className="fa-solid fa-arrow-right" />
          </Link>
        )}
        {onAskAI && (
          <button
            type="button"
            className="insight-ask-btn"
            onClick={() => onAskAI(`请详细分析：${insight.title}。${insight.summary} 给出具体的执行步骤。`)}
          >
            <i className="fa-solid fa-wand-magic-sparkles" /> 问 AI
          </button>
        )}
      </div>
    </article>
  )
}

/**
 * 经营洞察面板：健康度 + 洞察列表 + AI 简报。
 * compact 模式用于工作台首屏，完整模式用于 /insights 页面。
 */
export default function InsightsPanel({ data, loading, compact = false, onAskAI, onRefresh }) {
  const [brief, setBrief] = useState(null)
  const [briefLoading, setBriefLoading] = useState(false)
  const [briefError, setBriefError] = useState('')

  const generateBrief = async () => {
    setBriefLoading(true)
    setBriefError('')
    try {
      const res = await api.post('/insights/brief', {})
      setBrief(res)
    } catch (e) {
      setBriefError(e?.error || e?.message || '生成简报失败')
    } finally {
      setBriefLoading(false)
    }
  }

  if (loading) {
    return (
      <div className="insights-panel insights-loading">
        <div className="skeleton skeleton-ring" />
        <div className="insights-loading-lines">
          <div className="skeleton skeleton-line" style={{ width: '55%' }} />
          <div className="skeleton skeleton-line" style={{ width: '85%' }} />
          <div className="skeleton skeleton-line" style={{ width: '70%' }} />
        </div>
      </div>
    )
  }

  if (!data) {
    return (
      <div className="insights-panel insights-empty">
        <i className="fa-solid fa-brain" />
        <p>暂时无法生成经营洞察</p>
        {onRefresh && <button className="btn btn-secondary btn-sm" onClick={onRefresh}>重新加载</button>}
      </div>
    )
  }

  const { health, summary } = data
  const insights = Array.isArray(data.insights) ? data.insights : []
  const trend = data.history?.trend
  const scoreChange = Number(trend?.scoreChange)
  const hasScoreChange = Number.isFinite(scoreChange)
  const hasTrend = trend && (hasScoreChange || trend.resolvedCount > 0 || trend.newCount > 0)
  const visibleInsights = compact ? insights.slice(0, 3) : insights

  return (
    <section className={`insights-panel ${compact ? 'insights-compact' : 'insights-full'}`}>
      <div className="insights-hero">
        <div className="insights-hero-left">
          <HealthRing health={health} size={compact ? 112 : 140} />
          <div className="insights-hero-text">
            <div className="insights-eyebrow">
              <i className="fa-solid fa-wand-magic-sparkles" /> AI 经营洞察
              <span className="insights-live-dot" /> 实时
            </div>
            <h3 className="insights-headline">{summary?.headline || '经营健康度分析'}</h3>
            {hasTrend && (
              <div className="insights-trend-line">
                {hasScoreChange && (
                  <span className={`insights-delta ${scoreChange > 0 ? 'up' : scoreChange < 0 ? 'down' : 'flat'}`}>
                    <i className={`fa-solid ${scoreChange > 0 ? 'fa-arrow-trend-up' : scoreChange < 0 ? 'fa-arrow-trend-down' : 'fa-minus'}`} />
                    较 7 天前 {scoreChange > 0 ? '+' : ''}{scoreChange} 分
                  </span>
                )}
                {trend.resolvedCount > 0 && (
                  <span className="insights-resolved"><i className="fa-solid fa-circle-check" /> 已关闭 {trend.resolvedCount} 项风险</span>
                )}
                {trend.newCount > 0 && (
                  <span className="insights-new"><i className="fa-solid fa-circle-plus" /> 新增 {trend.newCount} 项</span>
                )}
              </div>
            )}
            <div className="insights-counts">
              {['critical', 'warning', 'opportunity', 'info'].map(key => (
                <span key={key} className={`insights-count insights-count-${key}`}>
                  <i className={SEVERITY_META[key].icon} /> {SEVERITY_META[key].label} {summary?.counts?.[key] || 0}
                </span>
              ))}
            </div>
          </div>
        </div>
        <div className="insights-hero-actions">
          <button className="btn btn-primary btn-sm insights-brief-btn" onClick={generateBrief} disabled={briefLoading}>
            {briefLoading ? <span className="btn-spinner" /> : <i className="fa-solid fa-file-lines" />}
            {briefLoading ? '生成中…' : '生成 AI 经营简报'}
          </button>
          {compact && (
            <Link to="/insights" className="insights-more-link">
              查看全部洞察 <i className="fa-solid fa-arrow-right" />
            </Link>
          )}
        </div>
      </div>

      {!compact && health?.dimensions?.length > 0 && (
        <div className="insights-dimensions">
          {health.dimensions.map(d => (
            <div key={d.key} className="insight-dimension">
              <div className="insight-dimension-head">
                <span>{d.label}</span>
                <strong style={{ color: scoreColor(d.score) }}>{d.score}</strong>
              </div>
              <div className="insight-dimension-bar">
                <div style={{ width: `${Math.max(0, Math.min(100, Number(d.score) || 0))}%`, background: scoreColor(d.score) }} />
              </div>
              <div className="insight-dimension-detail">{d.detail}</div>
            </div>
          ))}
        </div>
      )}

      {briefError && <div className="insights-brief-error" role="alert"><i className="fa-solid fa-circle-exclamation" /> {briefError}</div>}

      {brief && (
        <div className="insights-brief">
          <div className="insights-brief-head">
            <span><i className="fa-solid fa-file-lines" /> 经营简报</span>
            <span className={`insights-brief-source ${brief.source === 'ai' ? 'is-ai' : ''}`}>
              {brief.source === 'ai' ? '大模型生成' : '本地洞察引擎'}
            </span>
            <button className="insights-brief-close" onClick={() => setBrief(null)} aria-label="关闭简报">
              <i className="fa-solid fa-xmark" />
            </button>
          </div>
          <div className="insights-brief-body" dangerouslySetInnerHTML={{ __html: renderSafeMarkdown(brief.brief || '暂无简报内容') }} />
        </div>
      )}

      {visibleInsights.length === 0 ? (
        <div className="insights-none">
          <i className="fa-solid fa-circle-check" />
          <div>
            <strong>当前没有需要处理的异常</strong>
            <p>各项经营指标处于健康区间，继续保持。</p>
          </div>
        </div>
      ) : (
        <div className={`insights-grid ${compact ? 'insights-grid-compact' : ''}`}>
          {visibleInsights.map(item => (
            <InsightCard key={item.id} insight={item} onAskAI={onAskAI} />
          ))}
        </div>
      )}

      {compact && insights.length > visibleInsights.length && (
        <div className="insights-compact-footer">
          <Link to="/insights">还有 {insights.length - visibleInsights.length} 条洞察，查看全部 <i className="fa-solid fa-arrow-right" /></Link>
        </div>
      )}
    </section>
  )
}
