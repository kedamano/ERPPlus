/**
 * 请求参数验证 — 复用 express-validator
 */
const { body, param, query, validationResult } = require('express-validator')

const handleValidationErrors = (req, res, next) => {
  const errors = validationResult(req)
  if (!errors.isEmpty()) {
    return res.status(400).json({
      error: '请求参数验证失败',
      details: errors.array().map(e => ({
        field: e.path,
        message: e.msg,
        value: e.value,
      })),
    })
  }
  next()
}

const paginationValidation = [
  query('page').optional().isInt({ min: 1 }).withMessage('页码必须是大于0的整数'),
  query('limit').optional().isInt({ min: 1, max: 100 }).withMessage('每页数量必须是1-100之间的整数'),
  handleValidationErrors,
]

const userValidation = {
  create: [
    body('username').trim().notEmpty().withMessage('用户名不能为空').isLength({ min: 3, max: 50 }).withMessage('用户名长度3-50字符'),
    body('full_name').trim().notEmpty().withMessage('姓名不能为空').isLength({ min: 2, max: 50 }),
    body('email').trim().notEmpty().withMessage('邮箱不能为空').isEmail().normalizeEmail(),
    body('phone').optional().trim().matches(/^1[3-9]\d{9}$/).withMessage('手机号格式不正确'),
    body('password').optional().isLength({ min: 6 }).withMessage('密码长度至少6位'),
    body('role_id').optional().isUUID(),
    body('department_id').optional().isUUID(),
    handleValidationErrors,
  ],
  update: [
    param('id').isUUID(),
    body('full_name').optional().trim().isLength({ min: 2, max: 50 }),
    body('email').optional().trim().isEmail().normalizeEmail(),
    body('phone').optional().trim().matches(/^1[3-9]\d{9}$/),
    body('role_id').optional().isUUID(),
    body('department_id').optional().isUUID(),
    body('status').optional().isIn(['active', 'inactive']),
    handleValidationErrors,
  ],
}

const loginValidation = [
  body('username').trim().notEmpty().withMessage('用户名不能为空'),
  body('password').trim().notEmpty().withMessage('密码不能为空'),
  handleValidationErrors,
]

module.exports = {
  handleValidationErrors,
  paginationValidation,
  userValidation,
  loginValidation,
}
