import { useLocation, useSearchParams } from 'react-router-dom'

/**
 * 解析云工作区当前模块：
 * - 新路由：/hr-suite/onboarding
 * - 兼容旧链接：/hr-suite?module=onboarding
 */
export function useCloudModuleId(basePath) {
  const location = useLocation()
  const [searchParams] = useSearchParams()
  const prefix = `${basePath.replace(/\/$/, '')}/`
  if (location.pathname.startsWith(prefix)) {
    const segment = location.pathname.slice(prefix.length).split('/')[0]
    if (segment) return decodeURIComponent(segment)
  }
  return searchParams.get('module') || null
}
