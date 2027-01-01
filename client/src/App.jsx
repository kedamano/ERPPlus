import { Suspense, lazy } from 'react'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { useState, useEffect, useContext, createContext } from 'react'
import Layout from './components/Layout'
import ErrorBoundary from './components/ErrorBoundary'
import LoginPage from './pages/Login'
import { ToastContainer } from './components/ui/Toast'
import { AuthContext } from './context/AuthContext'
import { hasPermission, hasMenuAccess, hasMenuOrChildAccess, parsePermissions } from './utils/permissions'

// 兼容既有引用（页面/测试里从 '@/App' 取 AuthContext）
export { AuthContext } from './context/AuthContext'

// 路由级代码分割 — 非首屏页面懒加载
const Dashboard = lazy(() => import('./pages/Dashboard'))
const HRPage = lazy(() => import('./pages/HR'))
const CoreHRPage = lazy(() => import('./pages/CoreHR'))
const CRMPage = lazy(() => import('./pages/CRM'))
const SalesPage = lazy(() => import('./pages/Sales'))
const InventoryPage = lazy(() => import('./pages/Inventory'))
const FinancePage = lazy(() => import('./pages/Finance'))
const FinanceSuitePage = lazy(() => import('./pages/FinanceSuite'))
const OrgDevelopmentPage = lazy(() => import('./pages/OrgDevelopment'))
const OperationsSuitePage = lazy(() => import('./pages/OperationsSuite'))
const ProjectsPage = lazy(() => import('./pages/Projects'))
const UsersPage = lazy(() => import('./pages/Users'))
const AIAssistant = lazy(() => import('./pages/AIAssistant'))
const Insights = lazy(() => import('./pages/Insights'))
const Analytics = lazy(() => import('./pages/Analytics'))
const Profile = lazy(() => import('./pages/Profile'))
const Announcements = lazy(() => import('./pages/Announcements'))
const SystemConfigs = lazy(() => import('./pages/SystemConfigs'))
const SystemLogs = lazy(() => import('./pages/SystemLogs'))
const Organizations = lazy(() => import('./pages/Organizations'))
const SystemMaintenance = lazy(() => import('./pages/SystemMaintenance'))

export const ThemeContext = createContext(null)

function PrivateRoute({ children }) {
  const { user } = useContext(AuthContext)
  return user ? children : <Navigate to="/login" replace />
}

/** 带权限校验的路由守卫组件（菜单权限优先，旧令牌回退模块权限） */
function AuthorizedRoute({ children, permission, menu, includeChildren = false }) {
  const { user } = useContext(AuthContext)
  const perms = parsePermissions(user?.permissions)
  const menus = parsePermissions(user?.menus)
  const allowed = menu
    ? (includeChildren ? hasMenuOrChildAccess(menus, menu, perms, permission) : hasMenuAccess(menus, menu, perms, permission))
    : hasPermission(perms, permission)
  if (!allowed) {
    return <Navigate to="/" replace />
  }
  return children
}

/** 懒加载占位骨架 */
function PageLoader() {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '60vh' }}>
      <div style={{ textAlign: 'center' }}>
        <div className="spinner" style={{ margin: '0 auto 16px' }} />
        <div style={{ fontSize: 14, color: 'var(--text-muted)' }}>页面加载中...</div>
      </div>
    </div>
  )
}

