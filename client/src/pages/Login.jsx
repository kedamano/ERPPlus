import { useState, useContext } from 'react'
import { useTranslation } from 'react-i18next'
import { AuthContext } from '../App'
import api from '../utils/api'
import './Login.css'

export default function LoginPage() {
  const { login } = useContext(AuthContext)
  const { t } = useTranslation()
  // 生产环境不使用默认账号密码（安全最佳实践）
  const [form, setForm] = useState({ username: '', password: '' })
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [showPwd, setShowPwd] = useState(false)

  const handleSubmit = async (e) => {
    e.preventDefault()
    setError('')
    if (!form.username.trim() || !form.password) {
      setError('请输入用户名和密码')
      return
    }
    setLoading(true)
    try {
      const res = await api.post('/auth/login', { ...form, username: form.username.trim() })
      login(res.user, res.token)
    } catch (err) {
      setError(err?.error || err?.message || t('login.failed'))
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
            <i className="fa-solid fa-wand-magic-sparkles" />
          </div>
          <h1>ERPPlus</h1>
          <p>AI 原生企业资源规划平台</p>
          <div className="login-features">
            <span><i className="fa-solid fa-brain" /> AI 经营洞察</span>
            <span><i className="fa-solid fa-magnifying-glass" /> 全局智能搜索</span>
            <span><i className="fa-solid fa-robot" /> AI 副驾驶</span>
          </div>
        </div>

        {/* 登录卡片 */}
        <div className="login-card">
          <h2 className="login-card-title">
            <i className="fa-solid fa-circle-user" />
            {t('login.title')}
          </h2>
          <p className="login-card-subtitle">{t('login.subtitle')}</p>

          {error && (
            <div className="alert alert-error" role="alert" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <i className="fa-solid fa-circle-exclamation" />
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit}>
            <div className="form-group">
              <label className="form-label" htmlFor="login-username">
                <i className="fa-solid fa-user" style={{ marginRight: 6 }} />
                {t('login.username')}
              </label>
              <div className="login-input-wrapper">
                <i className="fa-solid fa-user login-input-icon" />
                <input
                  id="login-username"
                  className="form-control login-input" type="text" placeholder={t('login.usernamePlaceholder')}
                  autoComplete="username"
                  value={form.username}
                  onChange={e => setForm(f => ({ ...f, username: e.target.value }))}
                  required
                />
              </div>
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="login-password">
                <i className="fa-solid fa-lock" style={{ marginRight: 6 }} />
                {t('login.password')}
              </label>
              <div className="login-input-wrapper">
                <i className="fa-solid fa-lock login-input-icon" />
                <input
                  id="login-password"
                  className="form-control login-input-with-toggle"
                  type={showPwd ? 'text' : 'password'}
                  autoComplete="current-password"
                  placeholder={t('login.passwordPlaceholder')}
                  value={form.password}
                  onChange={e => setForm(f => ({ ...f, password: e.target.value }))}
                  required
                />
                <button
                  type="button"
                  className="login-pwd-toggle"
                  onClick={() => setShowPwd(v => !v)}
                  aria-label={showPwd ? '隐藏密码' : '显示密码'}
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
                ? <><i className="fa-solid fa-spinner fa-spin" /> {t('login.submitting')}</>
                : <><i className="fa-solid fa-right-to-bracket" /> {t('login.submit')}</>
              }
            </button>
          </form>

          <div className="login-demo-info">
            <i className="fa-solid fa-circle-info" />
            <span><strong>{t('login.demoHint')}</strong>admin / Admin@123</span>
          </div>
          <div className="login-demo-roles">
            <span className="login-demo-roles-label">快速体验角色</span>
            {[
              ['admin', '超级管理员'],
              ['wangfang', '财务经理'],
              ['chenjun', '销售经理'],
              ['lihua', '人事经理'],
              ['zhaoming', '普通员工'],
            ].map(([username, label]) => (
              <button
                key={username}
                type="button"
                className="login-role-chip"
                onClick={() => setForm({ username, password: 'Admin@123' })}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <p className="login-footer">
          <i className="fa-solid fa-shield-halved" />
          {t('login.footer')}
        </p>
      </div>
    </div>
  )
}
