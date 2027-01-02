import { useState } from 'react'
import { useQueryState } from '../../hooks/useQueryState'
import api from '../../utils/api'
import Modal from '../../components/ui/Modal'
import { notifyError, notifySuccess } from '../../utils/feedback'
import { Kpi, Section, Badge, Money, useLoad, ErrorBox, Table, SubTabs, Field } from './shared'
import { NumberInput, SelectInput, TextArea, TextInput } from '../../components/ui/FormControls'

const STATUS = {
  pending: { label: '待认领', tone: 'warning' },
  claimed: { label: '已认领', tone: 'info' },
  in_review: { label: '复核中', tone: 'primary' },
  approved: { label: '已审批', tone: 'success' },
  rejected: { label: '已退回', tone: 'danger' },
  completed: { label: '已完成', tone: 'success' },
}

const PRIORITY = {
  high: { label: '高', tone: 'danger' },
  medium: { label: '中', tone: 'warning' },
  low: { label: '低', tone: 'neutral' },
}

const ACTION_LABEL = {
  create: '创建任务',
  claim: '认领任务',
  assign: '分配任务',
  approve: '审批通过',
  reject: '退回修改',
  complete: '完成任务',
  transfer: '转派任务',
  priority: '调整优先级',
  notes: '更新备注',
}

const TYPE_LABEL = {
  invoice_review: '发票复核',
  expense_audit: '费用审核',
  payment_approval: '付款审批',
  ar_collection: '应收催收',
  ar_reconciliation: '应收对账',
  asset_card: '资产卡片',
  general: '通用任务',
}

