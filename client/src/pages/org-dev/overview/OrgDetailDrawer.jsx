import {
  ASSIGNMENT_TYPES, Badge, Empty, ErrorBox, HistoryList, STATUS_META, Table, UNIT_TYPES,
} from '../shared'
import OrgDrawer from './OrgDrawer'

function InfoItem({ label, children }) {
  return (
    <div className="od-ov-detail-item">
      <span>{label}</span>
      <strong>{children ?? '-'}</strong>
    </div>
  )
}

export default function OrgDetailDrawer({
  open,
  unit,
  detail,
  loading = false,
  error,
  onRetry,
  canManageOverview = false,
  canEdit = false,
  canAddChild = false,
  onClose,
  onEdit,
  onAddChild,
  onRestore,
  onSelectNode,
}) {
  if (!open || !unit) return null
  const d = detail || unit
  const meta = UNIT_TYPES[d.unit_type] || { label: d.unit_type }
  const status = STATUS_META[d.status] || { label: d.status }
  const headcount = d.headcount || null
  const positions = d.positions || []
  const assignments = d.assignments || []
  const children = d.children || unit.children || []
  const history = d.history || []
  const approved = headcount?.approved_headcount ?? 0
  const used = headcount?.used_headcount ?? 0
  const available = headcount?.available_headcount ?? (approved - used)
  const usageRate = headcount?.usage_rate ?? (approved > 0 ? Math.round((used / approved) * 100) : 0)
  const overLimit = headcount?.over_limit ?? (approved > 0 && used > approved)
  const progressTone = overLimit ? 'danger' : usageRate >= 80 ? 'warning' : ''

  const footer = (
    <>
      {canEdit ? (
        <button type="button" className="btn btn-secondary od-ov-btn" onClick={() => onEdit?.(unit)}>
          <i className="fa-solid fa-pen" aria-hidden="true" /> 编辑组织
        </button>
      ) : null}
      {canAddChild ? (
        <button type="button" className="btn btn-secondary od-ov-btn" onClick={() => onAddChild?.(unit)}>
          <i className="fa-solid fa-plus" aria-hidden="true" /> 新增下级
        </button>
      ) : null}
      <button type="button" className="btn btn-primary od-ov-btn" onClick={onClose}>关闭</button>
    </>
  )

  return (
    <OrgDrawer
      open={open}
      title={`组织详情 · ${d.name}`}
      subtitle={`${d.code || '-'} · ${d.path || ''}`}
      width={660}
      onClose={onClose}
      footer={footer}
    >
      {error ? (
        <ErrorBox error={error} onRetry={onRetry} />
      ) : loading && !detail ? (
        <div className="od-ov-detail-skeleton" aria-label="加载组织详情">
          <div className="od-ov-skeleton" style={{ width: 220, height: 22 }} />
          <div className="od-ov-skeleton" style={{ width: '100%', height: 96 }} />
          <div className="od-ov-skeleton" style={{ width: '100%', height: 140 }} />
          <div className="od-ov-skeleton" style={{ width: '100%', height: 120 }} />
        </div>
      ) : (
        <>
          <section className="od-ov-detail-section">
            <h4><i className="fa-solid fa-circle-info" aria-hidden="true" /> 基本信息</h4>
            <div className="od-ov-detail-grid">
              <InfoItem label="组织名称">{d.name}</InfoItem>
              <InfoItem label="组织编码">{d.code}</InfoItem>
              <InfoItem label="组织类型">
                <span className={`od-ov-type-tag od-ov-type-${d.unit_type}`}>{meta.label}</span>
              </InfoItem>
              <InfoItem label="状态">
                <span className={`od-ov-status ${d.status === 'active' ? '' : 'inactive'}`.trim()}>
                  <span className="od-ov-status-dot" aria-hidden="true" />
                  {status.label}
                </span>
              </InfoItem>
              <InfoItem label="生效日期">{d.effective_from || '-'}</InfoItem>
              <InfoItem label="失效日期">{d.effective_to || '-'}</InfoItem>
              <div className="od-ov-detail-item od-ov-detail-full">
                <span>组织描述</span>
                <strong>{d.description || '-'}</strong>
              </div>
            </div>
          </section>

          <section className="od-ov-detail-section">
            <h4><i className="fa-solid fa-sliders" aria-hidden="true" /> 组织属性</h4>
            <div className="od-ov-detail-grid">
              <InfoItem label="成本中心">{d.cost_center || '-'}</InfoItem>
              <InfoItem label="法人主体">{d.legal_entity_name || '-'}</InfoItem>
              <InfoItem label="关联部门">{d.department_name || '-'}</InfoItem>
              <InfoItem label="组织层级">{d.level ?? '-'}</InfoItem>
              <InfoItem label="排序">{d.sort_order ?? 0}</InfoItem>
              <InfoItem label="组织路径">{d.path || '-'}</InfoItem>
            </div>
          </section>

          <section className="od-ov-detail-section">
            <h4><i className="fa-solid fa-sitemap" aria-hidden="true" /> 上下级关系</h4>
            <div className="od-ov-detail-grid">
              <InfoItem label="上级组织">{d.parent_name || '无（顶级组织）'}</InfoItem>
              <InfoItem label="直属下级">{children.length}</InfoItem>
            </div>
            {children.length > 0 ? (
              <div className="od-ov-detail-chips">
                {children.map(child => (
                  <button
                    type="button"
                    className="od-ov-chip"
                    key={child.id}
                    onClick={() => { onSelectNode?.(child.id); onClose?.() }}
                    title={`查看 ${child.name}`}
                  >
                    <i className={(UNIT_TYPES[child.unit_type] || {}).icon || 'fa-solid fa-circle-nodes'} aria-hidden="true" />
                    {child.name}
                  </button>
                ))}
              </div>
            ) : <span className="od-ov-muted">暂无下级组织</span>}
          </section>

          <section className="od-ov-detail-section">
            <h4><i className="fa-solid fa-user-tie" aria-hidden="true" /> 负责人信息</h4>
            <div className="od-ov-detail-grid">
              <InfoItem label="负责人">{d.leader_name || '未指定'}</InfoItem>
              <InfoItem label="负责人 ID">{d.leader_id || '-'}</InfoItem>
              <InfoItem label="管理范围">{children.length} 个直属下级</InfoItem>
              <InfoItem label="组织状态">{status.label}</InfoItem>
            </div>
          </section>

          <section className="od-ov-detail-section">
            <h4><i className="fa-solid fa-gauge-high" aria-hidden="true" /> 岗位与编制</h4>
            <div className="od-ov-headcount-cards">
              <div className="od-ov-headcount-card"><span>批准编制</span><strong>{approved > 0 ? approved : '未编制'}</strong></div>
              <div className="od-ov-headcount-card"><span>已用编制</span><strong>{used}</strong></div>
              <div className="od-ov-headcount-card"><span>可用编制</span><strong>{approved > 0 ? available : '-'}</strong></div>
              <div className="od-ov-headcount-card"><span>使用率</span><strong>{approved > 0 ? `${usageRate}%` : '-'}</strong></div>
            </div>
            {approved > 0 ? (
              <div className="od-ov-headcount-progress">
                <span className={progressTone} style={{ width: `${Math.min(100, Math.max(0, usageRate))}%` }} />
              </div>
            ) : null}
            <Table
              rows={positions}
              empty="暂无岗位"
              columns={[
                { key: 'code', title: '岗位编码', width: 120 },
                { key: 'name', title: '岗位名称' },
                { key: 'job_position_name', title: '对应职位' },
                { key: 'headcount_limit', title: '编制', align: 'right' },
                {
                  key: 'status',
                  title: '状态',
                  render: r => (
                    <Badge tone={(STATUS_META[r.status] || {}).tone || 'neutral'}>
                      {(STATUS_META[r.status] || {}).label || r.status}
                    </Badge>
                  ),
                },
              ]}
            />
          </section>

          <section className="od-ov-detail-section">
            <h4><i className="fa-solid fa-users" aria-hidden="true" /> 任职信息</h4>
            <Table
              rows={assignments}
              empty="暂无任职"
              columns={[
                { key: 'user_name', title: '姓名' },
                { key: 'position_name', title: '岗位' },
                {
                  key: 'assignment_type',
                  title: '任职类型',
                  render: r => {
                    const assignmentMeta = ASSIGNMENT_TYPES[r.assignment_type] || { label: r.assignment_type, tone: 'neutral' }
                    return <Badge tone={assignmentMeta.tone}>{assignmentMeta.label}</Badge>
                  },
                },
                {
                  key: 'is_primary',
                  title: '主岗',
                  render: r => r.is_primary ? <Badge tone="primary">主岗</Badge> : <Badge tone="neutral">兼任</Badge>,
                },
                { key: 'allocation_pct', title: '分配比例', align: 'right', render: r => `${r.allocation_pct ?? 0}%` },
              ]}
            />
          </section>

          <section className="od-ov-detail-section">
            <h4><i className="fa-solid fa-clock-rotate-left" aria-hidden="true" /> 历史变更</h4>
            {history.length > 0 ? (
              <HistoryList rows={history} canManage={canManageOverview} onRestore={onRestore} />
            ) : <Empty text="暂无变更记录" icon="fa-solid fa-clock-rotate-left" />}
          </section>
        </>
      )}
    </OrgDrawer>
  )
}
