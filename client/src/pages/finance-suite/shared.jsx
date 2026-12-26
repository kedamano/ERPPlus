import { useCallback, useEffect, useState } from 'react'
import { formatMoney } from '../../utils/currency'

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

export function useLoad(loader, deps = []) {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const run = useCallback(loader, deps)
  const reload = useCallback(() => {
    let cancelled = false
    setLoading(true)
    setError(null)
    Promise.resolve()
      .then(run)
      .then(res => { if (!cancelled) setData(res) })
      .catch(err => { if (!cancelled) setError(err) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [run])
  useEffect(() => reload(), [reload])
  return { data, loading, error, reload, setData }
}

export function Loading({ text = '加载中...' }) {
  return (
    <div className="fs-loading" role="status">
      <div className="spinner" />
      <span>{text}</span>
    </div>
  )
}

export function ErrorBox({ error, onRetry }) {
  return (
    <div className="fs-error" role="alert">
      <i className="fa-solid fa-circle-exclamation" aria-hidden="true" />
      <span>{error?.error || error?.message || '加载失败'}</span>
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
