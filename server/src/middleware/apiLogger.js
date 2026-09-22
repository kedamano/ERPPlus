/**
 * API 请求日志中间件
 * 记录所有 API 请求的耗时、状态码、用户信息到 api_logs 表
 */
const { v4: uuidv4 } = require('uuid');

function apiLogger() {
  return (req, res, next) => {
    const startTime = Date.now();
    
    // 跳过日志记录自身和静态资源
    if (req.path.startsWith('/logs') || req.path.startsWith('/api-docs') || req.path.match(/\.(js|css|png|jpg|svg|ico)$/)) {
      return next();
    }

    // 监听响应完成事件
    res.on('finish', () => {
      try {
        const duration = Date.now() - startTime;
        const db = require('../database/db').getDb();
        db.prepare(`
          INSERT INTO api_logs (id, user_id, method, path, status_code, duration_ms, ip, user_agent, error, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
        `).run(
          uuidv4(),
          req.user?.id || null,
          req.method,
          req.originalUrl || req.path,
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

module.exports = { apiLogger };
