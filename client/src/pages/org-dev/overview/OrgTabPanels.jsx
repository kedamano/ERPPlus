import {
  ASSIGNMENT_TYPES, Badge, Empty, ErrorBox, HistoryList, STATUS_META, Table,
} from '../shared'

function PanelLoading({ label }) {
  return (
    <div className="od-ov-panel-skeleton" aria-label={label}>
      <div className="od-ov-skeleton" style={{ width: 180, height: 18 }} />
      <div className="od-ov-skeleton" style={{ width: '100%', height: 44 }} />
      <div className="od-ov-skeleton" style={{ width: '100%', height: 44 }} />
      <div className="od-ov-skeleton" style={{ width: '100%', height: 44 }} />
    </div>
  )
}

export function PositionsPanel({ detail, loading, error, onRetry }) {
  if (error) return <ErrorBox error={error} onRetry={onRetry} />
  if (loading && !detail) return <PanelLoading label="加载岗位信息" />
  const positions = detail?.positions || []
  if (positions.length === 0) return <Empty text="暂无岗位" icon="fa-solid fa-id-badge" />
  return (
    <Table
      rows={positions}
      empty="暂无岗位"
      columns={[
        { key: 'code', title: '岗位编码', width: 130 },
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
  )
}

export function AssignmentsPanel({ detail, loading, error, onRetry }) {
  if (error) return <ErrorBox error={error} onRetry={onRetry} />
  if (loading && !detail) return <PanelLoading label="加载任职人员" />
  const assignments = detail?.assignments || []
  if (assignments.length === 0) return <Empty text="暂无任职人员" icon="fa-solid fa-users" />
  return (
    <Table
      rows={assignments}
      empty="暂无任职人员"
      columns={[
        { key: 'user_name', title: '姓名' },
        { key: 'position_name', title: '岗位' },
        {
          key: 'assignment_type',
          title: '任职类型',
          render: r => {
            const meta = ASSIGNMENT_TYPES[r.assignment_type] || { label: r.assignment_type, tone: 'neutral' }
            return <Badge tone={meta.tone}>{meta.label}</Badge>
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
  )
}

export function HeadcountPanel({ detail, loading, error, onRetry }) {
  if (error) return <ErrorBox error={error} onRetry={onRetry} />
  if (loading && !detail) return <PanelLoading label="加载编制信息" />
  const headcount = detail?.headcount || null
  const approved = headcount?.approved_headcount ?? 0
  const planned = headcount?.planned_headcount ?? 0
  const used = headcount?.used_headcount ?? 0
  const available = headcount?.available_headcount ?? (approved - used)
  const usageRate = headcount?.usage_rate ?? (approved > 0 ? Math.round((used / approved) * 100) : 0)
  const overLimit = headcount?.over_limit ?? (approved > 0 && used > approved)
  const progressTone = overLimit ? 'danger' : usageRate >= 80 ? 'warning' : ''
  const rules = headcount?.rules || []
  const positions = detail?.positions || []

  if (!headcount) return <Empty text="暂无编制信息" icon="fa-solid fa-gauge-high" />

  return (
    <div className="od-ov-headcount-panel">
      <div className="od-ov-headcount-cards">
        <div className="od-ov-headcount-card"><span>计划编制</span><strong>{planned}</strong></div>
        <div className="od-ov-headcount-card"><span>批准编制</span><strong>{approved > 0 ? approved : '未编制'}</strong></div>
        <div className="od-ov-headcount-card"><span>已用编制</span><strong>{used}</strong></div>
        <div className="od-ov-headcount-card"><span>使用率</span><strong>{approved > 0 ? `${usageRate}%` : '-'}</strong></div>
      </div>
      {approved > 0 ? (
        <div className="od-ov-headcount-progress">
          <span className={progressTone} style={{ width: `${Math.min(100, Math.max(0, usageRate))}%` }} />
        </div>
      ) : null}
      <div className="od-ov-headcount-meta">
        <span>可用编制：<strong>{approved > 0 ? available : '-'}</strong></span>
        <span>计划状态：<Badge tone={(STATUS_META[headcount.plan_status] || {}).tone || 'neutral'}>{(STATUS_META[headcount.plan_status] || {}).label || headcount.plan_status || '未编制'}</Badge></span>
        {overLimit ? <Badge tone="danger">超编</Badge> : null}
      </div>
      {rules.length > 0 ? (
        <div className="od-ov-rules">
          {rules.map(rule => (
            <div className="od-ov-rule" key={rule.id}>
              <span>{rule.name}</span>
              <span className="od-ov-muted">上限 {rule.max_occupancy ?? '-'}</span>
            </div>
          ))}
        </div>
      ) : null}
      {positions.length > 0 ? (
        <Table
          rows={positions}
          empty="暂无岗位"
          columns={[
            { key: 'code', title: '岗位编码', width: 130 },
            { key: 'name', title: '岗位名称' },
            { key: 'headcount_limit', title: '岗位编制', align: 'right' },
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
      ) : null}
    </div>
  )
}

export function HistoryPanel({
  detail,
  historyRows = [],
  historyScope = 'selected',
  onHistoryScopeChange,
  canManageOverview = false,
  onRestore,
  loading = false,
  error,
  onRetry,
}) {
  if (error) return <ErrorBox error={error} onRetry={onRetry} />
  if (loading && historyRows.length === 0 && !detail) return <PanelLoading label="加载变更记录" />
  const rows = historyScope === 'selected' ? (detail?.history || []) : historyRows
  return (
    <div className="od-ov-history-panel">
      <div className="od-ov-history-toolbar">
        <div className="od-ov-segmented" role="group" aria-label="变更记录范围">
          <button
            type="button"
            className={historyScope === 'selected' ? 'active' : ''}
            onClick={() => onHistoryScopeChange?.('selected')}
          >
            当前组织
          </button>
          <button
            type="button"
            className={historyScope === 'all' ? 'active' : ''}
            onClick={() => onHistoryScopeChange?.('all')}
          >
            全部组织
          </button>
        </div>
        <span className="od-ov-muted">共 {rows.length} 条记录</span>
      </div>
      {rows.length > 0 ? (
        <HistoryList rows={rows} canManage={canManageOverview} onRestore={onRestore} />
      ) : (
        <Empty text={historyScope === 'selected' ? '当前组织暂无变更记录' : '暂无组织变更记录'} icon="fa-solid fa-clock-rotate-left" />
      )}
    </div>
  )
}
