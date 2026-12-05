import { useContext, useState, useEffect } from 'react'
import { NavLink, useLocation, Navigate } from 'react-router-dom'
import { AuthContext, ThemeContext } from '../App'
import api from '../utils/api'
import { hasPermission, hasMenuAccess, parsePermissions } from '../utils/permissions'
import './Layout.css'

// menu 为菜单权限键（角色 menus 聚合），perm 为模块权限键（旧令牌回退用）
const NAV = [
  { group: '核心模块', items: [
    { path: '/', icon: 'fa-solid fa-gauge-high', label: '工作台', menu: 'dashboard', perm: 'dashboard' },
    { path: '/hr', icon: 'fa-solid fa-users', label: '人力资源', menu: 'hr', perm: 'hr' },
    { path: '/crm', icon: 'fa-solid fa-handshake', label: '客户关系', menu: 'crm', perm: 'crm' },
    { path: '/inventory', icon: 'fa-solid fa-boxes-stacked', label: '供应链', menu: 'inventory', perm: 'inventory' },
    { path: '/finance', icon: 'fa-solid fa-coins', label: '财务管理', menu: 'finance', perm: 'finance' },
    { path: '/projects', icon: 'fa-solid fa-diagram-project', label: '项目管理', menu: 'projects', perm: 'projects' },
  ]},
  { group: '智能工具', items: [
    { path: '/analytics', icon: 'fa-solid fa-chart-pie', label: '商业智能', menu: 'analytics', perm: 'dashboard' },
    { path: '/ai', icon: 'fa-solid fa-robot', label: 'AI 助手', menu: 'ai', perm: 'ai' },
    { path: '/announcements', icon: 'fa-solid fa-bullhorn', label: '通知公告', menu: 'announcements', perm: 'dashboard' },
  ]},
  { group: '系统管理', items: [
    { path: '/users', icon: 'fa-solid fa-shield-halved', label: '用户权限', menu: 'users', perm: 'users' },
    { path: '/system/configs', icon: 'fa-solid fa-sliders', label: '字典管理', menu: 'system', perm: 'system' },
    { path: '/system/logs', icon: 'fa-solid fa-clipboard-list', label: '操作日志', menu: 'system', perm: 'system' },
  ]},
]

// 权限检查函数已从 utils/permissions 导入

export default function Layout({ children }) {
  const { user, logout } = useContext(AuthContext)
  const { theme, toggleTheme } = useContext(ThemeContext)
  const [sidebarOpen, setSidebarOpen] = useState(false)   // 移动端抽屉
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)  // 桌面端迷你模式
  const [unreadCount, setUnreadCount] = useState(0)
  const location = useLocation()

  useEffect(() => {
    api.get('/dashboard/notifications/unread-count').then(d => {
      setUnreadCount(d.count || 0)
    }).catch(() => {})
  }, [location.pathname])

  const currentLabel = NAV.flatMap(g => g.items).find(i => {
    if (i.path === '/') return location.pathname === '/'
    return location.pathname.startsWith(i.path)
  })?.label || '工作台'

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
          {!sidebarCollapsed && <p className="sidebar-brand-sub">企业管理系统</p>}
        </div>
        <nav className="sidebar-nav">
          {filteredNav.map(group => (
            <div className="nav-group" key={group.group}>
              <div className="nav-group-title">{group.group}</div>
              {group.items.map(item => (
                <NavLink
                  key={item.path}
                  to={item.path}
                  end={item.path === '/'}
                  className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
                  onClick={() => setSidebarOpen(false)}
                  title={sidebarCollapsed ? item.label : ''}
                >
                  <span className="nav-icon">
                    <i className={item.icon} />
                  </span>
                  {!sidebarCollapsed && item.label}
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
          <button
            className="header-icon-btn"
            onClick={toggleTheme}
            title={theme === 'light' ? '切换暗色模式' : '切换亮色模式'}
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
