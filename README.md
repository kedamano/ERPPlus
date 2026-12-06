<div align="center">

# ERPPlus

### 轻量、可自托管的企业资源规划系统

**用一套系统连接财务、人力、客户、库存与项目。**<br>
基于 React、Express 和 SQLite，内置经营分析、商业智能与可选的 AI 数据助手。

[![Node.js](https://img.shields.io/badge/Node.js-20%20LTS-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![React](https://img.shields.io/badge/React-18-149ECA?logo=react&logoColor=white)](https://react.dev/)
[![Express](https://img.shields.io/badge/Express-4-000000?logo=express&logoColor=white)](https://expressjs.com/)
[![SQLite](https://img.shields.io/badge/SQLite-better--sqlite3-003B57?logo=sqlite&logoColor=white)](https://www.sqlite.org/)
[![Backend Tests](https://img.shields.io/badge/Backend-203%20passed%20%2B%203%20todo-16a34a)](#测试与质量)
[![Frontend Tests](https://img.shields.io/badge/Frontend-100%20passed-16a34a)](#测试与质量)

[快速开始](#快速开始) · [功能模块](#功能模块) · [系统架构](#系统架构) · [安全与部署](#安全与部署) · [开发指南](#开发指南)

</div>

---

![ERPPlus 工作台展示图](docs/images/dashboard-preview.png)

> 展示图依据当前工作台布局与演示数据制作；实际指标由系统实时计算。
>
> **项目定位**：适合中小团队、企业内部工具、ERP 学习及二次开发。当前主线为单体应用，单体进程 + 文件数据库，无需额外数据库服务。
>
> **成熟度说明**：核心业务链路已打通，仍建议在完成部署加固、真实业务验收与备份演练后再用于生产环境。`services/` 微服务为实验性重构，并非当前运行入口。

## 为什么选择 ERPPlus

ERPPlus 将日常经营数据集中在同一个业务模型中：从客户线索到项目交付，从采购收货到库存变动，从应收应付到经营报表。相比只提供 CRUD 的后台模板，它更关注**业务数据如何流动、权限如何落地，以及管理者如何读懂数据**。

- **一体化业务视图**：工作台汇总收入、人员、客户、项目、采购与库存风险，不再切换多个孤立系统。
- **轻量自托管**：React SPA + Express API + SQLite，本地或单台服务器即可运行；数据文件、上传文件与日志均可由自己掌握。
- **面向经营分析**：内置多维分析、趋势分析、线性回归预测、应收应付账龄和可导出的业务报表。
- **可选 AI 助手**：接入智谱 GLM，将实时 ERP 数据注入对话上下文，支持流式回答、多模态图片、文件上传与财务报表生成。
- **权限不是摆设**：菜单与路由在前端受控，API 与 CSV 导出在后端再次鉴权；关键操作保留审计记录。
- **对二次开发友好**：按业务模块组织路由和页面，数据库自动建表、迁移与填充演示数据，REST API 提供 Swagger 文档。

## 功能模块

| 业务域 | 已实现能力 |
| --- | --- |
| **经营工作台** | 银行余额、应收、员工、客户、项目、采购等 KPI；收支趋势、销售漏斗、部门分布、库存预警、近期任务与通知 |
| **财务管理** | 会计科目、借贷凭证明细、应收/应付发票、部分付款与付清、税额计算、财务统计与 CSV 导出 |
| **客户关系 CRM** | 客户档案与信用等级、销售线索及赢单率、技术支持/投诉/咨询工单、负责人分配与解决时间、销售分析 |
| **供应链与库存** | 产品、供应商、采购订单及明细、审批与收货；收货自动增加库存并生成库存流水；低库存与断货预警 |
| **销售订单** | 销售单及明细、确认/发货/关闭状态机；发货自动扣减库存并写出库流水；一键开具关联订单的应收发票，重复开票拦截 |
| **人力资源** | 员工档案、部门、招聘职位、候选人、绩效考核、培训计划及薪资统计 |
| **项目管理** | 项目预算与实际成本、优先级、起止日期、进度、任务看板、任务负责人和完成状态 |
| **商业智能 BI** | 综合概览、多维分析、3/6/12 个月趋势、简单线性回归预测、库存消耗预警、逾期应收和自定义报表 |
| **AI 数据助手** | GLM 流式对话、ERP 实时数据上下文、图片理解、文件上传、模型选择、会话导入导出与结构化财务报表 |
| **组织与权限** | 用户、角色、部门；模块级权限与通配权限；登录日志、API 日志、操作审计、公告及系统字典 |
| **数据交换** | 客户、线索、产品、供应商、凭证、发票、员工、项目和任务的 CSV 导出，UTF-8 BOM 兼容 Excel |
| **批量导入** | 产品、供应商、客户、员工支持 Excel/CSV 导入：模板下载、逐行校验、预览后确认两步走、按业务键去重或覆盖、导入审计 |

> 当前财务实现面向轻量业务管理，不是完整总账或税务申报系统；不包含多币种、多公司、生产制造、工资核算与电子发票对接。

## 快速开始

### 环境要求

| 依赖 | 要求 |
| --- | --- |
| Node.js | **20 LTS**，根目录提供 `.nvmrc`，后端声明 `engines.node` |
| 包管理器 | npm |
| 数据库 | 无需单独安装，使用 `server/data/erp.db` |
| AI 功能（可选） | 智谱开放平台 `GLM_API_KEY` |
| 操作系统 | Windows / macOS / Linux；一键启动脚本仅适用于 Windows |

### 1. 获取代码并安装依赖

```bash
git clone https://github.com/kedamano/ERPPlus.git
cd ERPPlus

npm --prefix server install
npm --prefix client install
```

### 2. 配置环境变量

Linux / macOS：

```bash
cp server/.env.example server/.env
```

Windows PowerShell：

```powershell
Copy-Item server/.env.example server/.env
```

生成并写入至少 32 位的随机 `JWT_SECRET`：

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

| 变量 | 必需 | 默认值/说明 |
| --- | --- | --- |
| `PORT` | 否 | 后端端口，默认 `3001` |
| `JWT_SECRET` | **是** | JWT 签名密钥，至少 32 个字符；不满足时后端拒绝启动 |
| `DB_PATH` | 否 | SQLite 路径，默认 `server/data/erp.db` |
| `GLM_API_KEY` | AI 必需 | 不配置只影响 AI 助手，其他模块不受影响 |
| `LOG_LEVEL` | 否 | 后端日志级别，例如 `info` / `debug` |
| `NODE_ENV` | 否 | 生产环境设为 `production`，此时不挂载 Swagger UI |

> 请使用自己的 `.env`，不要沿用或提交任何真实密钥。`server/.env.example` 只保存配置模板。

### 3. 启动服务

终端一，启动 API：

```bash
npm --prefix server start
```

终端二，启动前端：

```bash
npm --prefix client run dev
```

打开 [http://localhost:5173](http://localhost:5173)。

Windows 也可以在完成依赖安装与 `.env` 配置后双击根目录的 **`启动系统.bat`**，自动启动前后端。

| 入口 | 地址 |
| --- | --- |
| Web 应用 | `http://localhost:5173` |
| 健康检查 | `http://localhost:3001/health` |
| Swagger API 文档 | `http://localhost:3001/api-docs`（仅非生产环境） |
| 前端 API 代理 | `/api` → `http://localhost:3001` |

首次启动会自动建表、执行幂等迁移并填充演示数据，后续启动不会重复灌入。

### 演示账号

| 账号 | 密码 | 角色 |
| --- | --- | --- |
| `admin` | `Admin@123` | 超级管理员 |
| `zhangwei` | `Admin@123` | 总经理 |
| `wangfang` | `Admin@123` | 财务经理 |
| `chenjun` | `Admin@123` | 销售经理 |
| `lihua` | `Admin@123` | HR 经理 |

**部署到可访问环境前，请修改全部演示密码。** 如需空库启动，请先备份并移走现有数据库文件，再让初始化流程重新生成；不要在运行中直接删除 SQLite 文件。

## 一次完整业务体验

1. 使用 `admin` 登录，查看工作台的 KPI、销售漏斗、项目进度与库存预警。
2. 在 CRM 新建客户与线索，在服务工单中指定负责人并推进状态。
3. 在供应链创建采购订单，审批后确认收货，检查产品库存和库存流水。
4. 在销售订单选择客户与产品下单，点“发货”自动扣库存并写出库流水，再点“开票”生成应收；到财务执行部分付款与付清，完成销售闭环。
5. 在“商业智能”查看多维分析和趋势，选择报表类型与日期范围并导出 CSV。
6. 配置 `GLM_API_KEY` 后，在 AI 助手询问经营情况或生成财务报表；未配置时跳过此步。
7. 用 `sales` / `Admin@123` 登录销售经理账号，验证其只能看到本部门及下级的销售订单，看不到财务与人事菜单。

## 系统架构

```text
Browser / React SPA
  React 18 · Vite · React Router · Recharts · Axios
                |
                | Bearer JWT + JSON / SSE
                v
Express API :3001
  Helmet · CORS · Rate Limit · Validation
  Auth & RBAC · Audit Logs · Pagination · CSV Export
                |
        +-------+--------+------------------+
        |                |                  |
        v                v                  v
SQLite / WAL      Local uploads        GLM API（可选）
better-sqlite3    AI images/files      streaming chat
```

**单体拆分为应用组装、数据库引导和进程入口**，便于测试与维护。

| 层次 | 技术 |
| --- | --- |
| 前端 | React 18、Vite、React Router 6、Axios、Recharts、marked、DOMPurify |
| 后端 | Node.js 20、Express 4、express-validator、Swagger JSDoc |
| 数据 | SQLite、better-sqlite3、WAL、外键、索引与事务 |
| 认证安全 | JWT、bcryptjs、Helmet、CORS、express-rate-limit |
| 文件与日志 | Multer、Winston、Daily Rotate File |
| 测试 | Jest、Supertest、Vitest、Testing Library |

### 目录导航

```text
ERPPlus/
├── client/                      # 前端主线（Vite dev :5173）
│   └── src/
│       ├── pages/               # 工作台、CRM、财务、BI、AI 等页面
│       ├── components/          # 布局、分页、错误边界
│       ├── utils/               # API、权限、常量、Markdown 安全渲染
│       └── __tests__/           # Vitest / Testing Library
├── server/                      # 后端主线（API :3001）
│   └── src/
│       ├── features/            # 按业务域划分的 Express 路由
│       ├── middleware/          # 认证、审计、日志、分页、校验
│       ├── database/            # 连接、建表、迁移、演示数据
│       ├── utils/               # 日志、Swagger、CSV
│       ├── app.js               # 应用组装，无监听副作用
│       ├── bootstrap.js         # 数据库初始化
│       └── index.js             # 进程入口
├── services/                    # 实验性微服务，不是当前运行入口
│   └── shared/                  # 单体与微服务共用的逻辑来源
├── docs/                        # 设计文档与 README 展示图
└── 启动系统.bat                 # Windows 一键启动
```

### 实验性微服务的边界

`services/` 是参考 yudao-cloud 的重构尝试。认证、校验、分页、CSV 和日期清洗的**共享实现位于 `services/shared/`**；单体中的部分同名中间件仅转发到该目录，修改这些共享逻辑时请维护单一来源。

微服务与单体目前仍存在路由命名、演示数据和枚举值差异，前端也只对接单体 URL，因此：

- 不要把 `npm run start:gateway` 等微服务命令视为生产启动方式。
- 不建议同时启动单体与多个微服务写入同一数据库。
- 若要继续推进，应先统一 API 契约、种子数据、权限覆盖与自动化验收。

## 权限、安全与审计

### 授权模型（RBAC + 数据范围 + 字段权限）

授权逻辑的单一实现位于 `services/shared/src/middleware/authz.js`，单体与微服务共用。

**多角色**：用户与角色通过 `user_roles` 多对多关联。登录时聚合全部角色：功能权限与菜单取**并集**，数据范围取**最宽**，字段授权取并集。聚合结果随登录/刷新下发，并在每次请求时从数据库实时加载（改角色即时生效，无需重新登录）。

**四层控制**：

| 层 | 载体 | 说明 |
| --- | --- | --- |
| 功能权限 | `roles.permissions` | 模块级，如 `finance`、`crm.*`、`*`；后端 `requirePermission` 校验 |
| 菜单权限 | `roles.menus` | 控制前端导航与路由守卫；`*` 为全部；无 menus 的旧令牌回退到功能权限 |
| 数据权限 | `roles.data_scope` | 行级过滤：`all` / `dept_and_child` / `dept` / `self`；部门树递归展开；未归属的历史数据在部门级范围视为公共池 |
| 字段权限 | `roles.fields` | **默认保护**：敏感字段（员工薪资、身份证、出生日期）未显式授权即脱敏为 `***`；统计接口同步隐藏薪资聚合 |

**数据范围落地的实体**：客户/线索/工单（负责人或创建人）、项目/任务（经理或负责人）、员工与绩效（部门）、凭证与发票（创建人）。产品、供应商、会计科目、培训等共享目录为公司级可见。CSV 导出与列表接口使用同一套过滤器，导出不会绕过行级权限。

**角色管理界面**：用户权限页可新建/编辑/删除角色，配置功能权限、菜单、数据范围与字段授权矩阵；可为用户勾选多个角色。内置保护：不可删除超管角色、不可移除最后一个超管角色的 `*`、有用户在用的角色不可删除。

### 其他安全与审计

| 关注点 | 当前实现 |
| --- | --- |
| 身份认证 | bcrypt 密码哈希、24 小时 JWT；前端 401 时串行刷新 Token 并排队重试 |
| 导出保护 | `/api/export/*` 登录后按资源对应模块再次鉴权，未登记资源默认 404 |
| 输入校验 | express-validator；金额、类型、枚举和关联 ID 校验；SQL 参数化 |
| 凭证与发票 | 凭证明细事务写入；发票关联有效客户/供应商，限制超额与重复付款 |
| 审计追踪 | 登录日志、API 请求耗时/状态日志、关键操作审计；敏感请求字段脱敏 |
| Web 安全 | Helmet、CORS 白名单、全局及登录限流 |
| 文件上传 | 扩展名白名单、大小限制、文件名检查和文件魔数验证 |
| AI 内容 | Markdown 经 DOMPurify 消毒并限制 URI 协议；AI 回复不可视为数据库写操作授权 |

## 安全与部署

本项目没有内置 Docker Compose、托管云服务或自动化 CI 发布流程。部署前请至少完成以下事项：

1. 设置独立的强随机 `JWT_SECRET`，修改所有演示账号密码，并按岗位配置角色权限。
2. 使用 HTTPS 和反向代理，将 CORS 来源改为真实前端域名；生产环境设置 `NODE_ENV=production`。
3. 将 `server/data/`、`server/uploads/` 与日志目录放到持久化磁盘，并建立定期备份、异地副本与恢复演练。
4. 限制数据库、上传文件和日志的文件系统权限，不向公网暴露 SQLite 文件或管理日志。
5. 配置进程守护、日志轮转、磁盘告警和外部 AI 调用的数据发送策略。
6. 用真实业务数据完成权限、财务、库存、备份恢复与并发验收，再开放给正式用户。

**SQLite + WAL 适合轻量部署，不等于无限水平扩展。** 如果需要多实例、高并发写入或独立数据库高可用，应先将数据层迁移到合适的客户端/服务器数据库，并完成兼容性与迁移验证。

完整的 Docker / pm2 / systemd / Nginx / 备份恢复 / 升级流程见 **[docs/deployment.md](docs/deployment.md)**。

### 写操作幂等

对外有副作用的写接口（发票创建与付款、凭证创建、采购下单与收货）支持 `Idempotency-Key` 请求头：同键同体重放返回首次结果且不重复执行业务，同键不同体返回 409。前端 axios 拦截器对 POST/PUT/PATCH 自动生成并携带该键，网络重试与用户连点不会造成重复付款或重复收货。收货另有业务级守卫：已收货订单重复置为 received 不会二次加库存。

### 错误码

所有失败响应携带稳定业务码：`{ "error": "人类可读信息", "code": 1007003006 }`。编码沿用分段编号（1-模块-子模块-错误），定义见 `services/shared/src/errors/index.js`，前端可按 `code` 精确分支处理，不依赖文案匹配。

## 测试与质量

```bash
# 后端：Jest + Supertest + 覆盖率（含覆盖率阈值门禁）
npm --prefix server test

# 前端：Vitest + Testing Library
npm --prefix client test
npm --prefix client run test:coverage

# Lint（前后端 ESLint 9 flat config）
npm run lint

# 前端生产构建
npm --prefix client run build
```

提交门禁：仓库配置了 husky + lint-staged + commitlint。`pre-commit` 对暂存文件自动 `eslint --fix`，`commit-msg` 校验 Conventional Commits 格式。首次克隆后执行 `npm install`（根目录）即自动安装钩子。

最近一轮完整验证（2026-12-05，隔离的 Linux/Node 22 环境，Jest 29 / Vitest 1.6）：

| 范围 | 测试文件 | 用例结果 | 行覆盖率 |
| --- | ---: | ---: | ---: |
| 后端 | 17 | **220 passed + 3 todo** | **66.47%** |
| 前端 | 17 | **107 passed** | **42.63%** |

覆盖重点包括认证与模块权限、CSV 导出鉴权、客户/库存/项目管理、财务发票关联及付款、前端页面渲染与表单提交。覆盖较弱区域主要为外部 GLM 流式调用、系统管理接口及部分大页面；这些结果不是持续集成状态，后续变更应在目标 Node 20 环境重新验证。

## 开发指南

### 开发命令

```bash
# 后端热重载
npm --prefix server run dev

# 前端开发服务
npm --prefix client run dev

# 前端生产构建与本地预览
npm --prefix client run build
npm --prefix client run preview
```

### 新增业务模块的推荐顺序

1. 在 `server/src/database/schema.js` 增加表和必要索引；涉及旧库时使用幂等迁移。
2. 在 `server/src/features/<module>/` 建立路由，应用认证、模块权限、输入校验与分页。
3. 在 `server/src/app.js` 注册路由，并补充 Swagger 定义。
4. 需要导出时，在导出资源权限映射中登记，避免漏掉权限。
5. 在 `client/src/pages/` 创建页面，在 `App.jsx` 注册权限路由，在 `Layout.jsx` 添加菜单。
6. 前后端分别补充成功、校验失败、未登录和越权测试；更新 README 与相关设计文档。

### 数据与故障排查

| 现象 | 处理方式 |
| --- | --- |
| `JWT_SECRET` 启动报错 | 在 `server/.env` 设置至少 32 位随机密钥 |
| better-sqlite3 ABI / `NODE_MODULE_VERSION` | Node 主版本切换后执行 `npm --prefix server rebuild better-sqlite3` |
| 页面打不开或接口代理失败 | 确认 API 在 `3001`、前端在 `5173`，并先启动后端 |
| AI 提示未配置 | 只影响 AI 功能；设置有效的 `GLM_API_KEY` 后重启后端 |
| 数据库演示数据不符合预期 | 先备份数据库，再通过维护脚本清理/重建，勿直接改生产数据 |
| `npm test` 无覆盖率依赖 | 重新执行 `npm --prefix client install`，项目已声明 `@vitest/coverage-v8` |

相关设计记录：

- [可靠性与安全设计](docs/superpowers/specs/2026-09-05-erpplus-reliability-security-design.md)
- [可靠性与安全实施计划](docs/superpowers/plans/2026-09-05-erpplus-reliability-security.md)

## 贡献

欢迎围绕真实业务场景提交改进。完整流程见 **[CONTRIBUTING.md](CONTRIBUTING.md)**，变更历史见 **[CHANGELOG.md](CHANGELOG.md)**。建议先开 Issue 说明问题、影响范围和验收方式，再提交小而聚焦的 Pull Request。

提交前请：

- 保持现有模块边界，避免在单体与实验性微服务之间引入第二套逻辑。
- 为权限、财务、库存及关联数据变更补充前后端测试。
- 运行后端测试、前端测试及前端生产构建。
- 不提交 `.env`、真实密钥、数据库文件、上传文件、日志、覆盖率或构建产物。
- 同步更新 API 文档和 README 中受影响的行为说明。

## 许可证

仓库当前**未附带开源许可证文件**。在版权所有者明确添加许可之前，不能据此推定拥有复制、修改、分发或商用的授权。若计划对外开源或商用部署，请先由项目所有者确定并添加 `LICENSE`。

---

<div align="center">
<strong>ERPPlus · 让经营数据真正服务于决策</strong><br/>
React · Express · SQLite · 可自托管
</div>
