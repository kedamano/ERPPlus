import { useMemo, useState } from 'react'
import { useQueryState } from '../../hooks/useQueryState'
import api from '../../utils/api'
import { notifyError, notifySuccess } from '../../utils/feedback'
import Modal from '../../components/ui/Modal'
import { FormField, SelectInput, TextArea, TextInput } from '../../components/ui/FormControls'
import {
  Badge, Empty, ErrorBox, Field, Kpi, Loading, Section, Table, useCanManage, useLoad,
  TASK_STATUS, PRIORITY_META, WORKFLOW_STATUS, formatDate, formatDateTime, listOf,
} from './shared'

const TABS = [
  { id: 'overview', label: '协同概览', icon: 'fa-solid fa-people-group' },
  { id: 'tasks', label: '协同任务', icon: 'fa-solid fa-list-check' },
  { id: 'documents', label: '知识文档', icon: 'fa-solid fa-book-open' },
  { id: 'workflows', label: '审批流程', icon: 'fa-solid fa-diagram-project' },
]

const emptyTask = { title: '', description: '', project_id: '', assignee_id: '', priority: 'normal', status: 'todo', due_date: '' }
const emptyDoc = { title: '', category: 'general', content: '', status: 'draft', shared_with: '' }
const emptyWorkflow = { name: '', module: 'general', description: '', status: 'active', steps: [{ name: '部门负责人审批', role: '部门负责人' }] }
const emptyInstance = { definition_id: '', title: '', business_type: '', payloadText: '{}' }

