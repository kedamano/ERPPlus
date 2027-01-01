import { useEffect, useState } from 'react'
import './ui.css'

/**
 * 轻量全局提示。
 *
 * 各页面原先用 alert()/confirm() 弹窗，样式与浏览器不一致、阻塞交互、也无法自动消失。
 * 这里用模块级订阅实现“在任意模块调用、由 App 顶部的容器渲染”，
 * 组件树外（如请求封装的 catch 分支）也能提示。
 */
let seq = 0
const listeners = new Set()

function emit(type, message, options = {}) {
  if (message === undefined || message === null || message === '') return null
  const item = {
    id: `toast-${++seq}`,
    type,
    message: String(message),
    duration: options.duration ?? (type === 'error' ? 5000 : 3000),
  }
  // 没有挂载容器（例如组件单测直接调用）时不抛错，退化为控制台输出
  if (listeners.size === 0) {
    if (type === 'error') console.warn('[toast]', item.message)
    return item.id
  }
  listeners.forEach(fn => fn(item))
  return item.id
}

export const toast = {
  success: (message, options) => emit('success', message, options),
  error: (message, options) => emit('error', message, options),
  info: (message, options) => emit('info', message, options),
  warn: (message, options) => emit('warn', message, options),
}

const ICONS = {
  success: 'fa-solid fa-circle-check',
  error: 'fa-solid fa-circle-exclamation',
  info: 'fa-solid fa-circle-info',
  warn: 'fa-solid fa-triangle-exclamation',
}

/** 提示容器：由 App 渲染一次，页面内只调用 toast.* */
export function ToastContainer() {
  const [items, setItems] = useState([])

  useEffect(() => {
    const timers = new Set()
    const onItem = (item) => {
      setItems(prev => [...prev, item])
      if (item.duration > 0) {
        const timer = setTimeout(() => {
          setItems(prev => prev.filter(i => i.id !== item.id))
          timers.delete(timer)
        }, item.duration)
        timers.add(timer)
      }
    }
    listeners.add(onItem)
    return () => {
      listeners.delete(onItem)
      timers.forEach(clearTimeout)
    }
  }, [])

  const dismiss = (id) => setItems(prev => prev.filter(item => item.id !== id))

  if (items.length === 0) return null

  return (
    <div className="toast-stack" role="status" aria-live={items.some(item => item.type === 'error') ? 'assertive' : 'polite'}>
      {items.map(item => (
        <div key={item.id} className={`toast toast-${item.type}`}>
          <i className={ICONS[item.type]} aria-hidden="true" />
          <span className="toast-message">{item.message}</span>
          <button type="button" className="toast-close" onClick={() => dismiss(item.id)} aria-label="关闭提示">
            <i className="fa-solid fa-xmark" aria-hidden="true" />
          </button>
        </div>
      ))}
    </div>
  )
}

export default ToastContainer
