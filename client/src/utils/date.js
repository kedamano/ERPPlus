export function formatDaysToEnd(days) {
  if (days === null || days === undefined || days === '') return ''
  const n = Number(days)
  if (!Number.isFinite(n)) return ''
  if (n < 0) return `已超期 ${Math.abs(n)} 天`
  if (n === 0) return '今天到期'
  return `剩余 ${n} 天`
}
