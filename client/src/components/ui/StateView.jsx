import './ui.css'

/** 空态：列表无数据时替代空白表格 */
export function EmptyState({ icon = 'fa-solid fa-inbox', title = '暂无数据', hint, action }) {
  return (
    <div className="state-block empty-state" role="status">
      <i className={`${icon} icon`} aria-hidden="true" />
      <p className="state-title">{title}</p>
      {hint ? <p className="state-hint">{hint}</p> : null}
      {action ? <div className="state-action">{action}</div> : null}
    </div>
  )
}

/** 错误态：请求失败时给出原因与重试入口，而不是裸报错或空白 */
export function ErrorState({ message = '加载失败', onRetry, retryText = '重试' }) {
  return (
    <div className="state-block error-state" role="alert">
      <i className="fa-solid fa-circle-exclamation icon" aria-hidden="true" />
      <p className="state-title">{message}</p>
      <p className="state-hint">请稍后重试；若持续出现，请联系管理员。</p>
      {onRetry ? (
        <div className="state-action">
          <button type="button" className="btn btn-secondary btn-sm" onClick={onRetry}>
            <i className="fa-solid fa-rotate-right" aria-hidden="true" /> {retryText}
          </button>
        </div>
      ) : null}
    </div>
  )
}

/** 表格骨架屏：加载时保留表头与行高，避免布局跳动 */
export function TableSkeleton({ columns = 4, rows = 5 }) {
  return (
    <div className="table-skeleton" aria-hidden="true">
      {Array.from({ length: rows }).map((_, r) => (
        <div className="skeleton-row" key={r}>
          {Array.from({ length: columns }).map((__, c) => (
            <span className="skeleton-cell" key={c} />
          ))}
        </div>
      ))}
    </div>
  )
}

/** 卡片/整页级加载态 */
export function LoadingState({ text = '加载中...' }) {
  return (
    <div className="state-block" role="status" aria-live="polite">
      <div className="spinner" />
      <p className="state-hint">{text}</p>
    </div>
  )
}

export default EmptyState
