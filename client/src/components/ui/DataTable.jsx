import { useMemo, useState } from 'react'
import Pagination from '../Pagination'
import { TableSkeleton, EmptyState, ErrorState } from './StateView'
import { useAuth } from '../../context/AuthContext'
import { hasPermission, parsePermissions } from '../../utils/permissions'
import './ui.css'

/**
 * 通用数据表格。
 *
 * 取代各业务页里重复的 card > table-wrap > table > Pagination 结构，
 * 并把三态（加载/错误/空）收进组件内部，页面只声明列与数据。
 *
 * 列定义：
 *   { key, title, width, align, className, render(row, index), value(row), sortable, sortValue(row), permission, hidden }
 * - permission：当前用户无该模块权限时整列隐藏（权限列）
 * - sortable：点击表头排序。注意仅对“当前页数据”排序；
 *   服务端排序需传 onSortChange（预留），分页场景下建议由后端排序。
 *
 * @param {object} props
 * @param {Array} props.columns 列定义
 * @param {Array} props.rows 数据
 * @param {string|Function} [props.rowKey='id'] 行主键
 * @param {boolean} [props.loading] 加载态
 * @param {object|string} [props.error] 错误态（对象取 error/message 字段）
 * @param {Function} [props.onRetry] 错误态重试
 * @param {object} [props.empty] 空态配置 { icon, title, hint, action }
 * @param {object} [props.pagination] { page, limit, total, totalPages, onChange }
 * @param {Function} [props.onRowClick] 行点击
 * @param {boolean} [props.card=true] 是否包一层 .card
 */
export default function DataTable({
  columns = [],
  rows = [],
  rowKey = 'id',
  loading = false,
  error = null,
  onRetry,
  empty,
  pagination,
  onRowClick,
  rowClassName,
  className = '',
  caption,
  card = true,
}) {
  const { user } = useAuth()
  const perms = useMemo(() => parsePermissions(user?.permissions), [user?.permissions])
  const safeColumns = useMemo(() => (Array.isArray(columns) ? columns : []), [columns])
  const safeRows = useMemo(() => (Array.isArray(rows) ? rows : []), [rows])

  const visibleColumns = useMemo(
    () => safeColumns.filter(col => !col.hidden && (!col.permission || hasPermission(perms, col.permission))),
    [safeColumns, perms]
  )

  const [sort, setSort] = useState(null)

  const sortedRows = useMemo(() => {
    if (!sort) return safeRows
    const col = visibleColumns.find(c => c.key === sort.key)
    if (!col || !col.sortable) return safeRows
    const accessor = col.sortValue || ((row) => row[col.key])
    const factor = sort.dir === 'asc' ? 1 : -1
    return [...safeRows].sort((a, b) => {
      const va = accessor(a)
      const vb = accessor(b)
      if (va === vb) return 0
      if (va === null || va === undefined || va === '') return 1
      if (vb === null || vb === undefined || vb === '') return -1
      if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * factor
      return String(va).localeCompare(String(vb), 'zh-CN') * factor
    })
  }, [safeRows, sort, visibleColumns])

  const toggleSort = (key) => {
    setSort(prev => {
      if (!prev || prev.key !== key) return { key, dir: 'asc' }
      if (prev.dir === 'asc') return { key, dir: 'desc' }
      return null
    })
  }

  const keyOf = (row, index) => (typeof rowKey === 'function' ? rowKey(row, index) : row?.[rowKey] ?? index)
  const colCount = Math.max(visibleColumns.length, 1)

  const body = () => {
    if (loading) return <TableSkeleton columns={colCount} rows={5} />
    if (error) {
      return (
        <ErrorState
          message={typeof error === 'string' ? error : error.error || error.message || '加载失败'}
          onRetry={onRetry}
        />
      )
    }
    if (!sortedRows.length) {
      return (
        <EmptyState
          icon={empty?.icon}
          title={empty?.title || '暂无数据'}
          hint={empty?.hint}
          action={empty?.action}
        />
      )
    }
    return (
      <>
        <div className="table-wrap">
          <table>
            {caption ? <caption className="table-caption">{caption}</caption> : null}
            <thead>
              <tr>
                {visibleColumns.map(col => {
                  const active = sort?.key === col.key
                  return (
                    <th
                      key={col.key}
                      scope="col"
                      style={{ width: col.width, textAlign: col.align }}
                      aria-sort={col.sortable ? (active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none') : undefined}
                    >
                      {col.sortable ? (
                        <button
                          type="button"
                          className={`th-sort ${active ? 'active' : ''}`}
                          onClick={() => toggleSort(col.key)}
                          title="对当前页数据排序"
                        >
                          {col.title}
                          <i
                            className={`fa-solid ${active && sort.dir === 'desc' ? 'fa-sort-down' : active ? 'fa-sort-up' : 'fa-sort'} th-sort-icon`}
                            aria-hidden="true"
                          />
                        </button>
                      ) : col.title}
                    </th>
                  )
                })}
              </tr>
            </thead>
            <tbody>
              {sortedRows.map((row, index) => (
                <tr
                  key={keyOf(row, index)}
                  onClick={onRowClick ? () => onRowClick(row, index) : undefined}
                  className={[
                    onRowClick ? 'row-clickable' : '',
                    typeof rowClassName === 'function' ? rowClassName(row, index) : rowClassName || '',
                  ].filter(Boolean).join(' ') || undefined}
                >
                  {visibleColumns.map(col => {
                    const content = col.render
                      ? col.render(row, index)
                      : col.value
                        ? col.value(row)
                        : row[col.key]
                    return (
                      <td
                        key={col.key}
                        style={{ textAlign: col.align }}
                        className={typeof col.className === 'function' ? col.className(row) : col.className}
                      >
                        {content === undefined || content === null || content === '' ? '-' : content}
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {pagination && pagination.total > 0 ? (
          <div className="table-footer">
            <Pagination
              total={pagination.total}
              page={pagination.page}
              limit={pagination.limit}
              totalPages={pagination.totalPages || Math.ceil(pagination.total / (pagination.limit || 20))}
              onChange={pagination.onChange}
            />
          </div>
        ) : null}
      </>
    )
  }

  const content = <div className="card-body" style={{ padding: 0 }}>{body()}</div>
  return card ? <div className={`card ${className}`.trim()}>{content}</div> : content
}
