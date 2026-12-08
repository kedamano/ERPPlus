/**
 * 敏感字段展示组件。
 *
 * 后端字段权限返回的是掩码后的值；前端仍需要一层兜底：
 * 未授权时不要把接口意外返回的明文直接渲染到表格/详情，也不要在页面上重复实现掩码逻辑。
 *
 * 支持类型：phone 手机号、email 邮箱、idcard 身份证、bank 银行卡、name 姓名
 */
const MASKERS = {
  phone: v => String(v).replace(/^(\d{3})\d{4}(\d{4})$/, '$1****$2'),
  email: v => String(v).replace(/^(.)[^@]*(@.*)$/, '$1***$2'),
  idcard: v => String(v).replace(/^(.{4}).*(.{4})$/, '$1**********$2'),
  bank: v => String(v).replace(/\s/g, '').replace(/^(.{4}).*(.{4})$/, '$1 **** **** $2'),
  name: v => {
    const s = String(v)
    if (s.length <= 1) return s
    return s[0] + '*'.repeat(s.length - 1)
  },
}

/**
 * 对单个值做掩码。
 * @param {*} value 原始值
 * @param {string} type 字段类型
 * @param {boolean} masked 是否展示掩码
 */
export function maskValue(value, type, masked = true) {
  if (value === undefined || value === null || value === '') return value
  if (!masked) return value
  const s = String(value)
  // 后端已返回掩码（含 *）时不重复处理，避免把掩码再掩一次
  if (s.includes('*')) return s
  const masker = MASKERS[type]
  if (masker) {
    const result = masker(s)
    // 格式不匹配（如长度异常）时退化为通用掩码，避免明文漏出
    if (result === s && s.length > 4) {
      return s.slice(0, 2) + '*'.repeat(Math.max(s.length - 4, 1)) + s.slice(-2)
    }
    return result
  }
  if (s.length <= 2) return '*'.repeat(s.length)
  return s.slice(0, 1) + '*'.repeat(s.length - 2) + s.slice(-1)
}

export default function FieldValue({ value, type, masked = true, fallback = '-' }) {
  if (value === undefined || value === null || value === '') return <span className="field-empty">{fallback}</span>
  return <span className="field-value">{maskValue(value, type, masked)}</span>
}
