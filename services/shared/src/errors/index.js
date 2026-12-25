/**
 * 错误码体系 — 参照 yudao-cloud 的分段编号设计
 * 格式：1-XXX-YYY-ZZZ
 *   XXX = 模块编号 (001=通用, 002=认证, 003=系统, 004=HR, 005=CRM, 006=供应链, 007=财务, 008=项目)
 *   YYY = 子模块/类型
 *   ZZZ = 具体错误
 */

class AppError extends Error {
  constructor(code, message, status = 500) {
    super(message)
    this.name = 'AppError'
    this.code = code
    this.status = status
  }

  /** Express 响应体：{ error, code }，前端按 code 精确处理 */
  toJSON() {
    return { error: this.message, code: this.code }
  }
}

/** 快捷构造：throw AppError.of(FINANCE.INVOICE_OVERPAY) */
AppError.of = function (template, overrides = {}) {
  return new AppError(template.code, overrides.message || template.message, overrides.status || template.status)
}

// ========== 通用错误 1-001-000-000 ==========
const COMMON = {
  SUCCESS: { code: 0, message: 'OK' },
  INVALID_PARAM: new AppError(10010000001, '请求参数不正确', 400),
  UNAUTHORIZED: new AppError(10010000002, '未登录或登录已过期', 401),
  FORBIDDEN: new AppError(10010000003, '无权访问', 403),
  NOT_FOUND: new AppError(10010000004, '资源不存在', 404),
  SERVER_ERROR: new AppError(10010000005, '服务器内部错误', 500),
  RATE_LIMITED: new AppError(10010000006, '请求过于频繁，请稍后再试', 429),
  // 幂等：同一 key 的请求体不一致，或并发重放冲突
  IDEMPOTENCY_CONFLICT: new AppError(10010000007, '幂等键已被用于不同的请求内容', 409),
  IDEMPOTENCY_REPLAY: new AppError(10010000008, '请求正在处理中，请勿重复提交', 409),
}

// ========== 认证模块 1-002-000-000 ==========
const AUTH = {
  LOGIN_BAD_CREDENTIALS: new AppError(10020000001, '登录失败，账号密码不正确', 401),
  LOGIN_USER_DISABLED: new AppError(10020000002, '登录失败，账号被禁用', 401),
  TOKEN_EXPIRED: new AppError(10020000003, '令牌已过期或无效', 401),
  PERMISSION_DENIED: new AppError(10020000004, '无权访问此模块', 403),
  USER_NOT_EXISTS: new AppError(10020000005, '用户不存在', 404),
  OLD_PASSWORD_ERROR: new AppError(10020000006, '原密码不正确', 400),
}

// ========== 系统模块 1-003-000-000 ==========
const SYSTEM = {
  USER_NOT_EXISTS: new AppError(1003001000, '用户不存在', 404),
  USER_EMAIL_USED: new AppError(1003001001, '邮箱已被使用', 400),
  ROLE_NOT_EXISTS: new AppError(1003002000, '角色不存在', 404),
  DEPT_NOT_EXISTS: new AppError(1003003000, '部门不存在', 404),
  CONFIG_KEY_EXISTS: new AppError(1003004000, '配置键已存在', 400),
  ANNOUNCEMENT_NOT_EXISTS: new AppError(1003005000, '公告不存在', 404),
}

// ========== HR 模块 1-004-000-000 ==========
const HR = {
  EMPLOYEE_NOT_EXISTS: new AppError(1004001000, '员工不存在', 404),
  JOB_POSTING_NOT_EXISTS: new AppError(1004002000, '招聘职位不存在', 404),
  CANDIDATE_NOT_EXISTS: new AppError(1004003000, '候选人不存在', 404),
  REVIEW_NOT_EXISTS: new AppError(1004004000, '考核记录不存在', 404),
}

// ========== CRM 模块 1-005-000-000 ==========
const CRM = {
  CUSTOMER_NOT_EXISTS: new AppError(1005001000, '客户不存在', 404),
  LEAD_NOT_EXISTS: new AppError(1005002000, '销售线索不存在', 404),
  SERVICE_REQUEST_NOT_EXISTS: new AppError(1005003000, '服务工单不存在', 404),
}

// ========== 供应链模块 1-006-000-000 ==========
const INVENTORY = {
  PRODUCT_NOT_EXISTS: new AppError(1006001000, '产品不存在', 404),
  PRODUCT_CODE_EXISTS: new AppError(1006001001, '产品编码已存在', 400),
  SUPPLIER_NOT_EXISTS: new AppError(1006002000, '供应商不存在', 404),
  PURCHASE_ORDER_NOT_EXISTS: new AppError(1006003000, '采购订单不存在', 404),
  PURCHASE_ORDER_INVALID_STATUS: new AppError(1006003001, '采购订单状态流转不合法', 400),
  PURCHASE_ORDER_EMPTY_ITEMS: new AppError(1006003002, '采购订单至少需要一条有效明细', 400),
  PURCHASE_ORDER_INVALID_ITEM: new AppError(1006003003, '采购明细的数量与单价必须为大于 0 的数字', 400),
  INSUFFICIENT_STOCK: new AppError(1006004000, '库存不足', 400),
  // 销售订单（1006005xxx）：与采购订单对称
  SALES_ORDER_NOT_EXISTS: new AppError(1006005000, '销售订单不存在', 404),
  SALES_ORDER_INVALID_STATUS: new AppError(1006005001, '销售订单状态流转不合法', 400),
  SALES_ORDER_EMPTY_ITEMS: new AppError(1006005002, '销售订单至少需要一条有效明细', 400),
  SALES_ORDER_INVALID_ITEM: new AppError(1006005003, '销售明细的数量与单价必须为大于 0 的数字', 400),
  SALES_ORDER_MISSING_CUSTOMER: new AppError(1006005004, '销售订单必须选择关联客户', 400),
  SALES_ORDER_INSUFFICIENT_STOCK: new AppError(1006005005, '库存不足，无法出库', 400),
  SALES_ORDER_ALREADY_INVOICED: new AppError(1006005006, '该销售订单已开票，请勿重复开票', 400),
}

