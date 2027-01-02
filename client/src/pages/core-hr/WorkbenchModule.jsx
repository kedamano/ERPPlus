import api from '../../utils/api'
import { notifyError, notifySuccess } from '../../utils/feedback'
import { Kpi, Section, Badge, useLoad, ErrorBox, Table, Loading } from '../finance-suite/shared'
import { ONBOARDING_STATUS, EMPLOYMENT_STATUS, EMPLOYMENT_CHANGE_TYPES, EMPLOYMENT_CHANGE_STATUS, StatusBadge, formatDateTime } from './shared'

export default function WorkbenchModule({ onNavigate }) {
  const wb = useLoad(() => api.get('/core-hr/workbench'))
  const d = wb.data || {}
  const stats = d.stats || {}
  const todos = d.todos || []
  const reports = d.department_reports || []

  const receive = async (row) => {
    try {
      await api.post(`/core-hr/department-reports/${row.id}/receive`, {})
      notifySuccess('部门报到已接收')
      wb.reload()
    } catch (e) { notifyError(e, '接收报到失败') }
  }

  if (wb.loading && !wb.data) return <Loading text="加载人事工作台..." />
  if (wb.error && !wb.data) return <ErrorBox error={wb.error} onRetry={wb.reload} updatedAt={wb.updatedAt} />

  return (
    <div className="fs-module">
      {wb.error ? <ErrorBox error={wb.error} onRetry={wb.reload} updatedAt={wb.updatedAt} /> : null}
      <div className="fs-kpi-grid">
        <Kpi label="员工总数" value={stats.total_employees ?? 0} hint={`在职 ${stats.active_employees ?? 0} 人`} icon="fa-solid fa-users" />
        <Kpi label="待办理入职" value={stats.pending_onboarding ?? 0} hint={`近 30 天新入职 ${stats.new_hires_30d ?? 0} 人`} icon="fa-solid fa-user-plus" tone="info" />
        <Kpi label="试用期待转正" value={stats.pending_probation ?? 0} hint={`试用期员工 ${stats.probation_employees ?? 0} 人`} icon="fa-solid fa-hourglass-half" tone="warning" />
        <Kpi label="合同即将到期" value={stats.expiring_contracts ?? 0} hint="30 天内到期需续签" icon="fa-solid fa-file-signature" tone={stats.expiring_contracts ? 'danger' : 'success'} />
      </div>
      <div className="fs-kpi-grid">
        <Kpi label="自助申请待审批" value={stats.pending_requests ?? 0} hint="转正 / 调动 / 离职 / 信息变更" icon="fa-solid fa-inbox" tone="info" />
        <Kpi label="离职待办理" value={stats.pending_offboarding ?? 0} hint="待审批或交接中" icon="fa-solid fa-user-minus" tone="warning" />
        <Kpi label="用工风险待处理" value={stats.open_risks ?? 0} hint="合规 / 隐私 / 黑名单 / 事务预警" icon="fa-solid fa-shield-halved" tone={stats.open_risks ? 'danger' : 'success'} />
        <Kpi label="实习生 / 非雇员" value={`${stats.intern_employees ?? 0} / ${stats.non_employees ?? 0}`} hint="多元化用工结构" icon="fa-solid fa-user-group" tone="success" />
      </div>

      <Section title="HR 智能助手 · 待办事项" subtitle="点击待办直达对应核心人力模块">
        <div className="chr-todo-grid">
          {todos.map(todo => (
            <button key={todo.key} type="button" className="chr-todo-card" onClick={() => onNavigate?.(todo.route?.includes('module=') ? todo.route.split('module=')[1] : (todo.route?.split('/').filter(Boolean).pop() || 'workbench'))}>
              <span className="chr-todo-icon"><i className={todo.icon || 'fa-solid fa-circle-check'} aria-hidden="true" /></span>
              <span className="chr-todo-main">
                <span className="chr-todo-label">{todo.label}</span>
                <span className="chr-todo-count">{todo.count ?? 0}</span>
              </span>
              <i className="fa-solid fa-chevron-right chr-todo-arrow" aria-hidden="true" />
            </button>
          ))}
        </div>
      </Section>

      <div className="fs-two-col">
        <Section title="团队成员" subtitle="人力资源部团队成员与用工状态">
          <Table
            rows={d.team_members || []}
            empty="暂无团队成员"
            columns={[
              { key: 'full_name', title: '姓名', render: r => <div><div style={{ fontWeight: 600 }}>{r.full_name}</div><div className="fs-muted">{r.employee_no}</div></div> },
              { key: 'position', title: '岗位', render: r => r.position || '-' },
              { key: 'dept_name', title: '部门', render: r => r.dept_name || '-' },
              { key: 'employment_status', title: '状态', render: r => {
                const tone = r.employment_status === 'active' ? 'success' : r.employment_status === 'probation' ? 'warning' : r.employment_status === 'leave' ? 'info' : 'neutral'
                return <Badge tone={tone}>{EMPLOYMENT_STATUS[r.employment_status] || r.employment_status || '-'}</Badge>
              } },
            ]}
          />
        </Section>
        <Section title="部门报到接收" subtitle="信息审核通过、等待部门接收的新员工">
          <Table
            rows={reports}
            empty="暂无待接收报到"
            columns={[
              { key: 'name', title: '姓名', render: r => <div><div style={{ fontWeight: 600 }}>{r.name}</div><div className="fs-muted">{r.position || '-'}</div></div> },
              { key: 'dept_name', title: '部门', render: r => r.dept_name || '-' },
              { key: 'planned_hire_date', title: '预计入职', render: r => r.planned_hire_date || '-' },
              { key: 'status', title: '状态', render: r => <StatusBadge map={ONBOARDING_STATUS} value={r.status} /> },
              { key: 'actions', title: '操作', render: r => r.status === 'approved' ? <button type="button" className="btn btn-primary btn-sm" onClick={() => receive(r)}>接收报到</button> : <span className="fs-muted">已接收</span> },
            ]}
          />
        </Section>
      </div>

      <Section title="近期人事变动" subtitle="入职、转正、调配、外派、合同与离职全流程动态">
        <Table
          rows={d.recent_changes || []}
          empty="暂无变动记录"
          columns={[
            { key: 'created_at', title: '时间', render: r => formatDateTime(r.created_at) },
            { key: 'employee_name', title: '员工', render: r => r.employee_name || '-' },
            { key: 'change_type', title: '变动类型', render: r => <Badge tone="info">{EMPLOYMENT_CHANGE_TYPES[r.change_type] || r.change_type || '-'}</Badge> },
            { key: 'effective_date', title: '生效日期', render: r => r.effective_date || '-' },
            { key: 'status', title: '状态', render: r => <StatusBadge map={EMPLOYMENT_CHANGE_STATUS} value={r.status} /> },
            { key: 'notes', title: '说明', render: r => r.notes || '-' },
          ]}
        />
      </Section>
    </div>
  )
}
