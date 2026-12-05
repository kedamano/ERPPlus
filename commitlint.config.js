// 提交信息规范：Conventional Commits
// 例：feat: 新增库存预警 / fix(auth): 修复令牌刷新 / docs: 更新部署说明
module.exports = {
  extends: ['@commitlint/config-conventional'],
  rules: {
    // 允许中文 subject
    'subject-case': [0],
    'subject-max-length': [2, 'always', 72],
  },
};
