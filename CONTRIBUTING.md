# 贡献指南

感谢你对 ERPPlus 的兴趣。本文说明如何报告问题、提交代码，以及项目维护者期望的工程标准。

## 行为准则

- 对事不对人；批评代码，不批评作者。
- Issue 与 PR 描述写清**现象、复现步骤、期望行为**，避免"坏了""不行"这类无法行动的描述。
- 中文或英文均可；代码注释与文档建议与所在文件语言保持一致。

## 报告 Bug

使用 `.github/ISSUE_TEMPLATE/bug_report.md` 模板，务必包含：

1. 版本（commit hash 或 tag）、部署方式（Docker / pm2 / 开发模式）
2. 完整复现步骤与请求示例（curl 或界面操作路径）
3. 实际结果与期望结果
4. 相关日志片段（`server/logs/error-*.log`），**脱敏后**粘贴

**安全漏洞不要走公开 Issue**，请通过仓库 Security 政策或私有渠道联系维护者。

## 提交代码

### 环境准备

```bash
git clone https://github.com/kedamano/ERPPlus.git
cd ERPPlus
npm install                 # 根目录：安装 husky/lint-staged/commitlint 钩子
npm --prefix server install
npm --prefix client install
cp server/.env.example server/.env   # 填写 JWT_SECRET
```

### 分支与提交

- 分支命名：`feat/<主题>`、`fix/<主题>`、`chore/<主题>`、`docs/<主题>`
- 提交信息遵循 **Conventional Commits**（commit-msg 钩子强制校验）：
  `feat(finance): 支持发票批量导出`、`fix(auth): 修复令牌刷新竞态`
- 一个 PR 只做一件事；大改动先开 Issue 讨论方案

### 提交前自检

```bash
npm run lint                          # 前后端 ESLint
npm --prefix server test              # 后端 Jest（含覆盖率阈值门禁）
npm --prefix client test              # 前端 Vitest
npm --prefix client run build         # 前端生产构建
```

pre-commit 钩子会对暂存文件自动 `eslint --fix`；若修复后仍有 error，提交会被拦截，请处理后再提交。

### 代码约定

- **共享逻辑单一来源**：认证、校验、分页、CSV、授权内核、错误码、幂等中间件位于 `services/shared/`；单体 `server/src/middleware/` 下同名文件只做转发。修改这些逻辑**只改 shared**。
- **权限登记点**：新增业务路由必须挂 `authenticate` + `requirePermission(模块)`；新增导出端点必须在 `export.router.js` 的资源权限表登记；新增敏感字段必须在 `authz.js` 的 `SENSITIVE_FIELDS` 登记。
- **数据范围**：列表类查询使用 `scopeFilter(req, {...})` 拼接行级过滤，不要绕过。
- **SQL**：一律参数化（`?` 占位）；日期入 SQL 前过 `sanitizeDate`。
- **写操作**：涉及多表变更用 `db.transaction`；对外有副作用的写接口挂幂等中间件 `idem`。
- **错误响应**：使用 `services/shared/src/errors` 的错误码对象，返回 `{ error, code }`，不要裸字符串。
- **前端**：页面级组件放 `client/src/pages/`；文案映射放 `utils/constants.js`；Markdown 渲染必须走 `renderSafeMarkdown`。

### 测试要求

- 后端：新功能至少覆盖成功路径、参数校验失败、未认证、越权四类用例
- 涉及权限/资金/库存的路径：覆盖率不得低于该目录阈值（80%）
- 前端：交互组件补 Testing Library 用例，断言行为而非实现细节
- 测试必须**自足**：自己造数据，不依赖其他套件的遗留状态

## Pull Request 流程

1. Fork 后从 `main` 拉分支
2. 开发并本地通过全部自检
3. 提 PR，填写 `.github/ISSUE_TEMPLATE` 对应的 PR 模板：动机、方案、影响面、测试结果
4. CI（lint / 后端测试 / 前端测试+构建 / 依赖审计 / Docker 冒烟）全绿是合并前提
5. 维护者 review 通过后 squash 合并

## 发布

- 版本号遵循 SemVer；发布时更新 `CHANGELOG.md`（Keep a Changelog 格式）
- 数据库迁移必须幂等，且对旧库安全（先补列/补表再回填）

## 许可

贡献即表示你同意你的贡献以项目许可证（AGPL-3.0）发布。
