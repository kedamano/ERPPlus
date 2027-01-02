import { useCallback, useMemo } from 'react'
import { useSearchParams } from 'react-router-dom'

/**
 * 把页面状态（当前页、每页条数、筛选条件、Tab）同步到 URL 查询串。
 *
 * 目的：刷新/分享链接后仍停留在原分页与筛选条件，而不是回到首页第一页。
 * 默认值不会写进 URL，保持地址干净；切换筛选时由调用方把 page 归 1。
 *
 * @param {object} defaults 默认值表，值类型决定解析方式（number / boolean / string）
 * @returns {{ values: object, setParam: Function, setParams: Function, reset: Function }}
 *
 * @example
 * const { values, setParam } = useQueryState({ tab: 'products', page: 1, limit: 20, q: '' })
 * // 地址从 /inventory?tab=products&page=2 读取，values.page 为数字 2
 */
export function useQueryState(defaults = {}) {
  const [searchParams, setSearchParams] = useSearchParams()
  // 用序列化后的字符串做依赖，避免调用方每次渲染传入新对象导致 memo 失效
  const defaultsKey = JSON.stringify(defaults)

  const values = useMemo(() => {
    const base = JSON.parse(defaultsKey)
    const parsed = {}
    for (const [key, fallback] of Object.entries(base)) {
      const raw = searchParams.get(key)
      if (raw === null) {
        parsed[key] = fallback
      } else if (typeof fallback === 'number') {
        const n = Number(raw)
        parsed[key] = Number.isFinite(n) ? n : fallback
      } else if (typeof fallback === 'boolean') {
        parsed[key] = raw === '1' || raw === 'true'
      } else {
        parsed[key] = raw
      }
    }
    return parsed
  }, [searchParams, defaultsKey])

  const setParams = useCallback((patch, options = {}) => {
    const base = JSON.parse(defaultsKey)
    const replace = options.replace !== false
    setSearchParams(prev => {
      const next = new URLSearchParams(prev)
      for (const [key, value] of Object.entries(patch)) {
        const isDefault = value === undefined || value === null || value === ''
          || String(value) === String(base[key] ?? '')
        if (isDefault) next.delete(key)
        else next.set(key, String(value))
      }
      return next
    }, { replace })
  }, [setSearchParams, defaultsKey])

  const setParam = useCallback((key, value, options) => setParams({ [key]: value }, options), [setParams])

  const reset = useCallback(() => {
    setSearchParams(prev => {
      const next = new URLSearchParams(prev)
      for (const key of Object.keys(JSON.parse(defaultsKey))) next.delete(key)
      return next
    }, { replace: true })
  }, [setSearchParams, defaultsKey])

  return { values, setParam, setParams, reset }
}

export default useQueryState
