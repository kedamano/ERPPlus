import { useEffect, useMemo, useRef, useState } from 'react'
import { SearchInput } from '../../../components/ui/FormControls'
import { Empty, ErrorBox, UNIT_TYPES } from '../shared'
import { collectExpandableIds, filterTree, flattenVisible } from './utils'

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function Highlight({ text, keyword }) {
  const q = String(keyword || '').trim()
  if (!q) return text
  const parts = String(text || '').split(new RegExp(`(${escapeRegExp(q)})`, 'ig'))
  return parts.map((part, index) => (
    part.toLowerCase() === q.toLowerCase()
      ? <mark className="od-ov-tree-match" key={index}>{part}</mark>
      : <span key={index}>{part}</span>
  ))
}

function TreeRow({ node, depth, selectedId, onSelect, expandedIds, onToggle, keyword, matchedIds, searching }) {
  const meta = UNIT_TYPES[node.unit_type] || { label: node.unit_type, icon: 'fa-solid fa-circle-nodes' }
  const hasChildren = (node.children?.length || 0) > 0
  const isExpanded = searching ? true : expandedIds.has(node.id)
  const isSelected = selectedId === node.id
  const isInactive = node.status === 'inactive'
  const childCount = node.children_count ?? node.children?.length ?? 0
  const isMatch = matchedIds.has(node.id)

  return (
    <div
      className={`od-ov-tree-row ${isSelected ? 'selected' : ''} ${isInactive ? 'inactive' : ''} ${isMatch ? 'matched' : ''}`.trim()}
      style={{ paddingLeft: depth * 16 + 6 }}
      role="treeitem"
      aria-level={depth + 1}
      aria-selected={isSelected}
      aria-expanded={hasChildren ? isExpanded : undefined}
      data-node-id={node.id}
      onClick={() => onSelect(node.id)}
    >
      {Array.from({ length: depth }).map((_, index) => (
        <span className="od-ov-tree-guide" key={index} style={{ left: index * 16 + 16 }} aria-hidden="true" />
      ))}
      {hasChildren ? (
        <button
          type="button"
          className={`od-ov-tree-arrow ${isExpanded ? 'expanded' : ''}`.trim()}
          onClick={(e) => { e.stopPropagation(); onToggle(node.id) }}
          aria-label={`${isExpanded ? '收起' : '展开'} ${node.name}`}
          aria-expanded={isExpanded}
        >
          <i className="fa-solid fa-chevron-right" aria-hidden="true" />
        </button>
      ) : <span className="od-ov-tree-spacer" aria-hidden="true" />}
      <button
        type="button"
        className="od-ov-tree-node-btn"
        onClick={(e) => { e.stopPropagation(); onSelect(node.id) }}
        title={node.name}
      >
        <span className="od-ov-tree-icon"><i className={meta.icon} aria-hidden="true" /></span>
        <span className="od-ov-tree-name"><Highlight text={node.name} keyword={keyword} /></span>
        {isInactive ? <span className="od-ov-tree-inactive-dot" title="已停用" aria-label="已停用" /> : null}
        {childCount > 0 ? <span className="od-ov-tree-children-count" title={`${childCount} 个直属下级`}>{childCount}</span> : null}
      </button>
    </div>
  )
}

