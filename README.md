<div align="center">

# ERPPlus

### 轻量、可自托管的企业资源规划系统

**把客户、销售、采购、库存、财务、人事和项目放进同一套业务模型。**<br>
React 18 + Express 4 + SQLite，单进程部署，内置经营分析、BI 与可选的 AI 数据助手。

[![Node.js](https://img.shields.io/badge/Node.js-20%20LTS-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![React](https://img.shields.io/badge/React-18-149ECA?logo=react&logoColor=white)](https://react.dev/)
[![Express](https://img.shields.io/badge/Express-4-000000?logo=express&logoColor=white)](https://expressjs.com/)
[![SQLite](https://img.shields.io/badge/SQLite-better--sqlite3-003B57?logo=sqlite&logoColor=white)](https://www.sqlite.org/)
[![Tests](https://img.shields.io/badge/tests-505%20passed-16a34a)](#工程质量与测试)
[![License](https://img.shields.io/badge/license-AGPL--3.0-blue)](LICENSE)

[快速开始](#快速开始) · [功能模块](#功能模块) · [系统架构](#系统架构) · [工程质量](#工程质量与测试) · [安全与部署](#安全与部署) · [开发指南](#开发指南)

</div>

---

![ERPPlus 工作台展示图](docs/images/dashboard-preview.png)

> 展示图依据当前工作台布局与演示数据制作，实际指标由系统实时计算。
>
> **项目定位**：面向中小团队、企业内部工具、ERP 学习与二次开发。主线是单体应用 + 文件数据库，不需要额外的数据库服务。
>
> **成熟度**：核心业务闭环（销售/采购/库存/财务）已打通，权限、审计、幂等、错误码与自动化测试已落地；正式生产前仍建议完成部署加固、真实业务验收与备份恢复演练。`services/` 下的微服务是实验性重构，不是运行入口。

## 为什么选择 ERPPlus

- **业务真的连起来**：销售订单发货自动扣库存并写出库流水，开票生成应收，财务收款核销；采购收货自动入库。状态机在后端拦截非法流转，不靠前端隐藏按钮。
- **权限不是装饰**：多角色并集、四档数据范围（全部/本部门及下级/本部门/本人）、敏感字段默认脱敏，API 与 CSV 导出走同一套过滤，改角色即时生效。
- **轻量但不简陋**：SQLite + WAL + 复合索引 + 事务；十万级数据的分页与聚合有实测数据，不把全表排序留在接口里。
- **可维护的前端**：通用 `DataTable` / `Modal` / `StateView` / `Toast`，列表页三态统一，标签页、页码与筛选条件写入 URL，刷新和分享链接不丢状态。
- **面向经营**：工作台 KPI、账龄、趋势与回归预测、库存预警、BI 多维分析与 CSV 导出。
- **可选 AI**：接入智谱 GLM，把实时 ERP 数据注入上下文，支持流式回答、图片理解、文件上传与结构化财务报表；不配置密钥不影响其他模块。

## 功能模块

| 业务域 | 已实现能力 |
| --- | --- |
| **经营工作台** | 银行余额、应收应付、员工、客户、项目、采购等 KPI；收支趋势、销售漏斗、部门分布、库存预警、近期任务与公告 |
| **财务管理** | 会计科目、借贷凭证（借贷平衡校验）、应收/应付发票、部分付款与付清、超额付款拦截、账龄与财务统计 |
| **客户关系 CRM** | 客户档案与信用等级、销售线索与赢单率、技术支持/投诉/咨询工单、负责人分配、状态流转与分析 |
| **供应链与库存** | 产品、供应商、采购订单及明细、审批与收货；收货自动增加库存并生成流水；低库存与断货预警 |
| **销售订单** | 销售单及明细、`draft → confirmed → shipped → closed` 状态机；发货整单预校验库存后扣减；一键开票并防重复开票 |
| **人力资源** | 员工档案、部门、招聘职位、候选人、绩效考核、培训计划与薪资统计（受字段权限保护） |
| **项目管理** | 项目预算与实际成本、优先级、起止日期、进度、任务看板与负责人 |
| **商业智能 BI** | 综合概览、多维分析、3/6/12 个月趋势、线性回归预测、库存消耗预警、逾期应收与自定义报表 |
| **AI 数据助手** | GLM 流式对话、ERP 实时数据上下文、图片理解、文件上传、模型选择、会话导入导出 |
| **组织与权限** | 用户、角色、部门；功能/菜单/数据范围/字段四层授权；登录日志、API 日志、操作审计、公告与字典 |
| **数据交换** | 客户、线索、产品、供应商、凭证、发票、员工、项目、任务的 CSV 导出（UTF-8 BOM 兼容 Excel） |
| **批量导入** | 产品、供应商、客户、员工支持 Excel/CSV：模板下载、逐行校验、预览后确认、按业务键去重或覆盖、导入审计 |

> 财务面向轻量业务管理，不是完整总账或税务申报系统；不含多币种、多公司、生产制造、工资核算与电子发票对接。

## 一次完整业务体验

1. 用 `admin` 登录，查看工作台 KPI、销售漏斗、项目进度与库存预警。
2. 在 CRM 新建客户与线索，创建服务工单并指派负责人、推进状态。
3. 在供应链创建采购订单，审批后确认收货，检查产品库存与库存流水。
4. 在销售订单选客户与产品下单，点「发货」自动扣库存并写出库流水，再点「开票」生成应收；到财务做部分付款与付清，完成销售闭环。
5. 在「商业智能」查看趋势与多维分析，按日期范围导出 CSV。
6. 配置 `GLM_API_KEY` 后，在 AI 助手询问经营情况或生成财务报表；未配置时跳过。
7. 换成 `wangfang`（财务经理）或 `chenjun`（销售经理）登录，验证菜单、数据范围与字段脱敏的差异。

## 快速开始

### 环境要求

| 依赖 | 要求 |
| --- | --- |
| Node.js | **20 LTS**（仓库提供 `.nvmrc`，后端声明 `engines.node: >=20 <21`） |
| 包管理器 | npm |
| 数据库 | 无需安装，默认 `server/data/erp.db` |
| AI（可选） | 智谱开放平台 `GLM_API_KEY` |
| 操作系统 | Windows / macOS / Linux；一键脚本仅适用于 Windows |

### 1. 获取代码并安装依赖

```bash
git clone https://github.com/kedamano/ERPPlus.git
cd ERPPlus

npm --prefix server install
npm --prefix client install
```

### 2. 配置环境变量

```bash
cp server/.env.example server/.env        # Windows PowerShell: Copy-Item
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

把生成的随机串写入 `JWT_SECRET`：

| 变量 | 必需 | 说明 |
| --- | --- | --- |
| `JWT_SECRET` | **是** | 至少 32 字符，不满足时后端拒绝启动 |
| `PORT` | 否 | API 端口，默认 `3001` |
| `DB_PATH` | 否 | SQLite 路径，默认 `server/data/erp.db` |
| `GLM_API_KEY` | AI 必需 | 仅影响 AI 助手 |
| `LOG_LEVEL` | 否 | 例如 `info` / `debug` |
| `NODE_ENV` | 否 | 设为 `production` 时不挂载 Swagger UI |

> 只使用自己的 `.env`，不要提交任何真实密钥；`server/.env.example` 仅保存模板。

### 3. 启动

```bash
npm --prefix server start     # 终端一：API
npm --prefix client run dev   # 终端二：前端
```

打开 <http://localhost:5173>。Windows 也可在完成依赖安装与 `.env` 配置后双击 **`启动系统.bat`**。

| 入口 | 地址 |
| --- | --- |
| Web 应用 | `http://localhost:5173` |
| 健康检查 | `http://localhost:3001/health` |
| Prometheus 指标 | `http://localhost:3001/metrics` |
| Swagger | `http://localhost:3001/api-docs`（仅非生产环境） |
| API | 规范路径 `/api/v1/*`，`/api/*` 作为兼容别名保留 |

首次启动自动建表、执行幂等迁移并填充演示数据，重复启动不会重复写入。

### 演示账号

| 账号 | 密码 | 角色 | 数据范围 |
| --- | --- | --- | --- |
| `admin` | `Admin@123` | 超级管理员 | 全部 |
| `zhangwei` | `Admin@123` | 超级管理员 | 全部 |
| `wangfang` | `Admin@123` | 财务经理 | 全部 |
| `chenjun` | `Admin@123` | 销售经理 | 本部门及下级 |
| `lihua` | `Admin@123` | 人事经理 | 本部门及下级 |
| `zhaoming` | `Admin@123` | 普通员工 | 本人 |

**部署到可访问环境前必须修改全部演示密码。** 需要空库时，先备份并移走数据库文件，再让初始化流程重新生成；不要在运行中直接删除 SQLite 文件。

## 系统架构

```text
Browser / React SPA
  React 18 · Vite · React Router 6 · Recharts · Axios
                │
                │ Bearer JWT · JSON / SSE · Idempotency-Key
                ▼
Express API :3001
  Helmet · CORS · Rate Limit · Validation · Error Codes
  Auth & RBAC（功能/菜单/数据范围/字段）· Audit · Pagination
  CSV Export · Batch Import · Webhooks · Prometheus /metrics
                │
        ┌───────┴────────┬──────────────────┐
        ▼                ▼                  ▼
SQLite / WAL      Local uploads        GLM API（可选）
better-sqlite3    AI images/files      streaming chat
```

| 层次 | 技术 |
| --- | --- |
| 前端 | React 18、Vite、React Router 6、Axios、Recharts、marked、DOMPurify |
| 后端 | Node.js 20、Express 4、express-validator、Swagger JSDoc |
| 数据 | SQLite、better-sqlite3、WAL、外键、复合索引与事务 |
| 认证安全 | JWT、bcryptjs、Helmet、CORS 白名单、express-rate-limit |
| 文件与日志 | Multer、Winston、Daily Rotate File |
| 测试与 CI | Jest、Supertest、Vitest、Testing Library、Playwright、GitHub Actions |

### 目录导航

```text
ERPPlus/
├── client/                      # 前端（Vite dev :5173）
│   └── src/
│       ├── pages/               # 工作台、CRM、财务、库存、销售、BI、AI…
│       ├── components/ui/       # DataTable / Modal / StateView / Toast / FieldValue
│       ├── hooks/               # useQueryState：URL 深链状态
│       ├── utils/               # API、权限、常量、feedback、Markdown 安全渲染
│       └── __tests__/           # Vitest + Testing Library
├── server/                      # 后端（API :3001）
│   └── src/
│       ├── features/            # 按业务域拆分的 Express 路由
│       ├── middleware/          # 认证、授权、审计、日志、分页、校验
│       ├── database/            # 连接、建表、迁移、演示数据
│       ├── utils/               # 日志、Swagger、CSV、事件总线、Webhook
│       ├── app.js               # 应用组装，无监听副作用
│       ├── bootstrap.js         # 数据库初始化
│       └── index.js             # 进程入口
├── services/                    # 实验性微服务；shared/ 为单体与微服务共用逻辑
├── e2e/                         # Playwright 冒烟场景
├── docs/                        # 部署、路线图、设计文档与展示图
├── .github/workflows/ci.yml     # lint / test / audit / e2e / docker
├── Dockerfile · docker-compose.yml
└── 启动系统.bat
```

### 实验性微服务的边界

`services/` 是参考 yudao-cloud 的重构尝试。认证、校验、分页、CSV 与日期清洗的**共享实现位于 `services/shared/`**，单体中的同名中间件仅转发到该目录，修改时请维护单一来源。

微服务与单体仍存在路由命名、演示数据和枚举差异，前端也只对接单体 URL，因此不要把 `npm run start:gateway` 等命令当作生产启动方式，也不建议单体与微服务同时写同一数据库。

## 工程质量与测试

```bash
npm --prefix server test          # Jest + Supertest + 覆盖率阈值
npm --prefix client test          # Vitest + Testing Library
npm --prefix client run test:coverage  # 前端覆盖率
npm run lint                      # 前后端 ESLint 9 flat config
npm run test:e2e                  # Playwright 冒烟
npm --prefix client run build     # 前端生产构建
```

CI（`.github/workflows/ci.yml`）在每次 push / PR 到 `main` 时执行：前后端 lint、后端覆盖率、前端测试与构建、依赖安全审计、Playwright E2E 冒烟、Docker 镜像构建验证。

最近一次完整验证（2026-12-08，隔离 Linux 环境 / Node 22，Jest 30 / Vitest 1.6）：

| 范围 | 测试文件 | 结果 | 行覆盖率 |
| --- | ---: | ---: | ---: |
| 后端 | 23 | **327 passed + 3 todo** | **75.97%** |
| 前端 | 26 | **178 passed** | **57.92%** |

覆盖重点：认证与四层授权、IDOR 防护、CSV 导出鉴权、财务借贷平衡与超额付款、库存超发与收货幂等、采购/销售状态机、批量导入校验、幂等键、错误码；前端公共组件的分页/排序/权限列/三态、深链状态与页面交互。

已完成的工程化阶段（详见 [docs/roadmap.md](docs/roadmap.md)）：

- **P0 业务正确性**：补齐关键边界测试，修掉越权、借贷不平衡、发票删除保护、采购状态机等真实缺陷。
- **P1 业务闭环与导入**：销售订单全链路；Excel/CSV 四类实体批量导入（预览→确认、去重、审计）。
- **P2 数据层性能**：分页反模式修正、复合索引补建、十万级数据压测。
- **P3 前端工程质量**：公共组件与深链，四个核心业务页完成迁移，三态与错误提示统一。

提交门禁：husky + lint-staged + commitlint。`pre-commit` 对暂存文件执行 `eslint --fix`，`commit-msg` 校验 Conventional Commits；根目录 `npm install` 会自动安装钩子。

## 权限、安全与审计

### 授权模型（多角色 + 数据范围 + 字段权限）

授权内核的唯一实现位于 `services/shared/src/middleware/authz.js`。

**多角色**：用户与角色通过 `user_roles` 多对多关联。登录时聚合全部角色：功能权限与菜单取**并集**，数据范围取**最宽**，字段授权取并集；每次请求实时从数据库加载，改角色即时生效。

| 层 | 载体 | 说明 |
| --- | --- | --- |
| 功能权限 | `roles.permissions` | 模块级，如 `finance`、`crm.*`、`*`；后端 `requirePermission` 校验 |
| 菜单权限 | `roles.menus` | 控制导航与前端路由守卫；`*` 为全部 |
| 数据权限 | `roles.data_scope` | `all` / `dept_and_child` / `dept` / `self`；部门树递归展开 |
| 字段权限 | `roles.fields` | **默认保护**：薪资、身份证、出生日期未授权即脱敏为 `***`，聚合统计同样隐藏 |

数据范围已落到客户/线索/工单、项目/任务、员工与绩效、凭证与发票；产品、供应商、科目等共享目录为公司级可见。列表与 CSV 导出使用同一过滤器。

### 其他安全能力

| 关注点 | 实现 |
| --- | --- |
| 身份认证 | bcrypt 哈希、24 小时 JWT；前端 401 串行刷新并排队重试 |
| 导出保护 | `/api/export/*` 登录后按资源模块再次鉴权，未登记资源返回 404 |
| 输入校验 | express-validator；金额、枚举、关联 ID 校验；SQL 全参数化 |
| 写操作幂等 | `Idempotency-Key`（发票创建/付款、凭证、采购下单/收货）；同键同体重放，不同体 409；前端拦截器自动携带 |
| 错误码 | 失败响应统一 `{ error, code }`，编码见 `services/shared/src/errors/`，前端按码分支而非文案匹配 |
| 审计 | 登录日志、API 耗时/状态日志、关键操作审计；敏感请求字段脱敏 |
| Web 安全 | Helmet、CORS 白名单、全局与登录限流 |
| 文件上传 | 扩展名白名单、大小限制、文件名检查与魔数验证 |
| AI 内容 | Markdown 经 DOMPurify 消毒并限制 URI 协议；AI 回复不能作为写操作授权 |

## 安全与部署

仓库提供 `Dockerfile`（多阶段构建）、`docker-compose.yml`（数据/上传/日志卷）与完整运维文档：[docs/deployment.md](docs/deployment.md)（Docker / pm2 / systemd / Nginx / 备份恢复 / 升级）。

上线前至少完成：

1. 设置独立强随机 `JWT_SECRET`，修改全部演示密码，按岗位配置角色与数据范围。
2. 使用 HTTPS 与反向代理，把 CORS 来源改为真实前端域名，设置 `NODE_ENV=production`。
3. 将 `server/data/`、`server/uploads/` 与日志目录放在持久化磁盘，建立定期备份、异地副本与恢复演练。
4. 限制数据库、上传文件与日志的文件系统权限，不向公网暴露 SQLite 或管理日志。
5. 配置进程守护、日志轮转、磁盘告警，并评估外部 AI 调用的数据发送策略。
6. 用真实业务数据完成权限、财务、库存、并发与备份恢复验收。

**SQLite + WAL 适合轻量部署，不等于水平扩展。** 多实例、高并发写入或数据库高可用场景，应先将数据层迁移到客户端/服务器数据库并完成兼容性验证。

## 开发指南

### 常用命令

```bash
npm --prefix server run dev      # 后端热重载
npm --prefix client run dev      # 前端开发服务
npm --prefix client run build    # 生产构建
npm --prefix client run preview  # 预览构建产物
```

### 新增业务模块的顺序

1. `server/src/database/schema.js` 增加表与索引；旧库使用幂等迁移。
2. `server/src/features/<module>/` 建立路由，接入认证、模块权限、校验与分页。
3. 在 `server/src/app.js` 注册路由并补充 Swagger 定义。
4. 需要导出时在导出资源权限映射中登记，避免漏鉴权。
5. `client/src/pages/` 创建页面，用 `DataTable`/`Modal`/`useQueryState` 组织列表与弹窗；在 `App.jsx` 注册权限路由、`Layout.jsx` 添加菜单。
6. 补齐成功、校验失败、未登录与越权测试，更新 README 与文档。

### 故障排查

| 现象 | 处理 |
| --- | --- |
| 启动报 `JWT_SECRET` 错误 | 在 `server/.env` 设置至少 32 位随机密钥 |
| better-sqlite3 ABI / `NODE_MODULE_VERSION` | 切换 Node 主版本后执行 `npm --prefix server rebuild better-sqlite3` |
| 页面打不开或接口 404 | 确认 API 在 `3001`、前端在 `5173`，先启动后端 |
| AI 提示未配置 | 仅影响 AI；设置有效 `GLM_API_KEY` 后重启后端 |
| 演示数据不符合预期 | 先备份数据库，再用维护脚本清理/重建，勿直接改生产数据 |
| 覆盖率命令报缺依赖 | 重新执行 `npm --prefix client install`（已声明 `@vitest/coverage-v8`） |

相关文档：[部署与运维](docs/deployment.md) · [优化路线图](docs/roadmap.md) · [变更日志](CHANGELOG.md) · [贡献指南](CONTRIBUTING.md)

## 贡献

欢迎围绕真实业务场景提交改进。建议先开 Issue 说明问题、影响范围与验收方式，再提交小而聚焦的 PR：

- 保持模块边界，不在单体与实验性微服务之间引入第二套逻辑。
- 权限、财务、库存及关联数据变更必须补前后端测试。
- 提交前运行后端测试、前端测试与生产构建。
- 不提交 `.env`、真实密钥、数据库文件、上传文件、日志、覆盖率或构建产物。

## 许可证

本项目采用 **GNU Affero General Public License v3.0（AGPL-3.0）**，全文见 [LICENSE](LICENSE)。

你可以自由使用、修改和分发，但分发修改版本时须以同一许可证开源；**若将修改后的版本作为网络服务提供给他人使用，也须向用户提供对应源码**。如需闭源商用，请联系版权所有者获取商业授权。

---

<div align="center">
<strong>ERPPlus · 让经营数据真正服务于决策</strong><br/>
React · Express · SQLite · 可自托管
</div>
