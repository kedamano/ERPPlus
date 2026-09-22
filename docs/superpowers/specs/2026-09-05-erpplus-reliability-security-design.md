# ERPPlus 可靠性、安全与工程化修复设计

**日期：** 2026-09-05

## 目标与范围

在保持现有业务模块、页面 URL、中文界面和 SQLite 数据兼容的前提下，使用 TDD 修复：测试数据库隔离、Node 原生依赖兼容、后端模块权限、财务发票关联、应用启动副作用、Swagger 漂移和前端入口包过大。

本轮不新增 ERP 业务功能，不更换框架，不重做视觉设计。

## TDD 规则

每项行为变更必须按以下顺序实施：

1. 编写最小失败测试。
2. 单独运行并确认因目标缺陷失败。
3. 编写使测试通过的最小生产代码。
4. 运行目标测试和相邻回归测试。
5. 只在全绿后重构。

Node/ABI 不兼容属于测试环境阻塞，需要先恢复测试可执行性；恢复后仍要为每项业务修复执行 RED-GREEN-REFACTOR。

## 数据库隔离

`server/src/database/db.js` 优先使用 `process.env.DB_PATH`，未提供时回退到 `server/data/erp.db`。模块提供：

- `getDb()`：延迟创建连接。
- `getDatabasePath()`：返回当前绝对数据库路径。
- `closeDb()`：关闭并清空缓存连接。

数据库目录根据最终路径创建。测试必须使用独立数据库，结束时关闭连接并删除 DB、WAL、SHM 文件，不得修改 `erp.db`。

验收测试覆盖环境变量覆盖、默认回退、关闭后重连和生产数据库不变。

## 应用生命周期

拆分后端职责：

- `server/src/app.js`：创建 Express 应用，不连接或修改数据库，不监听端口。
- `server/src/bootstrap.js`：建表、迁移、权限迁移和种子数据。
- `server/src/index.js`：调用 bootstrap 后监听端口。

测试通过 `require('../app')` 获取应用。单纯导入应用不得创建数据库；显式 bootstrap 应创建表，重复 bootstrap 不重复插入种子数据。

## Node.js 与原生依赖

项目统一声明 Node.js 20 LTS：

- 前后端 `package.json` 增加 `engines.node`。
- 根目录增加 `.nvmrc`。
- `启动系统.bat` 删除用户私有 Node 绝对路径。
- 启动/测试脚本检查 `node`、`npm` 并显示版本。
- `better-sqlite3` ABI 不匹配时给出重建或重装提示。

本轮不自动下载 Node.js，不写入机器相关路径。

## 后端模块权限

新增 `requirePermission(permission)` 中间件：

- 支持权限 JSON 字符串或数组。
- `*` 允许全部模块。
- 精确权限和 `module.*` 允许对应模块。
- 权限缺失、非法 JSON 或非法类型返回 403，不返回 500。

路由权限映射：

| 路由 | 权限 |
|---|---|
| `/api/dashboard` | `dashboard` |
| `/api/hr` | `hr` |
| `/api/crm` | `crm` |
| `/api/inventory` | `inventory` |
| `/api/finance` | `finance` |
| `/api/projects` | `projects` |
| `/api/bi` | `dashboard` |
| `/api/ai` | `ai` |
| `/api/users` 写操作、完整列表、角色列表 | `users` |

`/api/auth/me` 和修改密码只要求登录。

为 HR、CRM、项目等下拉选择提供仅登录可读的最小用户目录 `/api/users/directory`；它只返回 `id`、`full_name` 等必要字段。部门列表保持仅登录可读。用户写操作、完整用户列表和角色列表要求 `users` 权限。

测试覆盖超级管理员、财务经理、人事经理、普通员工、非法权限 JSON 和目录字段最小化。

## 财务发票

后端创建发票时：

- `type` 只能是 `receivable` 或 `payable`。
- 应收必须提供存在的 `customer_id`，并清空 `supplier_id`。
- 应付必须提供存在的 `supplier_id`，并清空 `customer_id`。
- `amount` 必须大于 0。
- `tax_rate` 必须在 0 到 1 之间；显式 0 必须按零税率处理。

付款时金额必须大于 0，不得超付，已付款发票不能继续付款。

前端发票弹窗改用客户/供应商下拉框并提交对应 ID，不再提交 `party_name`。未选择关联方或金额无效时禁止提交。

测试覆盖应收/应付关联、缺失或不存在的关联方、零税率、超付和前端请求体。

## Swagger 同步

以实际 Express 路由为准修订文档：

- 删除不存在的登出、用户详情、删除用户等声明。
- 补齐真实存在的关键认证、用户、HR、CRM、库存、财务、项目、Dashboard、BI、AI 接口。
- 参数和枚举使用代码中的存储值。
- 受保护接口声明 `bearerAuth`。

测试直接检查 `specs.paths`：包含关键真实路由、不包含已确认不存在路由，并正确描述发票关联字段。

## 前端路由懒加载

登录页保持同步加载；Dashboard、HR、CRM、Inventory、Finance、Projects、Users、Analytics、AI Assistant 使用 `React.lazy`。在受保护区域增加统一 `Suspense` 加载态。

权限守卫、路由、Context 和 localStorage 行为不变。测试覆盖登录跳转、授权访问、无权限跳转和加载态。构建验收要求生成多个页面 chunk，入口包相较当前约 905KB 基线明显下降；不使用脆弱的固定字节阈值测试。

## 测试文件

后端新增或扩展：

- `server/src/__tests__/database.test.js`
- `server/src/__tests__/app-lifecycle.test.js`
- `server/src/__tests__/permissions.test.js`
- `server/src/__tests__/finance.test.js`
- `server/src/__tests__/swagger.test.js`

前端新增或扩展：

- `client/src/__tests__/pages/Finance.test.jsx`
- `client/src/__tests__/App.test.jsx`
- 必要时 `client/src/__tests__/routing.test.jsx`

## 最终验证

```powershell
cd E:\ERPPlus\server; npm test -- --runInBand
cd E:\ERPPlus\client; npm test -- --run
cd E:\ERPPlus\client; npm run build
```

同时验证后端语法、生产数据库未被测试修改、密钥未泄露、构建产物和 coverage 不纳入变更。

## 完成标准

1. 新增行为测试均经历可解释的 RED 阶段。
2. 后端完整测试在 Node.js 20 下通过。
3. 前端既有及新增测试全部通过。
4. 前端构建成功并产生路由级 chunk。
5. 非管理员不能通过直接 API 调用绕过权限。
6. 测试数据库与 `erp.db` 完全隔离。
7. 发票正确关联客户或供应商。
8. Swagger 关键路径与实际路由一致。
9. 启动脚本不包含机器相关 Node 路径。
