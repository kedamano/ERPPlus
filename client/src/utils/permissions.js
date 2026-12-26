/**
 * 权限检查工具函数
 * 统一处理用户权限验证逻辑
 */

/**
 * 判断用户是否拥有指定模块权限
 * @param {string|string[]} permissions - 用户权限列表（JSON字符串或数组）
 * @param {string} perm - 要检查的权限标识
 * @returns {boolean}
 */
export function hasPermission(permissions, perm) {
  if (!permissions) return false
  let perms
  try {
    perms = typeof permissions === 'string' ? JSON.parse(permissions) : permissions
  } catch {
    // JSON 解析失败，返回 false 而不是抛异常
    console.warn('parsePermissions failed:', permissions)
    return false
  }
  if (!Array.isArray(perms)) return false
  if (perms.includes('*')) return true
  // 支持精确匹配、通配符（finance.*）与父级授权（finance 覆盖 finance.gl）
  return perms.some(p => {
    if (p === perm || p === `${perm}.*` || p === '*') return true
    return perm.startsWith(`${p}.`)
  })
}

/**
 * 检查用户是否拥有多个权限中的任意一个
 * @param {string|string[]} permissions - 用户权限列表
 * @param {string[]} requiredPerms - 需要的权限列表
 * @returns {boolean}
 */
export function hasAnyPermission(permissions, requiredPerms) {
  if (!permissions || !requiredPerms?.length) return false
  return requiredPerms.some(perm => hasPermission(permissions, perm))
}

/**
 * 检查用户是否拥有所有指定权限
 * @param {string|string[]} permissions - 用户权限列表
 * @param {string[]} requiredPerms - 需要的权限列表
 * @returns {boolean}
 */
export function hasAllPermissions(permissions, requiredPerms) {
  if (!permissions || !requiredPerms?.length) return false
  return requiredPerms.every(perm => hasPermission(permissions, perm))
}

/**
 * 解析权限列表（统一处理字符串和数组格式）
 * @param {string|string[]} permissions
 * @returns {string[]}
 */
export function parsePermissions(permissions) {
  if (!permissions) return []
  try {
    const result = typeof permissions === 'string' ? JSON.parse(permissions) : permissions
    return Array.isArray(result) ? result : []
  } catch {
    // JSON 解析失败（如损坏的 localStorage），安全降级为空数组
    console.warn('parsePermissions failed, returning empty array:', permissions)
    return []
  }
}

/**
 * 判断菜单是否可见。
 * 菜单权限来自角色的 menus 聚合；'*' 代表全部。
 * 当账号没有 menus 字段（旧令牌）时，回退到模块权限判断，保证兼容。
 * @param {string[]} menus 聚合后的菜单列表
 * @param {string} menu 菜单键
 * @param {string[]} [fallbackPerms] 回退用的模块权限
 * @param {string} [fallbackPerm] 回退用的模块权限键
 */
export function hasMenuAccess(menus, menu, fallbackPerms = [], fallbackPerm = null) {
  if (Array.isArray(menus) && menus.length > 0) {
    return menus.some(item => {
      if (item === '*' || item === menu || item === `${menu}.*`) return true
      return menu.startsWith(`${item}.`)
    })
  }
  return fallbackPerm ? hasPermission(fallbackPerms, fallbackPerm) : false
}

/**
 * 判断菜单或其任一子菜单是否可见。
 * 用于云工作区父级路由守卫：只授权了 finance.gl 的用户仍可进入 /finance-suite。
 */
export function hasMenuOrChildAccess(menus, menu, fallbackPerms = [], fallbackPerm = null) {
  if (Array.isArray(menus) && menus.length > 0) {
    return menus.some(item => {
      if (item === '*' || item === menu || item === `${menu}.*`) return true
      if (menu.startsWith(`${item}.`)) return true
      return item.startsWith(`${menu}.`)
    })
  }
  if (!fallbackPerm) return false
  if (hasPermission(fallbackPerms, fallbackPerm)) return true
  return fallbackPerms.some(p => String(p).startsWith(`${fallbackPerm}.`))
}
