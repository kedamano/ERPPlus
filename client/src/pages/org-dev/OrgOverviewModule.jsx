import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import api from '../../utils/api'
import { notifyError, notifySuccess } from '../../utils/feedback'
import { listOf, useCanManage, useLoad } from './shared'
import { useQueryState } from '../../hooks/useQueryState'
import {
  buildTreeIndex, collectDescendants, collectExpandableIds, collectIdsAtDepth,
  filterTree, getPath, getUnitModuleKey,
} from './overview/utils'
import OrgStats from './overview/OrgStats'
import OrgTreePanel from './overview/OrgTreePanel'
import OrgInfoHeader from './overview/OrgInfoHeader'
import OrgUnitsTable from './overview/OrgUnitsTable'
import OrgChartTab from './overview/OrgChartTab'
import OrgDetailDrawer from './overview/OrgDetailDrawer'
import OrgFormDrawer from './overview/OrgFormDrawer'
import OrgHealthDrawer from './overview/OrgHealthDrawer'
import { AssignmentsPanel, HeadcountPanel, HistoryPanel, PositionsPanel } from './overview/OrgTabPanels'
import './overview/OrgOverview.css'

function countTreeNodes(nodes) {
  return (nodes || []).reduce((total, node) => total + 1 + countTreeNodes(node.children), 0)
}

