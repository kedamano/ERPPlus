/**
 * 审计日志中间件 — 自动记录关键数据操作
 * 
 * 用法：
 *   // 记录具体模块操作
 *   router.post('/customers', auditLog('crm', 'create_customer'), customerValidation.create, handler)
 *   router.put('/customers/:id', auditLog('crm', 'update_customer'), customerValidation.update, handler)
 *   router.delete('/customers/:id', auditLog('crm', 'delete_customer'), handler)
 */

const { getDb } = require('../database/db');
const { v4: uuidv4 } = require('uuid');

/**
 * 审计日志中间件工厂
 * @param {string} module - 模块名称 (crm, finance, inventory, hr, projects, users)
 * @param {string} action - 操作标识 (create_xxx, update_xxx, delete_xxx, etc.)
 * @param {object} options - 可选配置 { getTargetId: (req) => string }
 */
function auditLog(module, action, options = {}) {
  return (req, res, next) => {
    // 保存原始的 res.json 方法，在响应成功后记录审计日志
    const originalJson = res.json.bind(res);
    
    res.json = function(data) {
      // 仅在成功响应时记录（状态码 2xx 且没有 error 字段）
      if (res.statusCode >= 200 && res.statusCode < 300 && !data?.error) {
        try {
          const db = getDb();
          const targetId = options.getTargetId
            ? options.getTargetId(req, data)
            : req.params?.id || data?.id || null;
          
          db.prepare(`
            INSERT INTO audit_logs (id, user_id, action, module, target_id, detail, ip, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, strftime('%Y-%m-%d %H:%M:%f', 'now'))
          `).run(
            uuidv4(),
            req.user?.id || null,
            action,
            module,
            targetId,
            JSON.stringify({
              method: req.method,
              path: req.originalUrl,
              body: sanitizeBody(req.body),
              response_id: data?.id || null,
            }),
            req.ip || req.connection?.remoteAddress || null
          );
        } catch (e) {
          // 审计日志写入失败不影响主业务流程
          console.error('Audit log write failed:', e.message);
        }
      }
      return originalJson(data);
    };
    
    next();
  };
}

/**
 * 清理请求体 — 移除敏感字段（密码、token等）
 */
function sanitizeBody(body) {
  if (!body || typeof body !== 'object') return body;
  const sanitized = { ...body };
  const sensitiveFields = ['password', 'password_hash', 'token', 'secret', 'credit_card'];
  for (const field of sensitiveFields) {
    if (field in sanitized) sanitized[field] = '***REDACTED***';
  }
  return sanitized;
}

/**
 * 手动记录审计日志（供中间件外部使用）
 */
function logAudit(userId, action, module, targetId, detail, ip) {
  try {
    const db = getDb();
    db.prepare(`
      INSERT INTO audit_logs (id, user_id, action, module, target_id, detail, ip, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, strftime('%Y-%m-%d %H:%M:%f', 'now'))
    `).run(uuidv4(), userId, action, module, targetId, detail ? JSON.stringify(detail) : null, ip);
  } catch (e) {
    console.error('Manual audit log failed:', e.message);
  }
}

module.exports = { auditLog, logAudit };
