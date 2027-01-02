import { useState, useEffect, useContext } from 'react'
import { AuthContext } from '../App'
import api from '../utils/api'
import Modal from '../components/ui/Modal'
import { ErrorState } from '../components/ui/StateView'
import { notifyError, notifySuccess } from '../utils/feedback'
import './SharedPages.css'
import { SelectInput, TextArea, TextInput } from '../components/ui/FormControls'
import { useQueryState } from '../hooks/useQueryState'

const TYPE_LABELS = { notice: '通知', news: '新闻', alert: '紧急', maintenance: '维护' }
const PRIORITY_LABELS = { low: '低', normal: '普通', high: '高', urgent: '紧急' }
const EMPTY_FORM = { title: '', content: '', type: 'notice', priority: 'normal', status: 'published' }

export default function Announcements() {
  const authCtx = useContext(AuthContext) || {}
  const { user } = authCtx
  const { values, setParams } = useQueryState({ id: '' })
  const [list, setList] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [showForm, setShowForm] = useState(false)
  const [editing, setEditing] = useState(null)
  const [form, setForm] = useState(EMPTY_FORM)
  const isAdmin = user?.permissions?.includes('*')

  const fetchList = () => {
    setLoading(true)
    setError('')
    api.get('/system/announcements').then(res => {
      setList(Array.isArray(res) ? res : (res?.data || res?.list || res?.items || []))
    }).catch(e => {
      setError(e?.error || e?.message || '加载公告失败')
      setList([])
    }).finally(() => setLoading(false))
  }

  useEffect(() => { fetchList() }, [])

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (!(form.title || '').trim()) return notifyError(null, '标题不能为空')
    if (!(form.content || '').trim()) return notifyError(null, '公告内容不能为空')
    setSaving(true)
    try {
      const payload = { ...form, title: (form.title || '').trim(), content: (form.content || '').trim() }
      if (editing) {
        await api.put('/system/announcements/' + editing.id, payload)
      } else {
        await api.post('/system/announcements', payload)
      }
      notifySuccess(editing ? '公告已更新' : '公告已发布')
      setShowForm(false)
      setEditing(null)
      setForm(EMPTY_FORM)
      fetchList()
    } catch (e) { notifyError(e, '保存失败') } finally { setSaving(false) }
  }

  const handleDelete = async (id) => {
    if (!confirm('确定删除这条公告？')) return
    try {
      await api.delete('/system/announcements/' + id)
      notifySuccess('公告已删除')
      fetchList()
    } catch (e) { notifyError(e, '删除失败') }
  }

  const handleEdit = (item) => {
    setEditing(item)
    setForm({
      title: item.title || '',
      content: item.content || '',
      type: item.type || 'notice',
      priority: item.priority || 'normal',
      status: item.status || 'published',
    })
    setShowForm(true)
  }

  const openCreate = () => {
    setEditing(null)
    setForm(EMPTY_FORM)
    setShowForm(true)
  }

  return (
    <div>
      <div className="page-header page-header-row">
        <div>
          <h2><i className="fa-solid fa-bullhorn" />通知公告</h2>
          <p className="page-subtitle">查看和管理系统公告与通知</p>
        </div>
        {isAdmin && (
          <button className="btn btn-primary" onClick={openCreate}>
            <i className="fa-solid fa-plus" />发布公告
          </button>
        )}
      </div>

      <Modal
        open={showForm && isAdmin}
        title={editing ? '编辑公告' : '发布公告'}
        size={560}
        onClose={() => setShowForm(false)}
        footer={(
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setShowForm(false)} disabled={saving}>取消</button>
            <button type="submit" form="announcement-form" className="btn btn-primary" disabled={saving}>
              {saving ? <><i className="fa-solid fa-spinner fa-spin" />保存中...</> : <><i className="fa-solid fa-check" />{editing ? '更新' : '发布'}</>}
            </button>
          </>
        )}
      >
        <form id="announcement-form" onSubmit={handleSubmit}>
          <div className="form-group">
            <label className="form-label" htmlFor="ann-title">标题</label>
            <TextInput id="ann-title"  value={form.title} onChange={e => setForm(f => ({ ...f, title: e.target.value }))} required />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="ann-content">内容</label>
            <TextArea id="ann-content"  rows={5} value={form.content} onChange={e => setForm(f => ({ ...f, content: e.target.value }))} />
          </div>
          <div className="form-row" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))' }}>
            <div className="form-group">
              <label className="form-label" htmlFor="ann-type">类型</label>
              <SelectInput id="ann-type"  value={form.type} onChange={e => setForm(f => ({ ...f, type: e.target.value }))}>
                <option value="notice">通知</option>
                <option value="news">新闻</option>
                <option value="alert">紧急</option>
                <option value="maintenance">维护</option>
              </SelectInput>
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="ann-priority">优先级</label>
              <SelectInput id="ann-priority"  value={form.priority} onChange={e => setForm(f => ({ ...f, priority: e.target.value }))}>
                <option value="low">低</option>
                <option value="normal">普通</option>
                <option value="high">高</option>
                <option value="urgent">紧急</option>
              </SelectInput>
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="ann-status">状态</label>
              <SelectInput id="ann-status"  value={form.status} onChange={e => setForm(f => ({ ...f, status: e.target.value }))}>
                <option value="published">立即发布</option>
                <option value="draft">草稿</option>
              </SelectInput>
            </div>
          </div>
        </form>
      </Modal>

      {loading ? (
        <div className="empty-cell"><div className="spinner" style={{ margin: 'auto' }} /></div>
      ) : error ? (
        <ErrorState message={error} onRetry={fetchList} />
      ) : list.length === 0 ? (
        <div className="card empty-cell">
          <i className="fa-solid fa-inbox" />
          暂无公告
        </div>
      ) : (() => {
        const selected = list.find(item => item.id === values.id) || list[0]
        return (
          <div className="announcements-layout">
            <div className="announcement-list" role="listbox" aria-label="通知公告列表">
              {list.map(item => {
                const active = selected?.id === item.id
                const preview = String(item.content || '').replace(/\s+/g, ' ').slice(0, 60)
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="option"
                    aria-selected={active}
                    className={`announcement-item ${active ? 'active' : ''}`.trim()}
                    onClick={() => setParams({ id: item.id }, { replace: false })}
                  >
                    <span className="announcement-item-title">{item.title || '-'}</span>
                    <span className="announcement-item-meta">
                      <span className={`badge ${item.priority === 'urgent' || item.priority === 'high' ? 'badge-danger' : item.type === 'alert' ? 'badge-warning' : 'badge-primary'}`}>
                        {TYPE_LABELS[item.type] || item.type || '-'} · {PRIORITY_LABELS[item.priority] || item.priority || '-'}
                      </span>
                      {item.status === 'draft' && <span className="badge badge-secondary">草稿</span>}
                    </span>
                    <span className="announcement-item-preview">{preview || '暂无正文'}</span>
                    <span className="announcement-item-foot">{item.creator_name || '系统'} · {item.created_at?.slice(0, 16) || '-'}</span>
                  </button>
                )
              })}
            </div>
            <article className="card announcement-reader" aria-label="公告正文">
              {selected ? (
                <>
                  <div className="announcement-reader-head">
                    <div>
                      <div className="announcement-meta">
                        <span className={`badge ${selected.priority === 'urgent' || selected.priority === 'high' ? 'badge-danger' : selected.type === 'alert' ? 'badge-warning' : 'badge-primary'}`}>
                          {TYPE_LABELS[selected.type] || selected.type || '-'} · {PRIORITY_LABELS[selected.priority] || selected.priority || '-'}
                        </span>
                        {selected.status === 'draft' && <span className="badge badge-secondary">草稿</span>}
                        <span className="cell-muted">{selected.creator_name || '系统'}</span>
                        <span className="cell-muted">{selected.created_at?.slice(0, 16) || '-'}</span>
                      </div>
                      <h3 className="announcement-reader-title">{selected.title || '-'}</h3>
                    </div>
                    {isAdmin && (
                      <div className="table-actions">
                        <button className="btn btn-sm btn-secondary" onClick={() => handleEdit(selected)} aria-label="编辑公告">
                          <i className="fa-solid fa-pen" />编辑
                        </button>
                        <button className="btn btn-sm btn-danger-ghost" onClick={() => handleDelete(selected.id)} aria-label="删除公告">
                          <i className="fa-solid fa-trash" />删除
                        </button>
                      </div>
                    )}
                  </div>
                  <div className="announcement-content-full">{selected.content || '暂无正文'}</div>
                </>
              ) : <div className="empty-cell">请选择公告查看正文</div>}
            </article>
          </div>
        )
      })()}
    </div>
  )
}
