# ERPPlus 企业管理系统

> 现代化全栈企业资源规划（ERP）管理系统，基于 Node.js + React + SQLite 构建

---

## 🚀 快速启动

### 环境要求

- **Node.js 20 LTS**（`server/package.json` 已声明 `engines.node`，仓库根目录有 `.nvmrc`）
- Windows / macOS / Linux 均可，启动脚本不依赖任何机器专属路径

使用 nvm 的话：

```bash
nvm use
```

### 首次配置

```bash
# 1. 安装依赖
cd server && npm install
cd ../client && npm install

# 2. 配置环境变量
cd ../server && cp .env.example .env
```

然后编辑 `server/.env`，**必须把 `JWT_SECRET` 改成至少 32 位的随机串**，否则服务会拒绝启动：

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

`GLM_API_KEY` 仅在需要使用 AI 助手时填写，不填不影响其他模块。

### 启动方式一：一键启动（Windows）

双击根目录 **`启动系统.bat`**，自动启动前后端并打开浏览器。

### 启动方式二：手动启动

```bash
# 终端 1：后端（端口 3001）
cd server
node src/index.js

# 终端 2：前端（端口 5173）
cd client
npm run dev
```

访问 http://localhost:5173 ，API 文档在 http://localhost:3001/api-docs 。

> **Node 版本切换后**若报 `NODE_MODULE_VERSION` 不匹配，是 better-sqlite3 原生模块的 ABI 问题，执行 `cd server && npm rebuild better-sqlite3` 即可。

---

## 🔐 默认账号

| 账号 | 密码 | 角色 |
|------|------|------|
| admin | Admin@123 | 超级管理员 |
| zhangwei | Admin@123 | 总经理 |
| wangfang | Admin@123 | 财务经理 |
| chenjun | Admin@123 | 销售经理 |
| lihua | Admin@123 | HR经理 |

---

## 📦 技术栈

| 层次 | 技术选型 |
|------|--------|
| 前端框架 | React 18 + Vite |
| 前端路由 | React Router v6 |
| 数据可视化 | Recharts |
| HTTP 客户端 | Axios |
| 后端框架 | Express.js |
| 数据库 | SQLite (better-sqlite3) |
| 认证 | JWT (jsonwebtoken) |
| 密码加密 | bcryptjs |
| 安全 | helmet + cors + express-rate-limit |

---

## 🏗️ 项目结构与架构现状

**当前主线是 `server/` 单体后端 + `client/` 前端。** `services/` 下的微服务为实验性重构，详见下方说明。

```
ERPPlus/
├── server/                    # 【主线】后端单体服务（端口 3001）
│   ├── src/
│   │   ├── database/          # db.js 连接 / schema.js 建表 / seed.js 种子数据 / migrate.js 迁移
│   │   ├── features/          # auth users hr crm inventory finance projects dashboard bi ai system export
│   │   ├── middleware/        # 认证、校验、分页、审计日志、API 日志
│   │   ├── utils/             # 日志、Swagger、CSV 导出
│   │   ├── app.js             # Express 应用组装（无副作用，可被测试直接引入）
│   │   ├── bootstrap.js       # 数据库引导
│   │   └── index.js           # 进程入口
│   └── data/                  # SQLite 数据文件（自动生成，已 gitignore）
│
├── client/                    # 【主线】前端应用（端口 5173）
│   ├── src/
│   │   ├── pages/             # 各业务页面，路由级懒加载
│   │   ├── components/        # Layout / Pagination / ErrorBoundary
│   │   ├── utils/             # api.js(含 Token 自动刷新) / permissions / constants / safeMarkdown
│   │   └── App.jsx            # 路由与权限守卫
│   └── vite.config.js
│
├── services/                  # 【实验性】微服务架构，见下方说明
│   ├── gateway/               # API 网关（3000）
│   ├── auth-service/          # 认证（3001）
│   ├── system-service/        # 用户/系统（3002）
│   ├── erp-service/           # 业务模块（3003）
│   └── shared/                # 共享包：认证、校验、分页、CSV、数据库
│
├── docs/                      # 设计与实施计划文档
└── 启动系统.bat
```

### ⚠️ 关于 services/ 微服务（实验性质，非主线）

`services/` 是参考 yudao-cloud 的微服务重构尝试，**目前尚未完成，不建议作为运行入口**。

