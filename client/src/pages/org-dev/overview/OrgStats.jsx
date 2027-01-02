import { ErrorBox } from '../shared'

const STATS = [
  { key: 'total', label: '组织单元总数', icon: 'fa-solid fa-sitemap', tone: 'indigo' },
  { key: 'admin', label: '行政组织', icon: 'fa-solid fa-building-columns', tone: 'teal' },
  { key: 'teams', label: '项目团队 / 工作组', icon: 'fa-solid fa-people-group', tone: 'purple' },
  { key: 'matrix', label: '矩阵任职人数', icon: 'fa-solid fa-network-wired', tone: 'orange' },
]

export default function OrgStats({ data, loading, error, onRetry }) {
  const m = data || {}
  const values = {
    total: {
      value: m.total_units ?? 0,
      hint: `在用 ${m.active_units ?? 0} · 层级 ${m.org_depth ?? 0} 层`,
    },
    admin: {
      value: m.admin_units ?? 0,
      hint: '集团 / 公司 / 分公司 / 部门',
    },
    teams: {
      value: `${m.project_teams ?? 0} / ${m.work_groups ?? 0}`,
      hint: '跨部门矩阵协同组织',
    },
    matrix: {
      value: m.matrix?.active_users ?? 0,
      hint: `任职 ${m.matrix?.assignments ?? 0} 条 · 汇报 ${m.matrix?.relations ?? 0} 条`,
    },
  }

  return (
    <section className="od-ov-stats" aria-label="组织发展核心指标">
      {error ? <div className="od-ov-stats-error"><ErrorBox error={error} onRetry={onRetry} /></div> : null}
      {STATS.map(stat => {
        const item = values[stat.key]
        return (
          <div className="od-ov-stat" key={stat.key}>
            <span className={`od-ov-stat-icon ${stat.tone}`}>
              <i className={stat.icon} aria-hidden="true" />
            </span>
            <div className="od-ov-stat-main">
              <div className="od-ov-stat-label">{stat.label}</div>
              {loading && !data ? (
                <>
                  <div className="od-ov-skeleton od-ov-stat-skeleton-value" />
                  <div className="od-ov-skeleton od-ov-stat-skeleton-hint" />
                </>
              ) : (
                <>
                  <div className="od-ov-stat-value">{item.value}</div>
                  <div className="od-ov-stat-hint" title={item.hint}>{item.hint}</div>
                </>
              )}
            </div>
          </div>
        )
      })}
    </section>
  )
}