export default function App() {
  const [user, setUser] = useState(() => {
    try {
      const stored = localStorage.getItem('erp_user')
      return stored ? JSON.parse(stored) : null
    } catch {
      return null
    }
  })
  const [theme, setTheme] = useState(() => localStorage.getItem('erp_theme') || 'light')

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme)
    localStorage.setItem('erp_theme', theme)
  }, [theme])

  const login = (userData, token) => {
    localStorage.setItem('erp_token', token)
    localStorage.setItem('erp_user', JSON.stringify(userData))
    setUser(userData)
  }

  const logout = () => {
    localStorage.removeItem('erp_token')
    localStorage.removeItem('erp_user')
    setUser(null)
  }

  const toggleTheme = () => setTheme(t => t === 'light' ? 'dark' : 'light')

  return (
    <ThemeContext.Provider value={{ theme, toggleTheme }}>
      <AuthContext.Provider value={{ user, login, logout }}>
        <ToastContainer />
        <BrowserRouter>
          <ErrorBoundary>
            <Routes>
              <Route path="/login" element={user ? <Navigate to="/" replace /> : <LoginPage />} />
              <Route path="/*" element={
                <PrivateRoute>
                  <Layout>
                    <ErrorBoundary>
                      <Suspense fallback={<PageLoader />}>
                        <Routes>
                          <Route path="/" element={<Dashboard />} />
                          <Route path="/hr-suite/*" element={<CoreHRPage />} />
                          <Route path="/hr/*" element={<AuthorizedRoute permission="hr" menu="hr"><HRPage /></AuthorizedRoute>} />
                          <Route path="/crm/*" element={<AuthorizedRoute permission="crm" menu="crm"><CRMPage /></AuthorizedRoute>} />
                          <Route path="/sales/*" element={<AuthorizedRoute permission="crm" menu="crm"><SalesPage /></AuthorizedRoute>} />
                          <Route path="/inventory/*" element={<AuthorizedRoute permission="inventory" menu="inventory"><InventoryPage /></AuthorizedRoute>} />
                          <Route path="/finance-suite/*" element={<AuthorizedRoute permission="finance" menu="finance" includeChildren><FinanceSuitePage /></AuthorizedRoute>} />
                          <Route path="/org-dev/*" element={<AuthorizedRoute permission="org_dev" menu="org_dev" includeChildren><OrgDevelopmentPage /></AuthorizedRoute>} />
                          <Route path="/operations/*" element={<AuthorizedRoute permission="operations" menu="operations" includeChildren><OperationsSuitePage /></AuthorizedRoute>} />
                          <Route path="/finance/*" element={<AuthorizedRoute permission="finance" menu="finance"><FinancePage /></AuthorizedRoute>} />
                          <Route path="/projects/*" element={<AuthorizedRoute permission="projects" menu="projects"><ProjectsPage /></AuthorizedRoute>} />
                          <Route path="/users/*" element={<AuthorizedRoute permission="users" menu="users"><UsersPage /></AuthorizedRoute>} />
                          <Route path="/ai/*" element={<AuthorizedRoute permission="ai" menu="ai"><AIAssistant /></AuthorizedRoute>} />
                          <Route path="/insights/*" element={<AuthorizedRoute permission="dashboard" menu="analytics"><Insights /></AuthorizedRoute>} />
                          <Route path="/analytics/*" element={<AuthorizedRoute permission="dashboard" menu="analytics"><Analytics /></AuthorizedRoute>} />
                          <Route path="/profile" element={<Profile />} />
                          <Route path="/announcements" element={<Announcements />} />
                          <Route path="/system/orgs" element={<AuthorizedRoute permission="system" menu="system"><Organizations /></AuthorizedRoute>} />
                          <Route path="/system/configs" element={<AuthorizedRoute permission="system" menu="system"><SystemConfigs /></AuthorizedRoute>} />
                          <Route path="/system/logs" element={<AuthorizedRoute permission="system" menu="system"><SystemLogs /></AuthorizedRoute>} />
                          <Route path="/system/maintenance" element={<AuthorizedRoute permission="system" menu="system"><SystemMaintenance /></AuthorizedRoute>} />
                          <Route path="*" element={<Navigate to="/" replace />} />
                        </Routes>
                      </Suspense>
                    </ErrorBoundary>
                  </Layout>
                </PrivateRoute>
              } />
            </Routes>
          </ErrorBoundary>
        </BrowserRouter>
      </AuthContext.Provider>
    </ThemeContext.Provider>
  )
}
