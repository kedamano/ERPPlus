import { useContext, useState, useEffect } from 'react'
import { NavLink, useLocation, Navigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { AuthContext, ThemeContext } from '../App'
import api from '../utils/api'
import { hasMenuAccess, parsePermissions } from '../utils/permissions'
import { SUPPORTED_LANGS, changeLanguage } from '../i18n'
import './Layout.css'

// menu 为菜单权限键（角色 menus 聚合），perm 为模块权限键（旧令牌回退用）
// labelKey 指向 i18n 资源 nav.* 键
const NAV = [
  { groupKey: 'nav.groupCore', items: [
    { path: '/', icon: 'fa-solid fa-gauge-high', labelKey: 'nav.dashboard', menu: 'dashboard', perm: 'dashboard' },
    { path: '/hr', icon: 'fa-solid fa-users', labelKey: 'nav.hr', menu: 'hr', perm: 'hr' },
    { path: '/crm', icon: 'fa-solid fa-handshake', labelKey: 'nav.crm', menu: 'crm', perm: 'crm' },
    // 销售订单与 CRM 共用 crm 权限（后端 requirePermission('crm')），
    // 单独占一个菜单入口，避免销售单淹没在客户档案里
    { path: '/sales', icon: 'fa-solid fa-file-invoice-dollar', labelKey: 'nav.sales', menu: 'crm', perm: 'crm' },
    { path: '/inventory', icon: 'fa-solid fa-boxes-stacked', labelKey: 'nav.inventory', menu: 'inventory', perm: 'inventory' },
    { path: '/finance', icon: 'fa-solid fa-coins', labelKey: 'nav.finance', menu: 'finance', perm: 'finance' },
    { path: '/projects', icon: 'fa-solid fa-diagram-project', labelKey: 'nav.projects', menu: 'projects', perm: 'projects' },
  ]},
  { groupKey: 'nav.groupTools', items: [
    { path: '/analytics', icon: 'fa-solid fa-chart-pie', labelKey: 'nav.analytics', menu: 'analytics', perm: 'dashboard' },
    { path: '/ai', icon: 'fa-solid fa-robot', labelKey: 'nav.ai', menu: 'ai', perm: 'ai' },
    { path: '/announcements', icon: 'fa-solid fa-bullhorn', labelKey: 'nav.announcements', menu: 'announcements', perm: 'dashboard' },
  ]},
  { groupKey: 'nav.groupSystem', items: [
    { path: '/users', icon: 'fa-solid fa-shield-halved', labelKey: 'nav.users', menu: 'users', perm: 'users' },
    { path: '/system/configs', icon: 'fa-solid fa-sliders', labelKey: 'nav.systemConfigs', menu: 'system', perm: 'system' },
    { path: '/system/logs', icon: 'fa-solid fa-clipboard-list', labelKey: 'nav.systemLogs', menu: 'system', perm: 'system' },
  ]},
]

// 权限检查函数已从 utils/permissions 导入

export default function Layout({ children }) {
  const { user, logout } = useContext(AuthContext)
  const { theme, toggleTheme } = useContext(ThemeContext)
  const { t, i18n } = useTranslation()
  const [sidebarOpen, setSidebarOpen] = useState(false)   // 移动端抽屉
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)  // 桌面端迷你模式
  const [unreadCount, setUnreadCount] = useState(0)
  const location = useLocation()

  useEffect(() => {
    api.get('/dashboard/notifications/unread-count').then(d => {
      setUnreadCount(d.count || 0)
    }).catch(() => {})
  }, [location.pathname])

  const currentLabel = t(NAV.flatMap(g => g.items).find(i => {
    if (i.path === '/') return location.pathname === '/'
    return location.pathname.startsWith(i.path)
  })?.labelKey || 'nav.dashboard')

  // 根据菜单权限过滤导航（旧令牌无 menus 时回退到模块权限）
  const userPerms = parsePermissions(user?.permissions)
  const userMenus = parsePermissions(user?.menus)
  const filteredNav = NAV.map(group => ({
    ...group,
    items: group.items.filter(item => hasMenuAccess(userMenus, item.menu, userPerms, item.perm))
  })).filter(group => group.items.length > 0)

  // 如果当前页面不在用户权限范围内，重定向到首页
  const currentPath = location.pathname === '/' ? '/' : '/' + location.pathname.split('/')[1]
  const accessiblePaths = filteredNav.flatMap(g => g.items.map(i => i.path))
  const hasAccess = accessiblePaths.includes('/') && currentPath === '/' || accessiblePaths.some(p => currentPath.startsWith(p))
  if (!hasAccess && currentPath !== '/') {
    return <Navigate to="/" replace />
  }

  return (
    <div className={sidebarCollapsed ? 'layout-collapsed' : ''}>
      {/* 遮罩（移动端） */}
      {sidebarOpen && (
        <div
          style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.4)', zIndex: 99 }}
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* 侧边栏 */}
      <aside className={`sidebar ${sidebarOpen ? 'open' : ''} ${sidebarCollapsed ? 'collapsed' : ''}`}>
        <div className="sidebar-logo">
          <h1>
            <i className="fa-solid fa-layer-group" />
            <span className="sidebar-brand-text">ERPPlus</span>
          </h1>
          {!sidebarCollapsed && <p className="sidebar-brand-sub">{t('common.appTagline')}</p>}
        </div>
        <nav className="sidebar-nav">
          {filteredNav.map(group => (
            <div className="nav-group" key={group.groupKey}>
              <div className="nav-group-title">{t(group.groupKey)}</div>
              {group.items.map(item => (
                <NavLink
                  key={item.path}
                  to={item.path}
                  end={item.path === '/'}
                  className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
                  onClick={() => setSidebarOpen(false)}
                  title={sidebarCollapsed ? t(item.labelKey) : ''}
                >
                  <span className="nav-icon">
                    <i className={item.icon} />
                  </span>
                  {!sidebarCollapsed && t(item.labelKey)}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>
        <div className="sidebar-footer">
          <div className="user-info">
            <div className="user-avatar">
              {user?.full_name?.[0] || 'U'}
            </div>
            {!sidebarCollapsed && (
              <div className="user-details">
                <div className="name">{user?.full_name || user?.username}</div>
                <div className="role">{user?.role_name || '管理员'}</div>
              </div>
            )}
          </div>
        </div>

        {/* 收起/展开按钮 */}
        <button
          className="sidebar-collapse-btn"
          onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
          title={sidebarCollapsed ? '展开菜单' : '收起菜单'}
        >
          <i className={`fa-solid ${sidebarCollapsed ? 'fa-chevron-right' : 'fa-chevron-left'}`} />
          {!sidebarCollapsed && <span>收起</span>}
        </button>
      </aside>

      {/* 顶部栏 */}
      <header className="header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          <button
            className="header-icon-btn"
            onClick={() => setSidebarOpen(!sidebarOpen)}
            id="menu-btn"
            style={{ display: 'none' }}
          >
            <i className="fa-solid fa-bars" />
          </button>
          <button
            className="header-icon-btn"
            onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
            title={sidebarCollapsed ? '展开菜单' : '收起菜单'}
          >
            <i className={`fa-solid ${sidebarCollapsed ? 'fa-bars' : 'fa-outdent'}`} />
          </button>
          <div className="breadcrumb">
            <span style={{ color: 'var(--text-muted)' }}>
              <i className="fa-solid fa-leaf" style={{ marginRight: 4, color: 'var(--primary)' }} />
              ERPPlus
            </span>
            <span className="breadcrumb-sep">›</span>
            <span style={{ fontWeight: 600 }}>{currentLabel}</span>
          </div>
        </div>
        <div className="header-actions">
          {/* 语言切换 */}
          <select
            className="header-lang-select"
            aria-label="Language"
            value={i18n.language}
            onChange={e => changeLanguage(e.target.value)}
            style={{ border: '1px solid var(--border)', borderRadius: 6, padding: '4px 6px', background: 'var(--card)', color: 'var(--text)', fontSize: 12, cursor: 'pointer' }}
          >
            {SUPPORTED_LANGS.map(l => <option key={l.code} value={l.code}>{l.label}</option>)}
          </select>
          <button
            className="header-icon-btn"
            onClick={toggleTheme}
            title={theme === 'light' ? t('nav.toggleThemeLight') : t('nav.toggleThemeDark')}
          >
            <i className={theme === 'light' ? 'fa-solid fa-moon' : 'fa-solid fa-sun'} />
          </button>
          <NavLink to="/announcements" className="header-icon-btn" title="通知公告" style={{ position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center', textDecoration: 'none', color: 'inherit' }}>
            <i className="fa-solid fa-bell" />
            {unreadCount > 0 && <span className="notif-badge">{unreadCount > 99 ? '99+' : unreadCount}</span>}
          </NavLink>
          {/* 用户菜单 */}
          <div style={{ position: 'relative' }}>
            <button
              className="user-dropdown-trigger"
              onClick={() => {
                const menu = document.getElementById('user-dropdown-menu')
                if (menu) menu.classList.toggle('show')
              }}
            >
              <div className="user-menu-avatar">
                {user?.full_name?.[0] || user?.username?.[0] || 'U'}
              </div>
              <span className="user-menu-name">
                {user?.full_name || user?.username}
              </span>
              <i className="fa-solid fa-chevron-down" style={{ fontSize: 10, color: 'var(--text-muted)' }} />
            </button>
            <div id="user-dropdown-menu" className="user-dropdown-menu">
              <NavLink to="/profile" className="dropdown-item" onClick={() => { const m = document.getElementById('user-dropdown-menu'); if (m) m.classList.remove('show') }}>
                <i className="fa-solid fa-circle-user" style={{ color: '#2563eb' }} />
                个人中心
              </NavLink>
              <div style={{ height: 1, background: 'var(--border)', margin: '0 8px' }} />
              <button className="dropdown-item" style={{ color: '#ef4444' }} onClick={() => { logout(); const m = document.getElementById('user-dropdown-menu'); if (m) m.classList.remove('show') }}>
                <i className="fa-solid fa-right-from-bracket" />
                退出登录
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* 主内容 */}
      <main className="main-content">
        <div className="page-content">{children}</div>
      </main>
    </div>
  )
}
