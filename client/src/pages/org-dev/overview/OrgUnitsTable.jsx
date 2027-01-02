import { useEffect, useMemo, useRef, useState } from 'react'
import { SearchInput, SelectInput } from '../../../components/ui/FormControls'
import { Empty, STATUS_META, UNIT_TYPES } from '../shared'
import ActionMenu from './ActionMenu'

const COLUMNS = [
  { key: 'name', title: '组织名称', width: 160, sortable: true, always: true },
  { key: 'code', title: '组织编码', width: 110, sortable: true },
  { key: 'unit_type', title: '组织类型', width: 84, sortable: true },
  { key: 'parent_name', title: '上级组织', width: 120 },
  { key: 'leader_name', title: '负责人', width: 96, sortable: true },
  { key: 'headcount', title: '实有人数/编制', width: 104, sortable: true, align: 'right' },
  { key: 'positions_count', title: '岗位数量', width: 76, sortable: true, align: 'right' },
  { key: 'children_count', title: '直属下级', width: 76, sortable: true, align: 'right' },
  { key: 'status', title: '状态', width: 76, sortable: true },
  { key: 'actions', title: '操作', width: 132, always: true },
]

const DEFAULT_WIDTHS = Object.fromEntries(COLUMNS.map(col => [col.key, col.width]))
const DEFAULT_VISIBLE = new Set(
  COLUMNS.filter(col => !['parent_name', 'positions_count'].includes(col.key)).map(col => col.key)
)

function sortValue(row, key) {
  if (key === 'name') return row.name || ''
  if (key === 'code') return row.code || ''
  if (key === 'unit_type') return (UNIT_TYPES[row.unit_type] || {}).label || row.unit_type || ''
  if (key === 'leader_name') return row.leader_name || ''
  if (key === 'headcount') {
    const approved = row.headcount_approved ?? row.approved_headcount ?? 0
    const used = row.headcount_used ?? row.used_headcount ?? 0
    return approved > 0 ? used / approved : -1
  }
  if (key === 'positions_count') return row.positions_count ?? row.positions?.length ?? 0
  if (key === 'children_count') return row.children_count ?? row.children?.length ?? 0
  if (key === 'status') return row.status || ''
  return ''
}

function ColumnSettings({ visibleColumns, onToggle }) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef(null)

  useEffect(() => {
    if (!open) return undefined
    const onDocDown = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) setOpen(false)
    }
    const onKeyDown = (e) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', onDocDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onDocDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  return (
    <span className="od-ov-menu" ref={rootRef}>
      <button
        type="button"
        className="btn btn-secondary od-ov-btn"
        onClick={() => setOpen(prev => !prev)}
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <i className="fa-solid fa-table-columns" aria-hidden="true" /> 列设置
      </button>
      {open ? (
        <span className="od-ov-menu-pop od-ov-col-menu-pop" role="menu">
          {COLUMNS.filter(col => !col.always).map(col => (
            <label className="od-ov-col-option" key={col.key}>
              <input
                type="checkbox"
                checked={visibleColumns.has(col.key)}
                onChange={() => onToggle(col.key)}
              />
              <span>{col.title}</span>
            </label>
          ))}
        </span>
      ) : null}
    </span>
  )
}

