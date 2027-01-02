import { useState, useContext, useEffect, useCallback } from 'react'
import { AuthContext } from '../App'
import api from '../utils/api'
import { errorMessage, notifyError, notifySuccess } from '../utils/feedback'
import './SharedPages.css'
import { TextInput } from '../components/ui/FormControls'
import { useQueryState } from '../hooks/useQueryState'

export default function Profile() {
  const { user, login } = useContext(AuthContext)
  const { values, setParams } = useQueryState({ tab: 'profile' })
  const activeSection = values.tab
  const [userInfo, setUserInfo] = useState(null)
  const [originalInfo, setOriginalInfo] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [pwdSaving, setPwdSaving] = useState(false)
  const [pwdForm, setPwdForm] = useState({ oldPassword: '', newPassword: '', confirmPassword: '' })
  const [pwdMsg, setPwdMsg] = useState(null)

  const loadProfile = useCallback(() => {
    setLoading(true)
    setError('')
    api.get('/auth/me').then(data => {
      setUserInfo(data)
      setOriginalInfo(data)
    }).catch(e => {
      setError(e?.error || e?.message || '加载个人信息失败')
    }).finally(() => setLoading(false))
  }, [])

  useEffect(() => { loadProfile() }, [loadProfile])

  const dirty = Boolean(userInfo && originalInfo && (
    (userInfo.full_name || '') !== (originalInfo.full_name || '')
    || (userInfo.email || '') !== (originalInfo.email || '')
    || (userInfo.phone || '') !== (originalInfo.phone || '')
  ))

  const setActiveSection = (next) => {
    if (next === activeSection) return
    if (dirty && activeSection === 'profile' && !window.confirm('个人资料有未保存修改，切换标签不会保存。确定离开吗？')) return
    setParams({ tab: next }, { replace: false })
  }

  useEffect(() => {
    if (!dirty) return undefined
    const onBeforeUnload = (e) => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [dirty])

  const handleSaveProfile = async () => {
    if (!userInfo.full_name?.trim()) return notifyError(null, '姓名不能为空')
    if (!userInfo.email?.trim()) return notifyError(null, '邮箱不能为空')
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(userInfo.email.trim())) return notifyError(null, '请输入有效的邮箱地址')
    setSaving(true)
    try {
      const payload = {
        full_name: userInfo.full_name.trim(),
        email: userInfo.email.trim(),
        phone: userInfo.phone?.trim() || userInfo.phone,
      }
      await api.put('/users/' + userInfo.id, payload)
      login({ ...user, ...payload }, localStorage.getItem('erp_token'))
      setOriginalInfo(prev => ({ ...prev, ...payload }))
      notifySuccess('个人资料更新成功')
    } catch (e) {
      notifyError(e, '更新失败')
    } finally {
      setSaving(false)
    }
  }

  const handleChangePassword = async (e) => {
    e.preventDefault()
    setPwdMsg(null)
    if (!pwdForm.oldPassword) {
      return setPwdMsg({ type: 'error', text: '请输入原密码' })
    }
    if (pwdForm.newPassword !== pwdForm.confirmPassword) {
      return setPwdMsg({ type: 'error', text: '两次输入的新密码不一致' })
    }
    if (pwdForm.newPassword.length < 8) {
      return setPwdMsg({ type: 'error', text: '新密码长度至少8位' })
    }
    if (!/[A-Za-z]/.test(pwdForm.newPassword) || !/\d/.test(pwdForm.newPassword)) {
      return setPwdMsg({ type: 'error', text: '新密码需同时包含字母和数字' })
    }
    setPwdSaving(true)
    try {
      await api.post('/auth/change-password', { oldPassword: pwdForm.oldPassword, newPassword: pwdForm.newPassword })
      setPwdMsg({ type: 'success', text: '密码修改成功' })
      setPwdForm({ oldPassword: '', newPassword: '', confirmPassword: '' })
    } catch (e) {
      setPwdMsg({ type: 'error', text: errorMessage(e, '密码修改失败') })
    } finally {
      setPwdSaving(false)
    }
  }

  if (loading) {
    return <div style={{ textAlign: 'center', padding: 100 }}><div className="spinner" style={{ margin: 'auto' }} /></div>
  }

  if (error || !userInfo) {
    return (
      <div>
        <div className="page-header">
          <h2><i className="fa-solid fa-circle-user" />个人中心</h2>
          <p className="page-subtitle">管理您的个人信息、密码和登录安全</p>
        </div>
        <div className="card empty-cell">
          <i className="fa-solid fa-triangle-exclamation" />
          <p>{error || '暂无个人信息'}</p>
          <button className="btn btn-primary btn-sm" onClick={loadProfile}>重新加载</button>
        </div>
      </div>
    )
  }

  const sections = [
    { key: 'profile', label: '个人资料', icon: 'fa-user' },
    { key: 'security', label: '安全设置', icon: 'fa-lock' },
    { key: 'sessions', label: '登录信息', icon: 'fa-clock-rotate-left' },
  ]

  return (
    <div>
      <div className="page-header">
        <h2><i className="fa-solid fa-circle-user" />个人中心</h2>
        <p className="page-subtitle">管理您的个人信息、密码和登录安全</p>
      </div>

      <div className="profile-layout">
        {/* 左侧导航 */}
        <div className="card side-nav-card">
          {sections.map(s => (
            <button
              key={s.key}
              type="button"
              className={`side-nav-item ${activeSection === s.key ? 'active' : ''}`}
              onClick={() => setActiveSection(s.key)}
            >
              <i className={`fa-solid ${s.icon}`} />
              {s.label}
            </button>
          ))}
        </div>

        {/* 右侧内容 */}
        <div className="card profile-card">
          {activeSection === 'profile' && userInfo && (
            <>
              <h3 className="profile-section-title">
                <i className="fa-solid fa-id-card title-icon" />基本资料
              </h3>
              <div className="profile-identity">
                <div className="avatar-circle">
                  {userInfo.full_name?.[0] || '?'}
                </div>
                <div>
                  <div className="profile-name">{userInfo.full_name || userInfo.username || '-'}</div>
                  <div className="profile-account">
                    @{userInfo.username} {userInfo.role_name && <span className="badge badge-primary">{userInfo.role_name}</span>}
                  </div>
                  {userInfo.dept_name && (
                    <div className="profile-dept">
                      <i className="fa-solid fa-building" />{userInfo.dept_name}
                    </div>
                  )}
                </div>
              </div>
              {dirty ? <div className="alert alert-warning" role="status">个人资料有未保存修改，切换标签不会保存。</div> : null}
              <div className="form-row">
                <div className="form-group">
                  <label className="form-label" htmlFor="profile-name">姓名</label>
                  <TextInput id="profile-name"  value={userInfo.full_name || ''}
                    onChange={e => setUserInfo(u => ({ ...u, full_name: e.target.value }))} />
                </div>
                <div className="form-group">
                  <label className="form-label" htmlFor="profile-email">邮箱</label>
                  <TextInput id="profile-email"  type="email" value={userInfo.email || ''}
                    onChange={e => setUserInfo(u => ({ ...u, email: e.target.value }))} />
                </div>
                <div className="form-group">
                  <label className="form-label" htmlFor="profile-phone">手机号</label>
                  <TextInput id="profile-phone"  value={userInfo.phone || ''}
                    onChange={e => setUserInfo(u => ({ ...u, phone: e.target.value }))} />
                </div>
                <div className="form-group">
                  <label className="form-label" htmlFor="profile-last-login">最后登录</label>
                  <TextInput id="profile-last-login"  value={userInfo.last_login || '-'} disabled />
                </div>
              </div>
              <div style={{ marginTop: 8 }}>
                <button className="btn btn-primary" onClick={handleSaveProfile} disabled={saving || !dirty}>
                  {saving ? <><i className="fa-solid fa-spinner fa-spin" />保存中...</> : <><i className="fa-solid fa-check" />保存修改</>}
                </button>
                {dirty ? <span className="fs-muted" style={{ marginLeft: 10 }}>有未保存修改</span> : null}
              </div>
            </>
          )}

          {activeSection === 'security' && (
            <>
              <h3 className="profile-section-title">
                <i className="fa-solid fa-shield-halved title-icon" />修改密码
              </h3>
              <p className="profile-hint">
                定期更换密码可以提高账户安全性。修改后请重新登录。
              </p>
              {pwdMsg && (
                <div className={`alert alert-${pwdMsg.type === 'success' ? 'success' : 'error'}`} role="alert" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <i className={`fa-solid fa-${pwdMsg.type === 'success' ? 'circle-check' : 'circle-exclamation'}`} />
                  {pwdMsg.text}
                </div>
              )}
              <form onSubmit={handleChangePassword} style={{ maxWidth: 360 }}>
                <div className="form-group">
                  <label className="form-label" htmlFor="pwd-old">原密码</label>
                  <TextInput id="pwd-old" type="password" required autoComplete="current-password"
                    value={pwdForm.oldPassword}
                    onChange={e => setPwdForm(f => ({ ...f, oldPassword: e.target.value }))} />
                </div>
                <div className="form-group">
                  <label className="form-label" htmlFor="pwd-new">新密码</label>
                  <TextInput id="pwd-new" type="password" required autoComplete="new-password" placeholder="至少8位，含字母和数字"
                    value={pwdForm.newPassword}
                    onChange={e => setPwdForm(f => ({ ...f, newPassword: e.target.value }))} />
                </div>
                <div className="form-group">
                  <label className="form-label" htmlFor="pwd-confirm">确认新密码</label>
                  <TextInput id="pwd-confirm" type="password" required autoComplete="new-password"
                    value={pwdForm.confirmPassword}
                    onChange={e => setPwdForm(f => ({ ...f, confirmPassword: e.target.value }))} />
                </div>
                <button type="submit" className="btn btn-primary" disabled={pwdSaving}>
                  {pwdSaving ? <><i className="fa-solid fa-spinner fa-spin" />修改中...</> : <><i className="fa-solid fa-lock" />确认修改</>}
                </button>
              </form>
            </>
          )}

          {activeSection === 'sessions' && userInfo && (
            <>
              <h3 className="profile-section-title">
                <i className="fa-solid fa-clock-rotate-left title-icon" />登录信息
              </h3>
              <div className="form-row">
                <div className="info-card">
                  <div className="info-card-label">当前账号</div>
                  <div className="info-card-value">@{userInfo.username}</div>
                </div>
                <div className="info-card">
                  <div className="info-card-label">角色权限</div>
                  <div className="info-card-value">{userInfo.role_name || '普通用户'}</div>
                </div>
                <div className="info-card">
                  <div className="info-card-label">最后登录时间</div>
                  <div className="info-card-value">{userInfo.last_login || '-'}</div>
                </div>
                <div className="info-card">
                  <div className="info-card-label">所属部门</div>
                  <div className="info-card-value">{userInfo.dept_name || '-'}</div>
                </div>
              </div>
              <div style={{ marginTop: 20 }}>
                <button className="btn btn-danger" onClick={() => {
                  if (confirm('确定要退出登录吗？')) {
                    localStorage.removeItem('erp_token')
                    localStorage.removeItem('erp_user')
                    window.location.href = '/login'
                  }
                }}>
                  <i className="fa-solid fa-right-from-bracket" />退出登录
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
