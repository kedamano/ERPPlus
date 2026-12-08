import { createContext, useContext } from 'react'

/**
 * 登录态上下文。
 * 单独成文件而非放在 App.jsx 中，避免公共组件引用 App 时形成循环依赖
 * （App → 页面 → 公共组件 → App）。
 */
export const AuthContext = createContext(null)

/** 读取当前登录用户；未包裹 Provider 时返回 null，组件可安全降级 */
export function useAuth() {
  return useContext(AuthContext)
}
