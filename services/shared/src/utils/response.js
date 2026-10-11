/**
 * 统一 HTTP 响应工具
 * 消除各微服务返回结构不一致（错误码体系此前已定义于 errors/ 但未被使用）。
 */

/**
 * 统一错误响应。
 * @param {object} res Express 响应对象
 * @param {Error|string} error 错误对象或消息
 * @param {number} [status=500] HTTP 状态码
 */
function sendError(res, error, status = 500) {
  if (res.headersSent) return
  const message = error && typeof error === 'object' && error.message
    ? error.message
    : (typeof error === 'string' ? error : '服务器内部错误')
  const code = error && typeof error === 'object' && error.code ? error.code : null
  res.status(status).json({ error: message, code })
}

/**
 * 统一成功响应。
 */
function sendSuccess(res, data, status = 200) {
  res.status(status).json(data)
}

module.exports = { sendError, sendSuccess }
