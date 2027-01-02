import { useEffect, useRef } from 'react'

/**
 * 滚动位置持久化：按页面 + 组织区分
 *
 * - key 由调用方拼接：页面路径 + 查询串 + 当前组织；同一标签页刷新、前进/后退都能恢复
 * - 位置写入 sessionStorage，另以内存 Map 兜底（隐私模式或 sessionStorage 不可用时）
 * - 恢复期会轮询：列表异步加载时页面高度才逐步撑开，固定超时会让页面停在半路；
 *   等到目标位置可达或超时后停止，用户一旦滚动/按键即让出控制权（不再自动恢复）
 */
const PREFIX = 'erp_scroll:'
const RESTORE_TIMEOUT_MS = 2000
const RESTORE_POLL_MS = 60
const memoryPositions = new Map()

function hasSessionStorage() {
  try {
    return typeof window !== 'undefined' && Boolean(window.sessionStorage)
  } catch {
    return false
  }
}

export function readScrollPosition(key) {
  if (!key) return null
  if (memoryPositions.has(key)) return memoryPositions.get(key)
  if (!hasSessionStorage()) return null
  try {
    const raw = window.sessionStorage.getItem(PREFIX + key)
    if (raw === null) return null
    const value = Number(raw)
    return Number.isFinite(value) && value > 0 ? value : null
  } catch {
    return null
  }
}

export function writeScrollPosition(key, y) {
  if (!key) return
  const value = Math.max(0, Math.round(Number(y) || 0))
  memoryPositions.set(key, value)
  if (!hasSessionStorage()) return
  try {
    if (value <= 0) window.sessionStorage.removeItem(PREFIX + key)
    else window.sessionStorage.setItem(PREFIX + key, String(value))
  } catch {
    // 隐私模式或配额不足：内存 Map 已保存，忽略
  }
}

export function clearScrollPositions() {
  memoryPositions.clear()
  if (!hasSessionStorage()) return
  try {
    const keys = []
    for (let i = 0; i < window.sessionStorage.length; i += 1) {
      const k = window.sessionStorage.key(i)
      if (k && k.startsWith(PREFIX)) keys.push(k)
    }
    keys.forEach(k => window.sessionStorage.removeItem(k))
  } catch {
    // ignore
  }
}

export function useScrollRestore(key, { enabled = true } = {}) {
  const lastRestoredKeyRef = useRef(null)

  useEffect(() => {
    if (!enabled || !key || typeof window === 'undefined') return undefined

    let disposed = false
    let restoring = true
    let scrollRaf = 0
    let restoreTimer = 0
    const startedAt = Date.now()
    const target = readScrollPosition(key) || 0

    const save = () => {
      if (restoring || disposed) return
      writeScrollPosition(key, window.scrollY || window.pageYOffset || 0)
    }

    const onScroll = () => {
      if (restoring) return
      if (scrollRaf) return
      scrollRaf = window.requestAnimationFrame(() => {
        scrollRaf = 0
        save()
      })
    }

    const stopRestore = () => {
      restoring = false
      lastRestoredKeyRef.current = key
    }

    const cancelRestoreByUser = () => {
      if (!restoring) return
      if (restoreTimer) window.clearTimeout(restoreTimer)
      restoreTimer = 0
      stopRestore()
    }

    const attemptRestore = () => {
      if (disposed) return
      if (target <= 0) {
        window.scrollTo(0, 0)
        stopRestore()
        return
      }
      const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight)
      if (maxScroll >= target || Date.now() - startedAt >= RESTORE_TIMEOUT_MS) {
        window.scrollTo(0, Math.min(target, maxScroll))
        // 位置可达后再等一小段时间才允许回写，防止恢复过程中触发的 scroll 事件把中间位置覆盖掉
        restoreTimer = window.setTimeout(stopRestore, RESTORE_POLL_MS)
        return
      }
      restoreTimer = window.setTimeout(attemptRestore, RESTORE_POLL_MS)
    }

    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('wheel', cancelRestoreByUser, { passive: true })
    window.addEventListener('touchstart', cancelRestoreByUser, { passive: true })
    window.addEventListener('keydown', cancelRestoreByUser)

    attemptRestore()

    const onPageHide = () => {
      if (!restoring) writeScrollPosition(key, window.scrollY || window.pageYOffset || 0)
    }
    window.addEventListener('pagehide', onPageHide)

    return () => {
      disposed = true
      if (scrollRaf) window.cancelAnimationFrame(scrollRaf)
      if (restoreTimer) window.clearTimeout(restoreTimer)
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('wheel', cancelRestoreByUser)
      window.removeEventListener('touchstart', cancelRestoreByUser)
      window.removeEventListener('keydown', cancelRestoreByUser)
      window.removeEventListener('pagehide', onPageHide)
      // 离开页面时保存当前位置
      if (!restoring) writeScrollPosition(key, window.scrollY || window.pageYOffset || 0)
    }
  }, [key, enabled])
}