// ========== 财务模块 1-007-000-000 ==========
const FINANCE = {
  ACCOUNT_NOT_EXISTS: new AppError(1007001000, '科目不存在', 404),
  ACCOUNT_CODE_EXISTS: new AppError(1007001001, '科目编码已存在', 400),
  VOUCHER_NOT_EXISTS: new AppError(1007002000, '凭证不存在', 404),
  VOUCHER_NOT_BALANCED: new AppError(1007002001, '借贷方金额不平衡', 400),
  VOUCHER_MISSING_DATE: new AppError(1007002002, '凭证日期不能为空', 400),
  VOUCHER_MISSING_ITEMS: new AppError(1007002003, '凭证至少需要一条明细', 400),
  INVOICE_NOT_EXISTS: new AppError(1007003000, '发票不存在', 404),
  INVOICE_INVALID_TYPE: new AppError(1007003001, '发票类型必须为 sales(应收) 或 purchase(应付)', 400),
  INVOICE_INVALID_AMOUNT: new AppError(1007003002, '发票金额必须为大于 0 的数字', 400),
  INVOICE_INVALID_TAX_RATE: new AppError(1007003003, '税率必须是非负数', 400),
  INVOICE_MISSING_PARTY: new AppError(1007003004, '发票必须关联有效的客户或供应商', 400),
  INVOICE_ALREADY_PAID: new AppError(1007003005, '该发票已全部付清，无需重复付款', 400),
  INVOICE_OVERPAY: new AppError(1007003006, '付款金额不能超过未付金额', 400),
  INVOICE_INVALID_PAY_AMOUNT: new AppError(1007003007, '付款金额必须大于 0', 400),
  INVOICE_HAS_PAYMENT: new AppError(1007003008, '该发票已有付款记录，不能删除；如需冲销请作废处理', 400),
}

// ========== 项目模块 1-008-000-000 ==========
const PROJECT = {
  PROJECT_NOT_EXISTS: new AppError(1008001000, '项目不存在', 404),
  TASK_NOT_EXISTS: new AppError(1008002000, '任务不存在', 404),
}

// ========== 批量导入 1-009-000-000 ==========
const IMPORT = {
  ENTITY_NOT_SUPPORTED: new AppError(1009000001, '不支持导入该类型的数据', 404),
  MISSING_FILE: new AppError(1009000002, '请选择要导入的文件', 400),
  UNSUPPORTED_FILE_TYPE: new AppError(1009000003, '仅支持 .xlsx / .xls / .csv 文件', 400),
  EMPTY_FILE: new AppError(1009000004, '文件中没有可导入的数据行', 400),
  TOO_MANY_ROWS: new AppError(1009000005, '单次导入行数超出上限', 400),
  PARSE_FAILED: new AppError(1009000006, '文件解析失败，请确认文件未损坏且为表格格式', 400),
  MISSING_COLUMNS: new AppError(1009000007, '文件缺少必填列', 400),
  INVALID_STRATEGY: new AppError(1009000008, '重复数据的处理策略只能是 skip(跳过) 或 update(覆盖)', 400),
  NO_VALID_ROWS: new AppError(1009000009, '没有通过校验的数据行，未执行导入', 400),
  ROWS_NOT_ARRAY: new AppError(1009000010, '导入数据格式不正确', 400),
  FILE_TOO_LARGE: new AppError(1009000011, '文件超过 20MB 上限，请拆分后再导入', 400),
}

// ========== 单据 OCR 1-010-000-000 ==========
const OCR = {
  NOT_CONFIGURED: new AppError(1010000001, '未配置 GLM_API_KEY，无法使用单据识别', 503),
  INVALID_IMAGE: new AppError(1010000002, '请上传 PNG / JPEG / WebP 格式的单据图片', 400),
  IMAGE_TOO_LARGE: new AppError(1010000003, '图片大小不能超过 8MB', 400),
  RECOGNITION_FAILED: new AppError(1010000004, '单据识别失败，请稍后重试或手动填写', 502),
  RECOGNITION_TIMEOUT: new AppError(1010000005, '单据识别超时，请稍后重试', 504),
  INVALID_DOC_TYPE: new AppError(1010000006, '不支持的单据类型', 400),
}

module.exports = {
  AppError,
  COMMON,
  AUTH,
  SYSTEM,
  HR,
  CRM,
  INVENTORY,
  FINANCE,
  PROJECT,
  IMPORT,
  OCR,
}
