import { useState } from 'react'
import api from '../../utils/api'
import { notifyError, notifySuccess } from '../../utils/feedback'
import {
  Kpi, Section, Badge, useLoad, ErrorBox, Table, Empty,
  UNIT_TYPES, STATUS_META, useCanManage, HistoryList,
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
          <span><i className="fa-solid fa-user-group" /> {node.used_headcount ?? 0}/{node.approved_headcount ?? 0}</span>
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

function ChartNode({ node }) {
  const meta = UNIT_TYPES[node.unit_type] || { label: node.unit_type, tone: 'neutral', icon: 'fa-solid fa-circle-nodes' }
  return (
    <div className="od-tree-node">
      <div className="od-chart-card">
        <div className="od-chart-head">
          <span className="od-tree-icon"><i className={meta.icon} aria-hidden="true" /></span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <h4>{node.name}</h4>
            <div className="fs-muted">{node.code}{node.leader_name ? ` · ${node.leader_name}` : ''}</div>
          </div>
          <Badge tone={meta.tone}>{meta.label}</Badge>
        </div>
        {(node.positions || []).length ? (
          <div className="od-chart-positions">
            {node.positions.map(p => (
              <div className="od-chart-position" key={p.id}>
                <span>{p.name}</span>
                <span>{p.headcount_limit ?? 0} 编</span>
              </div>
            ))}
          </div>
        ) : <span className="fs-muted">暂无岗位</span>}
      </div>
      {node.children?.length ? (
        <div className="od-tree-children">
          {node.children.map(child => <ChartNode key={child.id} node={child} />)}
        </div>
      ) : null}
    </div>
  )
}

export default function OrgOverviewModule() {
  const canManage = useCanManage()
  const [selectedId, setSelectedId] = useState('')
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
  const chartRoots = chart.data?.data || []
  const historyRows = history.data?.data || []
  const d = detail.data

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
                <div className="od-detail-item"><span>编制使用</span><strong>{d.headcount ? `${d.headcount.used_headcount}/${d.headcount.approved_headcount}（${d.headcount.usage_rate}%）` : '-'}</strong></div>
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
                  { key: 'assignment_type', title: '任职类型', render: r => r.assignment_type },
                  { key: 'is_primary', title: '主岗', render: r => r.is_primary ? <Badge tone="primary">主岗</Badge> : <Badge tone="neutral">兼任</Badge> },
                  { key: 'allocation_pct', title: '分配比例', align: 'right', render: r => `${r.allocation_pct}%` },
                ]}
              />
              <h4 className="fs-detail-subtitle">变更历史</h4>
              <HistoryList rows={d.history || []} canManage={canManage} onRestore={restore} />
            </>
          ) : null}
        </Section>
      ) : null}

      <Section title="组织架构图" subtitle="按层级展示组织与岗位编制">
        {chart.error ? <ErrorBox error={chart.error} onRetry={chart.reload} /> : chart.loading ? (
          <div className="fs-loading" role="status"><div className="spinner" /><span>加载架构图...</span></div>
        ) : chartRoots.length === 0 ? <Empty text="暂无组织数据" /> : (
          <div className="od-tree">
            {chartRoots.map(root => <ChartNode key={root.id} node={root} />)}
          </div>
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
          {history.error ? <ErrorBox error={history.error} onRetry={history.reload} /> : (
            <HistoryList rows={historyRows} canManage={canManage} onRestore={restore} />
          )}
        </Section>
      </div>
    </div>
  )
}
