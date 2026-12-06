import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import { defineConfig, globalIgnores } from 'eslint/config'

// react-hooks 的 flat 配置入口随版本变化：
//   v5.x → configs['recommended-latest']（configs.flat 尚不存在）
//   v6.x → configs.flat.recommended
// 锁文件当前是 5.2.0，若直接写 configs.flat.recommended 会因 undefined 而整份配置报错，
// 这里按可用性择一，兼顾后续升级。
const reactHooksFlat = reactHooks.configs.flat?.recommended
  || reactHooks.configs['recommended-latest']

// 下面这两条规则是 react-hooks v6 新增的，v5 没有。
// 直接写死会让 `npm ci && npm run lint` 在 5.x 上直接报「找不到规则」而整份配置失效，
// 所以只在插件确实提供该规则时才降级，否则跳过（v5 下本就无此检查，语义等价）。
const downgradeRules = Object.fromEntries(
  ['set-state-in-effect', 'immutability']
    .filter(name => reactHooks.rules?.[name])
    .map(name => [`react-hooks/${name}`, 'warn'])
)

export default defineConfig([
  globalIgnores(['dist', 'coverage', 'node_modules']),
  {
    files: ['**/*.{js,jsx}'],
    extends: [
      js.configs.recommended,
      reactHooksFlat,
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
      // - set-state-in-effect / immutability（仅 v6 有）：本项目页面普遍采用
      //   「effect 内取数后 setState」模式，全量重构收益低，保留 warn 便于新代码改进。
      // - only-export-components：App.jsx 需导出 AuthContext/ThemeContext，
      //   Pagination.jsx 需同文件导出 usePagination Hook，均为有意设计。
      ...downgradeRules,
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
