/**
 * @erpplus/shared — ERPPlus 微服务共享包
 * 提供：日志、错误码、认证中间件、数据库连接、工具函数
 */
module.exports = {
  // 日志
  logger: require('./utils/logger'),
  // 错误码与错误类
  errors: require('./errors'),
  // 中间件
  middleware: {
    authenticate: require('./middleware/auth').authenticate,
    optionalAuth: require('./middleware/auth').optionalAuth,
    requirePermission: require('./middleware/auth').requirePermission,
    requireMenu: require('./middleware/auth').requireMenu,
    authz: require('./middleware/authz'),
    createRateLimiter: require('./middleware/rateLimit'),
    requestLogger: require('./middleware/requestLogger'),
    paginationValidation: require('./middleware/validation').paginationValidation,
    userValidation: require('./middleware/validation').userValidation,
    loginValidation: require('./middleware/validation').loginValidation,
    handleValidationErrors: require('./middleware/validation').handleValidationErrors,
  },
  // 数据库
  db: {
    getDb: require('./db/db').getDb,
    getDatabasePath: require('./db/db').getDatabasePath,
    bootstrap: require('./db/bootstrap').bootstrapDatabase,
  },
  // 工具函数
  utils: {
    parsePagination: require('./utils/pagination').parsePagination,
    paginate: require('./utils/pagination').paginate,
    sendCsv: require('./utils/csvExport').sendCsv,
    sanitizeDate: require('./utils/date').sanitizeDate,
    sendError: require('./utils/response').sendError,
    sendSuccess: require('./utils/response').sendSuccess,
  },
}
