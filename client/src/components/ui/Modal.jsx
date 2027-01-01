import { useEffect, useId } from 'react'
import './ui.css'

/**
 * 通用弹窗。
 *
 * 统一处理各页面重复的遮罩层 / 标题栏 / 关闭按钮 / 底部操作区，
 * 并补上原先缺失的可访问性与交互细节：
 * - Esc 关闭
 * - 点击遮罩关闭（鼠标按下与抬起都在遮罩上，避免从内容区拖选文本时误关）
 * - 打开期间锁定 body 滚动
 * - role="dialog" + aria-modal
 *
 * @param {object} props
 * @param {boolean} [props.open=true] 是否显示
 * @param {React.ReactNode} props.title 标题
 * @param {number} [props.size=520] 最大宽度（px）
 * @param {Function} props.onClose 关闭回调
 * @param {React.ReactNode} [props.footer] 底部操作区，不传则不渲染
 * @param {boolean} [props.closeOnOverlay=true] 是否允许点击遮罩关闭
 */
export default function Modal({
  open = true,
  title,
  size = 520,
  onClose,
  footer,
  children,
  closeOnOverlay = true,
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
      className="modal-overlay"
      onMouseDown={(e) => {
        if (closeOnOverlay && e.target === e.currentTarget) onClose?.()
      }}
    >
      <div
        className={`modal ${className}`.trim()}
        style={{ maxWidth: size }}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
      >
        <div className="modal-header">
          <h2 id={titleId}>{title}</h2>
          <button type="button" className="modal-close" onClick={onClose} aria-label="关闭">
            <i className="fa-solid fa-xmark" aria-hidden="true" />
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer ? <div className="modal-footer">{footer}</div> : null}
      </div>
    </div>
  )
}
