/**
 * CSV 数据导出工具
 * 将 JSON 数组导出为 CSV 格式（兼容 Excel 中文编码）
 */

function escapeCsvField(value) {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return '"' + str.replace(/"/g, '""') + '"';
  }
  return str;
}

function getNestedValue(obj, path) {
  return path.split('.').reduce((acc, key) => (acc ? acc[key] : undefined), obj);
}

function jsonToCsv(data, columns) {
  if (!data || data.length === 0) return '';
  const BOM = '\uFEFF';
  const header = columns.map(c => escapeCsvField(c.label)).join(',');
  const rows = data.map(row =>
    columns.map(c => escapeCsvField(getNestedValue(row, c.key))).join(',')
  );
  return BOM + [header, ...rows].join('\r\n');
}

function sendCsv(res, filename, data, columns) {
  const csv = jsonToCsv(data, columns);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(filename)}"`);
  res.send(csv);
}

module.exports = { jsonToCsv, sendCsv, escapeCsvField };
