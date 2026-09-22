/**
 * 分页工具函数
 */
function parsePagination(query) {
  const page = Math.max(1, Number(query.page) || 1)
  const limit = Math.min(100, Math.max(1, Number(query.limit) || 20))
  const offset = (page - 1) * limit
  return { page, limit, offset }
}

function paginate(data, total, page, limit) {
  return { data, total, page, limit, totalPages: Math.ceil(total / limit) }
}

module.exports = { parsePagination, paginate }
