import { useState, useContext, useEffect } from 'react'
import { AuthContext } from '../App'
import api from '../utils/api'
import './SharedPages.css'

export default function Profile() {
  const { user, login } = useContext(AuthContext)
  const [activeSection, setActiveSection] = useState('profile')
  const [userInfo, setUserInfo] = useState(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [pwdForm, setPwdForm] = useState({ oldPassword: '', newPassword: '', confirmPassword: '' })
  const [pwdMsg, setPwdMsg] = useState(null)

  useEffect(() => {
    api.get('/auth/me').then(data => {
      setUserInfo(data)
      setLoading(false)
    }).catch(() => setLoading(false))
  }, [])

  const handleSaveProfile = async () => {
    setSaving(true)
    try {
      await api.put('/users/' + userInfo.id, {
        full_name: userInfo.full_name,
        email: userInfo.email,
        phone: userInfo.phone,
      })
      login({ ...user, full_name: userInfo.full_name, email: userInfo.email, phone: userInfo.phone }, localStorage.getItem('erp_token'))
      alert('个人资料更新成功')
    } catch (e) {
      alert('更新失败：' + (e.error || '未知错误'))
    } finally {
      setSaving(false)
    }
  }

  const handleChangePassword = async (e) => {
    e.preventDefault()
    setPwdMsg(null)
    if (pwdForm.newPassword !== pwdForm.confirmPassword) {
      return setPwdMsg({ type: 'error', text: '两次输入的新密码不一致' })
    }
    if (pwdForm.newPassword.length < 6) {
      return setPwdMsg({ type: 'error', text: '新密码长度至少6位' })
    }
    try {
      await api.post('/auth/change-password', { oldPassword: pwdForm.oldPassword, newPassword: pwdForm.newPassword })
      setPwdMsg({ type: 'success', text: '密码修改成功' })
      setPwdForm({ oldPassword: '', newPassword: '', confirmPassword: '' })
    } catch (e) {
      setPwdMsg({ type: 'error', text: e.error || '密码修改失败' })
    }
  }

  if (loading) {
    return <div style={{ textAlign: 'center', padding: 100 }}><div className="spinner" style={{ margin: 'auto' }} /></div>
  }

  const sections = [
    { key: 'profile', label: '个人资料', icon: 'fa-user' },
    { key: 'security', label: '安全设置', icon: 'fa-lock' },
    { key: 'sessions', label: '登录信息', icon: 'fa-clock-rotate-left' },
  ]

  return (
    <div>
      <div className="page-header">
        <h2><i className="fa-solid fa-circle-user" style={{ marginRight: 8 }} />个人中心</h2>
        <p className="page-subtitle">管理您的个人信息、密码和登录安全</p>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '220px 1fr', gap: 20 }}>
        {/* 左侧导航 */}
        <div className="card side-nav-card">
          {sections.map(s => (
            <button
              key={s.key}
              className={`side-nav-item ${activeSection === s.key ? 'active' : ''}`}
              onClick={() => setActiveSection(s.key)}
            >
              <i className={`fa-solid ${s.icon}`} />
              {s.label}
            </button>
          ))}
        </div>

        {/* 右侧内容 */}
        <div className="card" style={{ padding: 28 }}>
          {activeSection === 'profile' && userInfo && (
            <>
              <h3 style={{ fontSize: 16, fontWeight: 700, marginBottom: 20, color: '#1e293b' }}>
                <i className="fa-solid fa-id-card title-icon" />基本资料
              </h3>
              {/* 头像区 */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 20, marginBottom: 24, paddingBottom: 24, borderBottom: '1px solid #f1f5f9' }}>
                <div className="avatar-circle">
                  {userInfo.full_name?.[0] || '?'}
                </div>
                <div>
                  <div style={{ fontWeight: 700, fontSize: 16, color: '#1e293b' }}>{userInfo.full_name}</div>
                  <div style={{ color: '#64748b', fontSize: 13, marginTop: 2 }}>
                    @{userInfo.username} {userInfo.role_name && <span className="badge badge-primary" style={{ marginLeft: 8 }}>{userInfo.role_name}</span>}
                  </div>
                  {userInfo.dept_name && (
                    <div style={{ color: '#94a3b8', fontSize: 12, marginTop: 4 }}>
                      <i className="fa-solid fa-building" style={{ marginRight: 4 }} />{userInfo.dept_name}
                    </div>
                  )}
                </div>
              </div>
              {/* 表单 */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
                <div className="form-group">
                  <label className="form-label">姓名</label>
                  <input className="form-control" value={userInfo.full_name || ''}
                    onChange={e => setUserInfo(u => ({ ...u, full_name: e.target.value }))} />
                </div>
                <div className="form-group">
                  <label className="form-label">邮箱</label>
                  <input className="form-control" type="email" value={userInfo.email || ''}
                    onChange={e => setUserInfo(u => ({ ...u, email: e.target.value }))} />
                </div>
                <div className="form-group">
                  <label className="form-label">手机号</label>
                  <input className="form-control" value={userInfo.phone || ''}
                    onChange={e => setUserInfo(u => ({ ...u, phone: e.target.value }))} />
                </div>
                <div className="form-group">
                  <label className="form-label">最后登录</label>
                  <input className="form-control" value={userInfo.last_login || '-'} disabled style={{ background: '#f8fafc' }} />
                </div>
              </div>
              <div style={{ marginTop: 20 }}>
                <button className="btn btn-primary" onClick={handleSaveProfile} disabled={saving}>
                  {saving ? <><i className="fa-solid fa-spinner fa-spin" style={{ marginRight: 6 }} />保存中...</> : <><i className="fa-solid fa-check" style={{ marginRight: 6 }} />保存修改</>}
                </button>
              </div>
            </>
          )}

          {activeSection === 'security' && (
            <>
              <h3 style={{ fontSize: 16, fontWeight: 700, marginBottom: 20, color: '#1e293b' }}>
                <i className="fa-solid fa-shield-halved title-icon" />修改密码
              </h3>
              <p style={{ fontSize: 13, color: '#64748b', marginBottom: 20 }}>
                定期更换密码可以提高账户安全性。修改后请重新登录。
              </p>
              {pwdMsg && (
                <div className={`alert alert-${pwdMsg.type === 'success' ? 'success' : 'error'}`} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <i className={`fa-solid fa-${pwdMsg.type === 'success' ? 'circle-check' : 'circle-exclamation'}`} />
                  {pwdMsg.text}
                </div>
              )}
              <form onSubmit={handleChangePassword} style={{ maxWidth: 360 }}>
                <div className="form-group">
                  <label className="form-label">原密码</label>
                  <input className="form-control" type="password" required
                    value={pwdForm.oldPassword}
                    onChange={e => setPwdForm(f => ({ ...f, oldPassword: e.target.value }))} />
                </div>
                <div className="form-group">
                  <label className="form-label">新密码</label>
                  <input className="form-control" type="password" required placeholder="至少6位"
                    value={pwdForm.newPassword}
                    onChange={e => setPwdForm(f => ({ ...f, newPassword: e.target.value }))} />
                </div>
                <div className="form-group">
                  <label className="form-label">确认新密码</label>
                  <input className="form-control" type="password" required
                    value={pwdForm.confirmPassword}
                    onChange={e => setPwdForm(f => ({ ...f, confirmPassword: e.target.value }))} />
                </div>
                <button type="submit" className="btn btn-primary">
                  <i className="fa-solid fa-lock" style={{ marginRight: 6 }} />确认修改
                </button>
              </form>
            </>
          )}

          {activeSection === 'sessions' && userInfo && (
            <>
              <h3 style={{ fontSize: 16, fontWeight: 700, marginBottom: 20, color: '#1e293b' }}>
                <i className="fa-solid fa-clock-rotate-left" style={{ marginRight: 8, color: '#2563eb' }} />登录信息
              </h3>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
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
                  <i className="fa-solid fa-right-from-bracket" style={{ marginRight: 6 }} />退出登录
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
