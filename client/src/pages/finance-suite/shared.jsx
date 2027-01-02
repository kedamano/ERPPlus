import { useCallback, useEffect, useRef, useState } from 'react'
import { formatMoney } from '../../utils/currency'
import { withRequestSignal, isCanceledError } from '../../utils/requestSignal'

export function Kpi({ label, value, hint, icon, tone = 'primary' }) {
  return (
    <div className={`stat-card fs-kpi fs-kpi-${tone}`}>
      {icon ? <div className="stat-card-icon"><i className={icon} aria-hidden="true" /></div> : null}
      <div className="stat-card-content">
        <span className="stat-card-label">{label}</span>
        <span className="stat-card-value">{value}</span>
        {hint ? <span className="fs-kpi-hint">{hint}</span> : null}
      </div>
    </div>
  )
}

export function Section({ title, subtitle, actions, children, className = '' }) {
  return (
    <section className={`card fs-section ${className}`.trim()}>
      {(title || actions) ? (
        <div className="fs-section-head">
          <div>
            {title ? <h3>{title}</h3> : null}
            {subtitle ? <p>{subtitle}</p> : null}
          </div>
          {actions ? <div className="fs-section-actions">{actions}</div> : null}
        </div>
      ) : null}
      {children}
    </section>
  )
}

const TONES = {
  success: 'badge-success',
  warning: 'badge-warning',
  danger: 'badge-danger',
  info: 'badge-info',
  primary: 'badge-primary',
  neutral: 'badge-neutral',
}

export function Badge({ tone = 'neutral', children }) {
  return <span className={`badge ${TONES[tone] || 'badge-neutral'}`}>{children}</span>
}

export function Money({ value, currency = 'CNY', className = '' }) {
  return <span className={`fs-money ${className}`.trim()}>{formatMoney(value, currency)}</span>
}

const loadCache = new Map()
const CACHE_LIMIT = 80

function readCache(key) {
  if (!key) return null
  return loadCache.get(key) || null
}

function writeCache(key, data) {
  if (!key) return
  if (loadCache.has(key)) loadCache.delete(key)
  loadCache.set(key, { data, updatedAt: Date.now() })
  while (loadCache.size > CACHE_LIMIT) {
    const oldest = loadCache.keys().next().value
    loadCache.delete(oldest)
  }
}

export function clearLoadCache() {
  loadCache.clear()
}

export function useLoad(loader, deps = [], options = {}) {
  const cacheKey = options.cacheKey || ''
  const initial = readCache(cacheKey)
  const [data, setData] = useState(initial?.data ?? null)
  const [updatedAt, setUpdatedAt] = useState(initial?.updatedAt ?? null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const requestSeq = useRef(0)
  const depsKey = JSON.stringify(deps)
  const prevDepsKey = useRef(depsKey)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const run = useCallback(loader, deps)
  const abortRef = useRef(null)
  const reload = useCallback(() => {
    const seq = ++requestSeq.current
    const controller = new AbortController()
    abortRef.current = controller
    setLoading(true)
    setError(null)
    // 把 signal 作为参数传给 loader，并通过 withRequestSignal 注入到同步发起的 api.get，
    // 组件卸载或依赖变化时真正 abort 在途请求（共享请求仅在无其他订阅方时取消）。
    Promise.resolve()
      .then(() => withRequestSignal(controller.signal, run))
      .then(res => {
        if (seq !== requestSeq.current) return
        const now = Date.now()
        setData(res)
        setUpdatedAt(now)
        setError(null)
        setLoading(false)
        writeCache(cacheKey, res)
      })
      .catch(err => {
        if (seq !== requestSeq.current || isCanceledError(err)) return
        setError(err)
        setLoading(false)
      })
    return () => {
      requestSeq.current += 1
      if (abortRef.current === controller) abortRef.current = null
      controller.abort()
    }
  }, [run, cacheKey])
  useEffect(() => {
    const changed = prevDepsKey.current !== depsKey
    prevDepsKey.current = depsKey
    const cached = readCache(cacheKey)
    if (changed || cached) {
      setData(cached?.data ?? null)
      setUpdatedAt(cached?.updatedAt ?? null)
    }
    return reload()
  }, [reload, cacheKey, depsKey])
  return { data, loading, error, reload, setData, updatedAt, hasCachedData: data !== null }
}

export function Loading({ text = '加载中...' }) {
  return (
    <div className="fs-loading" role="status">
      <div className="spinner" />
      <span>{text}</span>
    </div>
  )
}

function formatUpdatedAt(value) {
  if (!value) return ''
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return ''
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

export function ErrorBox({ error, onRetry, updatedAt }) {
  const isRateLimit = error?.isRateLimit || error?.status === 429
  const message = isRateLimit
    ? '请求过于频繁，暂不可用'
    : (error?.error || error?.message || '暂不可用')
  const stamp = formatUpdatedAt(updatedAt)
  return (
    <div className="fs-error" role="alert">
      <i className="fa-solid fa-circle-exclamation" aria-hidden="true" />
      <div className="fs-error-body">
        <span>{message}</span>
        {stamp ? <span className="fs-error-meta">当前显示上次成功数据 · 更新于 {stamp}</span> : null}
      </div>
      {onRetry ? <button type="button" className="btn btn-secondary btn-sm" onClick={onRetry}>重试</button> : null}
    </div>
  )
}

export function Empty({ text = '暂无数据', icon = 'fa-solid fa-inbox' }) {
  return (
    <div className="fs-empty" role="status">
      <i className={icon} aria-hidden="true" />
      <span>{text}</span>
    </div>
  )
}

export function Field({ label, children, hint }) {
  return (
    <label className="ui-field fs-field">
      <span className="ui-field-label fs-field-label">{label}</span>
      {children}
      {hint ? <span className="ui-field-hint fs-field-hint">{hint}</span> : null}
    </label>
  )
}

export function Table({ columns, rows, rowKey = 'id', empty = '暂无数据', loading = false }) {
  if (loading) return <Loading />
  if (!rows || rows.length === 0) return <Empty text={empty} />
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            {columns.map(col => (
              <th key={col.key} style={col.width ? { width: col.width } : undefined} className={col.align === 'right' ? 'fs-right' : undefined}>
                {col.title}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, idx) => (
            <tr key={typeof rowKey === 'function' ? rowKey(row, idx) : row?.[rowKey] ?? idx}>
              {columns.map(col => (
                <td key={col.key} className={col.align === 'right' ? 'fs-right' : undefined}>
                  {col.render ? col.render(row, idx) : row[col.key]}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function SubTabs({ tabs, active, onChange }) {
  return (
    <div className="tabs fs-subtabs" role="tablist">
      {tabs.map(tab => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          aria-selected={active === tab.id}
          className={`tab ${active === tab.id ? 'active' : ''}`.trim()}
          onClick={() => onChange(tab.id)}
        >
          {tab.icon ? <i className={tab.icon} aria-hidden="true" /> : null} {tab.label}
        </button>
      ))}
    </div>
  )
}
