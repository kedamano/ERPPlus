import { useRef, useState } from 'react'
import api from '../../utils/api'
import { notifyError } from '../../utils/feedback'
import {
  Kpi, Section, Badge, useLoad, ErrorBox, Table, SubTabs, Empty,
  ASSIGNMENT_TYPES, RELATION_TYPES, ROLE_LABELS, STATUS_META, HistoryList, formatDateTime,
} from './shared'
import { TextInput } from '../../components/ui/FormControls'

const SEARCH_GROUPS = [
  { key: 'units', label: '组织单元', icon: 'fa-solid fa-sitemap', render: item => `${item.name} · ${item.code}` },
  { key: 'positions', label: '岗位', icon: 'fa-solid fa-id-badge', render: item => `${item.name} · ${item.code}` },
  { key: 'job_positions', label: '职位', icon: 'fa-solid fa-briefcase', render: item => `${item.name} · ${item.level || '-'}` },
  { key: 'standard_positions', label: '标准岗位', icon: 'fa-solid fa-address-card', render: item => `${item.name} · ${item.category || '-'}` },
  { key: 'users', label: '人员', icon: 'fa-solid fa-user', render: item => `${item.full_name} · ${item.username}` },
  { key: 'templates', label: '样板间模板', icon: 'fa-solid fa-cubes', render: item => `${item.name} · ${item.code}` },
]

