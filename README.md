<div align="center">

<img src="docs/images/logo.svg" width="88" alt="ERPPlus logo" />

# ERPPlus

### AI 时代的企业经营中枢 · The open-source, AI-native ERP

把客户、销售、采购、库存、财务、项目与人事放进同一套业务模型，<br />
再用 AI 把数据变成洞察，把洞察变成行动。

[![Node.js](https://img.shields.io/badge/Node.js-20%20LTS-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![React](https://img.shields.io/badge/React-18-149ECA?logo=react&logoColor=white)](https://react.dev/)
[![Express](https://img.shields.io/badge/Express-4-000000?logo=express&logoColor=white)](https://expressjs.com/)
[![SQLite](https://img.shields.io/badge/SQLite-better--sqlite3-003B57?logo=sqlite&logoColor=white)](https://www.sqlite.org/)
[![Tests](https://img.shields.io/badge/tests-1015%20passed-16a34a)](#测试与质量)
[![License](https://img.shields.io/badge/license-AGPL--3.0-blue)](LICENSE)

[快速开始](#快速开始) · [核心能力](#核心能力) · [系统架构](#系统架构) · [安全与权限](#安全与权限) · [测试与质量](#测试与质量) · [文档](#文档)

</div>

---

![ERPPlus 工作台](docs/images/dashboard.png)

<p align="center"><sub>工作台：实时 KPI、AI 经营健康度、风险与机会洞察、快捷入口与全局命令面板（⌘K）</sub></p>

## 简介

ERPPlus 是一套面向中小团队的开源 AI 原生 ERP：以 React + Express + SQLite 单体架构交付，开箱即用，也适合企业内部工具、ERP 学习与二次开发。

- **业务真正闭环**：销售发货自动扣库存并写出库流水，开票生成应收，收款核销；采购收货自动入库；状态机在后端拦截非法流转。
- **AI 原生**：六维经营健康度、风险与机会洞察、收支预测、智能补货、AI 行动审批、自然语言取数、洞察订阅与单据 OCR，全部基于实时数据与权限裁剪；未配置大模型密钥时规则引擎仍可运行。
- **多组织与多币种**：组织数据隔离、顶栏切换、成员授权；单据支持外币与本位币折算，统计与洞察按本位币汇总。
- **权限与安全**：功能、菜单、数据范围、字段四层授权；敏感字段默认脱敏；API、搜索、导出、导入与 AI 洞察使用同一套过滤规则。
- **云产品架构**：财务云、组织发展云、核心人力云、运营协同云采用「一级侧边栏 + 独立云导航页 + 模块页」结构，支持模块级权限、逻辑分片键与统一事务边界。
- **轻量部署**：单进程 Node 即可运行，无需额外数据库服务；支持 Docker、pm2、systemd 与 Nginx。

> **项目定位**：主线是单体应用 + 文件数据库；`services/` 下的微服务为实验性重构，不是运行入口。正式生产前建议完成部署加固、真实业务验收与备份恢复演练。

## 核心能力

| 模块                           | 主要能力                                                                                                           |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| **经营工作台与财务**           | KPI 总览、会计科目、借贷凭证、应收应付、部分付款与核销、账龄与财务统计                                             |
| **财务云**                     | 总账、固定资产、财务报表、共享任务中心与运营管理、数字员工、存货核算、费用核算、应付管理、应收管理、出纳           |
| **组织发展云**                 | 集团组织树、行政组织、项目团队、工作组、编制管控、岗位与职位体系、样板间、矩阵管理、洞察对标、业务协同、三类工作台 |
| **核心人力云**                 | 人事工作台、入职、试用转正、调配、外派、劳动合同、离职、人员信息、自助服务、分析洞察、用工风控、基础服务           |
| **运营协同云**                 | 生产管理、物流管理、协同工作流、开放集成、合规风控                                                                 |
| **CRM / 供应链 / 销售 / 项目** | 客户、线索与工单；采购审批与收货入库；销售发货、开票与状态机；项目预算、进度与任务                                 |
| **AI 能力**                    | 经营洞察、行动中心、自然语言取数、洞察订阅推送、单据 OCR、AI 副驾驶、AI 数据助手                                   |
| **平台能力**                   | 多组织多币种、全局搜索与命令面板、商业智能、批量导入导出、审计日志、幂等键、Webhook、数据库备份恢复                |

## 产品一瞥

<table>
  <tr>
    <td width="50%">
      <img src="docs/images/insights.png" alt="AI 经营洞察" />
      <p align="center"><b>AI 经营洞察</b> · 六维健康度、风险与机会、预测与补货建议</p>
    </td>
    <td width="50%">
      <img src="docs/images/finance-suite.png" alt="财务云" />
      <p align="center"><b>财务云</b> · 10 大模块导航：总账、资产、报表、共享中心、应收应付与出纳</p>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="docs/images/org-dev.png" alt="组织发展云" />
      <p align="center"><b>组织发展云</b> · 12 大模块导航：集团组织、矩阵管理与编制管控</p>
    </td>
    <td width="50%">
      <img src="docs/images/core-hr-workbench.png" alt="核心人力云工作台" />
      <p align="center"><b>核心人力云</b> · 人事工作台：HR 智能助手、团队成员与待办事项</p>
    </td>
  </tr>
</table>

## 系统架构

```mermaid
flowchart LR
    Client[React 18 前端] -->|REST /api/v1| Server[Express 4 单体 API]
    Server --> Auth[认证 / RBAC / 组织上下文]
    Server --> Modules[CRM / 供应链 / 销售 / 财务云 / 组织发展云 / 核心人力云 / 运营协同云 / 项目]
    Server --> AI[AI 洞察 / 行动 / 取数 / OCR]
    Server --> Infra[幂等 / 审计 / 事件总线 / Webhook / 指标]
    Server --> DB[(SQLite WAL)]
    AI -.->|可选| GLM[智谱 GLM]
```

| 层        | 技术                                                                 |
| --------- | -------------------------------------------------------------------- |
| 前端      | React 18、Vite、React Router、Recharts、i18next、Font Awesome        |
| 后端      | Node.js 20+、Express 4、better-sqlite3、JWT、bcryptjs、multer、xlsx  |
| 数据      | SQLite（WAL、外键、复合索引、事务）                                  |
| AI        | 内置规则洞察引擎 + 可选智谱 GLM（流式对话 / 简报润色 / GLM-4V OCR）  |
| 测试与 CI | Jest、Supertest、Vitest、Testing Library、Playwright、GitHub Actions |
| 部署      | 单进程 Node / Docker / docker-compose / pm2 / systemd / Nginx        |

## 快速开始

**环境要求**：Node.js 20 LTS 及以上、npm；数据库使用内置 SQLite，无需单独安装。Windows 也可在完成依赖安装与 `.env` 配置后双击 `启动系统.bat`。

```bash
git clone https://github.com/kedamano/ERPPlus.git
cd ERPPlus

npm install                      # 安装后端与共享依赖
npm --prefix client install      # 安装前端依赖

cp server/.env.example server/.env
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

把生成的随机串写入 `server/.env` 的 `JWT_SECRET`（至少 32 字符，否则后端拒绝启动）。常用变量：

| 变量           | 必需 | 说明                                               |
| -------------- | ---- | -------------------------------------------------- |
| `JWT_SECRET`   | 是   | 至少 32 字符的随机密钥                             |
| `PORT`         | 否   | API 端口，默认 `3001`                              |
| `DB_PATH`      | 否   | SQLite 路径，默认 `server/data/erp.db`             |
| `GLM_API_KEY`  | 否   | 配置后启用 GLM 对话、简报润色与单据 OCR            |
| `NODE_ENV`     | 否   | 设为 `production` 时托管前端构建产物并关闭 Swagger |
| `CORS_ORIGINS` | 否   | 允许的前端来源，逗号分隔                           |

完整变量说明见 [server/.env.example](server/.env.example)。

```bash
npm --prefix server start     # 终端一：API
npm --prefix client run dev   # 终端二：前端
```

打开 <http://localhost:5173>。首次启动自动建表、执行迁移并填充演示数据。

| 入口            | 地址                                                                      |
| --------------- | ------------------------------------------------------------------------- |
| Web 应用        | `http://localhost:5173`                                                   |
| 健康检查        | `http://localhost:3001/health`（兼容） / `/health/live` / `/health/ready` |
| Prometheus 指标 | `http://localhost:3001/metrics`（可配置 `METRICS_TOKEN`）                 |
| Swagger         | `http://localhost:3001/api-docs`（仅非生产环境）                          |
| API             | `/api/v1/*`，`/api/*` 作为兼容别名保留                                    |

**演示账号**（密码均为 `Admin@123`）：

| 账号                 | 角色       | 数据范围                        |
| -------------------- | ---------- | ------------------------------- |
| `admin` / `zhangwei` | 超级管理员 | 全部（可切换总部 / 华东分公司） |
| `wangfang`           | 财务经理   | 全部                            |
| `chenjun`            | 销售经理   | 本部门及下级                    |
| `lihua`              | 人事经理   | 本部门及下级                    |
| `zhaoming`           | 普通员工   | 本人                            |

> 部署到可访问环境前必须修改全部演示密码。Docker / pm2 / systemd / Nginx / 备份恢复见 [docs/deployment.md](docs/deployment.md)。

## 安全与权限

- **认证**：JWT Access Token + 刷新机制；登录失败限流与账户锁定；登录日志与 API 日志可查。
- **四层授权**：功能权限、菜单权限、数据范围（all / dept_and_child / dept / self）、字段权限；云产品支持模块级权限（`finance.*` / `hr.*` / `org_dev.*` / `operations.*`），父级授权覆盖子级。
- **组织隔离**：`X-Org-Id` 上下文 + 成员授权；列表与按 ID 写操作同时校验，防止跨组织越权。
- **写操作保护**：`Idempotency-Key` 幂等键覆盖发票、付款、凭证、采购、销售与 AI 行动审批等关键写操作。
- **审计与输入校验**：关键写操作写审计日志；领域事件支持 Webhook 与 HMAC 签名；参数校验、LIKE 转义、上传文件魔数校验与导入白名单。

## 测试与质量

```bash
npm --prefix server test               # Jest + Supertest + 覆盖率阈值
npm --prefix client test               # Vitest + Testing Library
npm --prefix client run test:coverage  # 前端覆盖率
npm run lint                           # 前后端 ESLint 9
npm run test:e2e                       # Playwright 冒烟
npm --prefix client run build          # 前端生产构建
```

CI（`.github/workflows/ci.yml`）在 push / PR 到 `main` 时执行前后端 lint、后端覆盖率、前端测试与构建、依赖安全审计、Playwright E2E 冒烟与 Docker 镜像构建验证。

最近一次本地验证：后端 729 通过 + 3 todo，前端 286 通过，前后端 lint 0 error，前端生产构建通过。

## 文档

- [AI 原生升级方案](docs/ai-native-erp.md) — 产品、设计、前后端与测试记录
- [组织发展云](docs/org-development.md) — 集团组织、矩阵管理、编制管控与蓝图映射
- [核心人力云](docs/core-hr.md) — 入职、试用转正、调配、外派、合同、离职与自助服务
- [云产品架构](docs/cloud-architecture.md) — 权限矩阵、分库分表设计、事务边界与测试策略
- [优化路线图](docs/roadmap.md) — 优先级、范围、验收标准与交付记录
- [部署指南](docs/deployment.md) — Docker / pm2 / systemd / Nginx / 备份恢复 / 运维基线
- [变更日志](CHANGELOG.md) · [贡献指南](CONTRIBUTING.md)

## 贡献

欢迎 Issue 与 Pull Request。提交前请运行：

```bash
npm run lint
npm --prefix server test
npm --prefix client test
npm --prefix client run build
```

- 提交信息遵循 Conventional Commits（`feat:` / `fix:` / `docs:` / `refactor:` / `test:`）。
- 权限、财务、库存及关联数据变更必须补前后端测试。
- 不要提交真实密钥、`.env` 或本地数据库文件。

## License

[AGPL-3.0](LICENSE) © 2026 ERPPlus
