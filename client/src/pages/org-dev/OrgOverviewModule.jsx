import { useMemo, useState } from 'react'
import api from '../../utils/api'
import { SearchInput } from '../../components/ui/FormControls'
import { notifyError, notifySuccess } from '../../utils/feedback'
import {
  Kpi, Section, Badge, useLoad, ErrorBox, Table, Empty,
  UNIT_TYPES, ASSIGNMENT_TYPES, STATUS_META, useCanManage, HistoryList,
} from './shared'

function UnitNode({ node, selectedId, onSelect }) {
  const meta = UNIT_TYPES[node.unit_type] || { label: node.unit_type, tone: 'neutral', icon: 'fa-solid fa-circle-nodes' }
  const status = STATUS_META[node.status] || { label: node.status, tone: 'neutral' }
  return (
    <div className="od-tree-node">
      <div
        className={`od-tree-card ${selectedId === node.id ? 'selected' : ''}`.trim()}
        role="button"
        tabIndex={0}
        onClick={() => onSelect(node.id)}
        onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(node.id) } }}
      >
        <span className="od-tree-icon"><i className={meta.icon} aria-hidden="true" /></span>
        <div className="od-tree-main">
          <div className="od-tree-title">
            {node.name}
            <Badge tone={meta.tone}>{meta.label}</Badge>
            <Badge tone={status.tone}>{status.label}</Badge>
          </div>
          <div className="od-tree-meta">
            {node.code}
            {node.leader_name ? ` · 负责人 ${node.leader_name}` : ''}
            {node.parent_name ? ` · 上级 ${node.parent_name}` : ''}
          </div>
        </div>
        <div className="od-tree-stats">
          <span><i className="fa-solid fa-user-group" /> {node.headcount_used ?? node.used_headcount ?? 0}/{node.headcount_approved ?? node.approved_headcount ?? 0}</span>
          <span><i className="fa-solid fa-id-badge" /> {node.positions_count ?? 0} 岗位</span>
          <span><i className="fa-solid fa-sitemap" /> {node.children_count ?? (node.children || []).length} 下级</span>
        </div>
      </div>
      {node.children?.length ? (
        <div className="od-tree-children">
          {node.children.map(child => <UnitNode key={child.id} node={child} selectedId={selectedId} onSelect={onSelect} />)}
        </div>
      ) : null}
    </div>
  )
}

function collectExpandableIds(nodes, out = new Set()) {
  for (const node of nodes || []) {
    if (node.children?.length) {
      out.add(node.id)
      collectExpandableIds(node.children, out)
    }
  }
  return out
}

function countChartNodes(nodes) {
  return (nodes || []).reduce((total, node) => total + 1 + countChartNodes(node.children), 0)
}

function filterChartTree(nodes, keyword) {
  const q = String(keyword || '').trim().toLowerCase()
  if (!q) return nodes || []
  const walk = list => (list || []).map(node => {
    const selfMatch = `${node.name || ''} ${node.code || ''}`.toLowerCase().includes(q)
    if (selfMatch) return { ...node, children: node.children || [] }
    const children = walk(node.children)
    return children.length ? { ...node, children } : null
  }).filter(Boolean)
  return walk(nodes)
}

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
            <span className="od-chart-node-count">{approved > 0 ? `${used}/${approved} 编` : '未编制'}</span>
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

