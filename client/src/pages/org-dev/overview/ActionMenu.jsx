import { useEffect, useRef, useState } from 'react'

export default function ActionMenu({ items = [], label = '更多', className = '', buttonClassName = '' }) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef(null)

  useEffect(() => {
    if (!open) return undefined
    const onDocDown = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) setOpen(false)
    }
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDocDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onDocDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  if (!items.length) return null

  return (
    <span className={`od-ov-menu ${className}`.trim()} ref={rootRef}>
      <button
        type="button"
        className={`od-ov-link-btn od-ov-menu-trigger ${buttonClassName}`.trim()}
        onClick={() => setOpen(prev => !prev)}
        aria-haspopup="menu"
        aria-expanded={open}
      >
        {label} <i className="fa-solid fa-chevron-down" aria-hidden="true" />
      </button>
      {open ? (
        <span className="od-ov-menu-pop" role="menu">
          {items.map(item => (
            <button
              key={item.key || item.label}
              type="button"
              className={`od-ov-menu-item ${item.danger ? 'danger' : ''} ${item.disabled ? 'disabled' : ''}`.trim()}
              role="menuitem"
              disabled={item.disabled}
              onClick={() => {
                setOpen(false)
                item.onClick?.()
              }}
            >
              {item.icon ? <i className={item.icon} aria-hidden="true" /> : null}
              {item.label}
            </button>
          ))}
        </span>
      ) : null}
    </span>
  )
}