export default function OrgTreePanel({
  roots = [],
  total = 0,
  selectedId,
  onSelect,
  expandedIds,
  onToggle,
  onExpandAll,
  onCollapseAll,
  onRefresh,
  loading = false,
  error,
  onRetry,
  collapsed = false,
  onToggleCollapse,
  scrollTargetId,
  onScrollHandled,
}) {
  const [keyword, setKeyword] = useState('')
  const bodyRef = useRef(null)
  const searching = keyword.trim().length > 0
  const filtered = useMemo(() => filterTree(roots, keyword), [roots, keyword])
  const expandableIds = useMemo(() => collectExpandableIds(roots), [roots])
  const searchExpandedIds = useMemo(
    () => new Set([...filtered.ancestorIds, ...filtered.matchedIds]),
    [filtered]
  )
  const visibleNodes = useMemo(
    () => flattenVisible(searching ? filtered.roots : roots, searching ? searchExpandedIds : expandedIds),
    [searching, filtered.roots, searchExpandedIds, roots, expandedIds]
  )

  useEffect(() => {
    if (!scrollTargetId) return
    const target = bodyRef.current?.querySelector(`[data-node-id="${scrollTargetId}"]`)
    if (target && typeof target.scrollIntoView === 'function') {
      target.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
    }
    onScrollHandled?.()
  }, [scrollTargetId, visibleNodes, onScrollHandled])

  if (collapsed) {
    return (
      <aside className="od-ov-tree-panel collapsed" aria-label="组织架构树">
        <button
          type="button"
          className="od-ov-icon-btn"
          onClick={onToggleCollapse}
          title="展开组织树"
          aria-label="展开组织树"
        >
          <i className="fa-solid fa-angles-right" aria-hidden="true" />
        </button>
        <span className="od-ov-tree-rail-label">组织架构</span>
      </aside>
    )
  }

  return (
    <aside className="od-ov-tree-panel" aria-label="组织架构树">
      <div className="od-ov-tree-head">
        <div className="od-ov-tree-title">
          组织架构
          <span className="od-ov-tree-count">共 {total} 个</span>
        </div>
        <div className="od-ov-tree-tools">
          <button
            type="button"
            className="od-ov-icon-btn"
            onClick={onExpandAll}
            disabled={!expandableIds.size}
            title="展开全部"
            aria-label="展开全部"
          >
            <i className="fa-solid fa-angles-down" aria-hidden="true" />
          </button>
          <button
            type="button"
            className="od-ov-icon-btn"
            onClick={onCollapseAll}
            disabled={!expandableIds.size}
            title="收起全部"
            aria-label="收起全部"
          >
            <i className="fa-solid fa-angles-up" aria-hidden="true" />
          </button>
          <button
            type="button"
            className="od-ov-icon-btn"
            onClick={onRefresh}
            title="刷新组织树"
            aria-label="刷新组织树"
          >
            <i className={`fa-solid fa-rotate-right ${loading ? 'fa-spin' : ''}`.trim()} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="od-ov-icon-btn"
            onClick={onToggleCollapse}
            title="折叠组织树"
            aria-label="折叠组织树"
          >
            <i className="fa-solid fa-angles-left" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="od-ov-tree-search">
        <SearchInput
          value={keyword}
          onChange={e => setKeyword(e.target.value)}
          placeholder="定位组织名称或编码"
          aria-label="定位组织名称或编码"
        />
        {searching ? <div className="od-ov-tree-search-hint">匹配 {filtered.count} 个组织</div> : null}
      </div>

      <div className="od-ov-tree-body" role="tree" aria-label="组织架构树" ref={bodyRef}>
        {error ? (
          <ErrorBox error={error} onRetry={onRetry} />
        ) : loading && roots.length === 0 ? (
          <div className="od-ov-tree-skeleton" aria-label="加载组织树">
            {Array.from({ length: 9 }).map((_, index) => (
              <div className="od-ov-tree-skeleton-row" key={index} style={{ paddingLeft: (index % 3) * 16 + 8 }}>
                <span className="od-ov-skeleton" style={{ width: 18, height: 18, borderRadius: 5 }} />
                <span className="od-ov-skeleton" style={{ width: `${52 + (index % 4) * 12}%`, height: 14 }} />
              </div>
            ))}
          </div>
        ) : roots.length === 0 ? (
          <Empty text="暂无组织数据" icon="fa-solid fa-sitemap" />
        ) : visibleNodes.length === 0 ? (
          <Empty text="未找到匹配的组织" icon="fa-solid fa-magnifying-glass" />
        ) : (
          visibleNodes.map(({ node, depth }) => (
            <TreeRow
              key={node.id}
              node={node}
              depth={depth}
              selectedId={selectedId}
              onSelect={onSelect}
              expandedIds={expandedIds}
              onToggle={onToggle}
              keyword={keyword}
              matchedIds={filtered.matchedIds}
              searching={searching}
            />
          ))
        )}
      </div>
    </aside>
  )
}
