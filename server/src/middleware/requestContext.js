/**
 * 请求上下文：为每个请求分配可追踪的 requestId，并回写到响应头。
 * 上游网关传入的 X-Request-Id 若格式合法则沿用，否则生成 UUID。
 */
const crypto = require('crypto');

const REQUEST_ID_RE = /^[A-Za-z0-9._-]{1,128}$/;

function requestContext(req, res, next) {
  const inbound = req.headers['x-request-id'];
  const requestId = typeof inbound === 'string' && REQUEST_ID_RE.test(inbound)
    ? inbound
    : crypto.randomUUID();
  req.id = requestId;
  req.requestId = requestId;
  res.setHeader('X-Request-Id', requestId);
  next();
}

module.exports = { requestContext, REQUEST_ID_RE };