已经落地的部分是**共享逻辑下沉**：认证中间件、参数校验、分页、CSV 导出、日期清洗这些代码的唯一实现位于 `services/shared/`，单体 `server/src/middleware/` 下的同名文件只是转发过去，避免双轨漂移。**修改这些逻辑请只改 `services/shared/`。**

尚未对齐的部分（直接把微服务跑起来会遇到问题）：

- **路由命名不一致**：单体 CRM 用 `/leads`、`/service`，微服务用 `/sales-leads`、`/service-requests`，而前端只调用单体那一套 URL。
- **种子数据不一致**：两套 seed 的客户、供应商、用户完全不同（单体是"格力电器"，微服务是"中国移动"）。
- **枚举值不一致**：微服务 seed 里的工单类型 `return` 在前端与校验规则中都不存在。
- **鉴权覆盖不同**：微服务网关只做形式上的 token 检查，单体已在各路由落地 `requirePermission`。

数据库层面两套是**共用同一个 SQLite 文件**（`server/data/erp.db`，WAL 模式），所以不存在数据分裂，但启动多套服务同时写库请自行评估风险。

后续若要继续推进微服务，优先对齐上述三项；若长期不用，建议整体移出主线以免误改。

---

## 📋 功能模块

| 模块 | 功能 |
|------|------|
| 🔐 用户认证 | JWT登录/登出、密码修改、个人信息、Token 自动刷新 |
| 👤 用户权限 | 用户管理、角色权限、部门管理 |
| 👥 人力资源 | 员工档案、招聘管理、绩效考核、培训管理 |
| 🤝 客户关系 | 客户管理、销售线索、服务工单、数据分析 |
| 📦 供应链 | 产品库存、供应商管理、采购订单、库存预警 |
| 💰 财务管理 | 凭证管理、应收应付、会计科目、财务报表 |
| 🗂️ 项目管理 | 项目列表、看板任务、进度跟踪、预算分析 |
| 📊 数据看板 | KPI监控、趋势图表、库存预警、实时通知 |
| 📈 商业智能 | 多维分析、趋势分析、线性回归预测、自定义报表导出 |
| 🤖 AI 助手 | GLM 流式对话、多模态识图、文件上传、ERP 数据上下文问答、财务报表生成 |

---

## 🧪 测试

```bash
# 后端（Windows 可双击 server/run-test.bat）
cd server && npm test

# 前端（Windows 可双击 client/run-test.bat）
cd client && npm test
cd client && npm run test:coverage
```

最近一次完整运行结果（Node 22 沙箱环境，jest 29 / vitest 1.6）：

| | 测试文件 | 用例 | 结果 | 行覆盖率 |
|---|---|---|---|---|
| 后端 | 16 | 206（203 通过 + 3 todo） | 全绿 | **62.92%** |
| 前端 | 17 | 100 | 全绿 | **39.64%** |

后端覆盖较弱的区域：`ai.router.js`（18%，流式与外部 GLM 调用难测）、`system.router.js`（15%）、`migrate.js` 与 `schema.js`（由引导流程执行，不计入覆盖率）。前端覆盖较弱的区域：`Analytics.jsx`（17%）、`AIAssistant.jsx`（31%），以及尚无测试的 `Profile / Announcements / SystemConfigs / SystemLogs / api.js`。

> 注意：仓库里既有的 `server/coverage/` 报告曾显示 20.3%，那是某次只跑部分用例留下的陈旧产物，不代表真实覆盖率。

---

## 🔒 安全说明

- 所有业务路由均经过 `authenticate` + `requirePermission(模块)` 校验；`/api/export/*` 按资源映射到对应模块权限，未登记资源默认 404。
- 全局 API 限流 120 次/分，登录接口 10 次/15 分。
- SQL 全部参数化；审计日志对密码、token 等字段脱敏。
- AI 文件上传做扩展名 + 文件魔数双重校验，防止扩展名欺骗。
- AI 回复的 Markdown 经 DOMPurify 消毒并限制链接协议，防 XSS。

---

## 🎨 界面特性

- 现代化扁平设计，支持暗色模式切换
- 响应式布局，侧边栏支持折叠
- 数据可视化：折线图、柱状图、饼图、进度条
- 项目任务看板视图
- 增删改通过模态弹窗操作

---

## 📊 种子数据

6 个系统用户、6 个部门、8 名员工、5 家供应商、8 种产品、8 家客户、6 条销售线索、3 张采购订单、4 个项目 + 8 个任务、9 个会计科目，以及绩效、通知、公告、系统配置等示例数据。

---

_ERPPlus | 基于 Node.js + React + SQLite_
