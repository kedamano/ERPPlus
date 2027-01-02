import { useState, useEffect, useCallback } from 'react'
import { useQueryState } from '../hooks/useQueryState'
import api from '../utils/api'
import Pagination from '../components/Pagination'
import './SharedPages.css'
import { NumberInput, SearchInput, SelectInput, TextArea, TextInput } from '../components/ui/FormControls'
import { notifyError, notifySuccess } from '../utils/feedback'
import { EmptyState, ErrorState, LoadingState } from '../components/ui/StateView'

const STATUS_MAP = { planning: ['规划中', 'badge-warning'], in_progress: ['进行中', 'badge-primary'], completed: ['已完成', 'badge-success'], on_hold: ['暂停', 'badge-secondary'], cancelled: ['已取消', 'badge-danger'] }
const PRIORITY_MAP = { high: ['高', 'badge-danger'], medium: ['中', 'badge-warning'], low: ['低', 'badge-secondary'] }
const TASK_STATUS = { todo: ['待开始', 'badge-secondary'], in_progress: ['进行中', 'badge-primary'], done: ['已完成', 'badge-success'] }

export default function ProjectsPage() {
  const { values, setParams } = useQueryState({ tab: 'list', page: 1, project: '' })
  const tab = values.tab
  const page = Number(values.page) || 1
  const setPage = (next) => setParams({ page: next }, { replace: false })
  const setTab = (next) => setParams({ tab: next }, { replace: false })
  const [projects, setProjects] = useState([])
  const [selectedProject, setSelectedProject] = useState(null)
  const [tasks, setTasks] = useState([])
  const [stats, setStats] = useState({})
  const [users, setUsers] = useState([])
  const [customers, setCustomers] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [tasksLoading, setTasksLoading] = useState(false)
  const [tasksError, setTasksError] = useState('')
  const [search, setSearch] = useState('')
  const [modal, setModal] = useState(null)
  const [form, setForm] = useState({})
  const [totalPages, setTotalPages] = useState(1)
  const [total, setTotal] = useState(0)
  const [limit] = useState(12)

  const refreshStats = () => api.get('/projects/stats/overview').then(setStats).catch(() => {})

  useEffect(() => {
    api.get('/projects/stats/overview').then(setStats).catch(() => {})
    api.get('/users', { params: { limit: 100 } }).then(r => setUsers(r.data || [])).catch(() => {})
    api.get('/crm/customers', { params: { limit: 100 } }).then(r => setCustomers(r.data || [])).catch(() => {})
  }, [])

  const loadProjects = useCallback((p = page, s = search) => {
    setLoading(true)
    setError('')
    api.get('/projects', { params: { page: p, limit, search: s } }).then(r => {
      setProjects(r.data || [])
      setTotal(r.total || 0)
      setTotalPages(r.totalPages || 1)
    }).catch(e => {
      setError(e?.error || e?.message || '加载项目失败')
    }).finally(() => setLoading(false))
  }, [page, limit, search])

  useEffect(() => { loadProjects(page, search) }, [page, search])

  const loadTasks = useCallback((projectId, p = 1) => {
    setTasksLoading(true)
    setTasksError('')
    api.get(`/projects/${projectId}/tasks`, { params: { page: p, limit: 50 } }).then(r => {
      setTasks(r.data || [])
    }).catch(e => {
      setTasksError(e?.error || e?.message || '加载任务失败')
    }).finally(() => setTasksLoading(false))
  }, [])

  const selectProject = (p) => {
    setSelectedProject(p)
    setTasks([])
    setTasksError('')
    setParams({ tab: 'tasks', project: p.id }, { replace: false })
    loadTasks(p.id)
  }

  useEffect(() => {
    if (!values.project) return
    const found = projects.find(p => p.id === values.project)
    if (found && selectedProject?.id !== found.id) {
      setSelectedProject(found)
      loadTasks(found.id)
    }
  }, [values.project, projects, selectedProject, loadTasks])

  const openModal = (type, data = {}) => { setModal(type); setForm(data) }
  const closeModal = () => { setModal(null); setForm({}) }

  const saveProject = async () => {
    if (!form.name?.trim()) return notifyError(null, '请填写项目名称')
    const progress = Number(form.progress || 0)
    if (!Number.isFinite(progress) || progress < 0 || progress > 100) return notifyError(null, '项目进度需在 0-100 之间')
    if (form.budget !== '' && form.budget != null && Number(form.budget) < 0) return notifyError(null, '预算金额不能为负数')
    if (form.start_date && form.end_date && form.end_date < form.start_date) return notifyError(null, '截止日期不能早于开始日期')
    try {
      const payload = { ...form, name: form.name.trim() }
      if (form.id) await api.put(`/projects/${form.id}`, payload)
      else await api.post('/projects', payload)
      notifySuccess('项目已保存')
      closeModal(); loadProjects(page, search); refreshStats()
    } catch (e) { notifyError(e, '保存失败') }
  }

  const saveTask = async () => {
    if (!form.title?.trim()) return notifyError(null, '请填写任务标题')
    try {
      const payload = { ...form, title: form.title.trim() }
      if (form.id) await api.put(`/projects/tasks/${form.id}`, payload)
      else await api.post(`/projects/${selectedProject.id}/tasks`, payload)
      notifySuccess('任务已保存')
      closeModal(); loadTasks(selectedProject.id); refreshStats()
    } catch (e) { notifyError(e, '保存失败') }
  }

  const updateTaskStatus = async (task, status) => {
    try {
      await api.put(`/projects/tasks/${task.id}`, { ...task, status })
      notifySuccess('任务状态已更新')
      loadTasks(selectedProject.id); refreshStats()
    } catch (e) { notifyError(e, '更新失败') }
  }

  const deleteTask = async (taskId) => {
    if (!confirm('确定要删除该任务吗？')) return
    try {
      await api.delete(`/projects/tasks/${taskId}`)
      notifySuccess('任务已删除')
      loadTasks(selectedProject.id); refreshStats()
    } catch (e) { notifyError(e, '删除失败') }
  }

  const deleteProject = async (projectId) => {
    if (!confirm('确定要删除该项目及其所有任务吗？此操作不可撤销。')) return
    try {
      await api.delete(`/projects/${projectId}`)
      notifySuccess('项目已删除')
      setSelectedProject(null)
      setParams({ tab: 'list', project: '' }, { replace: false })
      loadProjects(page, search); refreshStats()
    } catch (e) { notifyError(e, '删除失败') }
  }

  const handleSearch = (e) => { setSearch(e.target.value); setPage(1) }
  const handlePageChange = (p) => setPage(p)

  const selectedName = selectedProject?.name || ''
  const tabs = [
    { id: 'list', label: '项目列表', icon: 'fa-solid fa-list' },
    ...(selectedProject ? [{ id: 'tasks', label: `${selectedName || '项目'} · 任务`, title: selectedName, icon: 'fa-solid fa-thumbtack' }] : []),
    { id: 'overview', label: '数据概览', icon: 'fa-solid fa-chart-pie' },
  ]

  const tasksByStatus = {
    todo: tasks.filter(t => t.status === 'todo'),
    in_progress: tasks.filter(t => t.status === 'in_progress'),
    done: tasks.filter(t => t.status === 'done'),
  }

  return (
    <div>
      <div className="page-header">
        <h1><i className="fa-solid fa-diagram-project" style={{marginRight:10,color:'var(--primary)'}}/>项目管理</h1>
        <p>项目规划、任务跟踪、进度管理、资源协作一体化</p>
      </div>

      <div className="stats-grid">
        <div className="stat-card"><div className="stat-icon" style={{ background: 'var(--primary-light)', color: 'var(--primary)' }}><i className="fa-solid fa-diagram-project"/></div><div className="stat-content"><div className="stat-value">{stats.total}</div><div className="stat-label">项目总数</div></div></div>
        <div className="stat-card"><div className="stat-icon" style={{ background: 'var(--primary-light)', color: 'var(--primary)' }}><i className="fa-solid fa-rocket"/></div><div className="stat-content"><div className="stat-value">{stats.inProgress}</div><div className="stat-label">进行中</div></div></div>
        <div className="stat-card"><div className="stat-icon" style={{ background: 'var(--warning-soft)', color: 'var(--warning)' }}><i className="fa-solid fa-sack-dollar"/></div><div className="stat-content"><div className="stat-value">¥{((stats.totalBudget || 0) / 10000).toFixed(0)}万</div><div className="stat-label">总预算</div></div></div>
        <div className="stat-card"><div className="stat-icon" style={{ background: 'var(--danger-soft)', color: 'var(--danger)' }}><i className="fa-solid fa-clock"/></div><div className="stat-content"><div className="stat-value" style={{ color: stats.overdueProjects > 0 ? 'var(--danger)' : 'inherit' }}>{stats.overdueProjects}</div><div className="stat-label">逾期项目</div></div></div>
      </div>

      <div className="tabs" role="tablist">
        {tabs.map(t => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}
            className={`tab ${tab === t.id ? 'active' : ''}`} title={t.title || t.label}>
            <i className={t.icon}/>{t.label}
          </button>
        ))}
      </div>

      {tab === 'list' && (
        <>
          <div className="search-bar">
            <SearchInput className="search-input" placeholder="搜索项目..." value={search} onChange={handleSearch} aria-label="搜索项目" />
            <button className="btn btn-primary" onClick={() => openModal('project')}><i className="fa-solid fa-plus"/>新建项目</button>
          </div>
          {loading ? <LoadingState text="加载项目..." /> : error ? (
            <ErrorState message={error} onRetry={() => loadProjects(page, search)} />
          ) : (
            <>
            {projects.length === 0 ? (
              <div className="card"><EmptyState icon="fa-solid fa-diagram-project" title="暂无项目" hint="点击「新建项目」创建第一个项目" /></div>
            ) : (
            <div className="project-grid">
              {projects.map(p => (
                <div key={p.id} className="card project-card">
                  <div className="card-header">
                    <div style={{ minWidth: 0 }}>
                      <div className="project-name" title={p.name || ''}>{p.name || '-'}</div>
                      <div className="project-code">{p.code || '-'}</div>
                    </div>
                    <div className="project-badges">
                      <span className={`badge ${STATUS_MAP[p.status]?.[1] || 'badge-secondary'}`}>{STATUS_MAP[p.status]?.[0] || p.status || '-'}</span>
                      <span className={`badge ${PRIORITY_MAP[p.priority]?.[1] || 'badge-secondary'}`}>{p.priority ? `${PRIORITY_MAP[p.priority]?.[0] || p.priority}优先` : '-'}</span>
                      {p.end_date && p.end_date < new Date().toISOString().slice(0, 10) && p.status !== 'completed' ? <span className="badge badge-danger">项目逾期</span> : null}
                    </div>
                  </div>
                  <div className="card-body">
                    <div style={{ marginBottom: 14 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6, fontSize: 12.5 }}>
                        <span style={{ color: 'var(--text-muted)' }}>项目进度</span>
                        <span style={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{p.progress ?? 0}%</span>
                      </div>
                      <div className="progress-bar">
                        <div className="progress-fill" style={{ width: `${p.progress ?? 0}%`, background: (p.progress ?? 0) >= 80 ? 'var(--success)' : (p.progress ?? 0) >= 40 ? 'var(--primary)' : 'var(--warning)' }} />
                      </div>
                    </div>

                    <div className="project-meta-grid">
                      <div className="project-meta-item"><span>负责人</span><strong>{p.manager_name || '-'}</strong></div>
                      <div className="project-meta-item"><span>客户</span><strong>{p.customer_name || '内部项目'}</strong></div>
                      <div className="project-meta-item"><span>预算</span><strong>¥{(Number(p.budget || 0) / 10000).toFixed(0)}万</strong></div>
                      <div className="project-meta-item"><span>实耗</span><strong>¥{(Number(p.actual_cost || 0) / 10000).toFixed(0)}万</strong></div>
                      <div className="project-meta-item"><span>开始</span><strong>{p.start_date || '-'}</strong></div>
                      <div className="project-meta-item"><span>截止</span><strong style={{ color: p.end_date && p.end_date < new Date().toISOString().slice(0,10) && p.status !== 'completed' ? 'var(--danger)' : 'inherit' }}>{p.end_date || '-'}</strong></div>
                    </div>

                    <div className="project-footer">
                      <span className="project-task-count">
                        <i className="fa-solid fa-list-check" /> 任务 {p.done_count ?? 0}/{p.task_count ?? 0}
                      </span>
                      <div className="table-actions">
                        <button className="btn btn-secondary btn-sm" onClick={() => openModal('project', p)}>编辑</button>
                        <button className="btn btn-primary btn-sm" onClick={() => selectProject(p)}>查看任务</button>
                        <button className="btn btn-sm btn-danger-ghost" onClick={(e) => { e.stopPropagation(); deleteProject(p.id) }} title="删除项目" aria-label="删除项目"><i className="fa-solid fa-trash-can"/></button>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
            )}
            <Pagination total={total} page={page} limit={limit} totalPages={totalPages} onChange={handlePageChange} />
            </>
          )}
        </>
      )}

      {tab === 'tasks' && selectedProject && (
        <>
          <div style={{ marginBottom: 16, display: 'flex', alignItems: 'center', gap: 12 }}>
            <button className="btn btn-secondary btn-sm" onClick={() => setTab('list')}><i className="fa-solid fa-arrow-left" /> 返回</button>
            <div>
              <span style={{ fontWeight: 600, fontSize: 16 }} title={selectedProject.name}>{selectedProject.name}</span>
              <span style={{ marginLeft: 12, fontSize: 13, color: 'var(--text-muted)' }}>进度 {selectedProject.progress ?? 0}%</span>
            </div>
            <button className="btn btn-primary btn-sm" style={{ marginLeft: 'auto' }} onClick={() => openModal('task')}><i className="fa-solid fa-plus"/>新增任务</button>
          </div>

          {tasksLoading ? <LoadingState text="加载任务..." /> : tasksError ? (
            <ErrorState message={tasksError} onRetry={() => loadTasks(selectedProject.id)} />
          ) : (
          <div className="kanban">
            {[['todo', '待开始', 'fa-solid fa-hourglass-half'], ['in_progress', '进行中', 'fa-solid fa-rocket'], ['done', '已完成', 'fa-solid fa-circle-check']].map(([status, label, icon]) => (
              <div className="kanban-col" key={status}>
                <div className="kanban-col-header">
                  <span><i className={icon} style={{ marginRight: 6 }} /> {label}</span>
                  <span className="badge badge-secondary">{tasksByStatus[status]?.length || 0}</span>
                </div>
                <div className="kanban-col-body">
                  {tasksByStatus[status]?.map(task => (
                    <div key={task.id} className="kanban-card" onClick={() => openModal('task', task)}>
                      <div style={{ fontWeight: 500, marginBottom: 8, fontSize: 14 }} title={task.title || ''}>{task.title || '-'}</div>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
                        <span className={`badge ${PRIORITY_MAP[task.priority]?.[1] || 'badge-secondary'}`} style={{ fontSize: 11 }}>
                          {PRIORITY_MAP[task.priority]?.[0] || task.priority || '-'}
                        </span>
                        {task.due_date && task.due_date < new Date().toISOString().slice(0, 10) && task.status !== 'done' ? <span className="badge badge-danger" style={{ fontSize: 11 }}>任务逾期</span> : null}
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span>{task.assignee_name || '未分配'}</span>
                        <span style={{ color: task.due_date && task.due_date < new Date().toISOString().slice(0,10) && task.status !== 'done' ? 'var(--danger)' : 'inherit' }}>{task.due_date || '-'}</span>
                      </div>
                      {(task.progress ?? 0) > 0 && (
                        <div className="progress-bar" style={{ marginTop: 8 }}>
                          <div className="progress-fill" style={{ width: `${task.progress ?? 0}%` }} />
                        </div>
                      )}
                      {status !== 'done' && (
                        <div style={{ marginTop: 8, display: 'flex', gap: 6 }} onClick={e => e.stopPropagation()}>
                          {status === 'todo' && <button className="btn btn-secondary btn-sm" style={{ fontSize: 11 }} onClick={() => updateTaskStatus(task, 'in_progress')}>开始</button>}
                          {status === 'in_progress' && <button className="btn btn-success btn-sm" style={{ fontSize: 11 }} onClick={() => updateTaskStatus(task, 'done')}>完成</button>}
                          <button className="btn btn-sm" style={{ fontSize: 11, background: 'var(--danger-soft)', color: 'var(--danger)', border: 'none' }} onClick={() => deleteTask(task.id)}><i className="fa-solid fa-trash-can"/></button>
                        </div>
                      )}
                    </div>
                  ))}
                  {tasksByStatus[status]?.length === 0 && (
                    <div style={{ textAlign: 'center', padding: 20, color: 'var(--text-muted)', fontSize: 13 }}>暂无任务</div>
                  )}
                </div>
              </div>
            ))}
          </div>
          )}
        </>
      )}

      {tab === 'overview' && (
        <div>
          <div className="grid-2">
            <div className="card">
              <div className="card-header"><h3>项目状态分布</h3></div>
              <div className="card-body">
                {[
                  { status: 'planning', count: stats.planning, color: 'var(--warning)' },
                  { status: 'in_progress', count: stats.inProgress, color: 'var(--primary)' },
                  { status: 'completed', count: stats.completed, color: 'var(--success)' },
                ].map(item => (
                  <div key={item.status} style={{ marginBottom: 16 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4, fontSize: 14 }}>
                      <span>{STATUS_MAP[item.status]?.[0]}</span>
                      <span style={{ fontWeight: 600 }}>{item.count || 0} 个</span>
                    </div>
                    <div className="progress-bar">
                      <div className="progress-fill" style={{ width: `${((item.count || 0) / (stats.total || 1)) * 100}%`, background: item.color }} />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="card">
              <div className="card-header"><h3>任务完成情况</h3></div>
              <div className="card-body">
                {(stats.taskStats || []).map(ts => {
                  const sMap = { todo: ['待开始', '#a1a1aa'], in_progress: ['进行中', '#4f46e5'], done: ['已完成', '#16a34a'] }
                  return (
                    <div key={ts.status} style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12 }}>
                      <div style={{ width: 8, height: 8, borderRadius: '50%', background: sMap[ts.status]?.[1], flexShrink: 0 }} />
                      <span style={{ flex: 1 }}>{sMap[ts.status]?.[0] || ts.status}</span>
                      <span style={{ fontWeight: 600, fontSize: 18 }}>{ts.count}</span>
                    </div>
                  )
                })}
              </div>
            </div>
          </div>

          <div className="card" style={{ marginTop: 20 }}>
            <div className="card-header"><h3>预算执行情况</h3></div>
            <div className="card-body">
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8, fontSize: 14 }}>
                <span>总预算</span><span style={{ fontWeight: 600 }}>¥{((stats.totalBudget || 0) / 10000).toFixed(0)}万</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8, fontSize: 14 }}>
                <span>已支出</span><span style={{ fontWeight: 600, color: 'var(--danger)' }}>¥{((stats.totalCost || 0) / 10000).toFixed(0)}万</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 12, fontSize: 14 }}>
                <span>剩余预算</span><span style={{ fontWeight: 600, color: 'var(--success)' }}>¥{(((stats.totalBudget || 0) - (stats.totalCost || 0)) / 10000).toFixed(0)}万</span>
              </div>
              <div className="progress-bar" style={{ height: 10 }}>
                <div className="progress-fill" style={{ width: `${Math.min(((stats.totalCost || 0) / (stats.totalBudget || 1)) * 100, 100)}%`, background: (stats.totalCost / stats.totalBudget) > 0.9 ? 'var(--danger)' : 'var(--primary)' }} />
              </div>
              <div style={{ textAlign: 'right', fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>
                预算执行率 {(((stats.totalCost || 0) / (stats.totalBudget || 1)) * 100).toFixed(1)}%
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 新建项目弹窗 */}
      {modal === 'project' && (
        <div className="modal-overlay" onClick={closeModal}>
          <div className="modal" style={{ maxWidth: 560 }} onClick={e => e.stopPropagation()}>
            <div className="modal-header"><h2>{form.id ? '编辑项目' : '新建项目'}</h2><button className="modal-close" onClick={closeModal}><i className="fa-solid fa-xmark"/></button></div>
            <div className="modal-body">
              <div className="form-group"><label className="form-label">项目名称 *</label><TextInput  value={form.name || ''} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} /></div>
              <div className="grid-2">
                <div className="form-group"><label className="form-label">关联客户</label>
                  <SelectInput  value={form.customer_id || ''} onChange={e => setForm(f => ({ ...f, customer_id: e.target.value }))}>
                    <option value="">内部项目</option>
                    {customers.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </SelectInput>
                </div>
                <div className="form-group"><label className="form-label">优先级</label>
                  <SelectInput  value={form.priority || 'medium'} onChange={e => setForm(f => ({ ...f, priority: e.target.value }))}>
                    <option value="high">高</option><option value="medium">中</option><option value="low">低</option>
                  </SelectInput>
                </div>
                <div className="form-group"><label className="form-label">开始日期</label><TextInput  type="date" value={form.start_date || ''} onChange={e => setForm(f => ({ ...f, start_date: e.target.value }))} /></div>
                <div className="form-group"><label className="form-label">截止日期</label><TextInput  type="date" value={form.end_date || ''} onChange={e => setForm(f => ({ ...f, end_date: e.target.value }))} /></div>
                <div className="form-group"><label className="form-label">预算金额</label><NumberInput  type="number" value={form.budget || ''} onChange={e => setForm(f => ({ ...f, budget: e.target.value }))} /></div>
                <div className="form-group"><label className="form-label">项目进度</label><NumberInput  type="number" min={0} max={100} value={form.progress || 0} onChange={e => setForm(f => ({ ...f, progress: e.target.value }))} /></div>
              </div>
              <div className="form-group"><label className="form-label">项目描述</label><TextArea  rows={2} value={form.description || ''} onChange={e => setForm(f => ({ ...f, description: e.target.value }))} /></div>
            </div>
            <div className="modal-footer"><button className="btn btn-secondary" onClick={closeModal}>取消</button><button className="btn btn-primary" onClick={saveProject}>保存</button></div>
          </div>
        </div>
      )}

      {/* 新建任务弹窗 */}
      {modal === 'task' && (
        <div className="modal-overlay" onClick={closeModal}>
          <div className="modal" style={{ maxWidth: 480 }} onClick={e => e.stopPropagation()}>
            <div className="modal-header"><h2>{form.id ? '编辑任务' : '新增任务'}</h2><button className="modal-close" onClick={closeModal}><i className="fa-solid fa-xmark"/></button></div>
            <div className="modal-body">
              <div className="form-group"><label className="form-label">任务标题 *</label><TextInput  value={form.title || ''} onChange={e => setForm(f => ({ ...f, title: e.target.value }))} /></div>
              <div className="grid-2">
                <div className="form-group"><label className="form-label">负责人</label>
                  <SelectInput  value={form.assignee_id || ''} onChange={e => setForm(f => ({ ...f, assignee_id: e.target.value }))}>
                    <option value="">请选择</option>
                    {users.map(u => <option key={u.id} value={u.id}>{u.full_name}</option>)}
                  </SelectInput>
                </div>
                <div className="form-group"><label className="form-label">优先级</label>
                  <SelectInput  value={form.priority || 'medium'} onChange={e => setForm(f => ({ ...f, priority: e.target.value }))}>
                    <option value="high">高</option><option value="medium">中</option><option value="low">低</option>
                  </SelectInput>
                </div>
                <div className="form-group"><label className="form-label">状态</label>
                  <SelectInput  value={form.status || 'todo'} onChange={e => setForm(f => ({ ...f, status: e.target.value }))}>
                    <option value="todo">待开始</option><option value="in_progress">进行中</option><option value="done">已完成</option>
                  </SelectInput>
                </div>
                <div className="form-group"><label className="form-label">截止日期</label><TextInput  type="date" value={form.due_date || ''} onChange={e => setForm(f => ({ ...f, due_date: e.target.value }))} /></div>
              </div>
              <div className="form-group"><label className="form-label">任务描述</label><TextArea  rows={2} value={form.description || ''} onChange={e => setForm(f => ({ ...f, description: e.target.value }))} /></div>
            </div>
            <div className="modal-footer"><button className="btn btn-secondary" onClick={closeModal}>取消</button><button className="btn btn-primary" onClick={saveTask}>保存</button></div>
          </div>
        </div>
      )}
    </div>
  )
}
