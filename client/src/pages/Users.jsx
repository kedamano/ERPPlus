import { useState, useEffect, useCallback, useMemo } from 'react'
import { useQueryState } from '../hooks/useQueryState'
import api from '../utils/api'
import Pagination from '../components/Pagination'
import { SearchInput, SelectInput, TextInput } from '../components/ui/FormControls'
import { ErrorState, LoadingState } from '../components/ui/StateView'
import { notifyError, notifySuccess } from '../utils/feedback'
import './SharedPages.css'

function safeParse(value, fallback) {
  if (value === null || value === undefined || value === '') return fallback
  if (typeof value !== 'string') return value
  try { return JSON.parse(value) } catch { return fallback }
}

// 功能权限（模块）与菜单权限的可选项，与后端路由守卫、Layout 导航保持一致
const MODULE_OPTIONS = [
  { key: 'dashboard', label: '工作台' },
  { key: 'hr', label: '人力资源' },
  { key: 'crm', label: '客户关系' },
  { key: 'inventory', label: '供应链' },
  { key: 'finance', label: '财务管理' },
  { key: 'projects', label: '项目管理' },
  { key: 'users', label: '用户权限' },
  { key: 'system', label: '系统管理' },
  { key: 'ai', label: 'AI 助手' },
]
const MENU_OPTIONS = [
  { key: 'dashboard', label: '工作台' },
  { key: 'hr', label: '人力资源' },
  { key: 'crm', label: '客户关系' },
  { key: 'inventory', label: '供应链' },
  { key: 'finance', label: '财务管理' },
  { key: 'projects', label: '项目管理' },
  { key: 'analytics', label: '商业智能' },
  { key: 'ai', label: 'AI 助手' },
  { key: 'announcements', label: '通知公告' },
  { key: 'users', label: '用户权限' },
  { key: 'system', label: '系统管理' },
]
const SCOPE_OPTIONS = [
  { key: 'all', label: '全部数据' },
  { key: 'dept_and_child', label: '本部门及下级部门' },
  { key: 'dept', label: '仅本部门' },
  { key: 'self', label: '仅本人' },
]
const MODULE_LABEL = Object.fromEntries(MODULE_OPTIONS.map(m => [m.key, m.label]))
const MENU_LABEL = Object.fromEntries(MENU_OPTIONS.map(m => [m.key, m.label]))

async function fetchAllUsers(search) {
  const first = await api.get('/users', { params: { page: 1, limit: 100, search } })
  let rows = first.data || []
  const total = first.total || rows.length
  const pages = Math.ceil(total / 100)
  for (let p = 2; p <= pages; p += 1) {
    const res = await api.get('/users', { params: { page: p, limit: 100, search } })
    rows = rows.concat(res.data || [])
  }
  return { rows, total }
}

