import { useState, useEffect, useContext } from 'react'
import { AuthContext } from '../App'
import api from '../utils/api'
import { notifyError, notifySuccess } from '../utils/feedback'
import { ErrorState } from '../components/ui/StateView'
import './SharedPages.css'
import { NumberInput, SearchInput, SelectInput, TextArea, TextInput } from '../components/ui/FormControls'

export default function SystemConfigs() {
  const { user } = useContext(AuthContext)
  const [configs, setConfigs] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [typeFilter, setTypeFilter] = useState('')
  const [visibilityFilter, setVisibilityFilter] = useState('')
  const [revealed, setRevealed] = useState(() => new Set())
  const [formError, setFormError] = useState('')
  const [showForm, setShowForm] = useState(false)
  const [editing, setEditing] = useState(null)
  const [form, setForm] = useState({ config_key: '', config_value: '', config_type: 'text', description: '', is_public: false })
  const isAdmin = user?.permissions?.includes('*')

  const fetchConfigs = () => {
    setLoading(true)
    setError('')
    api.get('/system/configs').then(data => {
      setConfigs(Array.isArray(data) ? data : [])
    }).catch(e => {
      setError(e?.error || e?.message || '加载配置失败')
      setConfigs([])
    }).finally(() => setLoading(false))
  }

  useEffect(() => { fetchConfigs() }, [])

  const handleSubmit = async (e) => {
    e.preventDefault()
    setFormError('')
    const configKey = (form.config_key || '').trim()
    if (!configKey) { setFormError('配置键不能为空'); notifyError(null, '配置键不能为空'); return }
    if (form.config_type === 'number' && (String(form.config_value ?? '').trim() === '' || Number.isNaN(Number(form.config_value)))) {
      setFormError('请输入有效的数字'); notifyError(null, '请输入有效的数字'); return
    }
    if (form.config_type === 'json') {
      try { JSON.parse(form.config_value) } catch { setFormError('请输入有效的 JSON'); notifyError(null, '请输入有效的 JSON'); return }
    }
    try {
      await api.post('/system/configs', { ...form, config_key: configKey })
      setShowForm(false)
      setEditing(null)
      setFormError('')
      setForm({ config_key: '', config_value: '', config_type: 'text', description: '', is_public: false })
      notifySuccess(editing ? '配置已更新' : '配置已创建')
      fetchConfigs()
    } catch (e) { notifyError(e, '保存失败') }
  }

  const handleDelete = async (key) => {
    if (!confirm('确定删除这个配置项？')) return
    try {
      await api.delete('/system/configs/' + key)
      notifySuccess('配置已删除')
      fetchConfigs()
    } catch (e) { notifyError(e, '删除失败') }
  }

  const handleEdit = (item) => {
    setEditing(item)
    setFormError('')
    setForm({ config_key: item.config_key || '', config_value: String(item.config_value ?? ''), config_type: item.config_type || 'text', description: item.description || '', is_public: !!item.is_public })
    setShowForm(true)
  }

  const isSensitiveKey = (key) => /(password|secret|token|api[_-]?key|private[_-]?key|credential)/i.test(String(key || ''))

  const filtered = configs.filter(c => {
    if (typeFilter && (c.config_type || 'text') !== typeFilter) return false
    if (visibilityFilter === 'public' && !c.is_public) return false
    if (visibilityFilter === 'private' && c.is_public) return false
    if (!search) return true
    const kw = search.toLowerCase()
    return (c.config_key || '').toLowerCase().includes(kw) || (c.description || '').toLowerCase().includes(kw)
  })

  const typeLabels = { text: '文本', number: '数字', boolean: '布尔', json: 'JSON', select: '选项' }

  const renderValue = (c) => {
    const missing = c.config_value === null || c.config_value === undefined || c.config_value === ''
    if (missing) return <span className="cell-muted">未设置</span>
    if (isSensitiveKey(c.config_key) && !revealed.has(c.config_key)) {
      return (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
          <span>••••••••</span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setRevealed(prev => new Set([...prev, c.config_key]))}>显示</button>
        </span>
      )
    }
    if (c.config_type === 'boolean') {
      const truthy = c.config_value === true || c.config_value === 1 || String(c.config_value).toLowerCase() === 'true' || String(c.config_value) === '1'
      return truthy ? '是' : '否'
    }
    return <span title={String(c.config_value)}>{String(c.config_value)}</span>
  }

  return (
    <div>
      <div className="page-header page-header-row">
        <div>
          <h2><i className="fa-solid fa-sliders" style={{ marginRight: 8 }} />字典管理</h2>
          <p className="page-subtitle">管理系统配置项（键值对），支持文本、数字、布尔、JSON 等类型</p>
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <SearchInput className="search-input" style={{ width: 240, flex: 'none' }} placeholder="搜索配置键 / 说明" value={search} onChange={e => setSearch(e.target.value)} aria-label="搜索配置" />
          <SelectInput value={typeFilter} onChange={e => setTypeFilter(e.target.value)} aria-label="按类型筛选" style={{ width: 120 }}>
            <option value="">全部类型</option>
            {Object.entries(typeLabels).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </SelectInput>
          <SelectInput value={visibilityFilter} onChange={e => setVisibilityFilter(e.target.value)} aria-label="按可见性筛选" style={{ width: 130 }}>
            <option value="">全部可见性</option>
            <option value="public">公开</option>
            <option value="private">仅管理员可见</option>
          </SelectInput>
          {isAdmin && (
            <button className="btn btn-primary" onClick={() => { setEditing(null); setFormError(''); setForm({ config_key: '', config_value: '', config_type: 'text', description: '', is_public: false }); setShowForm(true) }}>
              <i className="fa-solid fa-plus" style={{ marginRight: 6 }} />添加配置
            </button>
          )}
        </div>
      </div>

      {/* 表单弹窗 */}
      {showForm && isAdmin && (
        <div className="modal-overlay">
          <div className="card modal-card" style={{ width: 480 }}>
            <h3 style={{ fontSize: 16, fontWeight: 700, marginBottom: 16 }}>
              {editing ? '编辑配置' : '新增配置'}
            </h3>
            <form onSubmit={handleSubmit}>
              <div className="form-group">
                <label className="form-label">配置键 *</label>
                <TextInput  value={form.config_key} onChange={e => setForm(f => ({ ...f, config_key: e.target.value }))} disabled={!!editing} placeholder="例如: system.name" required />
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <div className="form-group">
                  <label className="form-label">类型</label>
                  <SelectInput  value={form.config_type} onChange={e => setForm(f => ({ ...f, config_type: e.target.value, config_value: e.target.value === 'boolean' ? (f.config_value || 'true') : f.config_value }))}>
                    <option value="text">文本</option>
                    <option value="number">数字</option>
                    <option value="boolean">布尔</option>
                    <option value="json">JSON</option>
                    <option value="select">选项</option>
                  </SelectInput>
                </div>
                <div className="form-group">
                  <label className="form-label">公开</label>
                  <SelectInput  value={form.is_public ? '1' : '0'} onChange={e => setForm(f => ({ ...f, is_public: e.target.value === '1' }))}>
                    <option value="0">仅管理员可见</option>
                    <option value="1">所有人可见</option>
                  </SelectInput>
                </div>
              </div>
              <div className="form-group">
                <label className="form-label">配置值</label>
                {form.config_type === 'boolean' ? (
                  <SelectInput value={form.config_value} onChange={e => setForm(f => ({ ...f, config_value: e.target.value }))}>
                    <option value="true">是</option>
                    <option value="false">否</option>
                  </SelectInput>
                ) : form.config_type === 'number' ? (
                  <NumberInput value={form.config_value} onChange={e => setForm(f => ({ ...f, config_value: e.target.value }))} placeholder="输入数字" />
                ) : (
                  <TextArea rows={form.config_type === 'json' ? 4 : 2} value={form.config_value} onChange={e => setForm(f => ({ ...f, config_value: e.target.value }))} placeholder={form.config_type === 'json' ? '{' + '"key": "value"}' : '输入配置值'} />
                )}
                {formError ? <div className="form-error" role="alert">{formError}</div> : null}
              </div>
              <div className="form-group">
                <label className="form-label">说明</label>
                <TextInput  value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))} placeholder="配置项用途描述" />
              </div>
              <div style={{ display: 'flex', gap: 10, marginTop: 20 }}>
                <button type="submit" className="btn btn-primary"><i className="fa-solid fa-check" style={{ marginRight: 6 }} />保存</button>
                <button type="button" className="btn btn-secondary" onClick={() => setShowForm(false)}>取消</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 配置列表 */}
      <div className="card">
        {loading ? (
          <div className="empty-cell"><div className="spinner" style={{ margin: 'auto' }} /></div>
        ) : error ? (
          <ErrorState message={error} onRetry={fetchConfigs} />
        ) : (
          <div className="table-container">
            <table className="data-table">
              <thead>
                <tr>
                  <th>配置键</th>
                  <th>值</th>
                  <th>类型</th>
                  <th>可见性</th>
                  <th>说明</th>
                  {isAdmin && <th style={{ width: 100 }}>操作</th>}
                </tr>
              </thead>
              <tbody>
                {filtered.length === 0 ? (
                  <tr><td colSpan={isAdmin ? 6 : 5} className="empty-cell">
                    <i className="fa-solid fa-inbox" />暂无配置
                  </td></tr>
                ) : filtered.map(c => (
                  <tr key={c.id || c.config_key}>
                    <td><code className="code-chip">{c.config_key}</code></td>
                    <td style={{ maxWidth: 240, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontFamily: 'monospace', fontSize: 13 }}>{renderValue(c)}</td>
                    <td><span className="badge badge-secondary">{typeLabels[c.config_type] || c.config_type || '-'}</span></td>
                    <td>{c.is_public ? <span className="badge badge-success">公开</span> : <span className="badge badge-secondary">私有</span>}</td>
                    <td className="cell-muted">{c.description || '-'}</td>
                    {isAdmin && (
                      <td>
                        <div className="table-actions">
                          <button className="btn btn-sm btn-secondary" onClick={() => handleEdit(c)} title="编辑" aria-label="编辑配置"><i className="fa-solid fa-pen" /></button>
                          <button className="btn btn-sm btn-danger-ghost" onClick={() => handleDelete(c.config_key)} title="删除" aria-label="删除配置"><i className="fa-solid fa-trash" /></button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}
