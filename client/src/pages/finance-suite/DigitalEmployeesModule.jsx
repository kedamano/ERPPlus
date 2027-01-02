import { useState } from 'react'
import api from '../../utils/api'
import Modal from '../../components/ui/Modal'
import { notifyError, notifySuccess } from '../../utils/feedback'
import { Kpi, Section, Badge, useLoad, ErrorBox, Table, Field } from './shared'
import { NumberInput, SelectInput, TextInput } from '../../components/ui/FormControls'

const STATUS = {
  online: { label: '在线', tone: 'success' },
  busy: { label: '忙碌', tone: 'warning' },
  offline: { label: '离线', tone: 'neutral' },
}

const TASK_STATUS = {
  pending: { label: '待执行', tone: 'neutral' },
  running: { label: '执行中', tone: 'info' },
  success: { label: '成功', tone: 'success' },
  failed: { label: '失败', tone: 'danger' },
  cancelled: { label: '已取消', tone: 'neutral' },
}

const LOG_LEVEL = {
  info: { label: '信息', tone: 'info' },
  warn: { label: '警告', tone: 'warning' },
  error: { label: '错误', tone: 'danger' },
}

const TYPE = {
  rpa: 'RPA 机器人',
  ai_agent: 'AI 智能体',
  assistant: '分析助手',
}

