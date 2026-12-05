import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import { defineConfig, globalIgnores } from 'eslint/config'

export default defineConfig([
  globalIgnores(['dist', 'coverage', 'node_modules']),
  {
    files: ['**/*.{js,jsx}'],
    extends: [
      js.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
      parserOptions: {
        ecmaVersion: 'latest',
        ecmaFeatures: { jsx: true },
        sourceType: 'module',
      },
    },
    rules: {
      'no-unused-vars': ['error', { varsIgnorePattern: '^[A-Z_]', ignoreRestSiblings: true }],
      // 以下规则与本项目既有模式冲突，降级为 warn 而非关闭，保留可见性：
      // - set-state-in-effect / immutability：react-hooks v5 新增的严格规则，
      //   本项目页面普遍采用「effect 内取数后 setState」模式，全量重构收益低；
      //   保留 warn 以便新代码逐步采用更优模式。
      // - only-export-components：App.jsx 需导出 AuthContext/ThemeContext，
      //   Pagination.jsx 需同文件导出 usePagination Hook，均为有意设计。
      'react-hooks/set-state-in-effect': 'warn',
      'react-hooks/immutability': 'warn',
      'react-refresh/only-export-components': 'warn',
    },
  },
  {
    // 测试文件：vitest 全局 + node 全局（setup.js 使用 global.ResizeObserver 等）
    files: ['src/__tests__/**/*.{js,jsx}'],
    languageOptions: {
      globals: { ...globals.browser, ...globals.node, ...globals.vitest },
    },
  },
])
