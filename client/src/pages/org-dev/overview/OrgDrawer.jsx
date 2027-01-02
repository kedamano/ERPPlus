import { useEffect, useId } from 'react'

export default function OrgDrawer({
  open = true,
  title,
  subtitle,
  width = 640,
  onClose,
  footer,
  children,
  className = '',
}) {
  const titleId = useId()

  useEffect(() => {
    if (!open) return undefined
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose?.()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.body.style.overflow = prevOverflow
    }
  }, [open, onClose])

  if (!open) return null

  return (
    <div
      className="od-ov-drawer-overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose?.()
      }}
    >
      <aside
        className={`od-ov-drawer ${className}`.trim()}
        style={{ '--od-ov-drawer-width': `${width}px` }}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
      >
        <div className="od-ov-drawer-head">
          <div style={{ minWidth: 0 }}>
            <h2 className="od-ov-drawer-title" id={titleId}>{title}</h2>
            {subtitle ? <div className="od-ov-drawer-sub">{subtitle}</div> : null}
          </div>
          <button type="button" className="od-ov-icon-btn" onClick={onClose} aria-label="关闭抽屉">
            <i className="fa-solid fa-xmark" aria-hidden="true" />
          </button>
        </div>
        <div className="od-ov-drawer-body">{children}</div>
        {footer ? <div className="od-ov-drawer-foot">{footer}</div> : null}
      </aside>
    </div>
  )
}
