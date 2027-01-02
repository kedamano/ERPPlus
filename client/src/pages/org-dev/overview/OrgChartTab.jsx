import { SearchInput } from '../../../components/ui/FormControls'
import { Badge, Empty, ErrorBox, UNIT_TYPES } from '../shared'

function ChartBranch({ node, selectedId, onSelect, collapsed, onToggle, searching }) {
  const meta = UNIT_TYPES[node.unit_type] || { label: node.unit_type, tone: 'neutral', icon: 'fa-solid fa-circle-nodes' }
  const children = node.children || []
  const positions = node.positions || []
  const hasChildren = children.length > 0
  const isCollapsed = !searching && collapsed.has(node.id)
  const used = node.headcount_used ?? node.used_headcount ?? 0
  const approved = node.headcount_approved ?? node.approved_headcount ?? 0
  const positionsCount = node.positions_count ?? positions.length
  const childrenCount = node.children_count ?? children.length
  const usagePct = approved > 0 ? Math.min(100, Math.round((used / approved) * 100)) : 0
  const overLimit = approved > 0 && used > approved
  const progressTone = overLimit ? 'danger' : (usagePct >= 80 ? 'warning' : '')
  const selected = selectedId === node.id

  return (
    <div className="od-chart-branch">
      <div className={`od-chart-node ${selected ? 'selected' : ''} ${node.status === 'inactive' ? 'inactive' : ''}`.trim()}>
        <button
          type="button"
          className="od-chart-node-main"
          onClick={() => onSelect(node.id)}
          aria-pressed={selected}
        >
          <span className="od-chart-node-head">
            <span className="od-tree-icon"><i className={meta.icon} aria-hidden="true" /></span>
            <span className="od-chart-node-title">
              <strong>{node.name}</strong>
              <span>{node.code}</span>
            </span>
            <Badge tone={meta.tone}>{meta.label}</Badge>
          </span>
          <span className="od-chart-node-meta">
            <span><i className="fa-solid fa-user-tie" aria-hidden="true" /> {node.leader_name || '未指定负责人'}</span>
            <span><i className="fa-solid fa-id-badge" aria-hidden="true" /> {positionsCount} 岗位</span>
          </span>
          <span className="od-chart-node-headcount">
            <span className="od-progress"><span className={`od-progress-bar ${progressTone}`.trim()} style={{ width: `${usagePct}%` }} /></span>
            <span className="od-chart-node-count">{approved > 0 ? `${used}/${approved} 编` : `${used}/— 未编制`}</span>
          </span>
          {positions.length > 0 ? (
            <span className="od-chart-node-positions">
              {positions.slice(0, 2).map(p => (
                <span className="od-chart-position-chip" key={p.id}>
                  {p.name}<em>{p.headcount_limit ?? 0} 编</em>
                </span>
              ))}
              {positions.length > 2 ? <span className="od-chart-position-more">+{positions.length - 2}</span> : null}
            </span>
          ) : null}
        </button>
        {hasChildren ? (
          <button
            type="button"
            className="od-chart-collapse"
            onClick={() => onToggle(node.id)}
            aria-expanded={!isCollapsed}
            aria-label={`${isCollapsed ? '展开' : '收起'} ${node.name} 的下级组织`}
          >
            <i className={`fa-solid ${isCollapsed ? 'fa-chevron-down' : 'fa-chevron-up'}`} aria-hidden="true" />
            {isCollapsed ? `${childrenCount} 个下级` : '收起'}
          </button>
        ) : null}
      </div>
      {hasChildren && !isCollapsed ? (
        <div className="od-chart-children">
          {children.map(child => (
            <div className="od-chart-child" key={child.id}>
              <ChartBranch
                node={child}
                selectedId={selectedId}
                onSelect={onSelect}
                collapsed={collapsed}
                onToggle={onToggle}
                searching={searching}
              />
            </div>
          ))}
        </div>
      ) : null}
    </div>
  )
}

export default function OrgChartTab({
  roots = [],
  filteredRoots = [],
  selectedId,
  onSelect,
  collapsed,
  onToggle,
  chartKeyword,
  onChartKeywordChange,
  chartZoom,
  onChartZoomChange,
  expandableIds,
  visibleCount,
  searching,
  loading,
  error,
  onRetry,
}) {
  if (error) return <ErrorBox error={error} onRetry={onRetry} />
  if (loading && roots.length === 0) {
    return (
      <div className="od-ov-chart-skeleton" aria-label="加载组织架构图">
        <div className="od-ov-skeleton" style={{ width: 280, height: 34 }} />
        <div className="od-ov-skeleton" style={{ width: '100%', height: 180 }} />
        <div className="od-ov-skeleton" style={{ width: '80%', height: 120 }} />
      </div>
    )
  }
  if (roots.length === 0) return <Empty text="暂无组织数据" icon="fa-solid fa-sitemap" />

  return (
    <div className="od-ov-chart-tab">
      <div className="od-chart-toolbar">
        <SearchInput
          value={chartKeyword}
          onChange={e => onChartKeywordChange(e.target.value)}
          placeholder="定位架构图节点名称或编码"
          className="od-chart-search"
          aria-label="定位架构图节点"
        />
        <div className="od-chart-actions">
          <span className="od-chart-count">全集团 · 显示 {visibleCount} 个组织</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => document.querySelector('.od-chart-node.selected')?.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' })}>定位当前节点</button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => onToggle(null, 'expand')}
            disabled={!expandableIds.size}
          >
            <i className="fa-solid fa-angles-down" aria-hidden="true" /> 展开全部
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => onToggle(null, 'collapse')}
            disabled={!expandableIds.size}
          >
            <i className="fa-solid fa-angles-up" aria-hidden="true" /> 收起全部
          </button>
          <div className="od-chart-zoom" role="group" aria-label="架构图缩放">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => onChartZoomChange(Math.max(70, chartZoom - 10))}
              aria-label="缩小架构图"
            >
              −
            </button>
            <span>{chartZoom}%</span>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => onChartZoomChange(Math.min(130, chartZoom + 10))}
              aria-label="放大架构图"
            >
              +
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => onChartZoomChange(100)}>
              重置
            </button>
          </div>
        </div>
      </div>
      {filteredRoots.length === 0 ? (
        <Empty text="未找到匹配的组织" icon="fa-solid fa-magnifying-glass" />
      ) : (
        <div className="od-chart-canvas" role="region" aria-label="组织架构图">
          <div className="od-chart-tree" style={{ zoom: chartZoom / 100 }}>
            {filteredRoots.map(root => (
              <ChartBranch
                key={root.id}
                node={root}
                selectedId={selectedId}
                onSelect={onSelect}
                collapsed={collapsed}
                onToggle={onToggle}
                searching={searching}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