export default function WorkspaceModule() {
  const [tab, setTab] = useState('hrbp')
  const [query, setQuery] = useState('')
  const [searching, setSearching] = useState(false)
  const [searchResult, setSearchResult] = useState(null)
  const searchSeq = useRef(0)

  const hrbp = useLoad(() => api.get('/org-dev/workspace/hrbp'))
  const manager = useLoad(() => api.get('/org-dev/workspace/manager'))

  const h = hrbp.data || {}
  const mg = manager.data || {}
  const hOps = h.team_operations || {}
  const mOps = mg.team_operations || {}

  const runSearch = async (e) => {
    e?.preventDefault?.()
    const q = query.trim()
    if (!q) {
      searchSeq.current += 1
      setSearchResult(null)
      setSearching(false)
      return
    }
    const seq = ++searchSeq.current
    setSearching(true)
    try {
      const res = await api.get('/org-dev/search', { params: { q } })
      if (seq !== searchSeq.current) return
      setSearchResult(res)
    } catch (err) {
      if (seq === searchSeq.current) notifyError(err, '搜索失败')
    } finally {
      if (seq === searchSeq.current) setSearching(false)
    }
  }

  return (
    <div className="fs-module">
      <SubTabs
        active={tab}
        onChange={setTab}
        tabs={[
          { id: 'hrbp', label: 'HRBP 工作台', icon: 'fa-solid fa-user-shield' },
          { id: 'manager', label: '经理人工作台', icon: 'fa-solid fa-user-tie' },
          { id: 'self', label: '自助门户', icon: 'fa-solid fa-magnifying-glass' },
        ]}
      />

      {tab === 'hrbp' ? (
        <div className="fs-module">
          <div className="fs-kpi-grid">
            <Kpi label="管理组织" value={hOps.units ?? 0} hint={h.year ? `${h.year} 年度` : '当前年度'} icon="fa-solid fa-sitemap" />
            <Kpi label="编制使用" value={`${hOps.headcount_used ?? 0}/${hOps.headcount_approved ?? 0}`} hint="已用 / 批准编制" icon="fa-solid fa-gauge-high" tone="info" />
            <Kpi label="空缺岗位" value={hOps.open_positions ?? 0} hint="可启动招聘或内部调配" icon="fa-solid fa-user-slash" tone="warning" />
            <Kpi label="组织预警" value={hOps.alerts ?? 0} hint="需 HRBP 关注" icon="fa-solid fa-triangle-exclamation" tone={hOps.alerts ? 'danger' : 'success'} />
          </div>
          {hrbp.error ? <ErrorBox error={hrbp.error} onRetry={hrbp.reload} /> : null}
          <div className="fs-two-col">
            <Section title="团队运营" subtitle="按编制使用情况排序的重点组织">
              <Table
                loading={hrbp.loading}
                rows={h.team_units || []}
                empty="暂无团队数据"
                columns={[
                  { key: 'org_unit_name', title: '组织', render: r => <div><div style={{ fontWeight: 600 }}>{r.org_unit_name}</div><div className="fs-muted">{r.code}</div></div> },
                  { key: 'used_headcount', title: '已用/批准', align: 'right', render: r => `${r.used_headcount ?? 0}/${r.approved_headcount ?? 0}` },
                  { key: 'usage_rate', title: '使用率', align: 'right', render: r => `${r.usage_rate ?? 0}%` },
                  { key: 'status', title: '状态', width: 80, render: r => r.over_limit ? <Badge tone="danger">超编</Badge> : <Badge tone="success">正常</Badge> },
                ]}
              />
            </Section>
            <Section title="空缺岗位" subtitle="编制未满的在用岗位">
              <Table
                loading={hrbp.loading}
                rows={h.open_positions || []}
                empty="暂无空缺岗位"
                columns={[
                  { key: 'name', title: '岗位', render: r => <div><div style={{ fontWeight: 600 }}>{r.name}</div><div className="fs-muted">{r.code} · {r.org_unit_name || '-'}</div></div> },
                  { key: 'used', title: '在岗/编制', align: 'right', render: r => `${r.used ?? 0}/${r.headcount_limit ?? 0}` },
                ]}
              />
            </Section>
          </div>
          <Section title="矩阵任职动态" subtitle="最近的非行政任职记录">
            <Table
              loading={hrbp.loading}
              rows={h.matrix_assignments || []}
              empty="暂无矩阵任职"
              columns={[
                { key: 'user_name', title: '人员' },
                { key: 'org_unit_name', title: '任职组织' },
                { key: 'assignment_type', title: '类型', render: r => { const meta = ASSIGNMENT_TYPES[r.assignment_type] || { label: r.assignment_type, tone: 'neutral' }; return <Badge tone={meta.tone}>{meta.label}</Badge> } },
                { key: 'role', title: '角色', render: r => ROLE_LABELS[r.role] || r.role || '-' },
                { key: 'allocation_pct', title: '分配比例', align: 'right', render: r => `${r.allocation_pct ?? 0}%` },
              ]}
            />
          </Section>
          <Section title="最近组织变更" subtitle="组织单元、岗位、职位与编制变更">
            <HistoryList rows={h.recent_changes || []} />
          </Section>
        </div>
      ) : null}

      {tab === 'manager' ? (
        <div className="fs-module">
          <div className="od-role-card">
            <span className="od-role-avatar"><i className="fa-solid fa-user-tie" aria-hidden="true" /></span>
            <div style={{ flex: 1, minWidth: 180 }}>
              <h4>{mg.user?.full_name || mg.user?.username || '经理人'}</h4>
              <p>{mg.user?.email || '-'} · 经理人工作台</p>
            </div>
            <Badge tone="primary">经理人</Badge>
          </div>
          <div className="fs-kpi-grid">
            <Kpi label="团队成员" value={mOps.team_members ?? 0} hint={`任职 ${mOps.team_assignments ?? 0} 条`} icon="fa-solid fa-users" />
            <Kpi label="负责组织" value={mOps.led_units ?? 0} hint="我作为负责人的组织" icon="fa-solid fa-sitemap" tone="info" />
            <Kpi label="团队编制" value={`${mOps.headcount_used ?? 0}/${mOps.headcount_approved ?? 0}`} hint="已用 / 批准" icon="fa-solid fa-gauge-high" tone="success" />
            <Kpi label="空缺岗位" value={mOps.open_positions ?? 0} hint="团队待补岗位" icon="fa-solid fa-user-slash" tone="warning" />
          </div>
          {manager.error ? <ErrorBox error={manager.error} onRetry={manager.reload} /> : null}
          <div className="fs-two-col">
            <Section title="我的任职" subtitle="行政主岗与矩阵兼任">
              <Table
                loading={manager.loading}
                rows={mg.my_assignments || []}
                empty="暂无任职"
                columns={[
                  { key: 'org_unit_name', title: '组织', render: r => <div><div style={{ fontWeight: 600 }}>{r.org_unit_name}</div><div className="fs-muted">{r.position_name || '-'}</div></div> },
                  { key: 'assignment_type', title: '类型', render: r => { const meta = ASSIGNMENT_TYPES[r.assignment_type] || { label: r.assignment_type, tone: 'neutral' }; return <Badge tone={meta.tone}>{meta.label}</Badge> } },
                  { key: 'is_primary', title: '主岗', render: r => r.is_primary ? <Badge tone="primary">主岗</Badge> : <Badge tone="neutral">兼任</Badge> },
                  { key: 'allocation_pct', title: '比例', align: 'right', render: r => `${r.allocation_pct ?? 0}%` },
                ]}
              />
            </Section>
            <Section title="我的汇报关系" subtitle="实线 / 虚线 / 职能 / 项目汇报">
              <Table
                loading={manager.loading}
                rows={mg.my_relations || []}
                empty="暂无汇报关系"
                columns={[
                  { key: 'manager_name', title: '汇报对象' },
                  { key: 'relation_type', title: '类型', render: r => { const meta = RELATION_TYPES[r.relation_type] || { label: r.relation_type, tone: 'neutral' }; return <Badge tone={meta.tone}>{meta.label}</Badge> } },
                  { key: 'org_unit_name', title: '关联组织', render: r => r.org_unit_name || '-' },
                ]}
              />
            </Section>
          </div>
          <Section title="团队成员" subtitle="向我汇报或在我负责组织下的成员">
            <Table
              loading={manager.loading}
              rows={mg.team_members || []}
              empty="暂无团队成员"
              columns={[
                { key: 'user_name', title: '成员' },
                { key: 'org_unit_name', title: '组织' },
                { key: 'position_name', title: '岗位', render: r => r.position_name || '-' },
                { key: 'assignment_type', title: '任职类型', render: r => { const meta = ASSIGNMENT_TYPES[r.assignment_type] || { label: r.assignment_type, tone: 'neutral' }; return <Badge tone={meta.tone}>{meta.label}</Badge> } },
                { key: 'allocation_pct', title: '比例', align: 'right', render: r => `${r.allocation_pct ?? 0}%` },
              ]}
            />
          </Section>
          <div className="fs-two-col">
            <Section title="团队汇报关系" subtitle="我作为汇报对象的矩阵关系">
              <Table
                loading={manager.loading}
                rows={mg.team_relations || []}
                empty="暂无团队汇报关系"
                columns={[
                  { key: 'user_name', title: '成员' },
                  { key: 'relation_type', title: '类型', render: r => { const meta = RELATION_TYPES[r.relation_type] || { label: r.relation_type, tone: 'neutral' }; return <Badge tone={meta.tone}>{meta.label}</Badge> } },
                  { key: 'org_unit_name', title: '组织', render: r => r.org_unit_name || '-' },
                ]}
              />
            </Section>
            <Section title="团队赋能" subtitle="培训与绩效数据">
              <div className="fs-kpi-grid fs-kpi-grid-3">
                <Kpi label="培训项目" value={mg.team_enablement?.trainings ?? 0} icon="fa-solid fa-graduation-cap" />
                <Kpi label="绩效评估" value={mg.team_enablement?.performance_reviews ?? 0} icon="fa-solid fa-chart-line" tone="info" />
                <Kpi label="负责组织编制" value={(mg.led_headcount || []).length} hint="有编制记录的组织" icon="fa-solid fa-building" tone="success" />
              </div>
              <Table
                loading={manager.loading}
                rows={mg.open_positions || []}
                empty="团队暂无空缺岗位"
                columns={[
                  { key: 'name', title: '空缺岗位', render: r => <div><div style={{ fontWeight: 600 }}>{r.name}</div><div className="fs-muted">{r.code} · {r.org_unit_name || '-'}</div></div> },
                  { key: 'used', title: '在岗/编制', align: 'right', render: r => `${r.used ?? 0}/${r.headcount_limit ?? 0}` },
                ]}
              />
            </Section>
          </div>
        </div>
      ) : null}

      {tab === 'self' ? (
        <div className="fs-module">
          <Section title="组织自助门户" subtitle="一站式搜索组织、岗位、职位、标准岗位、人员与样板间模板">
            <form className="od-search-bar" onSubmit={runSearch}>
              <TextInput  value={query} onChange={e => setQuery(e.target.value)} placeholder="输入组织名称、岗位、职位、人员姓名或模板编码..." aria-label="组织搜索" />
              <button type="submit" className="btn btn-primary" disabled={searching}><i className="fa-solid fa-magnifying-glass" /> {searching ? '搜索中...' : '搜索'}</button>
            </form>
            {searchResult ? (
              !searchResult.total ? <Empty text={`未找到与「${searchResult.query || query}」相关的结果`} icon="fa-solid fa-magnifying-glass" /> : (
                <div className="fs-module">
                  <div className="fs-muted">共找到 {searchResult.total} 条结果</div>
                  {SEARCH_GROUPS.map(group => {
                    const items = searchResult.groups?.[group.key] || []
                    if (items.length === 0) return null
                    return (
                      <div className="od-search-group" key={group.key}>
                        <h4><i className={group.icon} /> {group.label}（{items.length}）</h4>
                        <div className="od-search-items">
                          {items.map(item => (
                            <span className="od-search-item" key={item.id}>
                              {group.render(item)}
                              {item.status ? <span>{(STATUS_META[item.status] || {}).label || item.status}</span> : null}
                            </span>
                          ))}
                        </div>
                      </div>
                    )
                  })}
                </div>
              )
            ) : (
              <div className="fs-empty" role="status"><i className="fa-solid fa-magnifying-glass" /><span>输入关键字开始搜索</span></div>
            )}
          </Section>
          <Section title="我的任职" subtitle="当前登录人员的组织任职与汇报关系">
            <Table
              loading={manager.loading}
              rows={mg.my_assignments || []}
              empty="暂无任职"
              columns={[
                { key: 'org_unit_name', title: '组织', render: r => <div><div style={{ fontWeight: 600 }}>{r.org_unit_name}</div><div className="fs-muted">{r.position_name || '-'}</div></div> },
                { key: 'assignment_type', title: '类型', render: r => { const meta = ASSIGNMENT_TYPES[r.assignment_type] || { label: r.assignment_type, tone: 'neutral' }; return <Badge tone={meta.tone}>{meta.label}</Badge> } },
                { key: 'is_primary', title: '主岗', render: r => r.is_primary ? <Badge tone="primary">主岗</Badge> : <Badge tone="neutral">兼任</Badge> },
                { key: 'allocation_pct', title: '比例', align: 'right', render: r => `${r.allocation_pct ?? 0}%` },
                { key: 'start_date', title: '生效日期', render: r => formatDateTime(r.start_date) },
              ]}
            />
          </Section>
        </div>
      ) : null}
    </div>
  )
}