export default function DigitalEmployeesModule() {
  const [modal, setModal] = useState(null)
  const [detail, setDetail] = useState(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [target, setTarget] = useState(null)
  const [saving, setSaving] = useState(false)
  const [form, setForm] = useState({ name: '', type: 'ai_agent', role: '', skills: '', schedule: '7×24', description: '' })
  const [runForm, setRunForm] = useState({ title: '', type: 'manual', count: '1' })
  const [selectedId, setSelectedId] = useState('')

  const stats = useLoad(() => api.get('/finance/digital-employees/stats'))
  const employees = useLoad(() => api.get('/finance/digital-employees'))
  const tasks = useLoad(() => api.get('/finance/digital-employees/tasks', { params: { limit: 20, ...(selectedId ? { employee_id: selectedId } : {}) } }), [selectedId])
  const logs = useLoad(() => api.get('/finance/digital-employees/logs', { params: { limit: 20, ...(selectedId ? { employee_id: selectedId } : {}) } }), [selectedId])

  const reloadAll = () => { stats.reload(); employees.reload(); tasks.reload(); logs.reload() }

  const openDetail = async (id) => {
    setModal('detail')
    setDetailLoading(true)
    try {
      const res = await api.get(`/finance/digital-employees/${id}`)
      setDetail(res)
    } catch (e) { notifyError(e, '加载详情失败') } finally { setDetailLoading(false) }
  }

  const saveEmployee = async () => {
    if (!form.name.trim()) { notifyError(null, '请输入数字员工名称'); return }
    setSaving(true)
    try {
      await api.post('/finance/digital-employees', {
        name: form.name.trim(), type: form.type, role: form.role || null,
        skills: form.skills.split(/[,，]/).map(s => s.trim()).filter(Boolean),
        schedule: form.schedule, description: form.description || null, status: 'online',
      })
      notifySuccess('数字员工创建成功')
      setModal(null)
      setForm({ name: '', type: 'ai_agent', role: '', skills: '', schedule: '7×24', description: '' })
      reloadAll()
    } catch (e) { notifyError(e, '创建失败') } finally { setSaving(false) }
  }

  const toggleStatus = async (emp) => {
    const next = emp.status === 'offline' ? 'online' : 'offline'
    try {
      await api.post(`/finance/digital-employees/${emp.id}/status`, { status: next })
      notifySuccess(next === 'online' ? '数字员工已上线' : '数字员工已离线')
      reloadAll()
    } catch (e) { notifyError(e, '状态切换失败') }
  }

  const runTask = async () => {
    if (!target) return
    if (!(Number(runForm.count) > 0)) { notifyError(null, '执行数量必须大于 0'); return }
    setSaving(true)
    try {
      const res = await api.post(`/finance/digital-employees/${target.id}/run`, {
        title: runForm.title || undefined, type: runForm.type, input: { count: Number(runForm.count) || 1 },
      })
      notifySuccess(res.message || '任务执行完成')
      setModal(null)
      setRunForm({ title: '', type: 'manual', count: '1' })
      reloadAll()
    } catch (e) { notifyError(e, '执行失败') } finally { setSaving(false) }
  }

  const s = stats.data || {}
  const list = employees.data || []
  const selected = list.find(emp => emp.id === selectedId) || null

  return (
    <div className="fs-module">
      <div className="fs-kpi-grid">
        <Kpi label="数字员工总数" value={s.total ?? 0} hint={`在线 ${s.online ?? 0} · 忙碌 ${s.busy ?? 0} · 离线 ${s.offline ?? 0}`} icon="fa-solid fa-robot" />
        <Kpi label="累计完成任务" value={s.tasks_completed ?? 0} hint={`全部历史累计 · 任务记录 ${s.task_total ?? 0} 条`} icon="fa-solid fa-list-check" tone="info" />
        <Kpi label="平均成功率" value={`${s.avg_success_rate ?? 0}%`} hint={`全部执行记录 · 失败 ${s.task_failed ?? 0} 次`} icon="fa-solid fa-bullseye" tone="success" />
        <Kpi label="平均执行耗时" value={`${s.avg_duration_ms ?? 0} ms`} hint="全部执行记录 · 单任务平均耗时" icon="fa-solid fa-bolt" tone="warning" />
      </div>

      <div className="fs-toolbar">
        <button type="button" className="btn btn-primary" onClick={() => setModal('create')}><i className="fa-solid fa-plus" /> 新增数字员工</button>
        <button type="button" className="btn btn-secondary" onClick={reloadAll} title="刷新数字员工数据" aria-label="刷新数字员工数据"><i className="fa-solid fa-rotate-right" /> 刷新数字员工数据</button>
      </div>

      <Section title="数字员工团队" subtitle="7×24 小时处理发票审核、费用稽核、应收催收与报表生成">
        {employees.error ? <ErrorBox error={employees.error} onRetry={employees.reload} updatedAt={employees.updatedAt} /> : (
          <div className="fs-emp-grid">
            {list.map(emp => {
              const st = STATUS[emp.status] || { label: emp.status, tone: 'neutral' }
              return (
                <article className={`fs-emp-card${selectedId === emp.id ? ' selected' : ''}`} key={emp.id}>
                  <div className="fs-emp-head">
                    <div className="fs-emp-avatar"><i className="fa-solid fa-robot" aria-hidden="true" /></div>
                    <div className="fs-emp-title">
                      <h4>{emp.name}</h4>
                      <span>{emp.code} · {TYPE[emp.type] || emp.type}</span>
                    </div>
                    <Badge tone={st.tone}>{st.label}</Badge>
                  </div>
                  <p className="fs-emp-desc">{emp.description || '暂无描述'}</p>
                  <div className="fs-emp-meta">
                    <span><i className="fa-solid fa-user-tie" /> {emp.role || '财务专员'}</span>
                    <span><i className="fa-solid fa-clock" /> {emp.schedule || '7×24'}</span>
                    <span><i className="fa-solid fa-check-double" /> 完成 {emp.tasks_completed ?? 0} · 成功率 {emp.success_rate ?? 0}%</span>
                  </div>
                  <div className="fs-tag-row">{(emp.skills || []).map(skill => <span className="fs-tag" key={skill}>{skill}</span>)}</div>
                  <div className="fs-emp-actions">
                    <button type="button" className="btn btn-primary btn-sm" disabled={emp.status === 'offline'} onClick={() => { setTarget(emp); setRunForm({ title: '', type: 'manual', count: '1' }); setModal('run') }}>
                      <i className="fa-solid fa-play" /> 执行任务
                    </button>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => toggleStatus(emp)}>{emp.status === 'offline' ? '上线' : '离线'}</button>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => openDetail(emp.id)}>详情</button>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => setSelectedId(selectedId === emp.id ? '' : emp.id)} title="按当前员工筛选下方任务与日志" aria-pressed={selectedId === emp.id}>{selectedId === emp.id ? '查看全部任务' : '筛选任务与日志'}</button>
                  </div>
                </article>
              )
            })}
            {list.length === 0 ? <div className="fs-empty"><i className="fa-solid fa-robot" /><span>暂无数字员工</span></div> : null}
          </div>
        )}
      </Section>

      <div className="fs-two-col">
        <Section title="最近执行任务" subtitle={selected ? `当前员工：${selected.name} · 最近 20 条` : '全部数字员工 · 最近 20 条'} actions={selected ? <button type="button" className="btn btn-secondary btn-sm" onClick={() => setSelectedId('')}>查看全部员工</button> : null}>
          {tasks.error ? <ErrorBox error={tasks.error} onRetry={tasks.reload} updatedAt={tasks.updatedAt} /> : (
            <Table
              loading={tasks.loading}
              rows={tasks.data?.data || []}
              empty="暂无执行记录"
              columns={[
                { key: 'employee_name', title: '数字员工', width: 130 },
                { key: 'title', title: '任务' },
                { key: 'status', title: '结果', width: 80, render: r => { const st = TASK_STATUS[r.status] || { label: r.status || '-', tone: 'neutral' }; return <Badge tone={st.tone}>{st.label}</Badge> } },
                { key: 'duration_ms', title: '耗时', width: 80, align: 'right', render: r => r.duration_ms != null ? `${r.duration_ms} ms` : '-' },
              ]}
            />
          )}
        </Section>
        <Section title="运行日志" subtitle={selected ? `当前员工：${selected.name} · 最近 20 条` : '全部数字员工 · 最近 20 条'}>
          {logs.error ? <ErrorBox error={logs.error} onRetry={logs.reload} updatedAt={logs.updatedAt} /> : (
            <Table
              loading={logs.loading}
              rows={logs.data?.data || []}
              empty="暂无运行日志"
              columns={[
                { key: 'created_at', title: '时间', width: 150 },
                { key: 'employee_name', title: '数字员工', width: 110 },
                { key: 'level', title: '级别', width: 70, render: r => { const lv = LOG_LEVEL[r.level] || { label: r.level || '-', tone: 'neutral' }; return <Badge tone={lv.tone}>{lv.label}</Badge> } },
                { key: 'message', title: '日志' },
              ]}
            />
          )}
        </Section>
      </div>

      {modal === 'create' ? (
        <Modal
          title="新增数字员工"
          size={560}
          onClose={() => setModal(null)}
          footer={(
            <>
              <button type="button" className="btn btn-secondary" onClick={() => setModal(null)}>取消</button>
              <button type="button" className="btn btn-primary" disabled={saving} onClick={saveEmployee}>{saving ? '保存中...' : '保存'}</button>
            </>
          )}
        >
          <div className="fs-form-grid">
            <Field label="名称 *"><TextInput  value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} placeholder="例如：发票审核机器人" /></Field>
            <Field label="类型">
              <SelectInput  value={form.type} onChange={e => setForm({ ...form, type: e.target.value })}>
                <option value="rpa">RPA 机器人</option>
                <option value="ai_agent">AI 智能体</option>
                <option value="assistant">分析助手</option>
              </SelectInput>
            </Field>
            <Field label="岗位角色"><TextInput  value={form.role} onChange={e => setForm({ ...form, role: e.target.value })} placeholder="例如：应收会计" /></Field>
            <Field label="工作时间"><TextInput  value={form.schedule} onChange={e => setForm({ ...form, schedule: e.target.value })} /></Field>
            <Field label="技能" hint="多个技能用逗号分隔"><TextInput  value={form.skills} onChange={e => setForm({ ...form, skills: e.target.value })} placeholder="发票识别, 三单匹配" /></Field>
            <Field label="描述"><TextInput  value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} /></Field>
          </div>
        </Modal>
      ) : null}

      {modal === 'run' && target ? (
        <Modal
          title={`执行任务 · ${target.name}`}
          onClose={() => setModal(null)}
          footer={(
            <>
              <button type="button" className="btn btn-secondary" onClick={() => setModal(null)}>取消</button>
              <button type="button" className="btn btn-primary" disabled={saving} onClick={runTask}>{saving ? '执行中...' : '开始执行'}</button>
            </>
          )}
        >
          <Field label="任务标题"><TextInput  value={runForm.title} onChange={e => setRunForm({ ...runForm, title: e.target.value })} placeholder="例如：复核 12 张销售发票" /></Field>
          <Field label="任务类型">
            <SelectInput  value={runForm.type} onChange={e => setRunForm({ ...runForm, type: e.target.value })}>
              <option value="manual">手工任务</option>
              <option value="invoice_review">发票复核</option>
              <option value="expense_audit">费用审核</option>
              <option value="ar_collection">应收催收</option>
              <option value="report">报表生成</option>
            </SelectInput>
          </Field>
          <Field label="处理数量"><NumberInput  type="number" value={runForm.count} onChange={e => setRunForm({ ...runForm, count: e.target.value })} /></Field>
        </Modal>
      ) : null}

      {modal === 'detail' ? (
        <Modal title={detail ? `数字员工 · ${detail.name}` : '数字员工详情'} size={640} onClose={() => { setModal(null); setDetail(null) }}>
          {detailLoading || !detail ? <div className="fs-loading"><div className="spinner" /><span>加载中...</span></div> : (
            <div className="fs-detail">
              <div className="fs-detail-meta">
                <span>编码：{detail.code}</span>
                <span>类型：{TYPE[detail.type] || detail.type}</span>
                <span>状态：{(STATUS[detail.status] || {}).label || detail.status}</span>
                <span>完成：{detail.tasks_completed ?? 0} 次</span>
                <span>成功率：{detail.success_rate ?? 0}%</span>
              </div>
              <h5 className="fs-detail-subtitle">最近任务</h5>
              <Table
                rows={detail.tasks || []}
                empty="暂无任务记录"
                columns={[
                  { key: 'title', title: '任务' },
                  { key: 'status', title: '结果', width: 80, render: r => { const st = TASK_STATUS[r.status] || { label: r.status || '-', tone: 'neutral' }; return <Badge tone={st.tone}>{st.label}</Badge> } },
                  { key: 'duration_ms', title: '耗时', width: 80, align: 'right', render: r => r.duration_ms != null ? `${r.duration_ms} ms` : '-' },
                ]}
              />
              <h5 className="fs-detail-subtitle">运行日志</h5>
              <ul className="fs-timeline">
                {(detail.logs || []).map(log => (
                  <li key={log.id}>
                    <span className="fs-timeline-dot" />
                    <div>
                      <div className="fs-timeline-title">{log.message}</div>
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
