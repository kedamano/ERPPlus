import api from '../../utils/api'
import {
  Kpi, Section, Badge, useLoad, ErrorBox, Table,
  UNIT_TYPES, SEVERITY_META,
} from './shared'

const INDUSTRY_LABELS = {
  manufacturing: '制造业',
  retail: '零售业',
  technology: '科技',
  finance: '金融',
  healthcare: '医疗健康',
  education: '教育',
  services: '服务业',
}

export default function InsightsModule() {
  const insights = useLoad(() => api.get('/org-dev/insights'))
  const benchmarks = useLoad(() => api.get('/org-dev/external/benchmarks'))
  const diagnostics = useLoad(() => api.get('/org-dev/external/diagnostics'))

  const m = insights.data || {}
  const b = benchmarks.data || {}
  const d = diagnostics.data || {}
  const distribution = Object.entries(m.unit_distribution || {})
  const maxDist = Math.max(1, ...distribution.map(([, v]) => Number(v) || 0))
  const headcountByUnit = m.headcount_by_unit || []
  const maxHeadcount = Math.max(1, ...headcountByUnit.map(u => Math.max(Number(u.approved) || 0, Number(u.used) || 0)))
  const benchmarkRows = b.rows || []
  const findings = d.findings || []

  return (
    <div className="fs-module">
      <div className="fs-kpi-grid">
        <Kpi label="组织健康度" value={d.score ?? '-'} hint={`等级 ${d.grade || '-'} · 发现 ${d.total ?? 0} 项`} icon="fa-solid fa-heart-pulse" tone={d.grade === 'A' ? 'success' : d.grade === 'B' ? 'info' : 'warning'} />
        <Kpi label="平均管理幅度" value={m.matrix?.avg_span_of_control ?? 0} hint={`最大 ${m.matrix?.max_span_of_control ?? 0} 人`} icon="fa-solid fa-sitemap" tone="info" />
        <Kpi label="矩阵化程度" value={`${m.matrix?.matrix_ratio ?? 0}%`} hint={`双线汇报 ${m.matrix?.dual_reporting_users ?? 0} 人`} icon="fa-solid fa-network-wired" tone="success" />
        <Kpi label="编制利用率" value={`${m.headcount?.utilization ?? 0}%`} hint={`已用 ${m.headcount?.used ?? 0} / 批准 ${m.headcount?.approved ?? 0}`} icon="fa-solid fa-gauge-high" tone={m.headcount?.over_limit_units ? 'danger' : 'warning'} />
      </div>

      {insights.error ? <ErrorBox error={insights.error} onRetry={insights.reload} updatedAt={insights.updatedAt} /> : null}

      <div className="fs-two-col">
        <Section title="组织类型分布" subtitle={`共 ${m.total_units ?? 0} 个组织单元 · 层级 ${m.org_depth ?? 0} 层`}>
          {distribution.length === 0 ? <div className="fs-empty" role="status"><i className="fa-solid fa-inbox" /><span>暂无组织数据</span></div> : (
            <div className="od-bars">
              {distribution.map(([type, count]) => (
                <div className="od-bar-row" key={type}>
                  <span>{(UNIT_TYPES[type] || {}).label || type}</span>
                  <div className="od-bar-track"><div className="od-bar-fill" style={{ width: `${(count / maxDist) * 100}%` }} /></div>
                  <span>{count} 个</span>
                </div>
              ))}
            </div>
          )}
        </Section>

        <Section title="编制使用 TOP 组织" subtitle="按已用编制排序">
          {headcountByUnit.length === 0 ? <div className="fs-empty" role="status"><i className="fa-solid fa-inbox" /><span>暂无编制数据</span></div> : (
            <div className="od-bars">
              {headcountByUnit.map(u => (
                <div className="od-bar-row" key={u.org_unit_id}>
                  <span title={u.name}>{u.name}</span>
                  <div className="od-bar-track">
                    <div className={`od-bar-fill ${u.over_limit ? 'danger' : ''}`.trim()} style={{ width: `${((u.used ?? 0) / maxHeadcount) * 100}%` }} />
                  </div>
                  <span>{u.used ?? 0}/{u.approved ?? 0}</span>
                </div>
              ))}
            </div>
          )}
        </Section>
      </div>

      <Section title="组织健康预警" subtitle={`共 ${(m.alerts || []).length} 项预警`}>
        {(m.alerts || []).length === 0 ? <div className="fs-empty" role="status"><i className="fa-solid fa-circle-check" /><span>暂无组织预警</span></div> : (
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

      <Section
        title="行业对标"
        subtitle={`行业：${INDUSTRY_LABELS[b.industry] || b.industry || '制造业'} · 基准来源：系统内置行业基准 · 范围：当前组织 · 优于基准 ${b.summary?.above ?? 0}/${b.summary?.total ?? 0} 项 · 对标得分 ${b.summary?.score ?? 0}`}
      >
        {benchmarks.error ? <ErrorBox error={benchmarks.error} onRetry={benchmarks.reload} updatedAt={benchmarks.updatedAt} /> : (
          <Table
            loading={benchmarks.loading}
            rows={benchmarkRows}
            empty="暂无行业基准数据，当前不可比较"
            columns={[
              { key: 'label', title: '指标', render: r => <div><div style={{ fontWeight: 600 }}>{r.label}</div><div className="fs-muted">{r.suggestion}</div></div> },
              { key: 'value', title: '本组织', align: 'right', render: r => `${r.value ?? 0}${r.unit || ''}` },
              { key: 'benchmark', title: '行业基准', align: 'right', render: r => `${r.benchmark ?? 0}${r.unit || ''}` },
              { key: 'gap', title: '差距', align: 'right', render: r => <span style={{ color: r.rating === 'above' ? 'var(--success)' : 'var(--danger)' }}>{r.gap > 0 ? `+${r.gap}` : (r.gap ?? 0)}{r.unit || ''}</span> },
              { key: 'rating', title: '评价', width: 90, render: r => <Badge tone={r.rating === 'above' ? 'success' : 'warning'}>{r.rating === 'above' ? '优于基准' : '低于基准'}</Badge> },
            ]}
          />
        )}
      </Section>

      <Section
        title="组织诊断"
        subtitle={`健康度得分 ${d.score ?? '-'} · 等级 ${d.grade || '-'} · 共 ${d.total ?? 0} 项发现`}
        actions={<button type="button" className="btn btn-secondary btn-sm" onClick={diagnostics.reload}><i className="fa-solid fa-rotate-right" /> 重新诊断</button>}
      >
        {diagnostics.error ? <ErrorBox error={diagnostics.error} onRetry={diagnostics.reload} updatedAt={diagnostics.updatedAt} /> : diagnostics.loading ? (
          <div className="fs-loading" role="status"><div className="spinner" /><span>诊断中...</span></div>
        ) : findings.length === 0 ? <div className="fs-empty" role="status"><i className="fa-solid fa-circle-check" /><span>未发现组织问题</span></div> : (
          <div className="od-alert-list">
            {findings.map(f => {
              const sev = SEVERITY_META[f.severity] || { label: f.severity, tone: 'neutral' }
              return (
                <div key={f.code} className={`od-alert-item ${f.severity}`.trim()}>
                  <span className="od-alert-icon"><i className="fa-solid fa-stethoscope" aria-hidden="true" /></span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="od-alert-title">
                      {f.title}
                      <span style={{ marginLeft: 8 }}><Badge tone={sev.tone}>{sev.label}</Badge></span>
                    </div>
                    <div className="od-alert-detail">{f.detail}</div>
                    <div className="fs-muted" style={{ marginTop: 4 }}><i className="fa-solid fa-lightbulb" /> 建议：{f.suggestion || '-'}</div>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </Section>
    </div>
  )
}
