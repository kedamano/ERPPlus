/**
 * API 请求日志中间件
 * 记录所有 API 请求的耗时、状态码、用户信息到 api_logs 表
 *
 * 生产环境注意：
 *  - 跳过健康检查、指标与静态资源，避免探针刷爆日志表
 *  - URL 查询串中的 token/secret 等敏感参数脱敏后再落库
 *  - 写入 request_id，便于与结构化日志/审计日志关联
 */
const { v4: uuidv4 } = require('uuid');
const { sanitizeUrl } = require('../utils/redact');

const SKIP_PREFIXES = ['/health', '/metrics', '/logs', '/api-docs', '/favicon.ico'];

function shouldSkip(req) {
  if (process.env.API_LOG_DISABLED === 'true') return true;
  const path = req.path || '';
  if (SKIP_PREFIXES.some(prefix => path === prefix || path.startsWith(prefix + '/'))) return true;
  if (path.match(/\.(js|css|png|jpg|jpeg|gif|svg|ico|map|woff2?)$/)) return true;
  return false;
}

function apiLogger() {
  return (req, res, next) => {
    const startTime = Date.now();

    if (shouldSkip(req)) {
      return next();
    }

    // 监听响应完成事件
    res.on('finish', () => {
      try {
        const duration = Date.now() - startTime;
        const db = require('../database/db').getDb();
        db.prepare(`
          INSERT INTO api_logs (id, request_id, user_id, method, path, status_code, duration_ms, ip, user_agent, error, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
        `).run(
          uuidv4(),
          req.id || null,
          req.user?.id || null,
          req.method,
          sanitizeUrl(req.originalUrl || req.path),
          res.statusCode,
          duration,
          req.ip || req.connection?.remoteAddress || null,
          req.headers?.['user-agent'] || null,
          res.statusCode >= 400 ? `${res.statusCode} ${res.statusMessage || ''}` : null
        );
      } catch (e) {
        // 日志记录失败不影响主业务
        console.error('API log failed:', e.message);
      }
    });

    next();
  };
}

module.exports = { apiLogger, shouldSkip };