export default function OrgOverviewModule() {
  const canManage = useCanManage('overview')
  const [selectedId, setSelectedId] = useState('')
  const [chartKeyword, setChartKeyword] = useState('')
  const [collapsed, setCollapsed] = useState(() => new Set())
  const [chartZoom, setChartZoom] = useState(100)
  const insights = useLoad(() => api.get('/org-dev/insights'))
  const chart = useLoad(() => api.get('/org-dev/org-chart'))
  const history = useLoad(() => api.get('/org-dev/history', { params: { limit: 10 } }))
  const detail = useLoad(() => (selectedId ? api.get(`/org-dev/units/${selectedId}`) : Promise.resolve(null)), [selectedId])

  const reloadAll = () => {
    insights.reload(); chart.reload(); history.reload(); detail.reload()
  }

  const restore = async (log) => {
    try {
      await api.post(`/org-dev/history/${log.id}/restore`, {})
      notifySuccess('已回溯到历史版本')
      reloadAll()
    } catch (e) { notifyError(e, '回溯失败') }
  }

  const m = insights.data || {}
  const chartRoots = useMemo(() => chart.data?.data || [], [chart.data])
  const filteredRoots = useMemo(() => filterChartTree(chartRoots, chartKeyword), [chartRoots, chartKeyword])
  const expandableIds = useMemo(() => collectExpandableIds(chartRoots), [chartRoots])
  const visibleCount = useMemo(() => countChartNodes(filteredRoots), [filteredRoots])
  const searching = chartKeyword.trim().length > 0
  const historyRows = history.data?.data || []
  const d = detail.data

  const toggleNode = (id) => {
    setCollapsed(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }



  return (
    <div className="fs-module">
      <div className="fs-kpi-grid">
        <Kpi label="组织单元总数" value={m.total_units ?? 0} hint={`在用 ${m.active_units ?? 0} · 层级 ${m.org_depth ?? 0} 层`} icon="fa-solid fa-sitemap" />
        <Kpi label="行政组织" value={m.admin_units ?? 0} hint="集团 / 公司 / 分公司 / 部门" icon="fa-solid fa-building-columns" tone="info" />
        <Kpi label="项目团队 / 工作组" value={`${m.project_teams ?? 0} / ${m.work_groups ?? 0}`} hint="跨部门矩阵协同组织" icon="fa-solid fa-people-group" tone="success" />
        <Kpi label="矩阵任职人数" value={m.matrix?.active_users ?? 0} hint={`任职 ${m.matrix?.assignments ?? 0} 条 · 汇报 ${m.matrix?.relations ?? 0} 条`} icon="fa-solid fa-network-wired" tone="warning" />
      </div>

      {insights.error ? <ErrorBox error={insights.error} onRetry={insights.reload} /> : null}

      <Section
        title="集团组织架构"
        subtitle="点击组织节点查看详情、岗位、任职与变更历史"
        actions={<button type="button" className="btn btn-secondary btn-sm" onClick={reloadAll}><i className="fa-solid fa-rotate-right" /> 刷新</button>}
      >
        {chart.error ? <ErrorBox error={chart.error} onRetry={chart.reload} /> : chart.loading ? (
          <div className="fs-loading" role="status"><div className="spinner" /><span>加载组织架构...</span></div>
        ) : chartRoots.length === 0 ? <Empty text="暂无组织数据" /> : (
          <div className="od-tree">
            {chartRoots.map(root => <UnitNode key={root.id} node={root} selectedId={selectedId} onSelect={setSelectedId} />)}
          </div>
        )}
      </Section>

      {selectedId ? (
        <Section
          title={d ? `组织详情 · ${d.name}` : '组织详情'}
          subtitle={d ? `${d.code} · ${d.path || ''}` : ''}
          actions={<button type="button" className="btn btn-secondary btn-sm" onClick={() => setSelectedId('')}>关闭</button>}
        >
          {detail.error ? <ErrorBox error={detail.error} onRetry={detail.reload} /> : detail.loading ? (
            <div className="fs-loading" role="status"><div className="spinner" /><span>加载组织详情...</span></div>
          ) : d ? (
            <>
              <div className="od-detail-grid">
                <div className="od-detail-item"><span>组织类型</span><strong>{(UNIT_TYPES[d.unit_type] || {}).label || d.unit_type}</strong></div>
                <div className="od-detail-item"><span>状态</span><strong>{(STATUS_META[d.status] || {}).label || d.status}</strong></div>
                <div className="od-detail-item"><span>负责人</span><strong>{d.leader_name || '-'}</strong></div>
                <div className="od-detail-item"><span>上级组织</span><strong>{d.parent_name || '-'}</strong></div>
                <div className="od-detail-item"><span>成本中心</span><strong>{d.cost_center || '-'}</strong></div>
                <div className="od-detail-item"><span>法人主体</span><strong>{d.legal_entity_name || '-'}</strong></div>
                <div className="od-detail-item"><span>编制使用</span><strong>{d.headcount ? `${d.headcount.used_headcount ?? 0}/${d.headcount.approved_headcount ?? 0}（${d.headcount.usage_rate ?? 0}%）` : '-'}</strong></div>
                <div className="od-detail-item"><span>生效日期</span><strong>{d.effective_from || '-'}</strong></div>
              </div>
              {d.description ? <p className="fs-detail-notes">{d.description}</p> : null}
              <h4 className="fs-detail-subtitle">岗位（{d.positions?.length || 0}）</h4>
              <Table
                rows={d.positions || []}
                empty="暂无岗位"
                columns={[
                  { key: 'code', title: '岗位编码', width: 120 },
                  { key: 'name', title: '岗位名称' },
                  { key: 'job_position_name', title: '对应职位' },
                  { key: 'headcount_limit', title: '编制', align: 'right' },
                  { key: 'status', title: '状态', render: r => <Badge tone={(STATUS_META[r.status] || {}).tone || 'neutral'}>{(STATUS_META[r.status] || {}).label || r.status}</Badge> },
                ]}
              />
              <h4 className="fs-detail-subtitle">任职人员（{d.assignments?.length || 0}）</h4>
              <Table
                rows={d.assignments || []}
                empty="暂无任职"
                columns={[
                  { key: 'user_name', title: '姓名' },
                  { key: 'position_name', title: '岗位' },
                  { key: 'assignment_type', title: '任职类型', render: r => { const meta = ASSIGNMENT_TYPES[r.assignment_type] || { label: r.assignment_type, tone: 'neutral' }; return <Badge tone={meta.tone}>{meta.label}</Badge> } },
                  { key: 'is_primary', title: '主岗', render: r => r.is_primary ? <Badge tone="primary">主岗</Badge> : <Badge tone="neutral">兼任</Badge> },
                  { key: 'allocation_pct', title: '分配比例', align: 'right', render: r => `${r.allocation_pct ?? 0}%` },
                ]}
              />
              <h4 className="fs-detail-subtitle">变更历史</h4>
              <HistoryList rows={d.history || []} canManage={canManage} onRestore={restore} />
            </>
          ) : null}
        </Section>
      ) : null}

      <Section title="组织架构图" subtitle="按层级展示组织与岗位编制，点击节点查看详情">
        {chart.error ? <ErrorBox error={chart.error} onRetry={chart.reload} /> : chart.loading ? (
          <div className="fs-loading" role="status"><div className="spinner" /><span>加载架构图...</span></div>
        ) : chartRoots.length === 0 ? <Empty text="暂无组织数据" /> : (
          <>
            <div className="od-chart-toolbar">
              <SearchInput
                value={chartKeyword}
                onChange={e => setChartKeyword(e.target.value)}
                placeholder="搜索组织名称 / 编码"
                className="od-chart-search"
              />
              <div className="od-chart-actions">
                <span className="od-chart-count">显示 {visibleCount} 个组织</span>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setCollapsed(new Set())} disabled={!expandableIds.size}>
                  <i className="fa-solid fa-angles-down" aria-hidden="true" /> 展开全部
                </button>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setCollapsed(new Set(expandableIds))} disabled={!expandableIds.size}>
                  <i className="fa-solid fa-angles-up" aria-hidden="true" /> 收起全部
                </button>
                <div className="od-chart-zoom" role="group" aria-label="架构图缩放">
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => setChartZoom(z => Math.max(70, z - 10))} aria-label="缩小架构图">−</button>
                  <span>{chartZoom}%</span>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => setChartZoom(z => Math.min(130, z + 10))} aria-label="放大架构图">+</button>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => setChartZoom(100)}>重置</button>
                </div>
              </div>
            </div>
            {filteredRoots.length === 0 ? <Empty text="未找到匹配的组织" icon="fa-solid fa-magnifying-glass" /> : (
              <div className="od-chart-canvas" role="region" aria-label="组织架构图">
                <div className="od-chart-tree" style={{ zoom: chartZoom / 100 }}>
                  {filteredRoots.map(root => (
                    <ChartBranch
                      key={root.id}
                      node={root}
                      selectedId={selectedId}
                      onSelect={setSelectedId}
                      collapsed={collapsed}
                      onToggle={toggleNode}
                      searching={searching}
                    />
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </Section>

      <div className="fs-two-col">
        <Section title="组织健康预警" subtitle={`共 ${(m.alerts || []).length} 项预警`}>
          {(m.alerts || []).length === 0 ? <Empty text="暂无组织预警" icon="fa-solid fa-circle-check" /> : (
            <div className="od-alert-list">
              {m.alerts.map(alert => (
                <div key={alert.type} className={`od-alert-item ${alert.severity}`.trim()}>
                  <span className="od-alert-icon"><i className="fa-solid fa-triangle-exclamation" aria-hidden="true" /></span>
                  <div>
                    <div className="od-alert-title">{alert.title}</div>
                    <div className="od-alert-detail">{alert.detail}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Section>

        <Section title="最近组织变更" subtitle="组织单元、岗位、职位与编制变更轨迹">
          {history.error ? <ErrorBox error={history.error} onRetry={history.reload} /> : history.loading ? (
            <div className="fs-loading" role="status"><div className="spinner" /><span>加载变更记录...</span></div>
          ) : (
            <HistoryList rows={historyRows} canManage={canManage} onRestore={restore} />
          )}
        </Section>
      </div>
    </div>
  )
}
