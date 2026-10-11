/**
 * 认证中间件 —— 转发到共享实现（单一来源，避免双轨漂移）
 * 逻辑见 services/shared/src/middleware/auth.js
 * 双方 token 共用 JWT_SECRET 环境变量，签名/验证互通。
 */
module.exports = require('../../../services/shared/src/middleware/auth');
