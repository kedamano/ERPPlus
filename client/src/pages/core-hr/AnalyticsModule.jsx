
import { useQueryState } from '../../hooks/useQueryState'
import api from '../../utils/api'
import { Kpi, Section, useLoad, ErrorBox, Table, Loading, SubTabs, Badge, Field } from '../finance-suite/shared'
import { BarList, toBarItems, ProgressBar, EMPLOYMENT_TYPES, EMPLOYMENT_STATUS } from './shared'

const RISK_TYPE_LABELS = { contract_due: '合同到期', probation_due: '试用期到期', offboarding_pending: '离职待审批' }

const FLOW_TYPES = [
  { key: 'hire', label: '入职' },
  { key: 'onboarding', label: '入职办理' },
  { key: 'regularization', label: '转正' },
  { key: 'transfer', label: '调配' },
  { key: 'secondment', label: '外派' },
  { key: 'offboarding', label: '离职' },
  { key: 'info_change', label: '信息变更' },
  { key: 'contract_sign', label: '合同签署' },
]

export default function AnalyticsModule() {
  const { values, setParams } = useQueryState({ tab: 'structure' })
  const tab = values.tab
  const setTab = (next) => setParams({ tab: next }, { replace: false })
  const structure = useLoad(() => api.get('/core-hr/analytics/structure'))
  const flow = useLoad(() => api.get('/core-hr/analytics/flow'))
  const attrition = useLoad(() => api.get('/core-hr/analytics/attrition'))

  const st = structure.data || {}
  const fl = flow.data || {}
  const at = attrition.data || {}

  return (
    <div className="fs-module">
      <div className="fs-toolbar">
        <Field label="统计范围"><span className="fs-toolbar-context">当前组织 · 全部人员档案</span></Field>
        <Field label="流动期间"><span className="fs-toolbar-context">近 6 个月</span></Field>
        <Field label="流失期间"><span className="fs-toolbar-context">近 12 个月</span></Field>
      </div>
      <SubTabs
        active={tab}
        onChange={setTab}
        tabs={[
          { id: 'structure', label: '人员结构分析', icon: 'fa-solid fa-chart-pie' },
          { id: 'flow', label: '人员流动分析', icon: 'fa-solid fa-arrow-right-arrow-left' },
          { id: 'attrition', label: '人员流失分析', icon: 'fa-solid fa-user-slash' },
        ]}
      />

      {tab === 'structure' ? (
        <>
          <div className="fs-kpi-grid">
            <Kpi label="人员总数" value={st.total ?? 0} hint="全量人员档案" icon="fa-solid fa-users" />
            <Kpi label="在职人数" value={st.active ?? 0} hint="当前在职员工" icon="fa-solid fa-user-check" tone="success" />
            <Kpi label="部门数" value={Object.keys(st.by_dept || {}).length} hint="在职人员部门分布" icon="fa-solid fa-building" tone="info" />
            <Kpi label="员工组" value={Object.keys(st.by_employee_group || {}).length} hint="管理 / 专业 / 操作等" icon="fa-solid fa-layer-group" tone="warning" />
          </div>
          {structure.error ? <ErrorBox error={structure.error} onRetry={structure.reload} updatedAt={structure.updatedAt} /> : structure.loading ? <Loading text="加载人员结构..." /> : (
            <div className="fs-two-col">
              <Section title="部门分布" subtitle="在职人员按部门统计"><BarList items={toBarItems(st.by_dept)} /></Section>
              <Section title="用工类型分布" subtitle="雇员 / 实习生 / 非雇员"><BarList items={toBarItems(st.by_employment_type).map(item => ({ ...item, label: EMPLOYMENT_TYPES[item.label] || item.label }))} /></Section>
              <Section title="用工状态分布" subtitle="在职 / 试用期 / 休假 / 离职"><BarList items={toBarItems(st.by_employment_status).map(item => ({ ...item, label: EMPLOYMENT_STATUS[item.label] || item.label }))} /></Section>
              <Section title="性别分布" subtitle="在职人员性别结构"><BarList items={toBarItems(st.by_gender)} /></Section>
              <Section title="司龄分布" subtitle="在职人员司龄区间"><BarList items={toBarItems(st.by_tenure)} /></Section>
              <Section title="年龄分布" subtitle="在职人员年龄区间"><BarList items={toBarItems(st.by_age)} /></Section>
            </div>
          )}
        </>
      ) : null}

      {tab === 'flow' ? (
        <>
          <div className="fs-kpi-grid">
            <Kpi label="近 6 个月人事变动" value={fl.total_changes ?? 0} hint="全类型变动记录" icon="fa-solid fa-arrow-right-arrow-left" />
            {(FLOW_TYPES.slice(0, 3)).map(t => <Kpi key={t.key} label={`${t.label}次数`} value={fl.totals?.[t.key] ?? 0} hint="累计变动" icon="fa-solid fa-chart-line" tone="info" />)}
          </div>
          <Section title="人员流动趋势" subtitle="近 6 个月各类型人事变动统计">
            {flow.error ? <ErrorBox error={flow.error} onRetry={flow.reload} updatedAt={flow.updatedAt} /> : flow.loading ? <Loading text="加载人员流动..." /> : (
              <Table
                rows={fl.series || []}
                empty="暂无流动数据"
                columns={[
                  { key: 'month', title: '月份', render: r => <span style={{ fontWeight: 600 }}>{r.month}</span> },
                  ...FLOW_TYPES.map(t => ({ key: t.key, title: t.label, align: 'right', render: r => r[t.key] ?? 0 })),
                ]}
              />
            )}
          </Section>
          <Section title="变动类型汇总" subtitle="各类型人事变动累计次数">
            <BarList items={FLOW_TYPES.map(t => ({ label: t.label, value: fl.totals?.[t.key] ?? 0 }))} />
          </Section>
        </>
      ) : null}

      {tab === 'attrition' ? (
        <>
          <div className="fs-kpi-grid">
            <Kpi label="员工总数" value={at.total_employees ?? 0} hint={`在职 ${at.active_employees ?? 0} 人`} icon="fa-solid fa-users" />
            <Kpi label="近一年离职" value={at.recent_terminated ?? 0} hint={`累计离职 ${at.terminated_employees ?? 0} 人`} icon="fa-solid fa-user-minus" tone="warning" />
            <Kpi label="离职率" value={`${at.turnover_rate ?? 0}%`} hint="近一年离职人数 / 员工总数" icon="fa-solid fa-percent" tone={Number(at.turnover_rate) > 10 ? 'danger' : 'success'} />
            <Kpi label="待关注事项" value={(at.risk_list || []).length} hint="试用期 / 合同到期 / 离职待审批" icon="fa-solid fa-triangle-exclamation" tone="danger" />
          </div>
          {attrition.error ? <ErrorBox error={attrition.error} onRetry={attrition.reload} updatedAt={attrition.updatedAt} /> : attrition.loading ? <Loading text="加载人员流失..." /> : (
            <>
              <div className="fs-two-col">
                <Section title="部门离职率" subtitle="按部门统计近一年离职率">
                  <Table
                    rows={at.by_dept || []}
                    empty="暂无部门数据"
                    columns={[
                      { key: 'dept', title: '部门' },
                      { key: 'terminated', title: '离职人数', align: 'right' },
                      { key: 'total', title: '总人数', align: 'right' },
                      { key: 'rate', title: '离职率', render: r => <div className="chr-rate-cell"><ProgressBar value={r.rate ?? 0} max={100} tone={(r.rate ?? 0) > 20 ? 'danger' : (r.rate ?? 0) > 10 ? 'warning' : ''} /><span>{r.rate ?? 0}%</span></div> },
                    ]}
                  />
                </Section>
                <Section title="离职原因分布" subtitle="按离职原因统计">
                  <BarList items={(at.by_reason || []).map(r => ({ label: r.reason || '未填写', value: r.count ?? 0 }))} />
                </Section>
              </div>
              <Section title="人员流失预警" subtitle="试用期到期、合同到期与离职待审批">
                <Table
                  rows={at.risk_list || []}
                  empty="暂无流失风险"
                  columns={[
                    { key: 'type', title: '类型', render: r => <Badge tone={r.type === 'contract_due' ? 'danger' : r.type === 'probation_due' ? 'warning' : 'info'}>{RISK_TYPE_LABELS[r.type] || r.type || '-'}</Badge> },
                    { key: 'employee_name', title: '员工', render: r => <div><div>{r.employee_name || '-'}</div><div className="fs-muted">{r.employee_no || '-'}</div></div> },
                    { key: 'date', title: '日期', render: r => r.date || '-' },
                    { key: 'detail', title: '说明', render: r => r.detail || '-' },
                  ]}
                />
              </Section>
            </>
          )}
        </>
      ) : null}
    </div>
  )
}
