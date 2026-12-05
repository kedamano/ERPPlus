const js = require('@eslint/js');
const globals = require('globals');

module.exports = [
  { ignores: ['coverage/**', 'data/**', 'logs/**', 'uploads/**', 'node_modules/**'] },
  {
    files: ['src/**/*.js', '*.js'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'commonjs',
      globals: { ...globals.node },
    },
    plugins: { js },
    rules: {
      ...js.configs.recommended.rules,
      // 路由处理器普遍声明 (req, res, next)，未使用的形参不报错
      // ignoreRestSiblings：允许 `const { password_hash, ...safe } = user` 这类剔除写法
      'no-unused-vars': ['error', { args: 'none', varsIgnorePattern: '^_', ignoreRestSiblings: true }],
      // 空 catch 在日志/审计降级路径中是有意为之（内部有注释说明）
      'no-empty': ['error', { allowEmptyCatch: true }],
      // switch case 中的词法声明在本代码库是隔离用法，保持现状
      'no-case-declarations': 'off',
      // 控制台输出：服务端日志降级路径依赖 console，交由 logger 规范约束而非 lint
      'no-console': 'off',
    },
  },
  {
    files: ['src/__tests__/**/*.js'],
    languageOptions: {
      globals: { ...globals.node, ...globals.jest },
    },
    rules: {
      // 测试中允许任意断言与临时变量
      'no-unused-vars': ['error', { args: 'none', varsIgnorePattern: '^_' }],
    },
  },
];
