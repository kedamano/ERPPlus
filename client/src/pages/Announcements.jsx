import { useState, useEffect } from 'react'
import { AuthContext } from '../App'
import { useContext } from 'react'
import api from '../utils/api'
import './SharedPages.css'

export default function Announcements() {
  const authCtx = useContext(AuthContext) || {}
  const { user } = authCtx
  const [list, setList] = useState([])
  const [loading, setLoading] = useState(true)
  const [showForm, setShowForm] = useState(false)
  const [editing, setEditing] = useState(null)
  const [form, setForm] = useState({ title: '', content: '', type: 'notice', priority: 'normal', status: 'published' })
  const isAdmin = user?.permissions?.includes('*')

  const fetchList = () => {
    setLoading(true)
    api.get('/system/announcements').then(res => {
      setList(res.data || res.list || res.items || [])
    }).catch(() => setList([])).finally(() => setLoading(false))
  }

  useEffect(() => { fetchList() }, [])

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (!form.title.trim()) return alert('标题不能为空')
    try {
      if (editing) {
        await api.put('/system/announcements/' + editing.id, form)
      } else {
        await api.post('/system/announcements', form)
      }
      setShowForm(false)
      setEditing(null)
      setForm({ title: '', content: '', type: 'notice', priority: 'normal', status: 'published' })
      fetchList()
    } catch (e) { alert('保存失败: ' + (e.error || '未知错误')) }
  }

  const handleDelete = async (id) => {
    if (!confirm('确定删除这条公告？')) return
    try {
      await api.delete('/system/announcements/' + id)
      fetchList()
    } catch (e) { alert('删除失败: ' + (e.error || '')) }
  }

  const handleEdit = (item) => {
    setEditing(item)
    setForm({ title: item.title, content: item.content, type: item.type, priority: item.priority, status: item.status })
    setShowForm(true)
  }

  const typeLabels = { notice: '通知', news: '新闻', alert: '紧急', maintenance: '维护' }
  const priorityLabels = { low: '低', normal: '普通', high: '高', urgent: '紧急' }

  return (
    <div>
      <div className="page-header">
        <div>
          <h2><i className="fa-solid fa-bullhorn" style={{ marginRight: 8 }} />通知公告</h2>
          <p className="page-subtitle">查看和管理系统公告与通知</p>
        </div>
        {isAdmin && (
          <button className="btn btn-primary" onClick={() => { setEditing(null); setForm({ title: '', content: '', type: 'notice', priority: 'normal', status: 'published' }); setShowForm(true) }}>
            <i className="fa-solid fa-plus" style={{ marginRight: 6 }} />发布公告
          </button>
        )}
      </div>

      {/* 表单弹窗 */}
      {showForm && isAdmin && (
        <div className="modal-overlay">
          <div className="card modal-card">
            <h3 style={{ fontSize: 16, fontWeight: 700, marginBottom: 16 }}>
              {editing ? '编辑公告' : '发布公告'}
            </h3>
            <form onSubmit={handleSubmit}>
              <div className="form-group">
                <label className="form-label">标题</label>
                <input className="form-control" value={form.title} onChange={e => setForm(f => ({ ...f, title: e.target.value }))} required />
              </div>
              <div className="form-group">
                <label className="form-label">内容</label>
                <textarea className="form-control" rows={5} value={form.content} onChange={e => setForm(f => ({ ...f, content: e.target.value }))} />
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12 }}>
                <div className="form-group">
                  <label className="form-label">类型</label>
                  <select className="form-control" value={form.type} onChange={e => setForm(f => ({ ...f, type: e.target.value }))}>
                    <option value="notice">通知</option>
                    <option value="news">新闻</option>
                    <option value="alert">紧急</option>
                    <option value="maintenance">维护</option>
                  </select>
                </div>
                <div className="form-group">
                  <label className="form-label">优先级</label>
                  <select className="form-control" value={form.priority} onChange={e => setForm(f => ({ ...f, priority: e.target.value }))}>
                    <option value="low">低</option>
                    <option value="normal">普通</option>
                    <option value="high">高</option>
                    <option value="urgent">紧急</option>
                  </select>
                </div>
                <div className="form-group">
                  <label className="form-label">状态</label>
                  <select className="form-control" value={form.status} onChange={e => setForm(f => ({ ...f, status: e.target.value }))}>
                    <option value="published">立即发布</option>
                    <option value="draft">草稿</option>
                  </select>
                </div>
              </div>
              <div style={{ display: 'flex', gap: 10, marginTop: 20 }}>
                <button type="submit" className="btn btn-primary"><i className="fa-solid fa-check" style={{ marginRight: 6 }} />{editing ? '更新' : '发布'}</button>
                <button type="button" className="btn btn-secondary" onClick={() => setShowForm(false)}>取消</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 列表 */}
      {loading ? (
        <div className="empty-cell"><div className="spinner" style={{ margin: 'auto' }} /></div>
      ) : list.length === 0 ? (
        <div className="card empty-cell">
          <i className="fa-solid fa-inbox" />
          暂无公告
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {list.map(item => (
            <div key={item.id} className="card" style={{ padding: 18, transition: 'box-shadow .15s' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                <div style={{ flex: 1 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                    <span className={`badge ${item.priority === 'urgent' || item.priority === 'high' ? 'badge-danger' : item.type === 'alert' ? 'badge-warning' : 'badge-primary'}`}>
                      {typeLabels[item.type] || item.type} · {priorityLabels[item.priority] || item.priority}
                    </span>
                    {item.status === 'draft' && <span className="badge badge-secondary">草稿</span>}
                    <span className="cell-muted">{item.creator_name || '系统'}</span>
                    <span className="cell-muted">{item.created_at}</span>
                  </div>
                  <h4 style={{ fontSize: 15, fontWeight: 600, color: '#1e293b', marginBottom: 4 }}>{item.title}</h4>
                  <p style={{ fontSize: 13, color: '#64748b', lineHeight: 1.6 }}>{item.content}</p>
                </div>
                {isAdmin && (
                  <div style={{ display: 'flex', gap: 6, marginLeft: 16 }}>
                    <button className="btn btn-sm btn-secondary" onClick={() => handleEdit(item)}>
                      <i className="fa-solid fa-pen" />
                    </button>
                    <button className="btn btn-sm btn-danger" onClick={() => handleDelete(item.id)}>
                      <i className="fa-solid fa-trash" />
                    </button>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
