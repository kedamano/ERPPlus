/**
 * CSV 导出工具 — UTF-8 BOM 保证 Excel 中文兼容
 */
function getNestedValue(obj, path) {
  return path.split('.').reduce((acc, key) => (acc != null ? acc[key] : null), obj)
}

function jsonToCsv(rows, columns) {
  const header = columns.map(c => `"${c.label}"`).join(',')
  const lines = rows.map(row => {
    return columns.map(col => {
      const val = getNestedValue(row, col.key)
      if (val == null) return '""'
      const str = String(val).replace(/"/g, '""')
      return `"${str}"`
    }).join(',')
  })
  return [header, ...lines].join('\r\n')
}

function sendCsv(res, filename, rows, columns) {
  const csv = jsonToCsv(rows, columns)
  const bom = '﻿'
  res.setHeader('Content-Type', 'text/csv; charset=utf-8')
  res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(filename)}"`)
  res.send(bom + csv)
}

module.exports = { jsonToCsv, getNestedValue, sendCsv }