export default function SharedCenterModule() {
  const { values, setParams } = useQueryState({ tab: 'tasks' })
  const tab = values.tab
  const setTab = (next) => setParams({ tab: next }, { replace: false })
  const [modal, setModal] = useState(null)
  const [detail, setDetail] = useState(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [taskForm, setTaskForm] = useState({ title: '', type: 'invoice_review', priority: 'medium', amount: '', due_at: '', notes: '' })
  const [catalogForm, setCatalogForm] = useState({ code: '', name: '', category: '通用', sla_hours: '24', description: '' })
  const [kbForm, setKbForm] = useState({ title: '', category: '通用', content: '', tags: '' })
  const [ruleForm, setRuleForm] = useState({ name: '', target_role: '财务经理', priority: '10', type: 'invoice_review' })
  const [qcForm, setQcForm] = useState({ task_id: '', score: '95', issues: '' })

  const stats = useLoad(() => api.get('/finance/shared-center/stats'))
  const capabilities = useLoad(() => api.get('/finance/shared-center/capabilities'))
  const tasks = useLoad(() => api.get('/finance/shared-center/tasks', { params: { limit: 50 } }))
  const catalog = useLoad(() => api.get('/finance/shared-center/catalog'))
  const knowledge = useLoad(() => api.get('/finance/shared-center/knowledge'))
  const quality = useLoad(() => api.get('/finance/shared-center/quality-checks', { params: { limit: 20 } }))
  const rules = useLoad(() => api.get('/finance/shared-center/routing-rules'))
  const workload = useLoad(() => api.get('/finance/shared-center/workload'))
  const overdue = useLoad(() => api.get('/finance/shared-center/overdue'))
  const users = useLoad(() => api.get('/users', { params: { limit: 100 } }).then(r => r.data || r || []).catch(() => []))

  const reloadAll = () => {
    stats.reload(); capabilities.reload(); tasks.reload(); catalog.reload(); knowledge.reload()
    quality.reload(); rules.reload(); workload.reload(); overdue.reload()
  }

  const taskAction = async (id, action, body = {}) => {
    try {
      await api.post(`/finance/shared-center/tasks/${id}/${action}`, body)
      notifySuccess('任务操作成功')
      reloadAll()
      if (detail?.id === id) openDetail(id)
    } catch (e) { notifyError(e, '任务操作失败') }
  }

  const openDetail = async (id) => {
    setModal('detail')
    setDetailLoading(true)
    try {
      const res = await api.get(`/finance/shared-center/tasks/${id}`)
      setDetail(res)
    } catch (e) { notifyError(e, '加载任务详情失败') } finally { setDetailLoading(false) }
  }

  const saveTask = async () => {
    if (!taskForm.title.trim()) { notifyError(null, '请输入任务标题'); return }
    if (taskForm.amount !== '' && taskForm.amount != null && Number(taskForm.amount) < 0) { notifyError(null, '任务金额不能为负数'); return }
    setSaving(true)
    try {
      await api.post('/finance/shared-center/tasks', {
        title: taskForm.title.trim(), type: taskForm.type, priority: taskForm.priority,
        amount: Number(taskForm.amount) || 0, due_at: taskForm.due_at || null, notes: taskForm.notes || null,
      })
      notifySuccess('共享任务创建成功')
      setModal(null)
      setTaskForm({ title: '', type: 'invoice_review', priority: 'medium', amount: '', due_at: '', notes: '' })
      reloadAll()
    } catch (e) { notifyError(e, '创建失败') } finally { setSaving(false) }
  }

  const saveCatalog = async () => {
    if (!catalogForm.code.trim() || !catalogForm.name.trim()) { notifyError(null, '请输入服务编码与名称'); return }
    if (!(Number(catalogForm.sla_hours) > 0)) { notifyError(null, 'SLA 时长必须大于 0'); return }
    setSaving(true)
    try {
      await api.post('/finance/shared-center/catalog', { ...catalogForm, sla_hours: Number(catalogForm.sla_hours) || 24 })
      notifySuccess('共享服务创建成功')
      setModal(null)
      setCatalogForm({ code: '', name: '', category: '通用', sla_hours: '24', description: '' })
      reloadAll()
    } catch (e) { notifyError(e, '创建失败') } finally { setSaving(false) }
  }

  const saveKnowledge = async () => {
    if (!kbForm.title.trim()) { notifyError(null, '请输入知识标题'); return }
    setSaving(true)
    try {
      await api.post('/finance/shared-center/knowledge', {
        title: kbForm.title.trim(), category: kbForm.category, content: kbForm.content,
        tags: kbForm.tags.split(/[,，]/).map(t => t.trim()).filter(Boolean),
      })
      notifySuccess('知识条目创建成功')
      setModal(null)
      setKbForm({ title: '', category: '通用', content: '', tags: '' })
      reloadAll()
    } catch (e) { notifyError(e, '创建失败') } finally { setSaving(false) }
  }

  const saveRule = async () => {
    if (!ruleForm.name.trim()) { notifyError(null, '请输入规则名称'); return }
    setSaving(true)
    try {
      await api.post('/finance/shared-center/routing-rules', {
        name: ruleForm.name.trim(), target_role: ruleForm.target_role, priority: Number(ruleForm.priority) || 10,
        condition: { type: ruleForm.type },
      })
      notifySuccess('路由规则创建成功')
      setModal(null)
      setRuleForm({ name: '', target_role: '财务经理', priority: '10', type: 'invoice_review' })
      reloadAll()
    } catch (e) { notifyError(e, '创建失败') } finally { setSaving(false) }
  }

  const saveQuality = async () => {
    if (!qcForm.task_id) { notifyError(null, '请选择抽检任务'); return }
    const score = Number(qcForm.score)
    if (!Number.isFinite(score) || score < 0 || score > 100) { notifyError(null, '抽检得分需在 0-100 之间'); return }
    setSaving(true)
    try {
      await api.post('/finance/shared-center/quality-checks', { task_id: qcForm.task_id, score: Number(qcForm.score), issues: qcForm.issues || null })
      notifySuccess('质量抽检记录创建成功')
      setModal(null)
      setQcForm({ task_id: '', score: '95', issues: '' })
      reloadAll()
    } catch (e) { notifyError(e, '创建失败') } finally { setSaving(false) }
  }

  const s = stats.data || {}
  const taskRows = tasks.data?.data || []
  const capItems = capabilities.data?.items || []
  const userList = Array.isArray(users.data) ? users.data : []

  return (
    <div className="fs-module">
      <div className="fs-kpi-grid">
        <Kpi label="共享任务总数" value={s.total ?? 0} hint={`完成率 ${s.completion_rate ?? 0}%`} icon="fa-solid fa-list-check" />
        <Kpi label="超时预警" value={s.overdue ?? 0} hint="未结任务中已超期数量" icon="fa-solid fa-triangle-exclamation" tone={(s.overdue || 0) > 0 ? 'danger' : 'success'} />
        <Kpi label="平均处理时长" value={`${s.avg_completion_hours ?? 0} 小时`} hint={`已完成任务 SLA 达标率 ${s.sla_compliance_rate ?? 100}%`} icon="fa-solid fa-stopwatch" tone="info" />
        <Kpi label="质量抽检均分" value={s.quality_avg_score ?? 0} hint={`抽检 ${s.quality_checks ?? 0} 次`} icon="fa-solid fa-award" tone="success" />
      </div>

      <SubTabs
        active={tab}
        onChange={setTab}
        tabs={[
          { id: 'tasks', label: '任务池', icon: 'fa-solid fa-list-check' },
          { id: 'catalog', label: '服务目录', icon: 'fa-solid fa-book' },
          { id: 'knowledge', label: '知识库', icon: 'fa-solid fa-lightbulb' },
          { id: 'quality', label: '质量抽检', icon: 'fa-solid fa-clipboard-check' },
          { id: 'routing', label: '路由规则', icon: 'fa-solid fa-route' },
          { id: 'workload', label: '工作量与预警', icon: 'fa-solid fa-chart-column' },
          { id: 'capabilities', label: '能力目录', icon: 'fa-solid fa-layer-group' },
        ]}
      />

      {tab === 'tasks' ? (
        <Section
          title="共享任务池"
          subtitle="统一承接发票复核、费用审核、付款审批、应收催收等财务共享任务"
          actions={(
            <div className="fs-row-actions">
              <button type="button" className="btn btn-primary btn-sm" onClick={() => setModal('task')}><i className="fa-solid fa-plus" /> 新建任务</button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={tasks.reload} title="刷新任务池" aria-label="刷新任务池"><i className="fa-solid fa-rotate-right" /> 刷新任务池</button>
            </div>
          )}
        >
          {tasks.error ? <ErrorBox error={tasks.error} onRetry={tasks.reload} updatedAt={tasks.updatedAt} /> : (
            <Table
              loading={tasks.loading}
              rows={taskRows}
              empty="暂无共享任务"
              columns={[
                { key: 'task_no', title: '任务编号', width: 150 },
                { key: 'title', title: '任务标题' },
                { key: 'type', title: '类型', width: 100, render: r => TYPE_LABEL[r.type] || r.type },
                { key: 'priority', title: '优先级', width: 80, render: r => { const p = PRIORITY[r.priority] || { label: r.priority, tone: 'neutral' }; return <Badge tone={p.tone}>{p.label}</Badge> } },
                { key: 'status', title: '状态', width: 90, render: r => { const st = STATUS[r.status] || { label: r.status, tone: 'neutral' }; return <Badge tone={st.tone}>{st.label}</Badge> } },
                { key: 'assignee_name', title: '处理人', width: 90, render: r => r.assignee_name || '-' },
                { key: 'due_at', title: '时限', width: 130, render: r => {
                  if (!r.due_at) return '-'
                  const overdue = !['completed', 'closed', 'cancelled'].includes(r.status) && new Date(r.due_at).getTime() < Date.now()
                  return <span style={{ color: overdue ? 'var(--danger)' : undefined }}>{String(r.due_at).replace('T', ' ').slice(0, 16)}</span>
                } },
                { key: 'amount', title: '金额', align: 'right', render: r => <Money value={r.amount} currency={r.currency} /> },
                { key: 'actions', title: '操作', width: 210, render: r => (
                  <div className="fs-row-actions">
                    {r.status === 'pending' ? <button type="button" className="btn btn-primary btn-sm" onClick={() => taskAction(r.id, 'claim')}>认领</button> : null}
                    {['claimed', 'in_review'].includes(r.status) ? (
                      <>
                        <button type="button" className="btn btn-primary btn-sm" onClick={() => taskAction(r.id, 'approve')}>审批</button>
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => taskAction(r.id, 'reject')}>退回</button>
                      </>
                    ) : null}
                    {r.status === 'approved' ? <button type="button" className="btn btn-primary btn-sm" onClick={() => taskAction(r.id, 'complete')}>完成</button> : null}
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => openDetail(r.id)}>详情</button>
                  </div>
                ) },
              ]}
            />
          )}
        </Section>
      ) : null}

      {tab === 'catalog' ? (
        <Section
          title="共享服务目录"
          subtitle="定义共享服务项目、分类与 SLA 时效"
          actions={<button type="button" className="btn btn-primary btn-sm" onClick={() => setModal('catalog')}><i className="fa-solid fa-plus" /> 新增服务</button>}
        >
          {catalog.error ? <ErrorBox error={catalog.error} onRetry={catalog.reload} updatedAt={catalog.updatedAt} /> : (
            <Table
              loading={catalog.loading}
              rows={catalog.data || []}
              empty="暂无共享服务"
              columns={[
                { key: 'code', title: '服务编码', width: 130 },
                { key: 'name', title: '服务名称' },
                { key: 'category', title: '分类', width: 100 },
                { key: 'sla_hours', title: 'SLA（小时）', align: 'right' },
                { key: 'description', title: '说明' },
              ]}
            />
          )}
        </Section>
      ) : null}

      {tab === 'knowledge' ? (
        <Section
          title="共享知识库"
          subtitle="沉淀审核要点、常见退回原因与政策口径"
          actions={<button type="button" className="btn btn-primary btn-sm" onClick={() => setModal('knowledge')}><i className="fa-solid fa-plus" /> 新增知识</button>}
        >
          {knowledge.error ? <ErrorBox error={knowledge.error} onRetry={knowledge.reload} updatedAt={knowledge.updatedAt} /> : (
            <div className="fs-card-grid">
              {(knowledge.data || []).map(item => (
                <article className="fs-knowledge-card" key={item.id}>
                  <div className="fs-knowledge-head">
                    <h4>{item.title}</h4>
                    <Badge tone="info">{item.category}</Badge>
                  </div>
                  <p>{item.content}</p>
                  <div className="fs-tag-row">{(item.tags || []).map(tag => <span className="fs-tag" key={tag}>#{tag}</span>)}</div>
                </article>
              ))}
              {(knowledge.data || []).length === 0 ? <div className="fs-empty"><i className="fa-solid fa-lightbulb" /><span>暂无知识条目</span></div> : null}
            </div>
          )}
        </Section>
      ) : null}

      {tab === 'quality' ? (
        <Section
          title="质量抽检"
          subtitle="对已完成任务进行质量评分与问题记录"
          actions={<button type="button" className="btn btn-primary btn-sm" onClick={() => setModal('quality')}><i className="fa-solid fa-plus" /> 新增抽检</button>}
        >
          {quality.error ? <ErrorBox error={quality.error} onRetry={quality.reload} updatedAt={quality.updatedAt} /> : (
            <Table
              loading={quality.loading}
              rows={quality.data?.data || []}
              empty="暂无抽检记录"
              columns={[
                { key: 'task_no', title: '任务编号', width: 150 },
                { key: 'task_title', title: '任务标题' },
                { key: 'score', title: '评分', width: 80, render: r => <Badge tone={r.score >= 90 ? 'success' : 'danger'}>{r.score}</Badge> },
                { key: 'result', title: '结果', width: 90, render: r => r.result === 'pass' ? '通过' : '有问题' },
                { key: 'issues', title: '问题说明', render: r => r.issues || '-' },
                { key: 'checker_name', title: '抽检人', width: 90 },
              ]}
            />
          )}
        </Section>
      ) : null}

      {tab === 'routing' ? (
        <Section
          title="路由规则"
          subtitle="按任务类型与优先级自动路由到处理角色"
          actions={<button type="button" className="btn btn-primary btn-sm" onClick={() => setModal('rule')}><i className="fa-solid fa-plus" /> 新增规则</button>}
        >
          {rules.error ? <ErrorBox error={rules.error} onRetry={rules.reload} updatedAt={rules.updatedAt} /> : (
            <Table
              loading={rules.loading}
              rows={rules.data || []}
              empty="暂无路由规则"
              columns={[
                { key: 'name', title: '规则名称' },
                { key: 'condition', title: '触发条件', render: r => `${TYPE_LABEL[r.condition?.type] || r.condition?.type || '全部'}${r.condition?.priority ? ' · ' + (PRIORITY[r.condition.priority]?.label || r.condition.priority) + '优先级' : ''}` },
                { key: 'target_role', title: '目标角色', width: 120 },
                { key: 'priority', title: '排序', width: 80, align: 'right' },
                { key: 'enabled', title: '状态', width: 90, render: r => <Badge tone={r.enabled ? 'success' : 'neutral'}>{r.enabled ? '启用' : '停用'}</Badge> },
              ]}
            />
          )}
        </Section>
      ) : null}

      {tab === 'workload' ? (
        <div className="fs-two-col">
          <Section title="处理人工作量" subtitle="按处理人统计任务量与完成情况">
            {workload.error ? <ErrorBox error={workload.error} onRetry={workload.reload} updatedAt={workload.updatedAt} /> : (
              <Table
                loading={workload.loading}
                rows={workload.data?.data || []}
                empty="暂无处理人数据"
                columns={[
                  { key: 'name', title: '处理人' },
                  { key: 'total', title: '任务总数', align: 'right' },
                  { key: 'active', title: '进行中', align: 'right' },
                  { key: 'completed', title: '已完成', align: 'right' },
                  { key: 'rejected', title: '已退回', align: 'right' },
                ]}
              />
            )}
          </Section>
          <Section title="超时预警" subtitle="已超期未完成的任务">
            {overdue.error ? <ErrorBox error={overdue.error} onRetry={overdue.reload} updatedAt={overdue.updatedAt} /> : (
              <Table
                loading={overdue.loading}
                rows={overdue.data?.data || []}
                empty="暂无超时任务"
                columns={[
                  { key: 'task_no', title: '任务编号', width: 150 },
                  { key: 'title', title: '任务标题' },
                  { key: 'assignee_name', title: '处理人', width: 90, render: r => r.assignee_name || '-' },
                  { key: 'overdue_days', title: '超期天数', align: 'right', render: r => <Badge tone="danger">{r.overdue_days} 天</Badge> },
                ]}
              />
            )}
          </Section>
        </div>
      ) : null}

      {tab === 'capabilities' ? (
        <Section title="共享运营 22 项能力" subtitle="覆盖任务池、认领分配、审批退回、转派、批量处理、知识库、质量抽检、路由规则与运营看板">
          {capabilities.error ? <ErrorBox error={capabilities.error} onRetry={capabilities.reload} updatedAt={capabilities.updatedAt} /> : (
            <div className="fs-cap-grid">
              {capItems.map((cap, idx) => (
                <div className="fs-cap-item" key={cap.key}>
                  <span className="fs-cap-no">{String(idx + 1).padStart(2, '0')}</span>
                  <div>
                    <div className="fs-cap-name">{cap.name}{cap.count !== null && cap.count !== undefined ? <span className="fs-cap-count">{cap.count}</span> : null}</div>
                    <div className="fs-cap-desc">{cap.description}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Section>
      ) : null}

      {modal === 'task' ? (
        <Modal
          title="新建共享任务"
          size={560}
          onClose={() => setModal(null)}
          footer={(
            <>
              <button type="button" className="btn btn-secondary" onClick={() => setModal(null)}>取消</button>
              <button type="button" className="btn btn-primary" disabled={saving} onClick={saveTask}>{saving ? '保存中...' : '保存'}</button>
            </>
          )}
        >
          <div className="fs-form-grid">
            <Field label="任务标题 *">
              <TextInput  value={taskForm.title} onChange={e => setTaskForm({ ...taskForm, title: e.target.value })} placeholder="例如：销售发票复核" />
            </Field>
            <Field label="任务类型">
              <SelectInput  value={taskForm.type} onChange={e => setTaskForm({ ...taskForm, type: e.target.value })}>
                {Object.entries(TYPE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </SelectInput>
            </Field>
            <Field label="优先级">
              <SelectInput  value={taskForm.priority} onChange={e => setTaskForm({ ...taskForm, priority: e.target.value })}>
                <option value="high">高</option>
                <option value="medium">中</option>
                <option value="low">低</option>
              </SelectInput>
            </Field>
            <Field label="金额">
              <NumberInput  type="number" value={taskForm.amount} onChange={e => setTaskForm({ ...taskForm, amount: e.target.value })} placeholder="0.00" />
            </Field>
            <Field label="截止日期">
              <TextInput  type="date" value={taskForm.due_at} onChange={e => setTaskForm({ ...taskForm, due_at: e.target.value })} />
            </Field>
            <Field label="备注">
              <TextInput  value={taskForm.notes} onChange={e => setTaskForm({ ...taskForm, notes: e.target.value })} placeholder="任务说明" />
            </Field>
          </div>
        </Modal>
      ) : null}

      {modal === 'catalog' ? (
        <Modal
          title="新增共享服务"
          onClose={() => setModal(null)}
          footer={(
            <>
              <button type="button" className="btn btn-secondary" onClick={() => setModal(null)}>取消</button>
              <button type="button" className="btn btn-primary" disabled={saving} onClick={saveCatalog}>{saving ? '保存中...' : '保存'}</button>
            </>
          )}
        >
          <Field label="服务编码 *"><TextInput  value={catalogForm.code} onChange={e => setCatalogForm({ ...catalogForm, code: e.target.value })} placeholder="SVC-XXX" /></Field>
          <Field label="服务名称 *"><TextInput  value={catalogForm.name} onChange={e => setCatalogForm({ ...catalogForm, name: e.target.value })} /></Field>
          <Field label="分类"><TextInput  value={catalogForm.category} onChange={e => setCatalogForm({ ...catalogForm, category: e.target.value })} /></Field>
          <Field label="SLA（小时）"><NumberInput  type="number" value={catalogForm.sla_hours} onChange={e => setCatalogForm({ ...catalogForm, sla_hours: e.target.value })} /></Field>
          <Field label="说明"><TextInput  value={catalogForm.description} onChange={e => setCatalogForm({ ...catalogForm, description: e.target.value })} /></Field>
        </Modal>
      ) : null}

      {modal === 'knowledge' ? (
        <Modal
          title="新增知识条目"
          onClose={() => setModal(null)}
          footer={(
            <>
              <button type="button" className="btn btn-secondary" onClick={() => setModal(null)}>取消</button>
              <button type="button" className="btn btn-primary" disabled={saving} onClick={saveKnowledge}>{saving ? '保存中...' : '保存'}</button>
            </>
          )}
        >
          <Field label="标题 *"><TextInput  value={kbForm.title} onChange={e => setKbForm({ ...kbForm, title: e.target.value })} /></Field>
          <Field label="分类"><TextInput  value={kbForm.category} onChange={e => setKbForm({ ...kbForm, category: e.target.value })} /></Field>
          <Field label="内容"><TextArea  rows={4} value={kbForm.content} onChange={e => setKbForm({ ...kbForm, content: e.target.value })} /></Field>
          <Field label="标签" hint="多个标签用逗号分隔"><TextInput  value={kbForm.tags} onChange={e => setKbForm({ ...kbForm, tags: e.target.value })} /></Field>
        </Modal>
      ) : null}

      {modal === 'rule' ? (
        <Modal
          title="新增路由规则"
          onClose={() => setModal(null)}
          footer={(
            <>
              <button type="button" className="btn btn-secondary" onClick={() => setModal(null)}>取消</button>
              <button type="button" className="btn btn-primary" disabled={saving} onClick={saveRule}>{saving ? '保存中...' : '保存'}</button>
            </>
          )}
        >
          <Field label="规则名称 *"><TextInput  value={ruleForm.name} onChange={e => setRuleForm({ ...ruleForm, name: e.target.value })} /></Field>
          <Field label="任务类型">
            <SelectInput  value={ruleForm.type} onChange={e => setRuleForm({ ...ruleForm, type: e.target.value })}>
              {Object.entries(TYPE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </SelectInput>
          </Field>
          <Field label="目标角色"><TextInput  value={ruleForm.target_role} onChange={e => setRuleForm({ ...ruleForm, target_role: e.target.value })} /></Field>
          <Field label="排序"><NumberInput  type="number" value={ruleForm.priority} onChange={e => setRuleForm({ ...ruleForm, priority: e.target.value })} /></Field>
        </Modal>
      ) : null}

      {modal === 'quality' ? (
        <Modal
          title="新增质量抽检"
          onClose={() => setModal(null)}
          footer={(
            <>
              <button type="button" className="btn btn-secondary" onClick={() => setModal(null)}>取消</button>
              <button type="button" className="btn btn-primary" disabled={saving} onClick={saveQuality}>{saving ? '保存中...' : '保存'}</button>
            </>
          )}
        >
          <Field label="抽检任务 *">
            <SelectInput  value={qcForm.task_id} onChange={e => setQcForm({ ...qcForm, task_id: e.target.value })}>
              <option value="">请选择任务</option>
              {taskRows.map(t => <option key={t.id} value={t.id}>{t.task_no} · {t.title}</option>)}
            </SelectInput>
          </Field>
          <Field label="质量评分（0-100）"><NumberInput  type="number" value={qcForm.score} onChange={e => setQcForm({ ...qcForm, score: e.target.value })} /></Field>
          <Field label="问题说明"><TextInput  value={qcForm.issues} onChange={e => setQcForm({ ...qcForm, issues: e.target.value })} /></Field>
        </Modal>
      ) : null}

      {modal === 'detail' ? (
        <Modal title={detail ? `任务详情 · ${detail.task_no}` : '任务详情'} size={640} onClose={() => { setModal(null); setDetail(null) }}>
          {detailLoading || !detail ? <div className="fs-loading"><div className="spinner" /><span>加载中...</span></div> : (
            <div className="fs-detail">
              <div className="fs-detail-head">
                <h4>{detail.title}</h4>
                <div className="fs-row-actions">
                  <Badge tone={(STATUS[detail.status] || {}).tone || 'neutral'}>{(STATUS[detail.status] || {}).label || detail.status}</Badge>
                  <Badge tone={(PRIORITY[detail.priority] || {}).tone || 'neutral'}>{(PRIORITY[detail.priority] || {}).label || detail.priority}优先级</Badge>
                </div>
              </div>
              <div className="fs-detail-meta">
                <span>类型：{TYPE_LABEL[detail.type] || detail.type}</span>
                <span>金额：<Money value={detail.amount} currency={detail.currency} /></span>
                <span>处理人：{detail.assignee_name || '未分配'}</span>
                <span>复核人：{detail.reviewer_name || '未指定'}</span>
                <span>截止：{detail.due_at || '-'}</span>
              </div>
              {detail.notes ? <p className="fs-detail-notes">{detail.notes}</p> : null}
              <div className="fs-detail-actions">
                {detail.status === 'pending' ? <button type="button" className="btn btn-primary btn-sm" onClick={() => taskAction(detail.id, 'claim')}>认领任务</button> : null}
                {['claimed', 'in_review'].includes(detail.status) ? (
                  <>
                    <button type="button" className="btn btn-primary btn-sm" onClick={() => taskAction(detail.id, 'approve')}>审批通过</button>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => taskAction(detail.id, 'reject')}>退回</button>
                  </>
                ) : null}
                {detail.status === 'approved' ? <button type="button" className="btn btn-primary btn-sm" onClick={() => taskAction(detail.id, 'complete')}>标记完成</button> : null}
                <SelectInput className="fs-inline-select" aria-label="调整优先级" value={detail.priority} onChange={e => taskAction(detail.id, 'priority', { priority: e.target.value })}>
                  <option value="high">高优先级</option>
                  <option value="medium">中优先级</option>
                  <option value="low">低优先级</option>
                </SelectInput>
                {userList.length > 0 ? (
                  <SelectInput className="fs-inline-select" aria-label="转派处理人" value="" onChange={e => { if (e.target.value) taskAction(detail.id, 'transfer', { assignee_id: e.target.value }) }}>
                    <option value="">转派给...</option>
                    {userList.map(u => <option key={u.id} value={u.id}>{u.full_name || u.username}</option>)}
                  </SelectInput>
                ) : null}
              </div>
              <h5 className="fs-detail-subtitle">任务轨迹</h5>
              <ul className="fs-timeline">
                {(detail.logs || []).map(log => (
                  <li key={log.id}>
                    <span className="fs-timeline-dot" />
                    <div>
                      <div className="fs-timeline-title">{ACTION_LABEL[log.action] || log.action} · {log.operator_name || '系统'}</div>
                      <div className="fs-timeline-desc">{log.comment || '-'} {log.from_status ? `（${(STATUS[log.from_status] || {}).label || log.from_status} → ${(STATUS[log.to_status] || {}).label || log.to_status}）` : ''}</div>
                      <div className="fs-timeline-time">{log.created_at}</div>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Modal>
      ) : null}
    </div>
  )
}