export default function OrgOverviewModule() {
  const canManageOverview = useCanManage('overview')
  const canManageAdmin = useCanManage('admin')
  const canManageProject = useCanManage('project')
  const canManageTeam = useCanManage('team')
  const canManageUnit = useCallback((unitType) => {
    const key = getUnitModuleKey(unitType)
    if (key === 'project') return canManageProject
    if (key === 'team') return canManageTeam
    return canManageAdmin
  }, [canManageAdmin, canManageProject, canManageTeam])
  const canAddChild = canManageAdmin || canManageProject || canManageTeam
  const allowedTypes = useMemo(() => {
    const types = []
    if (canManageAdmin) types.push('group', 'company', 'branch', 'department')
    if (canManageProject) types.push('project')
    if (canManageTeam) types.push('team')
    return types
  }, [canManageAdmin, canManageProject, canManageTeam])

  const insights = useLoad(() => api.get('/org-dev/insights'))
  const chart = useLoad(() => api.get('/org-dev/org-chart'))
  const history = useLoad(() => api.get('/org-dev/history', { params: { limit: 50 } }))
  const users = useLoad(() => api.get('/users', { params: { limit: 100 } }).then(listOf).catch(() => []))
  const { values, setParams } = useQueryState({ tab: 'children', unit: '', desc: false })
  const [selectedId, setSelectedIdState] = useState(() => values.unit || '')
  useEffect(() => {
    const next = values.unit || ''
    setSelectedIdState(prev => (prev === next ? prev : next))
  }, [values.unit])
  const setSelectedId = useCallback((id, options = {}) => {
    const next = id || ''
    setSelectedIdState(next)
    // 自动选中默认节点（根节点）不写 URL：保持默认地址干净；
    // 只有用户主动选择节点时才把 ?unit= 写入，用于刷新/分享后恢复。
    if (options.writeUrl !== false) setParams({ unit: next }, { replace: options.replace === true })
  }, [setParams])
  const detail = useLoad(() => (selectedId ? api.get(`/org-dev/units/${selectedId}`) : Promise.resolve(null)), [selectedId])

  const [expandedIds, setExpandedIds] = useState(() => new Set())
  const [treeWidth, setTreeWidth] = useState(() => (
    typeof window !== 'undefined' && window.innerWidth <= 1366 ? 240 : 280
  ))
  const [treeCollapsed, setTreeCollapsed] = useState(() => typeof window !== 'undefined' && window.innerWidth < 900)
  const [resizing, setResizing] = useState(false)
  const [scrollTargetId, setScrollTargetId] = useState('')
  const activeTab = values.tab || 'children'
  const setActiveTab = useCallback((next) => setParams({ tab: next }, { replace: false }), [setParams])
  const includeDescendants = Boolean(values.desc)
  const setIncludeDescendants = useCallback((next) => setParams({ desc: Boolean(next) }, { replace: false }), [setParams])
  const [historyScope, setHistoryScope] = useState('selected')
  const [detailOpen, setDetailOpen] = useState(false)
  const [healthOpen, setHealthOpen] = useState(false)
  const [formState, setFormState] = useState(null)
  const [chartKeyword, setChartKeyword] = useState('')
  const [chartZoom, setChartZoom] = useState(100)
  const [chartCollapsed, setChartCollapsed] = useState(() => new Set())
  const initializedRef = useRef(false)
  const pendingSelectIdRef = useRef('')
  const resizeStateRef = useRef(null)

  const chartRoots = useMemo(() => chart.data?.data || [], [chart.data])
  const treeIndex = useMemo(() => buildTreeIndex(chartRoots), [chartRoots])
  const selectedNode = treeIndex.byId.get(selectedId) || null
  const selectedDetail = detail.data && detail.data.id === selectedId ? detail.data : null
  const selectedPath = useMemo(
    () => getPath(selectedNode, treeIndex.byId, treeIndex.parentById),
    [selectedNode, treeIndex]
  )
  const directChildren = selectedNode?.children || []
  const descendants = useMemo(() => collectDescendants(selectedNode), [selectedNode])
  const tableRows = includeDescendants ? descendants : directChildren
  const m = insights.data || {}
  const alerts = m.alerts || []
  const historyRows = history.data?.data || []
  const expandableIds = useMemo(() => collectExpandableIds(chartRoots), [chartRoots])
  const chartFiltered = useMemo(() => filterTree(chartRoots, chartKeyword), [chartRoots, chartKeyword])
  const chartSearching = chartKeyword.trim().length > 0
  const chartVisibleCount = useMemo(() => countTreeNodes(chartFiltered.roots), [chartFiltered.roots])
  const refreshing = chart.loading || insights.loading || history.loading

  useEffect(() => {
    if (!chartRoots.length) return
    const pendingId = pendingSelectIdRef.current
    if (pendingId) {
      if (treeIndex.byId.has(pendingId)) {
        pendingSelectIdRef.current = ''
        setSelectedId(pendingId, { replace: true })
        const parentId = treeIndex.parentById.get(pendingId)
        if (parentId) setExpandedIds(prev => new Set([...prev, parentId]))
      } else if (!chart.loading) {
        pendingSelectIdRef.current = ''
        if (!selectedId || !treeIndex.byId.has(selectedId)) {
          const root = chartRoots[0]
          setSelectedId(root.id, { replace: true, writeUrl: false })
          setExpandedIds(prev => new Set([...prev, root.id]))
        }
      }
      return
    }
    if (!selectedId || !treeIndex.byId.has(selectedId)) {
      const root = chartRoots[0]
      setSelectedId(root.id, { replace: true, writeUrl: false })
      if (!initializedRef.current) {
        initializedRef.current = true
        setExpandedIds(collectIdsAtDepth(chartRoots, 2))
      } else {
        setExpandedIds(prev => new Set([...prev, root.id]))
      }
    }
  }, [chartRoots, selectedId, treeIndex, chart.loading, setSelectedId])

  useEffect(() => {
    if (!resizing) return undefined
    const onMove = (e) => {
      const state = resizeStateRef.current
      if (!state) return
      const next = Math.max(240, Math.min(400, state.startWidth + e.clientX - state.startX))
      setTreeWidth(next)
    }
    const onUp = () => {
      setResizing(false)
      resizeStateRef.current = null
    }
    document.addEventListener('mousemove', onMove)
    document.addEventListener('mouseup', onUp)
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
    return () => {
      document.removeEventListener('mousemove', onMove)
      document.removeEventListener('mouseup', onUp)
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
    }
  }, [resizing])

  const startResize = (e) => {
    e.preventDefault()
    resizeStateRef.current = { startX: e.clientX, startWidth: treeWidth }
    setResizing(true)
  }

  const refreshAll = () => {
    insights.reload()
    chart.reload()
    history.reload()
    if (selectedId) detail.reload()
  }

  const handleSelectNode = (id) => {
    pendingSelectIdRef.current = ''
    setSelectedId(id)
    setScrollTargetId('')
  }

  const toggleExpanded = (id) => {
    setExpandedIds(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const expandAllTree = () => setExpandedIds(new Set(expandableIds))
  const collapseAllTree = () => setExpandedIds(new Set())

  const locateNode = (node) => {
    if (!node) return
    setSelectedId(node.id)
    if (treeCollapsed) setTreeCollapsed(false)
    const ancestors = []
    let current = node
    while (current) {
      const parentId = treeIndex.parentById.get(current.id)
      if (!parentId) break
      ancestors.push(parentId)
      current = treeIndex.byId.get(parentId)
    }
    setExpandedIds(prev => {
      const next = new Set(prev)
      ancestors.forEach(id => next.add(id))
      if (node.children?.length) next.add(node.id)
      return next
    })
    setScrollTargetId(node.id)
  }

  const clearScrollTarget = useCallback(() => setScrollTargetId(''), [])

  const handleChartToggle = (id, action) => {
    if (action === 'expand') {
      setChartCollapsed(new Set())
      return
    }
    if (action === 'collapse') {
      setChartCollapsed(new Set(expandableIds))
      return
    }
    setChartCollapsed(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const openCreate = () => setFormState({ mode: 'create', parentId: selectedId || '' })
  const openEdit = (unit) => setFormState({ mode: 'edit', unit })
  const openAddChild = (unit) => setFormState({ mode: 'create', parentId: unit?.id || selectedId || '' })
  const openAdjustParent = (unit) => setFormState({ mode: 'edit', unit, focusParent: true })
  const closeForm = () => setFormState(null)

  const submitForm = async (payload, mode) => {
    if (mode === 'edit') {
      const id = payload.id
      const body = { ...payload }
      delete body.id
      await api.put(`/org-dev/units/${id}`, body)
      notifySuccess('组织已更新')
      setFormState(null)
      insights.reload()
      chart.reload()
      history.reload()
      detail.reload()
      return
    }
    const res = await api.post('/org-dev/units', payload)
    notifySuccess('组织已创建')
    setFormState(null)
    insights.reload()
    chart.reload()
    history.reload()
    if (res?.id) {
      pendingSelectIdRef.current = res.id
      if (payload.parent_id) {
        setExpandedIds(prev => new Set([...prev, payload.parent_id]))
      }
    }
  }

  const toggleStatus = async (unit) => {
    const action = unit.status === 'active' ? 'deactivate' : 'activate'
    try {
      await api.post(`/org-dev/units/${unit.id}/${action}`, {})
      notifySuccess(action === 'deactivate' ? '组织已停用' : '组织已启用')
      insights.reload()
      chart.reload()
      history.reload()
      detail.reload()
    } catch (e) {
      notifyError(e, '操作失败')
    }
  }

  const deleteUnit = async (unit) => {
    if (!window.confirm(`确定删除组织「${unit.name}」吗？`)) return
    try {
      await api.delete(`/org-dev/units/${unit.id}`)
      notifySuccess('组织已删除')
      insights.reload()
      chart.reload()
      history.reload()
      if (selectedId === unit.id) {
        const parentId = unit.parent_id || chartRoots[0]?.id || ''
        setSelectedId(parentId)
      } else {
        detail.reload()
      }
    } catch (e) {
      notifyError(e, '删除失败')
    }
  }

  const restore = async (log) => {
    try {
      await api.post(`/org-dev/history/${log.id}/restore`, {})
      notifySuccess('已回溯到历史版本')
      insights.reload()
      chart.reload()
      history.reload()
      detail.reload()
    } catch (e) {
      notifyError(e, '回溯失败')
    }
  }

  const openHistory = () => {
    setActiveTab('history')
    setHistoryScope('all')
  }

  const tabs = [
    { key: 'children', label: '下级组织', count: tableRows.length },
    { key: 'positions', label: '岗位信息', count: selectedDetail?.positions?.length ?? selectedNode?.positions_count ?? 0 },
    { key: 'assignments', label: '任职人员', count: selectedDetail?.assignments?.length ?? 0 },
    { key: 'headcount', label: '编制信息' },
    { key: 'chart', label: '组织架构图' },
    {
      key: 'history',
      label: '变更记录',
      count: historyScope === 'selected' ? (selectedDetail?.history?.length ?? 0) : historyRows.length,
    },
  ]

  const selectedCanEdit = selectedNode ? canManageUnit(selectedNode.unit_type) : false

  return (
    <div className="od-ov-page">
      <header className="od-ov-header">
        <div className="od-ov-header-main">
          <div className="od-ov-breadcrumb">
            <Link to="/org-dev" className="od-ov-crumb-link">组织发展云</Link>
            <span aria-hidden="true">/</span>
            <span>组织架构</span>
          </div>
          <h1 className="od-ov-title">组织架构</h1>
          <div className="od-ov-subtitle">
            <span>集团组织架构</span>
            <span>· 组织单元、岗位、任职与编制一体化管理</span>
          </div>
        </div>
        <div className="od-ov-actions">
          <button type="button" className="btn btn-secondary od-ov-btn" onClick={openHistory}>
            <i className="fa-solid fa-clock-rotate-left" aria-hidden="true" /> 变更记录
          </button>
          <button type="button" className="btn btn-secondary od-ov-btn" onClick={() => setHealthOpen(true)}>
            <i className="fa-solid fa-triangle-exclamation" aria-hidden="true" /> 健康预警
            {alerts.length > 0 ? <span className="od-ov-badge-count">{alerts.length}</span> : null}
          </button>
          <button type="button" className="btn btn-secondary od-ov-btn" onClick={refreshAll} title="刷新整页" aria-label="刷新整页">
            <i className={`fa-solid fa-rotate-right ${refreshing ? 'fa-spin' : ''}`.trim()} aria-hidden="true" /> 刷新整页
          </button>
          {canAddChild ? (
            <button type="button" className="btn btn-primary od-ov-btn" onClick={openCreate}>
              <i className="fa-solid fa-plus" aria-hidden="true" /> 新增组织
            </button>
          ) : null}
        </div>
      </header>

      <OrgStats data={insights.data} loading={insights.loading} error={insights.error} onRetry={insights.reload} />

      <div className="od-ov-workspace" style={{ '--od-ov-tree-width': `${treeWidth}px` }}>
        <OrgTreePanel
          roots={chartRoots}
          total={treeIndex.total}
          selectedId={selectedId}
          onSelect={handleSelectNode}
          expandedIds={expandedIds}
          onToggle={toggleExpanded}
          onExpandAll={expandAllTree}
          onCollapseAll={collapseAllTree}
          onRefresh={refreshAll}
          loading={chart.loading}
          error={chart.error}
          onRetry={chart.reload}
          collapsed={treeCollapsed}
          onToggleCollapse={() => setTreeCollapsed(prev => !prev)}
          scrollTargetId={scrollTargetId}
          onScrollHandled={clearScrollTarget}
        />

        {!treeCollapsed ? (
          <div
            className={`od-ov-resizer ${resizing ? 'active' : ''}`.trim()}
            onMouseDown={startResize}
            role="separator"
            aria-orientation="vertical"
            aria-label="调整组织树宽度"
            title="拖拽调整组织树宽度"
          />
        ) : null}

        <section className="od-ov-right" aria-label="组织数据">
          <OrgInfoHeader
            selectedNode={selectedNode}
            path={selectedPath}
            detail={selectedDetail}
            loading={chart.loading || detail.loading}
            canEdit={selectedCanEdit}
            canAddChild={canAddChild}
            onSelectNode={handleSelectNode}
            onOpenDetail={() => setDetailOpen(true)}
            onEdit={openEdit}
            onAddChild={openAddChild}
            onToggleStatus={toggleStatus}
            onDelete={deleteUnit}
          />

          <div className="od-ov-tabs" role="tablist" aria-label="组织数据视图">
            {tabs.map(tab => (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.key}
                className={`od-ov-tab ${activeTab === tab.key ? 'active' : ''}`.trim()}
                onClick={() => setActiveTab(tab.key)}
              >
                {tab.label}
                {tab.count !== undefined ? <span className="od-ov-tab-count">{tab.count}</span> : null}
              </button>
            ))}
          </div>

          <div className="od-ov-tab-content">
            {activeTab === 'children' ? (
              <OrgUnitsTable
                rows={tableRows}
                loading={chart.loading}
                selectedNode={selectedNode}
                includeDescendants={includeDescendants}
                onIncludeDescendantsChange={setIncludeDescendants}
                canManageUnit={canManageUnit}
                canAddChild={canAddChild}
                onOpenDetail={() => setDetailOpen(true)}
                onEdit={openEdit}
                onAddChild={openAddChild}
                onAdjustParent={openAdjustParent}
                onToggleStatus={toggleStatus}
                onDelete={deleteUnit}
                onLocate={locateNode}
                onRefresh={refreshAll}
              />
            ) : activeTab === 'positions' ? (
              <div className="od-ov-tab-pane">
                <PositionsPanel
                  detail={selectedDetail}
                  loading={detail.loading}
                  error={detail.error}
                  onRetry={detail.reload}
                />
              </div>
            ) : activeTab === 'assignments' ? (
              <div className="od-ov-tab-pane">
                <AssignmentsPanel
                  detail={selectedDetail}
                  loading={detail.loading}
                  error={detail.error}
                  onRetry={detail.reload}
                />
              </div>
            ) : activeTab === 'headcount' ? (
              <div className="od-ov-tab-pane">
                <HeadcountPanel
                  detail={selectedDetail}
                  loading={detail.loading}
                  error={detail.error}
                  onRetry={detail.reload}
                />
              </div>
            ) : activeTab === 'chart' ? (
              <div className="od-ov-tab-pane od-ov-chart-pane">
                <OrgChartTab
                  roots={chartRoots}
                  filteredRoots={chartFiltered.roots}
                  selectedId={selectedId}
                  onSelect={handleSelectNode}
                  collapsed={chartCollapsed}
                  onToggle={handleChartToggle}
                  chartKeyword={chartKeyword}
                  onChartKeywordChange={setChartKeyword}
                  chartZoom={chartZoom}
                  onChartZoomChange={setChartZoom}
                  expandableIds={expandableIds}
                  visibleCount={chartVisibleCount}
                  searching={chartSearching}
                  loading={chart.loading}
                  error={chart.error}
                  onRetry={chart.reload}
                />
              </div>
            ) : (
              <div className="od-ov-tab-pane">
                <HistoryPanel
                  detail={selectedDetail}
                  historyRows={historyRows}
                  historyScope={historyScope}
                  onHistoryScopeChange={setHistoryScope}
                  canManageOverview={canManageOverview}
                  onRestore={restore}
                  loading={history.loading || detail.loading}
                  error={historyScope === 'selected' ? detail.error : history.error}
                  onRetry={historyScope === 'selected' ? detail.reload : history.reload}
                />
              </div>
            )}
          </div>
        </section>
      </div>

      <OrgDetailDrawer
        open={detailOpen}
        unit={selectedNode}
        detail={selectedDetail}
        loading={detail.loading}
        error={detail.error}
        onRetry={detail.reload}
        canManageOverview={canManageOverview}
        canEdit={selectedCanEdit}
        canAddChild={canAddChild}
        onClose={() => setDetailOpen(false)}
        onEdit={(unit) => { setDetailOpen(false); openEdit(unit) }}
        onAddChild={(unit) => { setDetailOpen(false); openAddChild(unit) }}
        onRestore={restore}
        onSelectNode={handleSelectNode}
      />

      <OrgHealthDrawer
        open={healthOpen}
        alerts={alerts}
        loading={insights.loading}
        error={insights.error}
        onRetry={insights.reload}
        onClose={() => setHealthOpen(false)}
      />

      {formState ? (
        <OrgFormDrawer
          open
          mode={formState.mode}
          unit={formState.unit}
          parentId={formState.parentId}
          focusParent={formState.focusParent}
          allowedTypes={allowedTypes}
          treeRoots={chartRoots}
          users={users.data || []}
          onClose={closeForm}
          onSubmit={submitForm}
        />
      ) : null}
    </div>
  )
}
