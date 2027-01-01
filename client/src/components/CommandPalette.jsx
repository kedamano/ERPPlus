import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import api from '../utils/api'
import './CommandPalette.css'

const QUICK_ACTIONS = [
  { id: 'qa-insights', icon: 'fa-solid fa-brain', label: '打开 AI 经营洞察', hint: '健康度 · 风险 · 预测', path: '/insights' },
  { id: 'qa-sales', icon: 'fa-solid fa-file-invoice-dollar', label: '销售订单管理', hint: '查看 / 新建销售单', path: '/sales' },
  { id: 'qa-purchase', icon: 'fa-solid fa-cart-flatbed', label: '采购订单管理', hint: '查看 / 新建采购单', path: '/inventory?tab=orders' },
  { id: 'qa-customer', icon: 'fa-solid fa-user-plus', label: '客户与线索', hint: '客户档案 / 销售线索', path: '/crm?tab=customers' },
  { id: 'qa-ocr', icon: 'fa-solid fa-file-circle-check', label: 'AI 单据识别', hint: '上传发票 / 采购单图片自动填表', path: '/finance?tab=sales' },
  { id: 'qa-ai', icon: 'fa-solid fa-robot', label: 'AI 对话工作台', hint: '完整对话与文件分析', path: '/ai' },
]

function normalize(s) {
  return String(s || '').toLowerCase().trim()
}

/**
 * 全局命令面板（⌘K / Ctrl+K）：
 * 页面导航 + 快捷操作 + 跨模块实时搜索 + 一键向 AI 提问。
 */
