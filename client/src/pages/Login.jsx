import { useState, useContext } from 'react'
import { AuthContext } from '../App'
import api from '../utils/api'
import './Login.css'

export default function LoginPage() {
  const { login } = useContext(AuthContext)
  // 生产环境不使用默认账号密码（安全最佳实践）
  const [form, setForm] = useState({ username: '', password: '' })
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [showPwd, setShowPwd] = useState(false)

  const handleSubmit = async (e) => {
    e.preventDefault()
    setError('')
    setLoading(true)
    try {
      const res = await api.post('/auth/login', form)
      login(res.user, res.token)
    } catch (err) {
      setError(err.error || '登录失败，请检查用户名和密码')
    } finally {
      setLoading(false)
    }
  }

  const circleStyles = (i, isRight) => ({
    background: isRight
      ? `rgba(147,197,253,${0.03 + i * 0.01})`
      : `rgba(59,130,246,${0.04 + i * 0.015})`,
    width: `${isRight ? 220 + i * 100 : 180 + i * 90}px`,
    height: `${isRight ? 220 + i * 100 : 180 + i * 90}px`,
    [isRight ? 'bottom' : 'top']: `${isRight ? 10 + i * 8 : 15 + i * 12}%`,
    [isRight ? 'right' : 'left']: `${isRight ? 5 + i * 10 : 5 + i * 14}%`,
    animationDuration: `${isRight ? 4 + i * 0.5 : 3 + i * 0.7}s`,
    transform: isRight ? 'translate(50%,50%)' : 'translate(-50%,-50%)',
  })

  return (
    <div className="login-page">
      {/* 装饰圆圈 */}
      <div className="login-decorations">
        {[...Array(6)].map((_, i) => (
          <div key={i} className="login-circle" style={circleStyles(i, false)} />
        ))}
        {[...Array(4)].map((_, i) => (
          <div key={`r${i}`} className="login-circle-right" style={circleStyles(i, true)} />
        ))}
      </div>

      <div className="login-wrapper">
        {/* Logo */}
        <div className="login-logo">
          <div className="login-logo-icon">
            <i className="fa-solid fa-leaf" />
          </div>
          <h1>ERPPlus</h1>
          <p>企业资源规划管理系统</p>
        </div>

        {/* 登录卡片 */}
        <div className="login-card">
          <h2 className="login-card-title">
            <i className="fa-solid fa-circle-user" />
            欢迎回来
          </h2>
          <p className="login-card-subtitle">请输入您的账号和密码登录</p>

          {error && (
            <div className="alert alert-error" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <i className="fa-solid fa-circle-exclamation" />
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit}>
            <div className="form-group">
              <label className="form-label">
                <i className="fa-solid fa-user" style={{ marginRight: 6 }} />
                用户名
              </label>
              <div className="login-input-wrapper">
                <i className="fa-solid fa-user login-input-icon" />
                <input
                  className="form-control login-input" type="text" placeholder="请输入用户名"
                  value={form.username}
                  onChange={e => setForm(f => ({ ...f, username: e.target.value }))}
                  required
                />
              </div>
            </div>
            <div className="form-group">
              <label className="form-label">
                <i className="fa-solid fa-lock" style={{ marginRight: 6 }} />
                密码
              </label>
              <div className="login-input-wrapper">
                <i className="fa-solid fa-lock login-input-icon" />
                <input
                  className="form-control login-input-with-toggle"
                  type={showPwd ? 'text' : 'password'}
                  placeholder="请输入密码"
                  value={form.password}
                  onChange={e => setForm(f => ({ ...f, password: e.target.value }))}
                  required
                />
                <button
                  type="button"
                  className="login-pwd-toggle"
                  onClick={() => setShowPwd(v => !v)}
                >
                  <i className={showPwd ? 'fa-solid fa-eye-slash' : 'fa-solid fa-eye'} />
                </button>
              </div>
            </div>
            <button
              type="submit"
              className="btn btn-primary btn-lg login-submit-btn"
              disabled={loading}
            >
              {loading
                ? <><i className="fa-solid fa-spinner fa-spin" /> 登录中...</>
                : <><i className="fa-solid fa-right-to-bracket" /> 登录系统</>
              }
            </button>
          </form>

          <div className="login-demo-info">
            <i className="fa-solid fa-circle-info" />
            <span><strong>演示账号：</strong>admin / Admin@123</span>
          </div>
        </div>

        <p className="login-footer">
          <i className="fa-solid fa-shield-halved" />
          数据安全加密传输 · © 2026 ERPPlus
        </p>
      </div>
    </div>
  )
}