export default function CollaborationModule() {
  const canManage = useCanManage('collaboration')
  const { values, setParams } = useQueryState({ tab: 'overview' })
  const tab = values.tab
  const setTab = (next) => setParams({ tab: next }, { replace: false })
  const [taskModal, setTaskModal] = useState(null)
  const [docModal, setDocModal] = useState(null)
  const [workflowModal, setWorkflowModal] = useState(null)
  const [instanceModal, setInstanceModal] = useState(null)
  const [detail, setDetail] = useState(null)
  const [actionComment, setActionComment] = useState('')
  const [saving, setSaving] = useState(false)

  const { data, loading, error, reload } = useLoad(async () => {
    const [summary, tasks, documents, workflows, instances, projects, users] = await Promise.all([
      api.get('/operations/collaboration/summary'),
      api.get('/operations/collaboration/tasks?limit=100'),
      api.get('/operations/collaboration/documents?limit=100'),
      api.get('/operations/collaboration/workflows'),
      api.get('/operations/collaboration/workflow-instances?limit=100'),
      api.get('/projects?limit=100'),
      api.get('/users?limit=100'),
    ])
    return {
      summary, tasks: listOf(tasks), documents: listOf(documents), workflows: listOf(workflows),
      instances: listOf(instances), projects: listOf(projects), users: listOf(users),
    }
  }, [])

  const projectOptions = useMemo(() => (data?.projects || []).map(p => ({ value: p.id, label: p.name })), [data])
  const userOptions = useMemo(() => (data?.users || []).map(u => ({ value: u.id, label: u.full_name || u.username })), [data])
  const workflowOptions = useMemo(() => (data?.workflows || []).filter(w => w.status === 'active').map(w => ({ value: w.id, label: w.name })), [data])

  const submitTask = async (e) => {
    e.preventDefault()
    setSaving(true)
    try {
      if (taskModal.id) await api.put(`/operations/collaboration/tasks/${taskModal.id}`, taskModal.form)
      else await api.post('/operations/collaboration/tasks', taskModal.form)
      notifySuccess(taskModal.id ? '协同任务已更新' : '协同任务已创建')
      setTaskModal(null)
      reload()
    } catch (err) { notifyError(err, '保存协同任务失败') } finally { setSaving(false) }
  }

  const submitDoc = async (e) => {
    e.preventDefault()
    setSaving(true)
    try {
      if (docModal.id) await api.put(`/operations/collaboration/documents/${docModal.id}`, docModal.form)
      else await api.post('/operations/collaboration/documents', docModal.form)
      notifySuccess(docModal.id ? '文档已更新' : '文档已创建')
      setDocModal(null)
      reload()
    } catch (err) { notifyError(err, '保存文档失败') } finally { setSaving(false) }
  }

  const submitWorkflow = async (e) => {
    e.preventDefault()
    setSaving(true)
    try {
      const payload = { ...workflowModal.form, steps: workflowModal.form.steps.filter(s => s.name?.trim()) }
      if (workflowModal.id) await api.put(`/operations/collaboration/workflows/${workflowModal.id}`, payload)
      else await api.post('/operations/collaboration/workflows', payload)
      notifySuccess(workflowModal.id ? '审批流程已更新' : '审批流程已创建')
      setWorkflowModal(null)
      reload()
    } catch (err) { notifyError(err, '保存审批流程失败') } finally { setSaving(false) }
  }

  const submitInstance = async (e) => {
    e.preventDefault()
    setSaving(true)
    try {
      let payload = {}
      try { payload = JSON.parse(instanceModal.form.payloadText || '{}') } catch { notifyError(null, '业务数据必须是有效 JSON'); setSaving(false); return }
      await api.post('/operations/collaboration/workflow-instances', {
        definition_id: instanceModal.form.definition_id,
        title: instanceModal.form.title,
        business_type: instanceModal.form.business_type,
        payload,
      })
      notifySuccess('审批申请已提交')
      setInstanceModal(null)
      reload()
    } catch (err) { notifyError(err, '提交审批申请失败') } finally { setSaving(false) }
  }

  const openInstance = async (id) => {
    try {
      const res = await api.get(`/operations/collaboration/workflow-instances/${id}`)
      setDetail(res)
      setActionComment('')
    } catch (err) { notifyError(err, '加载审批详情失败') }
  }

  const act = async (action) => {
    if (!detail) return
    setSaving(true)
    try {
      const res = await api.post(`/operations/collaboration/workflow-instances/${detail.id}/action`, { action, comment: actionComment })
      notifySuccess(res.message || '审批操作成功')
      await openInstance(detail.id)
      reload()
    } catch (err) { notifyError(err, '审批操作失败') } finally { setSaving(false) }
  }

  const remove = async (url, label) => {
    if (!window.confirm(`确定删除该${label}吗？`)) return
    try {
      await api.delete(url)
      notifySuccess(`${label}已删除`)
      reload()
    } catch (err) { notifyError(err, `删除${label}失败`) }
  }

  if (loading) return <Loading text="正在加载协同数据..." />
  if (error) return <ErrorBox error={error} onRetry={reload} />

  const summary = data?.summary || {}
  const tasks = data?.tasks || []
  const documents = data?.documents || []
  const workflows = data?.workflows || []
  const instances = data?.instances || []
  const todayStr = new Date().toISOString().slice(0, 10)
  const overdueTasks = tasks.filter(task => task.status !== 'done' && task.due_date && task.due_date < todayStr)

  return (
    <div className="ops-module">
      <div className="ops-tabs" role="tablist" aria-label="协同工作流模块">
        {TABS.map(item => (
          <button key={item.id} type="button" role="tab" aria-selected={tab === item.id} className={`ops-tab ${tab === item.id ? 'active' : ''}`.trim()} onClick={() => setTab(item.id)}>
            <i className={item.icon} aria-hidden="true" /> {item.label}
          </button>
        ))}
      </div>

      {tab === 'overview' ? (
        <>
          <div className="fs-kpi-grid">
            <Kpi label="协同任务" value={summary.tasks?.total || 0} hint={`进行中 ${summary.tasks?.in_progress || 0} · 已完成 ${summary.tasks?.done || 0}`} icon="fa-solid fa-list-check" />
            <Kpi label="逾期任务" value={summary.tasks?.overdue || 0} hint="未完成且已过截止日期" icon="fa-solid fa-clock" tone={(summary.tasks?.overdue || 0) > 0 ? 'danger' : 'primary'} />
            <Kpi label="知识文档" value={summary.documents?.total || 0} hint={`已发布 ${summary.documents?.published || 0} · 草稿 ${summary.documents?.draft || 0}`} icon="fa-solid fa-book-open" />
            <Kpi label="待审批" value={summary.workflows?.pending || 0} hint={`已通过 ${summary.workflows?.approved || 0} · 已驳回 ${summary.workflows?.rejected || 0}`} icon="fa-solid fa-stamp" />
          </div>
          <Section title="逾期任务" subtitle="未完成且已超过截止日期的协同任务" actions={<button type="button" className="btn btn-secondary btn-sm" onClick={() => setTab('tasks')}>查看全部任务</button>}>
            {overdueTasks.length === 0 ? <Empty text="当前没有逾期任务" icon="fa-solid fa-circle-check" /> : (
              <div className="ops-list">
                {overdueTasks.map(task => {
                  const meta = TASK_STATUS[task.status] || { label: task.status, tone: 'neutral' }
                  return (
                    <div className="ops-list-item" key={task.id}>
                      <div className="ops-list-main">
                        <div className="ops-list-title">{task.title} <Badge tone={meta.tone}>{meta.label}</Badge></div>
                        <div className="ops-list-sub">{task.assignee_name || '未分配'} · {task.project_name || '日常协同'} · 截止 {formatDate(task.due_date)}</div>
                      </div>
                      <div className="ops-list-side"><Badge tone="danger">已逾期</Badge></div>
                    </div>
                  )
                })}
              </div>
            )}
          </Section>
          <div className="ops-grid-2">
            <Section title="最近协同任务" subtitle="按优先级与截止日期跟踪" actions={<button type="button" className="btn btn-secondary btn-sm" onClick={() => setTab('tasks')}>查看全部</button>}>
              {(summary.recent_tasks || []).length === 0 ? <Empty text="暂无协同任务" /> : (
                <div className="ops-list">
                  {summary.recent_tasks.map(task => {
                    const meta = TASK_STATUS[task.status] || { label: task.status, tone: 'neutral' }
                    return (
                      <div className="ops-list-item" key={task.id}>
                        <div className="ops-list-main">
                          <div className="ops-list-title">{task.title} <Badge tone={meta.tone}>{meta.label}</Badge></div>
                          <div className="ops-list-sub">{task.assignee_name || '未分配'} · {task.project_name || '日常协同'} · 截止 {formatDate(task.due_date)}</div>
                        </div>
                        <div className="ops-list-side"><Badge tone={(PRIORITY_META[task.priority] || {}).tone || 'neutral'}>{(PRIORITY_META[task.priority] || {}).label || task.priority}</Badge></div>
                      </div>
                    )
                  })}
                </div>
              )}
            </Section>
            <Section title="待处理审批" subtitle="点击查看审批详情并处理" actions={<button type="button" className="btn btn-secondary btn-sm" onClick={() => setTab('workflows')}>查看全部</button>}>
              {(summary.pending_approvals || []).length === 0 ? <Empty text="暂无待审批事项" icon="fa-solid fa-stamp" /> : (
                <div className="ops-list">
                  {summary.pending_approvals.map(item => (
                    <button type="button" className="ops-list-item ops-list-button" key={item.id} onClick={() => openInstance(item.id)}>
                      <div className="ops-list-main">
                        <div className="ops-list-title">{item.title} <Badge tone="warning">审批中</Badge></div>
                        <div className="ops-list-sub">{item.definition_name} · 申请人 {item.applicant_name || '-'}</div>
                      </div>
                      <div className="ops-list-side"><i className="fa-solid fa-chevron-right" aria-hidden="true" /></div>
                    </button>
                  ))}
                </div>
              )}
            </Section>
          </div>
        </>
      ) : null}

      {tab === 'tasks' ? (
        <Section
          title="协同任务"
          subtitle="跨部门任务分派、进度跟踪与逾期提醒"
          actions={canManage ? <button type="button" className="btn btn-primary btn-sm" onClick={() => setTaskModal({ id: null, form: { ...emptyTask } })}><i className="fa-solid fa-plus" /> 新建任务</button> : null}
        >
          <Table
            columns={[
              { key: 'title', title: '任务', render: row => <strong>{row.title}</strong> },
              { key: 'project_name', title: '关联项目', render: row => row.project_name || '-' },
              { key: 'assignee_name', title: '负责人', render: row => row.assignee_name || '-' },
              { key: 'priority', title: '优先级', render: row => { const meta = PRIORITY_META[row.priority] || { label: row.priority, tone: 'neutral' }; return <Badge tone={meta.tone}>{meta.label}</Badge> } },
              { key: 'status', title: '状态', render: row => { const meta = TASK_STATUS[row.status] || { label: row.status, tone: 'neutral' }; return <Badge tone={meta.tone}>{meta.label}</Badge> } },
              { key: 'due_date', title: '截止日期', render: row => <span className={row.status !== 'done' && row.due_date && row.due_date < new Date().toISOString().slice(0, 10) ? 'ops-text-danger' : ''}>{formatDate(row.due_date)}</span> },
              ...(canManage ? [{ key: 'actions', title: '操作', render: row => (
                <div className="fs-row-actions">
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setTaskModal({ id: row.id, form: { ...emptyTask, ...row } })}>编辑</button>
                  <button type="button" className="btn btn-danger-ghost btn-sm" onClick={() => remove(`/operations/collaboration/tasks/${row.id}`, '协同任务')}>删除</button>
                </div>
              ) }] : []),
            ]}
            rows={tasks}
            empty="暂无协同任务"
          />
        </Section>
      ) : null}

      {tab === 'documents' ? (
        <Section
          title="知识文档"
          subtitle="沉淀标准作业流程、制度与模板，支持版本记录"
          actions={canManage ? <button type="button" className="btn btn-primary btn-sm" onClick={() => setDocModal({ id: null, form: { ...emptyDoc } })}><i className="fa-solid fa-plus" /> 新建文档</button> : null}
        >
          <div className="ops-card-grid">
            {documents.length === 0 ? <Empty text="暂无知识文档" icon="fa-solid fa-book-open" /> : documents.map(doc => (
              <div className="ops-doc-card" key={doc.id}>
                <div className="ops-doc-head">
                  <span className="ops-doc-icon"><i className="fa-solid fa-file-lines" aria-hidden="true" /></span>
                  <div className="ops-doc-title">
                    <h4>{doc.title}</h4>
                    <span>{doc.category} · v{doc.version} · {doc.owner_name || '-'}</span>
                  </div>
                  <Badge tone={doc.status === 'published' ? 'success' : doc.status === 'draft' ? 'warning' : 'neutral'}>{doc.status === 'published' ? '已发布' : doc.status === 'draft' ? '草稿' : '已归档'}</Badge>
                </div>
                <p className="ops-doc-content">{doc.content || '暂无内容'}</p>
                <div className="ops-doc-foot">
                  <span>更新于 {formatDateTime(doc.updated_at)}</span>
                  {canManage ? (
                    <div className="fs-row-actions">
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setDocModal({ id: doc.id, form: { ...emptyDoc, ...doc } })}>编辑</button>
                      <button type="button" className="btn btn-danger-ghost btn-sm" onClick={() => remove(`/operations/collaboration/documents/${doc.id}`, '文档')}>删除</button>
                    </div>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        </Section>
      ) : null}

      {tab === 'workflows' ? (
        <>
          <Section
            title="审批流程定义"
            subtitle="配置多级审批节点，支持按模块复用"
            actions={canManage ? <button type="button" className="btn btn-primary btn-sm" onClick={() => setWorkflowModal({ id: null, form: { ...emptyWorkflow, steps: [{ name: '部门负责人审批', role: '部门负责人' }] } })}><i className="fa-solid fa-plus" /> 新建流程</button> : null}
          >
            <Table
              columns={[
                { key: 'name', title: '流程名称', render: row => <strong>{row.name}</strong> },
                { key: 'module', title: '适用模块', render: row => ({ finance: '财务', inventory: '供应链', hr: '人力', general: '通用' }[row.module] || row.module || '-') },
                { key: 'steps', title: '审批节点', render: row => <div className="ops-chip-list">{(row.steps || []).map((step, i) => <span className="ops-chip" key={i}>{i + 1}. {step.name}</span>)}</div> },
                { key: 'instance_count', title: '实例数', align: 'right', render: row => row.instance_count || 0 },
                { key: 'pending_count', title: '待审批', align: 'right', render: row => row.pending_count || 0 },
                { key: 'status', title: '状态', render: row => <Badge tone={row.status === 'active' ? 'success' : 'neutral'}>{row.status === 'active' ? '启用' : '停用'}</Badge> },
                ...(canManage ? [{ key: 'actions', title: '操作', render: row => (
                  <div className="fs-row-actions">
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setWorkflowModal({ id: row.id, form: { ...emptyWorkflow, ...row, steps: row.steps?.length ? row.steps : [{ name: '审批', role: '' }] } })}>编辑</button>
                    <button type="button" className="btn btn-danger-ghost btn-sm" onClick={() => remove(`/operations/collaboration/workflows/${row.id}`, '审批流程')}>删除</button>
                  </div>
                ) }] : []),
              ]}
              rows={workflows}
              empty="暂无审批流程"
            />
          </Section>
          <Section
            title="审批实例"
            subtitle="查看审批进度并处理待办"
            actions={canManage ? <button type="button" className="btn btn-primary btn-sm" onClick={() => setInstanceModal({ form: { ...emptyInstance } })}><i className="fa-solid fa-plus" /> 发起审批</button> : null}
          >
            <Table
              columns={[
                { key: 'title', title: '申请事项', render: row => <button type="button" className="ops-link-btn" onClick={() => openInstance(row.id)}>{row.title}</button> },
                { key: 'definition_name', title: '审批流程', render: row => row.definition_name || '-' },
                { key: 'applicant_name', title: '申请人', render: row => row.applicant_name || '-' },
                { key: 'current_step_name', title: '当前节点', render: row => row.status === 'pending' ? `${row.current_step_name || '-'} (${row.current_step + 1}/${row.total_steps})` : '-' },
                { key: 'status', title: '状态', render: row => { const meta = WORKFLOW_STATUS[row.status] || { label: row.status, tone: 'neutral' }; return <Badge tone={meta.tone}>{meta.label}</Badge> } },
                { key: 'created_at', title: '提交时间', render: row => formatDateTime(row.created_at) },
                ...(canManage ? [{ key: 'actions', title: '操作', render: row => (
                  <div className="fs-row-actions">
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => openInstance(row.id)}>详情</button>
                    <button type="button" className="btn btn-danger-ghost btn-sm" onClick={() => remove(`/operations/collaboration/workflow-instances/${row.id}`, '审批实例')}>删除</button>
                  </div>
                ) }] : []),
              ]}
              rows={instances}
              empty="暂无审批实例"
            />
          </Section>
        </>
      ) : null}

      {taskModal ? (
        <Modal open title={taskModal.id ? '编辑协同任务' : '新建协同任务'} onClose={() => setTaskModal(null)} footer={(
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setTaskModal(null)}>取消</button>
            <button type="submit" form="task-form" className="btn btn-primary" disabled={saving}>{saving ? '保存中...' : '保存'}</button>
          </>
        )}>
          <form id="task-form" className="fs-form-grid" onSubmit={submitTask}>
            <Field label="任务标题" className="ops-span-2"><TextInput value={taskModal.form.title || ''} onChange={e => setTaskModal(m => ({ ...m, form: { ...m.form, title: e.target.value } }))} required /></Field>
            <Field label="关联项目"><SelectInput value={taskModal.form.project_id || ''} onChange={e => setTaskModal(m => ({ ...m, form: { ...m.form, project_id: e.target.value } }))} options={projectOptions} placeholder="可选" /></Field>
            <Field label="负责人"><SelectInput value={taskModal.form.assignee_id || ''} onChange={e => setTaskModal(m => ({ ...m, form: { ...m.form, assignee_id: e.target.value } }))} options={userOptions} placeholder="请选择负责人" /></Field>
            <Field label="优先级"><SelectInput value={taskModal.form.priority || 'normal'} onChange={e => setTaskModal(m => ({ ...m, form: { ...m.form, priority: e.target.value } }))} options={[{ value: 'high', label: '高' }, { value: 'normal', label: '中' }, { value: 'low', label: '低' }]} /></Field>
            <Field label="状态"><SelectInput value={taskModal.form.status || 'todo'} onChange={e => setTaskModal(m => ({ ...m, form: { ...m.form, status: e.target.value } }))} options={Object.entries(TASK_STATUS).map(([value, meta]) => ({ value, label: meta.label }))} /></Field>
            <Field label="截止日期"><TextInput type="date" value={taskModal.form.due_date || ''} onChange={e => setTaskModal(m => ({ ...m, form: { ...m.form, due_date: e.target.value } }))} /></Field>
            <Field label="任务描述" className="ops-span-2"><TextArea value={taskModal.form.description || ''} onChange={e => setTaskModal(m => ({ ...m, form: { ...m.form, description: e.target.value } }))} /></Field>
          </form>
        </Modal>
      ) : null}

      {docModal ? (
        <Modal open size={620} title={docModal.id ? '编辑文档' : '新建文档'} onClose={() => setDocModal(null)} footer={(
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setDocModal(null)}>取消</button>
            <button type="submit" form="doc-form" className="btn btn-primary" disabled={saving}>{saving ? '保存中...' : '保存'}</button>
          </>
        )}>
          <form id="doc-form" className="fs-form-grid" onSubmit={submitDoc}>
            <Field label="文档标题" className="ops-span-2"><TextInput value={docModal.form.title || ''} onChange={e => setDocModal(m => ({ ...m, form: { ...m.form, title: e.target.value } }))} required /></Field>
            <Field label="分类"><SelectInput value={docModal.form.category || 'general'} onChange={e => setDocModal(m => ({ ...m, form: { ...m.form, category: e.target.value } }))} options={[{ value: 'process', label: '流程规范' }, { value: 'policy', label: '制度办法' }, { value: 'template', label: '模板' }, { value: 'general', label: '通用' }]} /></Field>
            <Field label="状态"><SelectInput value={docModal.form.status || 'draft'} onChange={e => setDocModal(m => ({ ...m, form: { ...m.form, status: e.target.value } }))} options={[{ value: 'draft', label: '草稿' }, { value: 'published', label: '已发布' }, { value: 'archived', label: '已归档' }]} /></Field>
            <Field label="共享范围"><TextInput value={docModal.form.shared_with || ''} onChange={e => setDocModal(m => ({ ...m, form: { ...m.form, shared_with: e.target.value } }))} placeholder="例如：全员 / 财务部" /></Field>
            <Field label="文档内容" className="ops-span-2"><TextArea rows={8} value={docModal.form.content || ''} onChange={e => setDocModal(m => ({ ...m, form: { ...m.form, content: e.target.value } }))} /></Field>
          </form>
        </Modal>
      ) : null}

      {workflowModal ? (
        <Modal open size={620} title={workflowModal.id ? '编辑审批流程' : '新建审批流程'} onClose={() => setWorkflowModal(null)} footer={(
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setWorkflowModal(null)}>取消</button>
            <button type="submit" form="workflow-form" className="btn btn-primary" disabled={saving}>{saving ? '保存中...' : '保存'}</button>
          </>
        )}>
          <form id="workflow-form" className="fs-form-grid" onSubmit={submitWorkflow}>
            <Field label="流程名称"><TextInput value={workflowModal.form.name || ''} onChange={e => setWorkflowModal(m => ({ ...m, form: { ...m.form, name: e.target.value } }))} required /></Field>
            <Field label="适用模块"><SelectInput value={workflowModal.form.module || 'general'} onChange={e => setWorkflowModal(m => ({ ...m, form: { ...m.form, module: e.target.value } }))} options={[{ value: 'finance', label: '财务' }, { value: 'inventory', label: '供应链' }, { value: 'hr', label: '人力' }, { value: 'general', label: '通用' }]} /></Field>
            <Field label="流程说明" className="ops-span-2"><TextArea value={workflowModal.form.description || ''} onChange={e => setWorkflowModal(m => ({ ...m, form: { ...m.form, description: e.target.value } }))} /></Field>
            <div className="ops-span-2">
              <div className="ops-items-head">
                <span className="fs-field-label">审批节点</span>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setWorkflowModal(m => ({ ...m, form: { ...m.form, steps: [...m.form.steps, { name: '', role: '' }] } }))}><i className="fa-solid fa-plus" /> 添加节点</button>
              </div>
              {workflowModal.form.steps.map((step, index) => (
                <div className="ops-item-row" key={index}>
                  <TextInput value={step.name || ''} onChange={e => setWorkflowModal(m => ({ ...m, form: { ...m.form, steps: m.form.steps.map((s, i) => i === index ? { ...s, name: e.target.value } : s) } }))} placeholder={`节点 ${index + 1} 名称`} required />
                  <TextInput value={step.role || ''} onChange={e => setWorkflowModal(m => ({ ...m, form: { ...m.form, steps: m.form.steps.map((s, i) => i === index ? { ...s, role: e.target.value } : s) } }))} placeholder="审批角色" />
                  <button type="button" className="btn btn-danger-ghost btn-sm" onClick={() => setWorkflowModal(m => ({ ...m, form: { ...m.form, steps: m.form.steps.filter((_, i) => i !== index) } }))} disabled={workflowModal.form.steps.length <= 1} aria-label="移除节点"><i className="fa-solid fa-trash" /></button>
                </div>
              ))}
            </div>
          </form>
        </Modal>
      ) : null}

      {instanceModal ? (
        <Modal open title="发起审批" onClose={() => setInstanceModal(null)} footer={(
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setInstanceModal(null)}>取消</button>
            <button type="submit" form="instance-form" className="btn btn-primary" disabled={saving}>{saving ? '提交中...' : '提交审批'}</button>
          </>
        )}>
          <form id="instance-form" className="fs-form-grid" onSubmit={submitInstance}>
            <Field label="审批流程" className="ops-span-2"><SelectInput value={instanceModal.form.definition_id || ''} onChange={e => setInstanceModal(m => ({ ...m, form: { ...m.form, definition_id: e.target.value } }))} options={workflowOptions} placeholder="请选择审批流程" required /></Field>
            <Field label="申请标题" className="ops-span-2"><TextInput value={instanceModal.form.title || ''} onChange={e => setInstanceModal(m => ({ ...m, form: { ...m.form, title: e.target.value } }))} required /></Field>
            <Field label="业务类型"><TextInput value={instanceModal.form.business_type || ''} onChange={e => setInstanceModal(m => ({ ...m, form: { ...m.form, business_type: e.target.value } }))} placeholder="例如：expense" /></Field>
            <Field label="业务数据（JSON）" className="ops-span-2"><TextArea rows={4} value={instanceModal.form.payloadText || ''} onChange={e => setInstanceModal(m => ({ ...m, form: { ...m.form, payloadText: e.target.value } }))} /></Field>
          </form>
        </Modal>
      ) : null}

      {detail ? (
        <Modal open size={640} title={`审批详情 · ${detail.title}`} onClose={() => setDetail(null)}>
          <div className="ops-detail">
            <div className="ops-detail-grid">
              <div><span>审批流程</span><strong>{detail.definition_name}</strong></div>
              <div><span>申请人</span><strong>{detail.applicant_name || '-'}</strong></div>
              <div><span>当前状态</span><Badge tone={(WORKFLOW_STATUS[detail.status] || {}).tone || 'neutral'}>{(WORKFLOW_STATUS[detail.status] || {}).label || detail.status}</Badge></div>
              <div><span>当前节点</span><strong>{detail.status === 'pending' ? `${detail.current_step_name || '-'} (${detail.current_step + 1}/${detail.total_steps})` : '已结束'}</strong></div>
            </div>
            <div>
              <h4 className="ops-subtitle">审批进度</h4>
              <div className="ops-steps">
                {(detail.steps || []).map((step, index) => {
                  const done = index < detail.current_step || detail.status === 'approved'
                  const current = detail.status === 'pending' && index === detail.current_step
                  return (
                    <div className={`ops-step ${done ? 'done' : ''} ${current ? 'current' : ''}`.trim()} key={index}>
                      <span className="ops-step-no">{done ? <i className="fa-solid fa-check" aria-hidden="true" /> : index + 1}</span>
                      <div><strong>{step.name}</strong><span>{step.role || '审批人'}</span></div>
                    </div>
                  )
                })}
              </div>
            </div>
            <div>
              <h4 className="ops-subtitle">审批记录</h4>
              {(detail.actions || []).length === 0 ? <Empty text="暂无审批记录" /> : (
                <ul className="ops-timeline">
                  {detail.actions.map(action => (
                    <li key={action.id}>
                      <span className={`ops-timeline-dot ${action.action === 'approve' ? 'success' : 'danger'}`.trim()} />
                      <div>
                        <div className="ops-timeline-title">{action.step_name} · {action.action === 'approve' ? '通过' : '驳回'}</div>
                        <div className="ops-timeline-meta">{action.actor_name || '-'} · {formatDateTime(action.created_at)}{action.comment ? ` · ${action.comment}` : ''}</div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            {detail.status === 'pending' && canManage ? (
              <div className="ops-approval-box">
                <Field label="审批意见"><TextArea value={actionComment} onChange={e => setActionComment(e.target.value)} placeholder="填写审批意见（可选）" /></Field>
                <div className="ops-form-actions">
                  <button type="button" className="btn btn-danger" disabled={saving} onClick={() => act('reject')}>驳回</button>
                  <button type="button" className="btn btn-primary" disabled={saving} onClick={() => act('approve')}>通过</button>
                </div>
              </div>
            ) : null}
          </div>
        </Modal>
      ) : null}
    </div>
  )
}
