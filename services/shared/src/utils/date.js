/**
 * 日期安全校验工具（单体 server 与微服务 services 共享的单一来源）
 *
 * 仅允许 YYYY-MM-DD 格式，防止日期被直接拼接进 SQL 造成注入。
 * 框架无关、纯函数，可被任意一侧直接 require。
 */
'use strict'

/**
 * 校验并规范化日期。
 * @param {*} value 输入值
 * @returns {string|null|undefined}
 *   - null    : 未提供（调用方可回退到默认时间区间）
 *   - string  : 合法日期字符串（YYYY-MM-DD）
 *   - undefined: 非法格式（调用方应拒绝请求）
 */
function sanitizeDate(value) {
  if (value === undefined || value === null || value === '') return null
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined
  const d = new Date(value + 'T00:00:00')
  if (Number.isNaN(d.getTime())) return undefined
  return value
}

module.exports = { sanitizeDate }