export default function UsersPage() {
  const { values, setParams } = useQueryState({ tab: 'users', page: 1, role: '', dept: '' })
  const tab = values.tab
  const page = Number(values.page) || 1
  const deptFilter = values.dept || ''
  const setPage = (next) => setParams({ page: next }, { replace: false })
  const setTab = (next) => setParams({ tab: next }, { replace: false })
  const setDept = (next) => setParams({ dept: next || '', page: 1 }, { replace: false })
  const [users, setUsers] = useState([])
  const [roles, setRoles] = useState([])
  const [depts, setDepts] = useState([])
  const [fieldRegistry, setFieldRegistry] = useState({ entities: [], dataScopes: SCOPE_OPTIONS.map(s => s.key) })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [search, setSearch] = useState('')
  const [modal, setModal] = useState(null)
  const [form, setForm] = useState({})
  const [roleForm, setRoleForm] = useState(null)
  const [total, setTotal] = useState(0)
  const [allUserTotal, setAllUserTotal] = useState(0)
  const [totalPages, setTotalPages] = useState(1)
  const [limit] = useState(20)

  useEffect(() => {
    api.get('/users/authz/fields').then(setFieldRegistry).catch(() => {})
  }, [])

  const loadAll = useCallback((p = page, s = search, dept = deptFilter) => {
    setLoading(true)
    setError('')
    Promise.all([
      dept ? fetchAllUsers(s) : api.get('/users', { params: { page: p, limit, search: s } }),
      api.get('/users/roles/list'),
      api.get('/users/departments/list'),
    ]).then(([u, r, d]) => {
      const deptList = Array.isArray(d) ? d : []
      setRoles(Array.isArray(r) ? r : []); setDepts(deptList)
      if (dept) {
        const ids = new Set([dept])
        let changed = true
        while (changed) {
          changed = false
          deptList.forEach(item => {
            if (item.parent_id && ids.has(item.parent_id) && !ids.has(item.id)) { ids.add(item.id); changed = true }
          })
        }
        const rows = u.rows || []
        const filtered = rows.filter(item => item.department_id && ids.has(item.department_id))
        setUsers(filtered); setTotal(filtered.length); setTotalPages(1); setAllUserTotal(u.total ?? rows.length)
      } else {
        setUsers(u.data || []); setTotal(u.total || 0); setTotalPages(u.totalPages || Math.ceil((u.total || 0) / limit)); setAllUserTotal(u.total || 0)
      }
    }).catch(e => setError(e?.error || e?.message || '加载用户数据失败')).finally(() => setLoading(false))
  }, [page, search, limit, deptFilter])

  useEffect(() => { loadAll(page, search, deptFilter) }, [page, search, deptFilter, loadAll])

  const deptTree = useMemo(() => {
    const byParent = new Map()
    depts.forEach(item => {
      const key = item.parent_id || ''
      if (!byParent.has(key)) byParent.set(key, [])
      byParent.get(key).push(item)
    })
    return byParent
  }, [depts])

  const renderDeptNodes = (parentId, depth = 0) => (deptTree.get(parentId) || []).map(item => (
    <div key={item.id}>
      <button
        type="button"
        className={`users-dept-item ${deptFilter === item.id ? 'active' : ''}`.trim()}
        style={{ paddingLeft: 10 + depth * 14 }}
        onClick={() => setDept(deptFilter === item.id ? '' : item.id)}
        aria-pressed={deptFilter === item.id}
      >
        <i className="fa-solid fa-building" aria-hidden="true" />
        <span>{item.name}</span>
        <span className="users-dept-count">{item.member_count ?? 0}</span>
      </button>
      {renderDeptNodes(item.id, depth + 1)}
    </div>
  ))

  const handleSearch = (e) => { setSearch(e.target.value); setPage(1) }
  const handlePageChange = (p) => setPage(p)

  const openModal = (type, data = {}) => { setModal(type); setForm(data) }
  const closeModal = () => { setModal(null); setForm({}) }

  const saveUser = async () => {
    if (!form.username?.trim()) return notifyError('用户名不能为空')
    if (!form.full_name?.trim()) return notifyError('姓名不能为空')
    if (!form.email?.trim()) return notifyError('邮箱不能为空')
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) return notifyError('请输入有效的邮箱地址')
    setSaving(true)
    try {
      const payload = { ...form, username: form.username.trim(), full_name: form.full_name.trim(), email: form.email.trim() }
      if (form.id) await api.put(`/users/${form.id}`, payload)
      else await api.post('/users', payload)
      notifySuccess('用户已保存')
      closeModal(); loadAll(page, search)
    } catch (e) { notifyError(e, '保存失败') } finally { setSaving(false) }
  }

  // ===== 角色授权编辑 =====
  const openRoleEditor = (role = null) => {
    const parsedPerms = role ? safeParse(role.permissions, []) : []
    const parsedMenus = role ? safeParse(role.menus, []) : []
    const parsedFields = role ? safeParse(role.fields, {}) : {}
    const base = role ? {
      id: role.id,
      name: role.name || '',
      description: role.description || '',
      permissions: Array.isArray(parsedPerms) ? parsedPerms : [],
      menus: Array.isArray(parsedMenus) ? parsedMenus : [],
      data_scope: role.data_scope || 'self',
      fields: parsedFields && typeof parsedFields === 'object' && !Array.isArray(parsedFields) ? parsedFields : {},
    } : {
      name: '', description: '', permissions: [], menus: [], data_scope: 'self', fields: {},
    }
    setRoleForm({ ...base, _original: base })
  }

  const toggleRoleArray = (key, value) => {
    setRoleForm(f => {
      const list = f[key] || []
      return { ...f, [key]: list.includes(value) ? list.filter(v => v !== value) : [...list, value] }
    })
  }

  const toggleRoleField = (entity, field) => {
    setRoleForm(f => {
      const granted = f.fields?.[entity] || []
      const next = granted.includes(field) ? granted.filter(x => x !== field) : [...granted, field]
      return { ...f, fields: { ...f.fields, [entity]: next } }
    })
  }

  const saveRole = async () => {
    if (!roleForm.name?.trim()) return notifyError('角色名称不能为空')
    const payload = {
      name: roleForm.name.trim(),
      description: roleForm.description,
      permissions: roleForm.permissions,
      menus: roleForm.menus,
      data_scope: roleForm.data_scope,
      fields: roleForm.fields,
    }
    setSaving(true)
    try {
      if (roleForm.id) await api.put(`/users/roles/${roleForm.id}`, payload)
      else await api.post('/users/roles', payload)
      notifySuccess('角色已保存')
      setRoleForm(null); loadAll(page, search)
    } catch (e) { notifyError(e, '保存角色失败') } finally { setSaving(false) }
  }

  const deleteRole = async (role) => {
    if (!confirm(`确定删除角色「${role.name}」吗？`)) return
    try {
      await api.delete(`/users/roles/${role.id}`)
      notifySuccess('角色已删除')
      loadAll(page, search)
    } catch (e) { notifyError(e, '删除失败') }
  }

  // ===== 用户多角色分配 =====
  const openUserRoles = (user) => {
    setModal('userRoles')
    setForm({ ...user, role_ids: user.role_ids || [] })
  }

  const saveUserRoles = async () => {
    setSaving(true)
    try {
      await api.put(`/users/${form.id}/roles`, { role_ids: form.role_ids })
      notifySuccess('角色分配已保存')
      closeModal(); loadAll(page, search)
    } catch (e) { notifyError(e, '角色分配失败') } finally { setSaving(false) }
  }

  const tabs = [
    { id: 'users', label: '用户管理', icon: 'fa-solid fa-user' },
    { id: 'roles', label: '角色权限', icon: 'fa-solid fa-lock' },
    { id: 'departments', label: '部门管理', icon: 'fa-solid fa-building' },
  ]

  const selectedRole = roles.find(r => r.id === values.role) || roles[0] || null
  const selectRole = (role) => setParams({ role: role?.id || '' }, { replace: false })

  const roleDiff = (() => {
    if (!roleForm) return null
    const original = roleForm._original || { permissions: [], menus: [], fields: {}, data_scope: 'self' }
    const labelOf = (key, map) => map[key] || key
    const diffList = (before = [], after = [], map = {}) => ({
      added: after.filter(x => !before.includes(x)).map(x => labelOf(x, map)),
      removed: before.filter(x => !after.includes(x)).map(x => labelOf(x, map)),
    })
    const permDiff = diffList(original.permissions || [], roleForm.permissions || [], MODULE_LABEL)
    const menuDiff = diffList(original.menus || [], roleForm.menus || [], MENU_LABEL)
    const fieldAdded = []
    const fieldRemoved = []
    for (const ent of fieldRegistry.entities || []) {
      const before = original.fields?.[ent.entity] || []
      const after = roleForm.fields?.[ent.entity] || []
      const label = { employees: '员工档案', users: '用户账号' }[ent.entity] || ent.entity
      for (const f of after.filter(x => !before.includes(x))) fieldAdded.push(`${label}.${f}`)
      for (const f of before.filter(x => !after.includes(x))) fieldRemoved.push(`${label}.${f}`)
    }
    return {
      permDiff,
      menuDiff,
      fieldAdded,
      fieldRemoved,
      scopeChanged: (original.data_scope || 'self') !== roleForm.data_scope,
      scopeBefore: (SCOPE_OPTIONS.find(s => s.key === (original.data_scope || 'self')) || {}).label || original.data_scope || '仅本人',
      scopeAfter: (SCOPE_OPTIONS.find(s => s.key === roleForm.data_scope) || {}).label || roleForm.data_scope || '仅本人',
      hasChanges: permDiff.added.length || permDiff.removed.length || menuDiff.added.length || menuDiff.removed.length || fieldAdded.length || fieldRemoved.length || (original.data_scope || 'self') !== roleForm.data_scope || (original.name || '') !== roleForm.name || (original.description || '') !== roleForm.description,
    }
  })()

  return (
    <div>
      <div className="page-header">
        <h1><i className="fa-solid fa-shield-halved" style={{marginRight:10,color:'var(--primary)'}}/>用户与权限管理</h1>
        <p>用户账号管理、角色权限配置、组织架构设置</p>
      </div>

      <div className="stats-grid">
        <div className="stat-card"><div className="stat-icon" style={{ background: 'var(--primary-light)', color: 'var(--primary)' }}><i className="fa-solid fa-user"/></div><div className="stat-content"><div className="stat-value">{allUserTotal}</div><div className="stat-label">系统用户</div></div></div>
        <div className="stat-card"><div className="stat-icon" style={{ background: 'var(--primary-light)', color: 'var(--primary)' }}><i className="fa-solid fa-lock"/></div><div className="stat-content"><div className="stat-value">{roles.length}</div><div className="stat-label">角色数量</div></div></div>
        <div className="stat-card"><div className="stat-icon" style={{ background: 'var(--warning-soft)', color: 'var(--warning)' }}><i className="fa-solid fa-building"/></div><div className="stat-content"><div className="stat-value">{depts.length}</div><div className="stat-label">部门数量</div></div></div>
      </div>

      <div className="tabs" role="tablist">
        {tabs.map(t => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}
            className={`tab ${tab === t.id ? 'active' : ''}`}>
            <i className={t.icon}/>{t.label}
          </button>
        ))}
      </div>

      {tab === 'users' && (
        <div className="users-dept-layout">
          <aside className="card users-dept-tree" aria-label="按部门筛选用户">
            <div className="users-dept-title">部门范围</div>
            <button type="button" className={`users-dept-item ${!deptFilter ? 'active' : ''}`.trim()} onClick={() => setDept('')} aria-pressed={!deptFilter}>
              <i className="fa-solid fa-sitemap" aria-hidden="true" />
              <span>全部部门</span>
              <span className="users-dept-count">{allUserTotal}</span>
            </button>
            {renderDeptNodes('')}
          </aside>
          <div className="users-dept-main">
            <div className="search-bar">
              <SearchInput className="search-input" placeholder="搜索姓名 / 用户名 / 邮箱" value={search} onChange={handleSearch} aria-label="搜索用户" />
              <button className="btn btn-primary" onClick={() => openModal('user')}><i className="fa-solid fa-user-plus"/>新增用户</button>
            </div>
            {loading ? <div className="loading"><div className="spinner" /></div> : error ? (
              <ErrorState message={error} onRetry={() => loadAll(page, search, deptFilter)} />
            ) : (
              <>
              <div className="card">
                <div className="card-body" style={{ padding: 0 }}>
                  <div className="table-wrap">
                    <table>
                      <thead><tr><th>用户</th><th>用户名</th><th>部门</th><th>角色</th><th>最后登录</th><th>状态</th><th>操作</th></tr></thead>
                      <tbody>
                        {users.length === 0 ? (<tr><td colSpan={7} className="empty-cell">暂无用户</td></tr>) : users.map(u => (
                          <tr key={u.id}>
                            <td>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                                <div style={{ width: 36, height: 36, borderRadius: '50%', background: 'var(--primary)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'white', fontWeight: 700, flexShrink: 0 }}>{u.full_name?.[0] || 'U'}</div>
                                <div>
                                  <div style={{ fontWeight: 500 }}>{u.full_name || '-'}</div>
                                  <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{u.email || '-'}</div>
                                </div>
                              </div>
                            </td>
                            <td style={{ fontFamily: 'monospace', fontSize: 13 }}>{u.username || '-'}</td>
                            <td>{u.dept_name || '-'}</td>
                            <td>
                              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                                {(u.role_names && u.role_names.length ? u.role_names : [u.role_name]).filter(Boolean).map(name => (
                                  <span key={name} className="badge badge-info">{name}</span>
                                ))}
                                {!(u.role_names && u.role_names.length) && !u.role_name && (
                                  <span className="badge badge-secondary">未分配</span>
                                )}
                              </div>
                            </td>
                            <td style={{ fontSize: 13, color: 'var(--text-muted)' }}>{u.last_login?.slice(0, 16) || '从未登录'}</td>
                            <td><span className={`badge ${u.status === 'active' ? 'badge-success' : 'badge-secondary'}`}>{u.status === 'active' ? '启用' : '禁用'}</span></td>
                            <td>
                              <div style={{ display: 'flex', gap: 6 }}>
                                <button className="btn btn-secondary btn-sm" onClick={() => openModal('user', u)}>编辑</button>
                                <button className="btn btn-secondary btn-sm" onClick={() => openUserRoles(u)} title="分配角色">
                                  <i className="fa-solid fa-user-tag" />角色
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
              {deptFilter ? (
                <div className="users-dept-summary">当前部门范围（含下级）：共 {total} 位用户 · 已跨页汇总全部匹配用户</div>
              ) : (
                <div style={{ padding: '12px 0' }}><Pagination total={total} page={page} limit={limit} totalPages={totalPages} onChange={handlePageChange} /></div>
              )}
              </>
            )}
          </div>
        </div>
      )}

      {tab === 'roles' && (
        <>
          <div className="search-bar" style={{ justifyContent: 'flex-end' }}>
            <button className="btn btn-primary" onClick={() => openRoleEditor(null)}>
              <i className="fa-solid fa-plus" />新建角色
            </button>
          </div>
          {loading ? <LoadingState text="加载角色..." /> : error ? (
            <ErrorState message={error} onRetry={() => loadAll(page, search)} />
          ) : (
          <div className="users-role-layout">
            <div className="users-role-list" role="listbox" aria-label="角色列表">
              {roles.length === 0 ? <div className="card empty-cell">暂无角色</div> : roles.map(r => {
                const scopeLabel = (SCOPE_OPTIONS.find(s => s.key === r.data_scope) || {}).label || r.data_scope || '-'
                const active = selectedRole?.id === r.id
                return (
                  <button
                    key={r.id}
                    type="button"
                    role="option"
                    aria-selected={active}
                    className={`users-role-item ${active ? 'active' : ''}`.trim()}
                    onClick={() => selectRole(r)}
                  >
                    <span className="users-role-item-main">
                      <strong>{r.name || '-'}</strong>
                      <span>{r.description || '暂无描述'}</span>
                    </span>
                    <span className="users-role-item-meta">
                      <span className="badge badge-info">{scopeLabel}</span>
                      <span className="badge badge-secondary">{r.user_count ?? 0} 人</span>
                    </span>
                  </button>
                )
              })}
            </div>
            <div className="card users-role-detail">
              {selectedRole ? (() => {
                const perms = safeParse(selectedRole.permissions, [])
                const menus = safeParse(selectedRole.menus, [])
                const fields = safeParse(selectedRole.fields, {})
                const permList = Array.isArray(perms) ? perms : []
                const menuList = Array.isArray(menus) ? menus : []
                const scopeLabel = (SCOPE_OPTIONS.find(s => s.key === selectedRole.data_scope) || {}).label || selectedRole.data_scope || '-'
                return (
                  <>
                    <div className="card-header">
                      <h3><i className="fa-solid fa-user-shield" /> {selectedRole.name || '-'} · 权限明细</h3>
                      <span className="badge badge-primary">{selectedRole.user_count ?? 0} 人</span>
                    </div>
                    <div className="card-body">
                      <p className="fs-muted" style={{ marginBottom: 12 }}>{selectedRole.description || '暂无描述'}</p>
                      <div className="users-role-section">
                        <span className="users-role-label">数据范围</span>
                        <span className="badge badge-info">数据范围：{scopeLabel}</span>
                      </div>
                      <div className="users-role-section">
                        <span className="users-role-label">功能权限</span>
                        <div className="users-role-tags">
                          {permList.length === 0 ? <span className="fs-muted">未配置</span> : permList.map(p => (
                            <span key={p} className="badge badge-secondary">{p === '*' ? '全部权限' : (MODULE_LABEL[p] || p)}</span>
                          ))}
                        </div>
                      </div>
                      <div className="users-role-section">
                        <span className="users-role-label">菜单权限</span>
                        <div className="users-role-tags">
                          {menuList.length === 0 ? <span className="fs-muted">未配置</span> : menuList.map(m => (
                            <span key={m} className="badge" style={{ background: 'var(--primary-light)', color: 'var(--primary)' }}>{MENU_LABEL[m] || m}</span>
                          ))}
                        </div>
                      </div>
                      <div className="users-role-section">
                        <span className="users-role-label">字段权限</span>
                        <div className="users-role-tags">
                          {Object.entries(fields || {}).flatMap(([entity, list]) => (list || []).map(f => (
                            <span key={`${entity}.${f}`} className="badge badge-warning">{entity}.{f}</span>
                          )))}
                          {Object.values(fields || {}).every(list => !list || list.length === 0) ? <span className="fs-muted">未配置敏感字段</span> : null}
                        </div>
                      </div>
                      <div className="users-role-actions">
                        <button className="btn btn-primary btn-sm" onClick={() => openRoleEditor(selectedRole)}>
                          <i className="fa-solid fa-sliders" />配置授权
                        </button>
                        <button className="btn btn-sm" style={{ background: 'var(--danger-soft)', color: 'var(--danger)', border: 'none' }} onClick={() => deleteRole(selectedRole)} title="删除角色" aria-label={`删除角色 ${selectedRole.name || ''}`}>
                          <i className="fa-solid fa-trash-can" />删除角色
                        </button>
                      </div>
                    </div>
                  </>
                )
              })() : <div className="empty-cell">请选择角色查看权限明细</div>}
            </div>
          </div>
          )}
        </>
      )}

      {tab === 'departments' && (
        loading ? <LoadingState text="加载部门..." /> : error ? (
          <ErrorState message={error} onRetry={() => loadAll(page, search)} />
        ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 16 }}>
          {depts.length === 0 ? <div className="card empty-cell">暂无部门</div> : depts.map(d => (
            <div key={d.id} className="card">
              <div className="card-header">
                <h3 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <i className="fa-solid fa-building" style={{ fontSize: 18, color: 'var(--primary)' }} /> {d.name || '-'}
                </h3>
                <span className="badge badge-info">{d.member_count ?? 0} 人</span>
              </div>
              <div className="card-body">
                <p style={{ fontSize: 14, color: 'var(--text-muted)', marginBottom: 8 }}>{d.description || '-'}</p>
                {d.manager_name && (
                  <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                    部门经理：<span style={{ color: 'var(--text)', fontWeight: 500 }}>{d.manager_name}</span>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
        )
      )}

      {/* 用户弹窗 */}
      {modal === 'user' && (
        <div className="modal-overlay" onClick={closeModal}>
          <div className="modal" style={{ maxWidth: 480 }} onClick={e => e.stopPropagation()}>
            <div className="modal-header"><h2>{form.id ? '编辑用户' : '新增用户'}</h2><button className="modal-close" onClick={closeModal}><i className="fa-solid fa-xmark"/></button></div>
            <div className="modal-body">
              <div className="grid-2">
                <div className="form-group"><label className="form-label">用户名 *</label><TextInput  value={form.username || ''} onChange={e => setForm(f => ({ ...f, username: e.target.value }))} disabled={!!form.id} /></div>
                <div className="form-group"><label className="form-label">姓名 *</label><TextInput  value={form.full_name || ''} onChange={e => setForm(f => ({ ...f, full_name: e.target.value }))} /></div>
                <div className="form-group"><label className="form-label">邮箱 *</label><TextInput  type="email" value={form.email || ''} onChange={e => setForm(f => ({ ...f, email: e.target.value }))} /></div>
                <div className="form-group"><label className="form-label">手机</label><TextInput  value={form.phone || ''} onChange={e => setForm(f => ({ ...f, phone: e.target.value }))} /></div>
                <div className="form-group"><label className="form-label">部门</label>
                  <SelectInput  value={form.department_id || ''} onChange={e => setForm(f => ({ ...f, department_id: e.target.value }))}>
                    <option value="">请选择</option>
                    {depts.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
                  </SelectInput>
                </div>
                <div className="form-group"><label className="form-label">角色</label>
                  <SelectInput  value={form.role_id || ''} onChange={e => setForm(f => ({ ...f, role_id: e.target.value }))}>
                    <option value="">请选择</option>
                    {roles.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
                  </SelectInput>
                </div>
                {!form.id && (
                  <div className="form-group" style={{ gridColumn: '1/-1' }}>
                    <label className="form-label">初始密码</label>
                    <TextInput  type="password" placeholder="默认：Admin@123" value={form.password || ''} onChange={e => setForm(f => ({ ...f, password: e.target.value }))} />
                  </div>
                )}
                <div className="form-group"><label className="form-label">状态</label>
                  <SelectInput  value={form.status || 'active'} onChange={e => setForm(f => ({ ...f, status: e.target.value }))}>
                    <option value="active">启用</option><option value="inactive">禁用</option>
                  </SelectInput>
                </div>
              </div>
            </div>
            <div className="modal-footer"><button className="btn btn-secondary" onClick={closeModal} disabled={saving}>取消</button><button className="btn btn-primary" onClick={saveUser} disabled={saving}>{saving ? '保存中...' : '保存'}</button></div>
          </div>
        </div>
      )}

      {/* 用户角色分配弹窗（多角色） */}
      {modal === 'userRoles' && (
        <div className="modal-overlay" onClick={closeModal}>
          <div className="modal" style={{ maxWidth: 460 }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h2>分配角色 — {form.full_name || form.username}</h2>
              <button className="modal-close" onClick={closeModal}><i className="fa-solid fa-xmark" /></button>
            </div>
            <div className="modal-body">
              <p style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 12 }}>
                可多选。功能权限与菜单取所有角色的并集，数据范围取最宽的一档。
              </p>
              {roles.map(r => (
                <label key={r.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', border: '1px solid var(--border)', borderRadius: 8, marginBottom: 8, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={(form.role_ids || []).includes(r.id)}
                    onChange={() => setForm(f => ({
                      ...f,
                      role_ids: (f.role_ids || []).includes(r.id)
                        ? f.role_ids.filter(x => x !== r.id)
                        : [...(f.role_ids || []), r.id],
                    }))}
                  />
                  <div>
                    <div style={{ fontWeight: 500 }}>{r.name}</div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{r.description}</div>
                  </div>
                </label>
              ))}
            </div>
            <div className="modal-footer">
              <button className="btn btn-secondary" onClick={closeModal} disabled={saving}>取消</button>
              <button className="btn btn-primary" onClick={saveUserRoles} disabled={saving}>{saving ? '保存中...' : '保存'}</button>
            </div>
          </div>
        </div>
      )}

      {/* 角色授权配置弹窗 */}
      {roleForm && (
        <div className="modal-overlay" onClick={() => setRoleForm(null)}>
          <div className="modal" style={{ maxWidth: 680 }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h2>{roleForm.id ? `配置角色 — ${roleForm.name}` : '新建角色'}</h2>
              <button className="modal-close" onClick={() => setRoleForm(null)}><i className="fa-solid fa-xmark" /></button>
            </div>
            <div className="modal-body">
              <div className="grid-2">
                <div className="form-group">
                  <label className="form-label" htmlFor="role-name">角色名称 *</label>
                  <TextInput id="role-name"  value={roleForm.name} onChange={e => setRoleForm(f => ({ ...f, name: e.target.value }))} />
                </div>
                <div className="form-group">
                  <label className="form-label" htmlFor="role-scope">数据范围</label>
                  <SelectInput id="role-scope"  value={roleForm.data_scope} onChange={e => setRoleForm(f => ({ ...f, data_scope: e.target.value }))}>
                    {SCOPE_OPTIONS.map(s => <option key={s.key} value={s.key}>{s.label}</option>)}
                  </SelectInput>
                </div>
              </div>
              <div className="form-group">
                <label className="form-label" htmlFor="role-desc">描述</label>
                <TextInput id="role-desc"  value={roleForm.description} onChange={e => setRoleForm(f => ({ ...f, description: e.target.value }))} />
              </div>

              <div className="form-group" data-testid="role-perms">
                <label className="form-label">功能权限（模块）</label>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  {MODULE_OPTIONS.map(m => (
                    <label key={m.key} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, cursor: 'pointer' }}>
                      <input type="checkbox" checked={(roleForm.permissions || []).includes(m.key)} onChange={() => toggleRoleArray('permissions', m.key)} />
                      {m.label}
                    </label>
                  ))}
                </div>
              </div>

              <div className="form-group" data-testid="role-menus">
                <label className="form-label">菜单权限（导航可见性）</label>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  {MENU_OPTIONS.map(m => (
                    <label key={m.key} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, cursor: 'pointer' }}>
                      <input type="checkbox" checked={(roleForm.menus || []).includes(m.key)} onChange={() => toggleRoleArray('menus', m.key)} />
                      {m.label}
                    </label>
                  ))}
                </div>
              </div>

              <div className="form-group" data-testid="role-fields">
                <label className="form-label">字段权限（敏感字段默认保护，勾选后可见明文）</label>
                {(fieldRegistry.entities || []).map(ent => (
                  <div key={ent.entity} style={{ marginBottom: 8 }}>
                    <div style={{ fontSize: 13, fontWeight: 500, marginBottom: 6 }}>
                      {{ employees: '员工档案', users: '用户账号' }[ent.entity] || ent.entity}
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                      {(ent.fields || []).map(field => (
                        <label key={field} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, cursor: 'pointer' }}>
                          <input
                            type="checkbox"
                            checked={(roleForm.fields?.[ent.entity] || []).includes(field)}
                            onChange={() => toggleRoleField(ent.entity, field)}
                          />
                          {{ salary: '薪资', id_card: '身份证号', birth_date: '出生日期', password_hash: '密码哈希' }[field] || field}
                        </label>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
              {roleDiff ? (
                <div className="users-role-diff" aria-label="授权变更预览">
                  <div className="users-role-diff-title">授权变更预览</div>
                  {!roleDiff.hasChanges ? <div className="fs-muted">未修改授权配置</div> : (
                    <ul>
                      {roleDiff.scopeChanged ? <li>数据范围：{roleDiff.scopeBefore} → {roleDiff.scopeAfter}</li> : null}
                      {roleDiff.permDiff.added.length ? <li>新增功能权限：{roleDiff.permDiff.added.join('、')}</li> : null}
                      {roleDiff.permDiff.removed.length ? <li>移除功能权限：{roleDiff.permDiff.removed.join('、')}</li> : null}
                      {roleDiff.menuDiff.added.length ? <li>新增菜单权限：{roleDiff.menuDiff.added.join('、')}</li> : null}
                      {roleDiff.menuDiff.removed.length ? <li>移除菜单权限：{roleDiff.menuDiff.removed.join('、')}</li> : null}
                      {roleDiff.fieldAdded.length ? <li>新增字段权限：{roleDiff.fieldAdded.join('、')}</li> : null}
                      {roleDiff.fieldRemoved.length ? <li>移除字段权限：{roleDiff.fieldRemoved.join('、')}</li> : null}
                    </ul>
                  )}
                </div>
              ) : null}
            </div>
            <div className="modal-footer">
              <button className="btn btn-secondary" onClick={() => setRoleForm(null)} disabled={saving}>取消</button>
              <button className="btn btn-primary" onClick={saveRole} disabled={saving}>{saving ? '保存中...' : '保存角色'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