export default function OrgUnitsTable({
  rows = [],
  loading = false,
  selectedNode,
  includeDescendants = false,
  onIncludeDescendantsChange,
  canManageUnit,
  canAddChild = false,
  onOpenDetail,
  onEdit,
  onAddChild,
  onAdjustParent,
  onToggleStatus,
  onDelete,
  onLocate,
  onRefresh,
}) {
  const [keyword, setKeyword] = useState('')
  const [typeFilter, setTypeFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(10)
  const [sortKey, setSortKey] = useState('')
  const [sortDir, setSortDir] = useState('asc')
  const [visibleColumns, setVisibleColumns] = useState(() => new Set(DEFAULT_VISIBLE))
  const [colWidths, setColWidths] = useState(DEFAULT_WIDTHS)

  const filteredRows = useMemo(() => {
    const q = keyword.trim().toLowerCase()
    return rows.filter(row => {
      if (q && !`${row.name || ''} ${row.code || ''}`.toLowerCase().includes(q)) return false
      if (typeFilter && row.unit_type !== typeFilter) return false
      if (statusFilter && row.status !== statusFilter) return false
      return true
    })
  }, [rows, keyword, typeFilter, statusFilter])

  const sortedRows = useMemo(() => {
    if (!sortKey) return filteredRows
    const dir = sortDir === 'desc' ? -1 : 1
    return [...filteredRows].sort((a, b) => {
      const av = sortValue(a, sortKey)
      const bv = sortValue(b, sortKey)
      if (typeof av === 'number' && typeof bv === 'number') return (av - bv) * dir
      return String(av ?? '').localeCompare(String(bv ?? ''), 'zh-CN') * dir
    })
  }, [filteredRows, sortKey, sortDir])

  const total = sortedRows.length
  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  const safePage = Math.min(page, totalPages)
  const pagedRows = sortedRows.slice((safePage - 1) * pageSize, safePage * pageSize)

  useEffect(() => {
    setPage(1)
  }, [selectedNode?.id, keyword, typeFilter, statusFilter, includeDescendants, sortKey, sortDir, pageSize])

  useEffect(() => {
    if (page > totalPages) setPage(totalPages)
  }, [page, totalPages])

  const hasActiveFilters = Boolean(keyword.trim() || typeFilter || statusFilter || includeDescendants || sortKey)

  const resetFilters = () => {
    setKeyword('')
    setTypeFilter('')
    setStatusFilter('')
    onIncludeDescendantsChange?.(false)
    setSortKey('')
    setSortDir('asc')
    setPage(1)
  }

  const toggleSort = (key) => {
    if (sortKey === key) setSortDir(prev => (prev === 'asc' ? 'desc' : 'asc'))
    else {
      setSortKey(key)
      setSortDir('asc')
    }
  }

  const toggleColumn = (key) => {
    setVisibleColumns(prev => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  const startResize = (key, event) => {
    event.preventDefault()
    event.stopPropagation()
    const startX = event.clientX
    const startWidth = colWidths[key] || 100
    const onMove = (e) => {
      const next = Math.max(60, Math.min(420, startWidth + e.clientX - startX))
      setColWidths(prev => ({ ...prev, [key]: next }))
    }
    const onUp = () => {
      document.removeEventListener('mousemove', onMove)
      document.removeEventListener('mouseup', onUp)
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
    }
    document.addEventListener('mousemove', onMove)
    document.addEventListener('mouseup', onUp)
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
  }

  const visibleCols = COLUMNS.filter(col => visibleColumns.has(col.key))
  const tableWidth = visibleCols.reduce((sum, col) => sum + (colWidths[col.key] || col.width), 0)
  const hasRows = rows.length > 0
  const hasFilteredRows = filteredRows.length > 0

  const renderHeadcount = (row) => {
    const approved = row.headcount_approved ?? row.approved_headcount ?? 0
    const used = row.headcount_used ?? row.used_headcount ?? 0
    if (approved <= 0) return <span className="od-ov-muted">未编制</span>
    const pct = Math.min(100, Math.round((used / approved) * 100))
    const tone = used > approved ? 'danger' : pct >= 80 ? 'warning' : ''
    return (
      <div className="od-ov-headcount">
        <span className="od-ov-headcount-text">{used}/{approved}</span>
        <span className="od-ov-headcount-bar">
          <span className={tone} style={{ width: `${pct}%` }} />
        </span>
      </div>
    )
  }

  const renderActions = (row) => {
    const canEdit = canManageUnit?.(row.unit_type)
    const moreItems = []
    if (canAddChild) {
      moreItems.push({
        key: 'add-child',
        label: '新增下级',
        icon: 'fa-solid fa-plus',
        onClick: () => onAddChild?.(row),
      })
    }
    if (canEdit) {
      moreItems.push({
        key: 'move',
        label: '调整上级',
        icon: 'fa-solid fa-arrow-up-right-dots',
        onClick: () => onAdjustParent?.(row),
      })
      moreItems.push({
        key: 'toggle',
        label: row.status === 'active' ? '停用' : '启用',
        icon: row.status === 'active' ? 'fa-solid fa-ban' : 'fa-solid fa-circle-check',
        onClick: () => onToggleStatus?.(row),
      })
      moreItems.push({
        key: 'delete',
        label: '删除',
        icon: 'fa-solid fa-trash-can',
        danger: true,
        onClick: () => onDelete?.(row),
      })
    }
    return (
      <div className="od-ov-row-actions">
        <button type="button" className="od-ov-link-btn" onClick={() => onOpenDetail?.(row)}>查看</button>
        {canEdit ? (
          <button type="button" className="od-ov-link-btn" onClick={() => onEdit?.(row)}>编辑</button>
        ) : null}
        {moreItems.length ? <ActionMenu items={moreItems} label="更多" /> : null}
      </div>
    )
  }

  return (
    <>
      <div className="od-ov-toolbar">
        <div className="od-ov-toolbar-left">
          <SearchInput
            value={keyword}
            onChange={e => setKeyword(e.target.value)}
            placeholder="筛选当前范围内的组织"
            className="od-ov-search"
            aria-label="筛选当前范围内的组织"
          />
          <SelectInput
            value={typeFilter}
            onChange={e => setTypeFilter(e.target.value)}
            className="od-ov-select"
            aria-label="组织类型筛选"
            options={[
              { value: '', label: '全部类型' },
              ...Object.entries(UNIT_TYPES).map(([value, meta]) => ({ value, label: meta.label })),
            ]}
          />
          <SelectInput
            value={statusFilter}
            onChange={e => setStatusFilter(e.target.value)}
            className="od-ov-select"
            aria-label="组织状态筛选"
            options={[
              { value: '', label: '全部状态' },
              { value: 'active', label: '启用' },
              { value: 'inactive', label: '停用' },
            ]}
          />
          <label className="od-ov-toggle">
            <input
              type="checkbox"
              checked={includeDescendants}
              onChange={e => onIncludeDescendantsChange?.(e.target.checked)}
            />
            包含所有下级
          </label>
          <button
            type="button"
            className="btn btn-ghost od-ov-btn"
            onClick={resetFilters}
            disabled={!hasActiveFilters}
          >
            重置
          </button>
        </div>
        <div className="od-ov-toolbar-right">
          <button type="button" className="btn btn-secondary od-ov-btn" onClick={onRefresh} title="刷新当前表格" aria-label="刷新当前表格">
            <i className={`fa-solid fa-rotate-right ${loading ? 'fa-spin' : ''}`.trim()} aria-hidden="true" /> 刷新当前表格
          </button>
          <ColumnSettings visibleColumns={visibleColumns} onToggle={toggleColumn} />
          {canAddChild ? (
            <button
              type="button"
              className="btn btn-primary od-ov-btn"
              onClick={() => onAddChild?.(selectedNode)}
              disabled={!selectedNode}
            >
              <i className="fa-solid fa-plus" aria-hidden="true" /> 新增下级组织
            </button>
          ) : null}
        </div>
      </div>

      <div className="od-ov-table-wrap" aria-busy={loading}>
        {loading && !hasRows ? (
          <div className="od-ov-table-skeleton" aria-label="加载组织数据">
            {Array.from({ length: 8 }).map((_, index) => (
              <div className="od-ov-table-skeleton-row" key={index}>
                <span className="od-ov-skeleton" style={{ width: 180, height: 16 }} />
                <span className="od-ov-skeleton" style={{ width: 90, height: 14 }} />
                <span className="od-ov-skeleton" style={{ width: 64, height: 20 }} />
                <span className="od-ov-skeleton" style={{ width: 110, height: 14 }} />
                <span className="od-ov-skeleton" style={{ width: 70, height: 14 }} />
                <span className="od-ov-skeleton" style={{ width: 80, height: 14 }} />
              </div>
            ))}
          </div>
        ) : !hasRows ? (
          <div className="od-ov-empty">
            <i className="fa-solid fa-sitemap" aria-hidden="true" />
            <div>暂无下级组织</div>
            {canAddChild ? (
              <div className="od-ov-empty-actions">
                <button type="button" className="btn btn-primary od-ov-btn" onClick={() => onAddChild?.(selectedNode)}>
                  <i className="fa-solid fa-plus" aria-hidden="true" /> 新增下级组织
                </button>
              </div>
            ) : null}
          </div>
        ) : !hasFilteredRows ? (
          <div className="od-ov-empty">
            <i className="fa-solid fa-magnifying-glass" aria-hidden="true" />
            <div>未找到匹配的组织</div>
            <div className="od-ov-empty-actions">
              <button type="button" className="btn btn-secondary od-ov-btn" onClick={resetFilters}>重置筛选</button>
            </div>
          </div>
        ) : (
          <table className="od-ov-table" style={{ width: tableWidth, minWidth: '100%' }}>
            <colgroup>
              {visibleCols.map(col => (
                <col key={col.key} style={{ width: colWidths[col.key] }} />
              ))}
            </colgroup>
            <thead>
              <tr>
                {visibleCols.map(col => {
                  const activeSort = sortKey === col.key
                  return (
                    <th
                      key={col.key}
                      className={col.align === 'right' ? 'od-ov-th-right' : undefined}
                      aria-sort={activeSort ? (sortDir === 'asc' ? 'ascending' : 'descending') : undefined}
                    >
                      {col.sortable ? (
                        <button
                          type="button"
                          className={`od-ov-th-btn ${activeSort ? 'active' : ''}`.trim()}
                          onClick={() => toggleSort(col.key)}
                          title={`按${col.title}排序`}
                        >
                          {col.title}
                          <i
                            className={`fa-solid ${activeSort ? (sortDir === 'asc' ? 'fa-arrow-up-short-wide' : 'fa-arrow-down-wide-short') : 'fa-sort'} od-ov-sort-icon`.trim()}
                            aria-hidden="true"
                          />
                        </button>
                      ) : col.title}
                      {col.key !== 'actions' ? (
                        <span
                          className="od-ov-col-resize"
                          onMouseDown={e => startResize(col.key, e)}
                          role="separator"
                          aria-orientation="vertical"
                          aria-label={`调整${col.title}列宽`}
                        />
                      ) : null}
                    </th>
                  )
                })}
              </tr>
            </thead>
            <tbody>
              {pagedRows.map(row => {
                const meta = UNIT_TYPES[row.unit_type] || { label: row.unit_type, icon: 'fa-solid fa-circle-nodes' }
                const status = STATUS_META[row.status] || { label: row.status }
                const childrenCount = row.children_count ?? row.children?.length ?? 0
                const positionsCount = row.positions_count ?? row.positions?.length ?? 0
                return (
                  <tr key={row.id}>
                    {visibleCols.map(col => {
                      if (col.key === 'name') {
                        return (
                          <td key={col.key}>
                            <div className="od-ov-org-cell">
                              <span className="od-ov-org-icon"><i className={meta.icon} aria-hidden="true" /></span>
                              <button
                                type="button"
                                className="od-ov-org-name"
                                onClick={() => onOpenDetail?.(row)}
                                title={row.name}
                              >
                                {row.name}
                              </button>
                            </div>
                          </td>
                        )
                      }
                      if (col.key === 'code') return <td key={col.key}><span className="od-ov-code">{row.code || '-'}</span></td>
                      if (col.key === 'unit_type') {
                        return (
                          <td key={col.key}>
                            <span className={`od-ov-type-tag od-ov-type-${row.unit_type}`}>{meta.label}</span>
                          </td>
                        )
                      }
                      if (col.key === 'parent_name') return <td key={col.key}>{row.parent_name || '-'}</td>
                      if (col.key === 'leader_name') return <td key={col.key}>{row.leader_name || '-'}</td>
                      if (col.key === 'headcount') return <td key={col.key} className="od-ov-td-right">{renderHeadcount(row)}</td>
                      if (col.key === 'positions_count') return <td key={col.key} className="od-ov-td-right">{positionsCount}</td>
                      if (col.key === 'children_count') {
                        return (
                          <td key={col.key} className="od-ov-td-right">
                            {childrenCount > 0 ? (
                              <button
                                type="button"
                                className="od-ov-link-btn od-ov-count-link"
                                onClick={() => onLocate?.(row)}
                                title="定位到左侧组织树"
                              >
                                {childrenCount}
                              </button>
                            ) : <span className="od-ov-muted">0</span>}
                          </td>
                        )
                      }
                      if (col.key === 'status') {
                        return (
                          <td key={col.key}>
                            <span className={`od-ov-status ${row.status === 'active' ? '' : 'inactive'}`.trim()}>
                              <span className="od-ov-status-dot" aria-hidden="true" />
                              {status.label}
                            </span>
                          </td>
                        )
                      }
                      return <td key={col.key}>{renderActions(row)}</td>
                    })}
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </div>

      <div className="od-ov-pagination">
        <div className="od-ov-pagination-left">
          <span>共 <strong>{total}</strong> 条</span>
          <select
            className="od-ov-page-size"
            value={pageSize}
            onChange={e => setPageSize(Number(e.target.value))}
            aria-label="每页条数"
          >
            {[10, 20, 50].map(size => <option key={size} value={size}>{size} 条/页</option>)}
          </select>
        </div>
        <div className="od-ov-pagination-right">
          <button
            type="button"
            className="od-ov-page-btn"
            onClick={() => setPage(1)}
            disabled={safePage <= 1}
            aria-label="首页"
          >
            <i className="fa-solid fa-angles-left" aria-hidden="true" />
          </button>
          <button
            type="button"
            className="od-ov-page-btn"
            onClick={() => setPage(p => Math.max(1, p - 1))}
            disabled={safePage <= 1}
            aria-label="上一页"
          >
            <i className="fa-solid fa-angle-left" aria-hidden="true" />
          </button>
          <span className="od-ov-page-info">{safePage} / {totalPages}</span>
          <button
            type="button"
            className="od-ov-page-btn"
            onClick={() => setPage(p => Math.min(totalPages, p + 1))}
            disabled={safePage >= totalPages}
            aria-label="下一页"
          >
            <i className="fa-solid fa-angle-right" aria-hidden="true" />
          </button>
          <button
            type="button"
            className="od-ov-page-btn"
            onClick={() => setPage(totalPages)}
            disabled={safePage >= totalPages}
            aria-label="末页"
          >
            <i className="fa-solid fa-angles-right" aria-hidden="true" />
          </button>
        </div>
      </div>
    </>
  )
}