export default function CommandPalette({ open, onClose, onAskAI, navItems = [] }) {
  const navigate = useNavigate()
  const [query, setQuery] = useState('')
  const [results, setResults] = useState({ groups: [], total: 0 })
  const [loading, setLoading] = useState(false)
  const [searchError, setSearchError] = useState(false)
  const [retryTick, setRetryTick] = useState(0)
  const [activeIndex, setActiveIndex] = useState(0)
  const inputRef = useRef(null)
  const listRef = useRef(null)
  const requestSeq = useRef(0)

  useEffect(() => {
    if (!open) return
    setQuery('')
    setResults({ groups: [], total: 0 })
    setSearchError(false)
    setRetryTick(0)
    setActiveIndex(0)
    const timer = setTimeout(() => inputRef.current?.focus(), 60)
    return () => clearTimeout(timer)
  }, [open])

  useEffect(() => {
    if (!open) return
    const onKey = (e) => { if (e.key === 'Escape') onClose?.() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  useEffect(() => {
    if (!open) return
    const q = query.trim()
    if (!q) {
      requestSeq.current += 1
      setResults({ groups: [], total: 0 })
      setSearchError(false)
      setLoading(false)
      return
    }
    const seq = ++requestSeq.current
    setLoading(true)
    setSearchError(false)
    const timer = setTimeout(() => {
      api.get('/search', { params: { q, limit: 5 } })
        .then(res => {
          if (seq !== requestSeq.current) return
          setResults({ groups: res.groups || [], total: res.total || 0 })
        })
        .catch(() => {
          if (seq !== requestSeq.current) return
          setResults({ groups: [], total: 0 })
          setSearchError(true)
        })
        .finally(() => {
          if (seq === requestSeq.current) setLoading(false)
        })
    }, 180)
    return () => clearTimeout(timer)
  }, [query, open, retryTick])

  const q = normalize(query)

  const matchedNav = useMemo(() => {
    if (!q) return navItems
    return navItems.filter(item => normalize(item.label).includes(q) || normalize(item.path).includes(q))
  }, [navItems, q])

  const matchedActions = useMemo(() => {
    if (!q) return QUICK_ACTIONS
    return QUICK_ACTIONS.filter(a => normalize(a.label).includes(q) || normalize(a.hint).includes(q))
  }, [q])

  const flatItems = useMemo(() => {
    const items = []
    if (query.trim()) {
      items.push({ kind: 'ai', id: 'ask-ai', label: `问 AI：${query.trim()}`, icon: 'fa-solid fa-wand-magic-sparkles' })
    }
    for (const group of results.groups) {
      for (const item of group.items) {
        items.push({ kind: 'result', id: `${group.type}-${item.id}`, label: item.title, subtitle: item.subtitle, meta: item.meta, path: item.path, icon: group.icon, groupLabel: group.label })
      }
    }
    for (const item of matchedNav) {
      items.push({ kind: 'nav', id: `nav-${item.path}`, label: item.label, subtitle: item.path, path: item.path, icon: item.icon })
    }
    for (const action of matchedActions) {
      items.push({ kind: 'action', id: action.id, label: action.label, subtitle: action.hint, path: action.path, icon: action.icon })
    }
    return items
  }, [query, results.groups, matchedNav, matchedActions])

  useEffect(() => {
    setActiveIndex(0)
  }, [query, results])

  useEffect(() => {
    if (!open || !listRef.current) return
    const el = listRef.current.querySelector(`[data-index="${activeIndex}"]`)
    if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' })
  }, [activeIndex, open])

  const runItem = useCallback((item) => {
    if (!item) return
    if (item.kind === 'ai') {
      onAskAI?.(query.trim())
      onClose?.()
      return
    }
    if (item.path) {
      navigate(item.path)
      onClose?.()
    }
  }, [navigate, onAskAI, onClose, query])

  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActiveIndex(i => (flatItems.length ? (i + 1) % flatItems.length : 0))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActiveIndex(i => (flatItems.length ? (i - 1 + flatItems.length) % flatItems.length : 0))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      runItem(flatItems[activeIndex])
    }
  }

  if (!open) return null

  let cursor = -1
  const renderRow = (item) => {
    cursor += 1
    const index = cursor
    return (
      <button
        key={item.id}
        type="button"
        data-index={index}
        className={`cmdk-item ${index === activeIndex ? 'active' : ''}`}
        onMouseEnter={() => setActiveIndex(index)}
        onClick={() => runItem(item)}
      >
        <span className={`cmdk-item-icon cmdk-icon-${item.kind}`}><i className={item.icon} /></span>
        <span className="cmdk-item-main">
          <span className="cmdk-item-label">{item.label}</span>
          {item.subtitle && <span className="cmdk-item-sub">{item.subtitle}</span>}
        </span>
        {item.meta && <span className="cmdk-item-meta">{item.meta}</span>}
        {item.kind === 'ai' && <span className="cmdk-enter">Enter</span>}
      </button>
    )
  }

  return (
    <div className="cmdk-layer" role="dialog" aria-modal="true" aria-label="全局搜索与命令">
      <div className="cmdk-backdrop" onClick={onClose} />
      <div className="cmdk-panel">
        <div className="cmdk-search">
          <i className="fa-solid fa-magnifying-glass cmdk-search-icon" />
          <input
            ref={inputRef}
            className="cmdk-input"
            placeholder="搜索客户、产品、订单、发票、项目… 或直接向 AI 提问"
            value={query}
            onChange={e => setQuery(e.target.value)}
            onKeyDown={onKeyDown}
            aria-label="搜索或提问"
          />
          {loading && <span className="cmdk-spinner" />}
          <kbd className="cmdk-kbd">Esc</kbd>
        </div>

        <div className="cmdk-body" ref={listRef}>
          {searchError && query.trim() && (
            <div className="cmdk-error" role="alert">
              <i className="fa-solid fa-triangle-exclamation" />
              <span>搜索服务暂时不可用，请稍后重试</span>
              <button type="button" onClick={() => setRetryTick(t => t + 1)}>重试</button>
            </div>
          )}
          {flatItems.length === 0 ? (
            <div className="cmdk-empty">
              <i className="fa-solid fa-magnifying-glass" />
              <p>没有找到匹配结果</p>
              <span>试试搜索客户名称、产品编码或订单号</span>
            </div>
          ) : (
            <>
              {query.trim() && (
                <div className="cmdk-group">
                  <div className="cmdk-group-title"><i className="fa-solid fa-wand-magic-sparkles" /> AI 提问</div>
                  {flatItems.filter(i => i.kind === 'ai').map(renderRow)}
                </div>
              )}

              {results.groups.map(group => (
                <div className="cmdk-group" key={group.type}>
                  <div className="cmdk-group-title"><i className={group.icon} /> {group.label}</div>
                  {flatItems.filter(i => i.kind === 'result' && i.groupLabel === group.label).map(renderRow)}
                </div>
              ))}

              {matchedNav.length > 0 && (
                <div className="cmdk-group">
                  <div className="cmdk-group-title"><i className="fa-solid fa-compass" /> 页面导航</div>
                  {flatItems.filter(i => i.kind === 'nav').map(renderRow)}
                </div>
              )}

              {matchedActions.length > 0 && (
                <div className="cmdk-group">
                  <div className="cmdk-group-title"><i className="fa-solid fa-bolt" /> 快捷操作</div>
                  {flatItems.filter(i => i.kind === 'action').map(renderRow)}
                </div>
              )}
            </>
          )}
        </div>

        <div className="cmdk-footer">
          <span><kbd>↑</kbd><kbd>↓</kbd> 选择</span>
          <span><kbd>Enter</kbd> 打开</span>
          <span><kbd>Esc</kbd> 关闭</span>
          <span className="cmdk-footer-brand"><i className="fa-solid fa-wand-magic-sparkles" /> ERPPlus AI</span>
        </div>
      </div>
    </div>
  )
}
