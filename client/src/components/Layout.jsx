import { useCallback, useContext, useState, useEffect, useMemo, useRef } from 'react'
import { Link, NavLink, useLocation, useNavigate, Navigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { AuthContext, ThemeContext } from '../App'
import api from '../utils/api'
import { hasMenuAccess, parsePermissions } from '../utils/permissions'
import { SUPPORTED_LANGS, changeLanguage } from '../i18n'
import { CopilotContext } from '../context/CopilotContext'
import CommandPalette from './CommandPalette'
import CopilotDrawer from './CopilotDrawer'
import './Layout.css'

// menu 为菜单权限键（角色 menus 聚合），perm 为模块权限键（旧令牌回退用）
// labelKey 指向 i18n 资源 nav.* 键
const NAV = [
  { groupKey: 'nav.groupCore', items: [
    { path: '/', icon: 'fa-solid fa-gauge-high', labelKey: 'nav.dashboard', menu: 'dashboard', perm: 'dashboard' },
    {
      key: 'hr-suite', path: '/hr-suite', icon: 'fa-solid fa-users-gear', labelKey: 'nav.hrSuite', menu: 'hr', perm: 'hr', always: true,
      children: [
        { module: 'workbench', path: '/hr-suite?module=workbench', labelKey: 'nav.hrModules.workbench', menu: 'hr.workbench', perm: 'hr' },
        { module: 'onboarding', path: '/hr-suite?module=onboarding', labelKey: 'nav.hrModules.onboarding', menu: 'hr.onboarding', perm: 'hr' },
        { module: 'probation', path: '/hr-suite?module=probation', labelKey: 'nav.hrModules.probation', menu: 'hr.probation', perm: 'hr' },
        { module: 'transfers', path: '/hr-suite?module=transfers', labelKey: 'nav.hrModules.transfers', menu: 'hr.transfers', perm: 'hr' },
        { module: 'secondments', path: '/hr-suite?module=secondments', labelKey: 'nav.hrModules.secondments', menu: 'hr.secondments', perm: 'hr' },
        { module: 'contracts', path: '/hr-suite?module=contracts', labelKey: 'nav.hrModules.contracts', menu: 'hr.contracts', perm: 'hr' },
        { module: 'offboarding', path: '/hr-suite?module=offboarding', labelKey: 'nav.hrModules.offboarding', menu: 'hr.offboarding', perm: 'hr' },
        { module: 'people', path: '/hr-suite?module=people', labelKey: 'nav.hrModules.people', menu: 'hr.people', perm: 'hr' },
        { module: 'self-service', path: '/hr-suite?module=self-service', labelKey: 'nav.hrModules.selfService', menu: 'hr.self_service', perm: 'hr', always: true },
        { module: 'analytics', path: '/hr-suite?module=analytics', labelKey: 'nav.hrModules.analytics', menu: 'hr.analytics', perm: 'hr' },
        { module: 'risk', path: '/hr-suite?module=risk', labelKey: 'nav.hrModules.risk', menu: 'hr.risk', perm: 'hr' },
        { module: 'basic', path: '/hr-suite?module=basic', labelKey: 'nav.hrModules.basic', menu: 'hr.basic', perm: 'hr' },
      ],
    },
    { path: '/hr', icon: 'fa-solid fa-users', labelKey: 'nav.hr', menu: 'hr', perm: 'hr' },
    { path: '/crm', icon: 'fa-solid fa-handshake', labelKey: 'nav.crm', menu: 'crm', perm: 'crm' },
    // 销售订单与 CRM 共用 crm 权限（后端 requirePermission('crm')），
    // 单独占一个菜单入口，避免销售单淹没在客户档案里
    { path: '/sales', icon: 'fa-solid fa-file-invoice-dollar', labelKey: 'nav.sales', menu: 'crm', perm: 'crm' },
    { path: '/inventory', icon: 'fa-solid fa-boxes-stacked', labelKey: 'nav.inventory', menu: 'inventory', perm: 'inventory' },
    {
      key: 'finance-suite', path: '/finance-suite', icon: 'fa-solid fa-landmark', labelKey: 'nav.financeSuite', menu: 'finance', perm: 'finance',
      children: [
        { module: 'gl', path: '/finance-suite?module=gl', labelKey: 'nav.financeModules.gl', menu: 'finance.gl', perm: 'finance' },
        { module: 'assets', path: '/finance-suite?module=assets', labelKey: 'nav.financeModules.assets', menu: 'finance.assets', perm: 'finance' },
        { module: 'reports', path: '/finance-suite?module=reports', labelKey: 'nav.financeModules.reports', menu: 'finance.reports', perm: 'finance' },
        { module: 'shared', path: '/finance-suite?module=shared', labelKey: 'nav.financeModules.shared', menu: 'finance.shared', perm: 'finance' },
        { module: 'digital', path: '/finance-suite?module=digital', labelKey: 'nav.financeModules.digital', menu: 'finance.digital', perm: 'finance' },
        { module: 'inventory', path: '/finance-suite?module=inventory', labelKey: 'nav.financeModules.inventory', menu: 'finance.inventory', perm: 'finance' },
        { module: 'expenses', path: '/finance-suite?module=expenses', labelKey: 'nav.financeModules.expenses', menu: 'finance.expenses', perm: 'finance' },
        { module: 'ap', path: '/finance-suite?module=ap', labelKey: 'nav.financeModules.ap', menu: 'finance.ap', perm: 'finance' },
        { module: 'ar', path: '/finance-suite?module=ar', labelKey: 'nav.financeModules.ar', menu: 'finance.ar', perm: 'finance' },
        { module: 'cash', path: '/finance-suite?module=cash', labelKey: 'nav.financeModules.cash', menu: 'finance.cash', perm: 'finance' },
      ],
    },
    {
      key: 'org-dev', path: '/org-dev', icon: 'fa-solid fa-sitemap', labelKey: 'nav.orgDev', menu: 'org_dev', perm: 'org_dev',
      children: [
        { module: 'overview', path: '/org-dev?module=overview', labelKey: 'nav.orgModules.overview', menu: 'org_dev.overview', perm: 'org_dev' },
        { module: 'admin', path: '/org-dev?module=admin', labelKey: 'nav.orgModules.admin', menu: 'org_dev.admin', perm: 'org_dev' },
        { module: 'project', path: '/org-dev?module=project', labelKey: 'nav.orgModules.project', menu: 'org_dev.project', perm: 'org_dev' },
        { module: 'team', path: '/org-dev?module=team', labelKey: 'nav.orgModules.team', menu: 'org_dev.team', perm: 'org_dev' },
        { module: 'headcount', path: '/org-dev?module=headcount', labelKey: 'nav.orgModules.headcount', menu: 'org_dev.headcount', perm: 'org_dev' },
        { module: 'positions', path: '/org-dev?module=positions', labelKey: 'nav.orgModules.positions', menu: 'org_dev.positions', perm: 'org_dev' },
        { module: 'job-system', path: '/org-dev?module=job-system', labelKey: 'nav.orgModules.jobSystem', menu: 'org_dev.job_system', perm: 'org_dev' },
        { module: 'templates', path: '/org-dev?module=templates', labelKey: 'nav.orgModules.templates', menu: 'org_dev.templates', perm: 'org_dev' },
        { module: 'matrix', path: '/org-dev?module=matrix', labelKey: 'nav.orgModules.matrix', menu: 'org_dev.matrix', perm: 'org_dev' },
        { module: 'insights', path: '/org-dev?module=insights', labelKey: 'nav.orgModules.insights', menu: 'org_dev.insights', perm: 'org_dev' },
        { module: 'collaboration', path: '/org-dev?module=collaboration', labelKey: 'nav.orgModules.collaboration', menu: 'org_dev.collaboration', perm: 'org_dev' },
        { module: 'workspace', path: '/org-dev?module=workspace', labelKey: 'nav.orgModules.workspace', menu: 'org_dev.workspace', perm: 'org_dev' },
      ],
    },
    {
      key: 'operations', path: '/operations', icon: 'fa-solid fa-cubes', labelKey: 'nav.operations', menu: 'operations', perm: 'operations',
      children: [
        { module: 'production', path: '/operations?module=production', labelKey: 'nav.operationsModules.production', menu: 'operations.production', perm: 'production' },
        { module: 'logistics', path: '/operations?module=logistics', labelKey: 'nav.operationsModules.logistics', menu: 'operations.logistics', perm: 'logistics' },
        { module: 'collaboration', path: '/operations?module=collaboration', labelKey: 'nav.operationsModules.collaboration', menu: 'operations.collaboration', perm: 'collaboration' },
        { module: 'integration', path: '/operations?module=integration', labelKey: 'nav.operationsModules.integration', menu: 'operations.integration', perm: 'integration' },
        { module: 'compliance', path: '/operations?module=compliance', labelKey: 'nav.operationsModules.compliance', menu: 'operations.compliance', perm: 'compliance' },
      ],
    },
    { path: '/finance', icon: 'fa-solid fa-coins', labelKey: 'nav.finance', menu: 'finance', perm: 'finance' },
    { path: '/projects', icon: 'fa-solid fa-diagram-project', labelKey: 'nav.projects', menu: 'projects', perm: 'projects' },
  ]},
  { groupKey: 'nav.groupTools', items: [
    { path: '/insights', icon: 'fa-solid fa-brain', labelKey: 'nav.insights', menu: 'analytics', perm: 'dashboard' },
    { path: '/analytics', icon: 'fa-solid fa-chart-pie', labelKey: 'nav.analytics', menu: 'analytics', perm: 'dashboard' },
    { path: '/ai', icon: 'fa-solid fa-robot', labelKey: 'nav.ai', menu: 'ai', perm: 'ai' },
    { path: '/announcements', icon: 'fa-solid fa-bullhorn', labelKey: 'nav.announcements', menu: 'announcements', perm: 'dashboard' },
  ]},
  { groupKey: 'nav.groupSystem', items: [
    { path: '/users', icon: 'fa-solid fa-shield-halved', labelKey: 'nav.users', menu: 'users', perm: 'users' },
    { path: '/system/orgs', icon: 'fa-solid fa-building-columns', labelKey: 'nav.orgs', menu: 'system', perm: 'system' },
    { path: '/system/configs', icon: 'fa-solid fa-sliders', labelKey: 'nav.systemConfigs', menu: 'system', perm: 'system' },
    { path: '/system/logs', icon: 'fa-solid fa-clipboard-list', labelKey: 'nav.systemLogs', menu: 'system', perm: 'system' },
    { path: '/system/maintenance', icon: 'fa-solid fa-database', labelKey: 'nav.systemMaintenance', menu: 'system', perm: 'system' },
  ]},
]

// 不在主导航中的页面，仍需要正确的面包屑标题
const EXTRA_LABELS = {
  '/profile': '个人中心',
}

export default function Layout({ children }) {
  const { user, logout } = useContext(AuthContext)
  const { theme, toggleTheme } = useContext(ThemeContext)
  const { t, i18n } = useTranslation()
  const [sidebarOpen, setSidebarOpen] = useState(false)   // 移动端抽屉
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)  // 桌面端迷你模式
  const [unreadCount, setUnreadCount] = useState(0)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [copilotOpen, setCopilotOpen] = useState(false)
  const [copilotPrompt, setCopilotPrompt] = useState('')
  const [userMenuOpen, setUserMenuOpen] = useState(false)
  const userMenuRef = useRef(null)
  const [orgs, setOrgs] = useState([])
  const [currentOrgId, setCurrentOrgId] = useState(() => localStorage.getItem('erp_org_id') || '')
  const [orgMenuOpen, setOrgMenuOpen] = useState(false)
  const orgMenuRef = useRef(null)
  const location = useLocation()
  const navigate = useNavigate()
  const [expandedNav, setExpandedNav] = useState(() => new Set())

  useEffect(() => {
    api.get('/dashboard/notifications/unread-count').then(d => {
      setUnreadCount(d.count || 0)
    }).catch(() => {})
  }, [location.pathname])

  // 可访问组织列表：用于顶栏组织切换器
  useEffect(() => {
    let cancelled = false
    api.get('/organizations').then(res => {
      if (cancelled) return
      const list = Array.isArray(res) ? res : (res?.data || [])
      setOrgs(list)
      if (list.length === 0) return
      const stored = localStorage.getItem('erp_org_id')
      const valid = stored && list.some(o => o.id === stored)
      if (!valid) {
        const fallback = list.find(o => o.is_default) || list[0]
        localStorage.setItem('erp_org_id', fallback.id)
        setCurrentOrgId(fallback.id)
      } else {
        setCurrentOrgId(stored)
      }
    }).catch(() => {})
    return () => { cancelled = true }
  }, [])

  // 点击外部 / Esc 关闭组织切换菜单
  useEffect(() => {
    if (!orgMenuOpen) return undefined
    const onPointerDown = (e) => {
      if (orgMenuRef.current && !orgMenuRef.current.contains(e.target)) setOrgMenuOpen(false)
    }
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setOrgMenuOpen(false)
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [orgMenuOpen])

  const currentOrg = orgs.find(o => o.id === currentOrgId) || orgs[0] || null

  const switchOrg = (id) => {
    if (!id || id === currentOrgId) { setOrgMenuOpen(false); return }
    localStorage.setItem('erp_org_id', id)
    setCurrentOrgId(id)
    setOrgMenuOpen(false)
    window.location.reload()
  }

  // 路由切换时关闭用户菜单与移动端抽屉
  useEffect(() => {
    setUserMenuOpen(false)
    setSidebarOpen(false)
  }, [location.pathname])

  // 点击外部 / Esc 关闭用户菜单
  useEffect(() => {
    if (!userMenuOpen) return undefined
    const onPointerDown = (e) => {
      if (userMenuRef.current && !userMenuRef.current.contains(e.target)) setUserMenuOpen(false)
    }
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setUserMenuOpen(false)
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [userMenuOpen])

  // 全局快捷键：⌘K / Ctrl+K 打开命令面板
  useEffect(() => {
    const onKeyDown = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setPaletteOpen(prev => !prev)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const openCopilot = useCallback((prompt = '') => {
    setCopilotPrompt(prompt)
    setCopilotOpen(true)
  }, [])

  const askAI = useCallback((prompt = '') => {
    setCopilotPrompt(prompt)
    setCopilotOpen(true)
  }, [])

  const closeCopilot = useCallback(() => {
    setCopilotOpen(false)
    setCopilotPrompt('')
  }, [])

  const copilotValue = useMemo(() => ({
    open: copilotOpen,
    openCopilot,
    closeCopilot,
    ask: askAI,
  }), [copilotOpen, openCopilot, closeCopilot, askAI])

  useEffect(() => {
    const parent = NAV.flatMap(g => g.items).find(i => i.children && location.pathname.startsWith(i.path))
    if (!parent) return
    setExpandedNav(prev => (prev.has(parent.key) ? prev : new Set(prev).add(parent.key)))
  }, [location.pathname])

  const currentLabel = useMemo(() => {
    const extra = Object.entries(EXTRA_LABELS).find(([path]) => location.pathname.startsWith(path))
    if (extra) return extra[1]
    const moduleId = new URLSearchParams(location.search).get('module')
    for (const group of NAV) {
      for (const item of group.items) {
        if (item.children) {
          if (location.pathname.startsWith(item.path)) {
            const child = item.children.find(c => c.module === moduleId)
            return t(child?.labelKey || item.labelKey)
          }
        } else if (item.path === '/' ? location.pathname === '/' : location.pathname.startsWith(item.path)) {
          return t(item.labelKey)
        }
      }
    }
    return t('nav.dashboard')
  }, [location.pathname, location.search, t])

  // 根据菜单权限过滤导航（旧令牌无 menus 时回退到模块权限）
  const userPerms = parsePermissions(user?.permissions)
  const userMenus = parsePermissions(user?.menus)
  const filteredNav = NAV.map(group => ({
    ...group,
    items: group.items.map(item => {
      if (!item.children) {
        return (item.always || hasMenuAccess(userMenus, item.menu, userPerms, item.perm)) ? item : null
      }
      const children = item.children.filter(child => child.always || hasMenuAccess(userMenus, child.menu, userPerms, child.perm))
      if (children.length === 0) return null
      return { ...item, children }
    }).filter(Boolean)
  })).filter(group => group.items.length > 0)

  const paletteNavItems = useMemo(
    () => filteredNav.flatMap(g => g.items.flatMap(item => [
      { path: item.path, icon: item.icon, label: t(item.labelKey) },
      ...(item.children || []).map(child => ({ path: child.path, icon: item.icon, label: t(child.labelKey) })),
    ])),
    [filteredNav, t]
  )

  // 如果当前页面不在用户权限范围内，重定向到首页
  const currentPath = location.pathname === '/' ? '/' : '/' + location.pathname.split('/')[1]
  const accessiblePaths = filteredNav.flatMap(g => g.items.flatMap(i => [i.path, ...(i.children || []).map(c => c.path.split('?')[0])]))
  const hasAccess = accessiblePaths.includes('/') && currentPath === '/' || accessiblePaths.some(p => currentPath.startsWith(p))
  if (!hasAccess && currentPath !== '/') {
    return <Navigate to="/" replace />
  }

  const closeUserMenu = () => setUserMenuOpen(false)

  return (
    <CopilotContext.Provider value={copilotValue}>
    <div className={sidebarCollapsed ? 'layout-collapsed' : ''}>
      {/* 遮罩（移动端） */}
      {sidebarOpen && (
        <div className="sidebar-overlay" onClick={() => setSidebarOpen(false)} aria-hidden="true" />
      )}

      {/* 侧边栏 */}
      <aside className={`sidebar ${sidebarOpen ? 'open' : ''} ${sidebarCollapsed ? 'collapsed' : ''}`}>
        <div className="sidebar-logo">
          <h1>
            <i className="fa-solid fa-layer-group" />
            <span className="sidebar-brand-text">ERPPlus</span>
            {!sidebarCollapsed && <span className="sidebar-brand-badge">AI</span>}
          </h1>
          {!sidebarCollapsed && <p className="sidebar-brand-sub">{t('common.appTagline')}</p>}
        </div>
        <nav className="sidebar-nav" aria-label="主导航">
          {filteredNav.map(group => (
            <div className="nav-group" key={group.groupKey}>
              <div className="nav-group-title">{t(group.groupKey)}</div>
              {group.items.map(item => item.children ? (
                <div className="nav-parent-wrap" key={item.key || item.path}>
                  <button
                    type="button"
                    className={`nav-item nav-parent ${location.pathname.startsWith(item.path) ? 'active' : ''}`.trim()}
                    onClick={() => {
                      setExpandedNav(prev => {
                        const next = new Set(prev)
                        if (next.has(item.key)) next.delete(item.key)
                        else next.add(item.key)
                        return next
                      })
                      navigate(item.path)
                      setSidebarOpen(false)
                    }}
                    title={sidebarCollapsed ? t(item.labelKey) : ''}
                    aria-expanded={expandedNav.has(item.key)}
                  >
                    <span className="nav-icon"><i className={item.icon} /></span>
                    {!sidebarCollapsed ? <><span className="nav-parent-label">{t(item.labelKey)}</span><i className={`fa-solid fa-chevron-${expandedNav.has(item.key) ? 'down' : 'right'} nav-parent-caret`} aria-hidden="true" /></> : null}
                  </button>
                  {!sidebarCollapsed && expandedNav.has(item.key) ? (
                    <div className="nav-children">
                      {item.children.map(child => {
                        const pathname = child.path.split('?')[0]
                        const active = location.pathname === pathname && new URLSearchParams(location.search).get('module') === child.module
                        return (
                          <Link
                            key={child.path}
                            to={child.path}
                            className={`nav-child ${active ? 'active' : ''}`.trim()}
                            onClick={() => setSidebarOpen(false)}
                          >
                            <span className="nav-child-dot" aria-hidden="true" />
                            {t(child.labelKey)}
                          </Link>
                        )
                      })}
                    </div>
                  ) : null}
                </div>
              ) : (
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
          <NavLink to="/profile" className="user-info" title="个人中心">
            <div className="user-avatar">
              {user?.full_name?.[0] || 'U'}
            </div>
            {!sidebarCollapsed && (
              <div className="user-details">
                <div className="name">{user?.full_name || user?.username || '用户'}</div>
                <div className="role">{user?.role_name || '管理员'}</div>
              </div>
            )}
          </NavLink>
        </div>

        {/* 收起/展开按钮 */}
        <button
          className="sidebar-collapse-btn"
          onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
          title={sidebarCollapsed ? '展开菜单' : '收起菜单'}
          aria-label={sidebarCollapsed ? '展开菜单' : '收起菜单'}
        >
          <i className={`fa-solid ${sidebarCollapsed ? 'fa-chevron-right' : 'fa-chevron-left'}`} />
          {!sidebarCollapsed && <span>收起</span>}
        </button>
      </aside>

      {/* 顶部栏 */}
      <header className="header">
        <div className="header-left">
          <button
            className="header-icon-btn"
            onClick={() => setSidebarOpen(!sidebarOpen)}
            id="menu-btn"
            aria-label={sidebarOpen ? '关闭菜单' : '打开菜单'}
            aria-expanded={sidebarOpen}
          >
            <i className="fa-solid fa-bars" />
          </button>
          <button
            className="header-icon-btn header-collapse-btn"
            onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
            title={sidebarCollapsed ? '展开菜单' : '收起菜单'}
            aria-label={sidebarCollapsed ? '展开菜单' : '收起菜单'}
          >
            <i className={`fa-solid ${sidebarCollapsed ? 'fa-bars' : 'fa-outdent'}`} />
          </button>
          <nav className="breadcrumb" aria-label="面包屑">
            <span className="breadcrumb-root">
              <i className="fa-solid fa-layer-group" />
              ERPPlus
            </span>
            <span className="breadcrumb-sep">/</span>
            <span className="breadcrumb-current">{currentLabel}</span>
          </nav>
          {orgs.length > 0 && (
            <div className="org-switcher-wrap" ref={orgMenuRef}>
              <button
                type="button"
                className="org-switcher"
                onClick={() => setOrgMenuOpen(v => !v)}
                aria-haspopup="menu"
                aria-expanded={orgMenuOpen}
                aria-label="切换组织"
                title={currentOrg?.name || '切换组织'}
              >
                <i className="fa-solid fa-building-columns" />
                <span className="org-switcher-name">{currentOrg?.short_name || currentOrg?.name || '组织'}</span>
                <i className="fa-solid fa-chevron-down org-switcher-caret" aria-hidden="true" />
              </button>
              {orgMenuOpen && (
                <div className="org-menu" role="menu">
                  <div className="org-menu-title">切换组织</div>
                  {orgs.map(o => (
                    <button
                      key={o.id}
                      type="button"
                      role="menuitem"
                      className={`org-menu-item ${o.id === currentOrgId ? 'active' : ''}`}
                      onClick={() => switchOrg(o.id)}
                    >
                      <span className="org-menu-item-main">
                        <span className="org-menu-item-name">{o.name}</span>
                        <span className="org-menu-item-code">{o.code} · {o.base_currency || 'CNY'}</span>
                      </span>
                      {o.id === currentOrgId && <i className="fa-solid fa-check" aria-hidden="true" />}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
        <div className="header-actions">
          {/* 全局搜索 / 命令面板 */}
          <button
            type="button"
            className="header-search-trigger"
            onClick={() => setPaletteOpen(true)}
            aria-label="全局搜索与命令"
          >
            <i className="fa-solid fa-magnifying-glass" />
            <span className="header-search-text">搜索客户、订单、产品…</span>
            <kbd className="header-search-kbd">⌘K</kbd>
          </button>
          {/* AI 副驾驶 */}
          <button
            type="button"
            className="header-ai-btn"
            onClick={() => openCopilot('')}
            title="打开 AI 副驾驶"
            aria-label="打开 AI 副驾驶"
          >
            <i className="fa-solid fa-wand-magic-sparkles" />
            <span className="header-ai-text">AI 副驾驶</span>
          </button>
          {/* 语言切换 */}
          <select
            className="header-lang-select"
            aria-label="切换语言"
            value={i18n.language}
            onChange={e => changeLanguage(e.target.value)}
          >
            {SUPPORTED_LANGS.map(l => <option key={l.code} value={l.code}>{l.label}</option>)}
          </select>
          <button
            className="header-icon-btn"
            onClick={toggleTheme}
            title={theme === 'light' ? t('nav.toggleThemeLight') : t('nav.toggleThemeDark')}
            aria-label={theme === 'light' ? t('nav.toggleThemeLight') : t('nav.toggleThemeDark')}
          >
            <i className={theme === 'light' ? 'fa-solid fa-moon' : 'fa-solid fa-sun'} />
          </button>
          <NavLink to="/announcements" className="header-icon-btn" title="通知公告" aria-label="通知公告">
            <i className="fa-solid fa-bell" />
            {unreadCount > 0 && <span className="notif-badge">{unreadCount > 99 ? '99+' : unreadCount}</span>}
          </NavLink>
          {/* 用户菜单 */}
          <div className="user-menu-wrap" ref={userMenuRef}>
            <button
              type="button"
              className="user-dropdown-trigger"
              onClick={() => setUserMenuOpen(v => !v)}
              aria-haspopup="menu"
              aria-expanded={userMenuOpen}
            >
              <div className="user-menu-avatar">
                {user?.full_name?.[0] || user?.username?.[0] || 'U'}
              </div>
              <span className="user-menu-name">
                {user?.full_name || user?.username || '用户'}
              </span>
              <i className="fa-solid fa-chevron-down user-menu-caret" aria-hidden="true" />
            </button>
            <div id="user-dropdown-menu" className={`user-dropdown-menu ${userMenuOpen ? 'show' : ''}`}>
              <div className="dropdown-header">
                <div className="dropdown-header-name">{user?.full_name || user?.username || '用户'}</div>
                <div className="dropdown-header-role">{user?.role_name || '管理员'}</div>
              </div>
              <div className="dropdown-divider" />
              <NavLink to="/profile" className="dropdown-item" onClick={closeUserMenu}>
                <i className="fa-solid fa-circle-user" />
                个人中心
              </NavLink>
              <NavLink to="/insights" className="dropdown-item" onClick={closeUserMenu}>
                <i className="fa-solid fa-brain" />
                经营洞察
              </NavLink>
              <div className="dropdown-divider" />
              <button
                type="button"
                className="dropdown-item dropdown-item-danger"
                onClick={() => { logout(); closeUserMenu() }}
              >
                <i className="fa-solid fa-right-from-bracket" />
                退出登录
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* 主内容 */}
      <main className="main-content">
        <div className={`page-content ${location.pathname.startsWith('/ai') ? 'page-content-full' : ''}`}>{children}</div>
      </main>

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        onAskAI={(prompt) => openCopilot(prompt)}
        navItems={paletteNavItems}
      />
      <CopilotDrawer
        open={copilotOpen}
        onClose={closeCopilot}
        initialPrompt={copilotPrompt}
        contextLabel={currentLabel}
      />
    </div>
    </CopilotContext.Provider>
  )
}
