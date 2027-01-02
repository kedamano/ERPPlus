import { UNIT_TYPES, STATUS_META } from '../shared'
import ActionMenu from './ActionMenu'

export default function OrgInfoHeader({
  selectedNode,
  path = [],
  detail,
  loading = false,
  canEdit = false,
  canAddChild = false,
  onSelectNode,
  onOpenDetail,
  onEdit,
  onAddChild,
  onToggleStatus,
  onDelete,
}) {
  if (!selectedNode) {
    return (
      <div className="od-ov-info">
        <div className="od-ov-info-main">
          {loading ? (
            <div className="od-ov-info-skeleton">
              <div className="od-ov-skeleton" style={{ width: 180, height: 22 }} />
              <div className="od-ov-skeleton" style={{ width: 320, height: 14 }} />
              <div className="od-ov-skeleton" style={{ width: 260, height: 14 }} />
            </div>
          ) : (
            <div className="od-ov-info-placeholder">请选择左侧组织查看详情</div>
          )}
        </div>
      </div>
    )
  }

  const meta = UNIT_TYPES[selectedNode.unit_type] || { label: selectedNode.unit_type, tone: 'neutral' }
  const status = STATUS_META[selectedNode.status] || { label: selectedNode.status, tone: 'neutral' }
  const headcount = detail?.headcount || null
  const used = headcount?.used_headcount ?? selectedNode.headcount_used ?? selectedNode.used_headcount ?? 0
  const approved = headcount?.approved_headcount ?? selectedNode.headcount_approved ?? selectedNode.approved_headcount ?? 0
  const childrenCount = selectedNode.children_count ?? selectedNode.children?.length ?? 0
  const isActive = selectedNode.status === 'active'
  const moreItems = []
  if (canAddChild) {
    moreItems.push({
      key: 'add-child',
      label: '新增下级',
      icon: 'fa-solid fa-plus',
      onClick: () => onAddChild?.(selectedNode),
    })
  }
  if (canEdit) {
    moreItems.push({
      key: 'toggle',
      label: isActive ? '停用组织' : '启用组织',
      icon: isActive ? 'fa-solid fa-ban' : 'fa-solid fa-circle-check',
      onClick: () => onToggleStatus?.(selectedNode),
    })
    moreItems.push({
      key: 'delete',
      label: '删除组织',
      icon: 'fa-solid fa-trash-can',
      danger: true,
      onClick: () => onDelete?.(selectedNode),
    })
  }

  return (
    <div className="od-ov-info">
      <div className="od-ov-info-main">
        <div className="od-ov-info-title-row">
          <h2 className="od-ov-info-name">{selectedNode.name}</h2>
          <span className={`od-ov-type-tag od-ov-type-${selectedNode.unit_type}`}>{meta.label}</span>
          <span className={`od-ov-status ${isActive ? '' : 'inactive'}`.trim()}>
            <span className="od-ov-status-dot" aria-hidden="true" />
            {status.label}
          </span>
        </div>

        <nav className="od-ov-info-path" aria-label="组织路径">
          {path.map((node, index) => (
            <span className="od-ov-info-path-item" key={node.id}>
              {index > 0 ? <span className="od-ov-info-path-sep" aria-hidden="true">/</span> : null}
              <button
                type="button"
                className={`od-ov-info-path-btn ${node.id === selectedNode.id ? 'current' : ''}`.trim()}
                onClick={() => onSelectNode?.(node.id)}
                title={node.name}
              >
                {node.name}
              </button>
            </span>
          ))}
        </nav>

        <div className="od-ov-info-meta">
          <span>组织编码：<strong>{selectedNode.code || '-'}</strong></span>
          <span>负责人：<strong>{selectedNode.leader_name || '未指定'}</strong></span>
          <span>直属下级：<strong>{childrenCount}</strong></span>
          <span>实有人数/编制：<strong>{approved > 0 ? `${used}/${approved}` : `${used}/—（未编制）`}</strong></span>
        </div>
      </div>

      <div className="od-ov-info-actions">
        <button type="button" className="btn btn-secondary od-ov-btn" onClick={onOpenDetail}>
          <i className="fa-solid fa-eye" aria-hidden="true" /> 查看详情
        </button>
        {canEdit ? (
          <button type="button" className="btn btn-secondary od-ov-btn" onClick={() => onEdit?.(selectedNode)}>
            <i className="fa-solid fa-pen" aria-hidden="true" /> 编辑组织
          </button>
        ) : null}
        {moreItems.length ? (
          <ActionMenu
            items={moreItems}
            label="更多"
            buttonClassName="od-ov-info-more"
          />
        ) : null}
      </div>
    </div>
  )
}
