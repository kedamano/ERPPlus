/**
 * 请求参数验证 —— 转发到共享实现（单一来源，规则以单体 server 为准已上提到 shared）
 * 逻辑见 services/shared/src/middleware/validation.js
 */
module.exports = require('../../../services/shared/src/middleware/validation');
