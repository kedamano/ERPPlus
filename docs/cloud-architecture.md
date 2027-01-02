# 云产品架构：财务云 / 组织发展云 / 核心人力云

> 本文记录三大云产品从「单页卡片堆叠」升级为企业级云产品架构后的业务复杂度、分库分表设计、权限与导航层级、事务边界、前端信息架构与测试策略。当前导航形态为「一级侧边栏 + 独立云导航页 + 模块页」，目标是让实现与文档一致，并明确 SQLite 单机部署的边界与迁移到 MySQL / PostgreSQL 的路径。

---

## 一、业务复杂度与边界

三大云不是简单页面集合，而是各自包含多模块、多状态机、跨模块联动与多租户隔离的业务域：

| 云产品     | 模块数 | 核心业务复杂度                                                                                                   | 关键状态机 / 跨模块联动                                                                                                                                                                       |
| ---------- | -----: | ---------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 财务云     |     10 | 总账、资产、报表、共享中心、数字员工、存货、费用、应付、应收、出纳；多币种与本位币折算；共享运营 22 项能力       | 凭证借贷平衡 → 过账 → 期间结账/反结账；资产折旧同期间不重复计提；费用审批付款联动出纳流水；应付/应收付款收款 FIFO 核销与对账；存货移动加权平均与成本调整审批                                  |
| 组织发展云 |     12 | 集团组织层级、行政/项目/工作组、编制管控、岗位与职位体系、样板间、矩阵任职与汇报、洞察对标、业务协同、三类工作台 | 组织树 level/path 维护；主岗唯一与分配比例累计；实线/虚线/职能/项目汇报；冲突检测（多主岗、超分配、缺主岗、自汇报、循环汇报、超编）；模板一键应用与历史回溯                                   |
| 核心人力云 |     12 | 入职、试用转正、调配、外派、合同、离职、人员信息、自助服务、分析洞察、用工风控、基础服务                         | 入职完成自动创建员工档案与试用期；调配完成更新员工部门/岗位/法人主体；离职完成同步员工与合同状态；自助审批联动转正/调配/离职/信息变更；风险自动识别合同到期、试用期到期、申请积压与黑名单命中 |

### 设计原则

1. **后端是业务规则的唯一来源**：状态机、金额平衡、编制占用、主岗唯一、组织隔离都在服务端校验，前端只负责展示与触发。
2. **模块级授权而不是整云授权**：财务云按 `finance.<module>`、核心人力云按 `hr.<module>`、组织发展云按 `org_dev.<module>` 授权；父级 `finance` / `hr` / `org_dev` 覆盖全部子模块，子模块不反向覆盖父级。
3. **导航与路由同源**：侧边栏一级入口、独立云导航页、模块页 URL `/cloud/:moduleId`（兼容旧 `?module=`）、面包屑与命令面板使用同一套权限键，避免「入口看不到但 URL 能进」。
4. **写操作原子化**：云业务写接口统一通过 `wrap` 在非 GET 请求上开启 SQLite 事务，任一步抛错整体回滚。
5. **单机边界清晰**：当前运行形态是 SQLite WAL 单机；分库分表以逻辑分片键、复合索引与迁移设计落地，不伪装成已物理拆库。

---

## 二、分库分表设计

### 1. 当前落地：租户 + 月份逻辑分片

实现位于 `server/src/database/sharding.js`：

- `SHARD_POLICY.tenantKey = 'org_id'`
- `SHARD_POLICY.timeKey = 'month'`
- `buildShardKey(orgId, date)` 生成 `<org_id>:YYYY-MM`，例如 `org-hq:2026-03`
- `parseShardKey(shardKey)` 解析租户与月份，非法格式返回 `null`
- `resolveShard(orgId, date)` 返回 `{ shardKey, orgId, month, tenantBucket }`
- `hashTenant(orgId)` 对租户做稳定哈希，映射到 16 个租户桶（`0..15`）
- `shardTableName(baseTable, shardKey)` 生成安全的物理表名，例如 `hr_employment_changes__org_hq_2026_03`

**已写入 `shard_key` 的表：**

| 表                      | 用途                                | 索引                                                             |
| ----------------------- | ----------------------------------- | ---------------------------------------------------------------- |
| `hr_employment_changes` | 核心人力全流程人事变动事务          | `idx_hr_employment_changes_shard(org_id, shard_key, created_at)` |
| `org_change_logs`       | 组织发展组织/岗位/编制/模板变更历史 | `idx_org_change_logs_shard(org_id, shard_key, created_at)`       |

`SHARD_POLICY.highVolumeTables` 同时列出 `hr_secondment_logs`、`audit_logs`、`gl_vouchers`、`shared_task_logs` 作为后续迁移清单；这些表当前尚未写入 `shard_key`，迁移时按同一策略补齐。

**幂等迁移：**

- 新库在 `schema.js` 建表时直接包含 `shard_key` 列与分片索引。
- 旧库通过 `addColumn('org_change_logs', 'shard_key', 'TEXT')` / `addColumn('hr_employment_changes', 'shard_key', 'TEXT')` 补列，并按 `COALESCE(org_id, 'org-hq') || ':' || substr(COALESCE(effective_date, created_at, datetime('now')), 1, 7)` 回填。
- 种子脚本 `seed-core-hr.js`、`seed-org-dev.js` 写入日志时同步写入 `shard_key`。

### 2. 复合索引与查询路径

除分片键索引外，三大云按「租户 + 状态 + 时间/到期日」补建复合索引，覆盖列表、待办、到期预警与统计查询：

- 核心人力：`hr_onboarding(org_id, status, planned_hire_date)`、`hr_probation(org_id, status, probation_end)`、`hr_transfers(org_id, status, effective_date)`、`hr_secondments(org_id, status, start_date)`、`hr_contracts(org_id, status, end_date)`、`hr_offboarding(org_id, status, last_working_date)`、`hr_self_service_requests(org_id, user_id, status)`、`hr_self_service_requests(org_id, status, created_at)`、`hr_employee_info_changes(org_id, employee_id, status)`、`hr_risk_events(org_id, status, severity)`
- 财务云：`vouchers(org_id, status, date)`、`fixed_assets(org_id, category_id, status)`、`shared_tasks(org_id, status, priority, created_at)`、`expense_claims(org_id, status, created_at)`、`ap_documents(org_id, status, due_date)`、`ar_documents(org_id, status, due_date)`、`cash_transactions(org_id, account_id, txn_date)`
- 组织发展：`org_units(org_id, unit_type, status)`、`employee_org_assignments(org_id, user_id, status)`、`matrix_relations(org_id, user_id, status)`、`headcount_plans(org_id, year, org_unit_id)`、`org_change_logs(org_id, created_at)`

### 3. 迁移到 MySQL / PostgreSQL 的物理拆分路径

当前 SQLite 单机不物理拆库；迁移时按以下步骤演进：

1. **租户分库**：按 `hashTenant(org_id) % 16` 将租户映射到 16 个物理库（或 schema）；应用层通过 `resolveShard(orgId, date).tenantBucket` 路由连接。
2. **时间分表 / 分区**：高频日志表按 `shard_key` 中的 `YYYY-MM` 做 range/list 分区；MySQL 使用 `PARTITION BY RANGE` 或按月物理表，PostgreSQL 使用声明式分区。查询必须带 `org_id` 与时间范围，避免跨分区全扫描。
3. **归档策略**：`SHARD_POLICY.archiveAfterMonths = 24`；超过 24 个月的分区导出到冷存储或归档库，热库只保留近期分区。
4. **双写与回填**：迁移期先写新库并异步回填历史数据；按 `org_id` 灰度切读，校验行数与金额汇总后切写。
5. **事务边界**：跨分片事务不做分布式事务，改为「本地事务 + 幂等键 + 事件补偿」；同一租户内的业务写操作路由到同一租户库，保持本地事务原子性。
6. **索引与查询约束**：所有云业务查询必须带 `org_id`；分页查询使用 `(org_id, status, created_at)` 复合索引；禁止无租户条件的全表统计。

---

## 三、权限与菜单层级

### 1. 权限语义

- **父级覆盖子级**：`finance` 覆盖 `finance.gl`、`finance.assets` 等；`hr` 覆盖 `hr.onboarding` 等；`*` 覆盖全部。
- **子级不反向覆盖父级**：只有 `finance.gl` 的用户不能访问 `finance` 父级接口或旧财务模块；只有 `hr.onboarding` 的用户不能访问旧 HR 模块或自助审批。
- **多角色并集**：用户可绑定多个角色，权限/菜单取并集，数据范围取最宽，字段权限取并集。
- **菜单同构**：`hasMenuAccess` 只允许父级覆盖子级；`hasMenuOrChildAccess` 用于云产品父级路由守卫，允许「只授权了某个子模块」的用户进入云导航页，但页面内只展示其有权限的模块。

### 2. 后端守卫

| 云 / 路由          | 守卫                                                                                                        | 说明                                                                                                                                 |
| ------------------ | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| 财务云 10 个模块   | `financeRouter(moduleKey)` → `requireAnyPermission('finance', 'finance.' + moduleKey)`                      | 父级 `finance` 或对应子模块权限；旧 `/api/finance/*` 仍要求 `finance`                                                                |
| 核心人力云管理模块 | `modulePermission(moduleKey)` → `requireAnyPermission('hr', 'hr.' + moduleKey)`                             | 入职/试用/调配/外派/合同/离职/人员/工作台/分析/风控/基础服务分别授权                                                                 |
| 核心人力云自助服务 | 登录即可访问；审批/驳回 `requireAnyPermission('hr', 'hr.self_service')`                                     | 普通员工可提交/撤回自己的申请；只有 `hr` 或 `hr.self_service` 可查看全部与审批                                                       |
| 组织发展云读接口   | `canRead(moduleKey)` / `canReadAny` → `system`、`org_dev` 或对应 `org_dev.<module>`                         | 模块专属接口按模块授权；跨模块共享的 `/units`、`/positions`、`/job-positions`、`/insights` 允许任一 `org_dev.*` 读取                 |
| 组织发展云写接口   | `canWrite(moduleKey)` / `canWriteAnyOf` / `canWriteModules` → `system`、`org_dev` 或对应 `org_dev.<module>` | 写接口按模块授权；组织单元按 `unit_type` 映射 `admin` / `project` / `team`，历史回溯按实体类型映射模块；普通员工与无权限用户返回 403 |
| 组织发展云前端路由 | `AuthorizedRoute permission="org_dev" menu="org_dev" includeChildren`                                       | 只授权 `org_dev.overview` 也可进入，但只看到组织架构模块                                                                             |

### 3. 演示角色矩阵

| 角色           | 权限                                         | 菜单                               | 可见范围                                                       |
| -------------- | -------------------------------------------- | ---------------------------------- | -------------------------------------------------------------- |
| 超级管理员     | `*`                                          | `*`                                | 全部云与旧模块                                                 |
| 财务经理       | `finance` 等                                 | `finance` 等                       | 财务云 10 模块 + 旧财务                                        |
| 财务总账专员   | `finance.gl`                                 | `finance.gl`                       | 仅财务云「总账」；旧财务与固定资产 403                         |
| 人事经理       | `hr`、`org_dev` 等                           | `hr`、`org_dev` 等                 | 核心人力云 12 模块 + 组织发展云 12 模块 + 旧 HR                |
| 核心人力专员   | `hr.onboarding`、`hr.probation`、`hr.people` | 对应子菜单                         | 仅入职、试用转正、人员信息 + 自助服务中心；合同/调配/旧 HR 403 |
| 组织发展管理员 | `org_dev`                                    | `org_dev`                          | 组织发展云 12 模块；无系统管理权限                             |
| 普通员工       | `dashboard`、`ai`、`self`                    | `dashboard`、`announcements`、`ai` | 工作台、公告、AI、核心人力云自助服务中心                       |

### 4. 前端菜单与路由

- 侧边栏一级菜单：工作台、核心人力云、人力资源、客户关系、销售订单、供应链、财务云、组织发展云、运营协同云、财务管理、项目管理等；不再渲染二级菜单。
- 云导航页：`/finance-suite`、`/org-dev`、`/hr-suite`、`/operations` 使用 `CloudHub` 展示分组功能卡片（财务云 10 / 组织发展云 12 / 核心人力云 12 / 运营协同云 5），只显示当前用户有权限的模块；无可用模块时展示空态。
- 模块页：`/finance-suite/:moduleId`、`/org-dev/:moduleId`、`/hr-suite/:moduleId`、`/operations/:moduleId` 使用 `CloudWorkspace` 壳，顶部提供「返回导航」，模块内部再使用标签页组织子功能；旧链接 `?module=` 仍可解析并进入对应模块。
- 旧入口隔离：`/finance` 与 `/hr` 只对拥有父级 `finance` / `hr` 菜单的用户显示；只有子模块权限的用户不会看到旧入口。
- 路由守卫：`/finance-suite/*`、`/org-dev/*`、`/operations/*` 使用 `includeChildren` 允许子模块权限进入；`/hr-suite/*` 对所有登录用户开放，页面内按权限过滤模块，普通员工只看到自助服务中心。
- 命令面板与面包屑：命令面板包含云模块入口；面包屑显示当前云名称，模块页通过标题与「返回导航」保持上下文。

---

## 四、事务边界与后端可靠性

### 1. 统一事务包装

财务云、组织发展云、核心人力云的 `common.js` 均提供 `wrap(fn)`：

- GET 请求直接执行，不开启事务。
- 非 GET 请求使用 `db.transaction(() => fn(req, res))` 包裹；处理函数抛错时 better-sqlite3 自动回滚。
- 错误响应统一 `res.status(e.status || 500).json({ error })`；业务校验使用 `badRequest(message, status)`。
- 审计日志中间件在 `wrap` 之前执行，记录请求级审计；业务事务回滚不影响审计记录。

### 2. 状态机与校验

- 入职：`pending_appointment → appointed → checking → approved/rejected → reported → completed`；未审核通过不能报到/完成入职；已关联员工的入职记录不可删除。
- 试用：`probation → extended → regularized/terminated`；转正/延长/终止均校验当前状态。
- 调配：`pending → approved/rejected → completed`；完成时更新员工部门、岗位、法人主体与任职类型。
- 外派：`draft → dispatched → stationed → returned`；每次状态变化写外派日志与人事变动事务。
- 合同：`draft → active → changed/renewed/terminated`；已终止合同不可修改/签署/续签/变更。
- 离职：`pending → approved/rejected → completed`；完成时同步员工状态与合同状态。
- 组织发展：组织单元删除前校验下级/岗位/任职/编制计划；编制计划审批后生效；矩阵主岗唯一、分配比例累计、冲突检测覆盖多主岗/超分配/缺主岗/自汇报/循环汇报/超编。
- 财务：凭证借贷平衡；期间结账后限制过账；资产同期间不重复计提；应付/应收核销金额不超过未核销余额；出纳余额不足拦截。

### 3. 多租户隔离

- 所有云业务表带 `org_id`；`orgContext` 解析 `X-Org-Id` / `?org_id=` / 用户默认组织，并校验成员授权。
- 查询与写入统一使用 `currentOrgId(req)`；跨组织按 ID 访问返回 404/403。
- 分片键 `shard_key` 由 `org_id` 与业务日期生成，保证日志数据可按租户与月份归档。

### 4. 幂等与审计

- 关键写接口支持 `Idempotency-Key`（发票、付款、凭证、采购下单/收货、销售下单/开票、AI 行动审批等）。
- 云业务写操作接入 `auditLog`，记录模块、动作、目标 ID、操作者与时间。
- 领域事件通过 Webhook 发布，支持 HMAC 签名。

---

## 五、前端信息架构与 UI

### 1. CloudHub 导航页与 CloudWorkspace 模块壳

`client/src/components/CloudHub.jsx` 提供独立云导航页：

- 顶部：云标题、副标题、图标与动态徽标（按可用模块过滤）。
- 主体：按业务分组展示功能卡片，卡片包含编号、图标、名称、描述与能力标签；点击卡片进入独立模块页。
- 空态：当前账号没有任何模块权限时展示「暂无可访问功能」。
- 响应式：卡片网格 `repeat(auto-fill, minmax(260px, 1fr))`，`<=640px` 单列。

`client/src/components/CloudWorkspace.jsx` 提供模块页壳：

- 顶部：云标题、副标题、图标、动态徽标与「返回导航」链接。
- 主体：当前模块标题、描述、能力标签与懒加载内容区；不再渲染左侧模块导航。
- 响应式：模块页头部在 `<=760px` 纵向排列，`<=640px` 紧凑图标与内边距。
- 暗色模式：使用既有 `--card` / `--border` / `--text` / `--primary` 等 token，不引入硬编码浅色背景。

### 2. 模块过滤与深链

- 四个云页面都从 `AuthContext` 读取权限，按 `finance.<id>` / `hr.<id>` / `org_dev.<id>` / `operations.<id>` 过滤模块与分组。
- 模块页使用 `/cloud/:moduleId` 深链，并兼容旧 `?module=` 链接；若用户无该模块权限，展示「当前账号没有可访问的...模块」空态，不渲染模块内容。
- 头部徽标与模块数量随可用模块动态变化，避免向无权用户展示未授权能力。

### 3. 可访问性与交互

- 云导航卡片使用原生 `button`，支持键盘聚焦与 `focus-visible`；侧边栏一级入口使用 `NavLink`；导航区域有 `aria-label`。
- 弹窗支持 Esc / 遮罩关闭；表格、表单、按钮、徽标复用既有设计系统。
- 移动端无横向溢出；暗色模式与浅色模式均验证。

### 4. 统一控件

`client/src/components/ui/FormControls.jsx` 与 `client/src/components/ui/controls.css` 提供全站统一的表单与筛选控件，样式由 `:root` 中的 `--control-h` / `--control-radius` / `--control-pad-x` / `--control-font` token 驱动，暗色模式复用既有 `--card` / `--border` / `--text` / `--primary` token。

| 组件                                     | 用途                                                            | 关键能力                                                      |
| ---------------------------------------- | --------------------------------------------------------------- | ------------------------------------------------------------- |
| `FormField`                              | 字段标签与布局                                                  | 必填星号、提示、错误文案、`htmlFor` 关联                      |
| `TextInput` / `NumberInput` / `TextArea` | 文本、数字、多行输入                                            | 统一高度、圆角、焦点环、禁用态、前后缀                        |
| `SelectInput`                            | 原生下拉                                                        | 统一箭头、禁用态、与输入框同高                                |
| `SearchInput`                            | 列表关键字搜索                                                  | 搜索图标、清空按钮、回车确认、Esc 清空                        |
| `MasterDataSelect`                       | 基础资料选择（供应商 / 客户 / 员工 / 部门 / 上级组织 / 负责人） | 可搜索 combobox、键盘上下 / 回车 / Esc、清空、空态与加载态    |
| `AttachmentPanel`                        | 附件 / 单据 / 导入文件                                          | 点击与拖拽上传、大小与数量校验、图片预览、移除、受控 / 非受控 |
| `Toolbar`                                | 筛选工具条                                                      | 统一间距、换行与字段最小宽度                                  |

- 全站 41 个页面与组件中的 522 个原生 `input` / `select` / `textarea` 已迁移到统一组件；旧类名 `.form-control` / `.form-input` / `.form-select` / `.input` 仍由 `controls.css` 兜底。
- 财务云、核心人力云、组织发展云共享的 `Field` / `FormGrid` 分别接入 `.ui-field` 与 `.ui-form-grid`，弹窗表单统一为两列网格、移动端单列。
- 搜索框接入 CRM、库存、销售、HR、项目、系统配置、操作日志、用户与三大云列表；基础资料选择接入应付供应商、应收客户、合同员工、入职部门、组织上级与负责人；附件面板接入 AI 单据识别与批量导入。
- 保留既有测试契约：`DocumentOcrModal` 保留 `input[type=file]` 与 `alt="单据预览"`，`ImportWizard` 保留 `input[type=file]`，旧页面搜索框仍可通过 placeholder 查询。

截图：`docs/images/finance-suite.png`（财务云导航页）、`docs/images/org-dev.png`（组织发展云导航页）、`docs/images/core-hr-workbench.png`（核心人力云人事工作台）、`docs/images/core-hr-dark.png`、`docs/images/core-hr-mobile.png`、`docs/images/org-dev-mobile.png`；统一控件：`docs/images/controls-master-data.png`、`docs/images/controls-master-dropdown.png`、`docs/images/controls-search.png`、`docs/images/controls-attachment.png`、`docs/images/controls-import.png`、`docs/images/controls-mobile.png`。

---

## 六、测试策略与验收

### 1. 测试分层

| 层级            | 工具                     | 覆盖重点                                                                                            |
| --------------- | ------------------------ | --------------------------------------------------------------------------------------------------- |
| 后端单元 / 集成 | Jest + Supertest         | 权限父子语义、菜单层级、分片键 helper、事务回滚、分片键落库、三大云模块全流程、组织隔离、状态机边界 |
| 前端单元 / 组件 | Vitest + Testing Library | 权限工具、Layout 一级导航与云导航页过滤、云页面模块过滤、关键表单与弹窗交互                         |
| 端到端          | Playwright               | 登录、云导航页进入模块、返回导航、细粒度角色可见性、暗色模式、移动端、普通员工自助                  |
| 构建 / 静态检查 | Vite build + ESLint      | 生产构建、前后端 0 error                                                                            |

### 2. 本轮新增测试

- `server/src/__tests__/cloud-architecture.test.js`：分片键生成/解析/租户分桶/物理表名；父子权限与菜单语义；`wrap` 事务回滚；核心人力与组织发展日志 `shard_key` 落库。
- `server/src/__tests__/permissions.test.js`：`finance.gl` 仅可访问总账、不可访问固定资产与旧财务；`finance` 父级覆盖子级；`hr.onboarding` 仅可访问入职、不可访问合同/旧 HR/自助审批；`org_dev` 可写组织发展、普通员工不可写。`org-dev.test.js` 覆盖 `org_dev.<module>` 模块级写权限、组织类型隔离与历史回溯权限。
- `client/src/__tests__/utils/permissions.test.js`：`hasPermission` 父子语义、`hasMenuAccess` 与 `hasMenuOrChildAccess`、旧令牌回退。
- `client/src/__tests__/components/Layout.test.jsx`：一级导航只显示授权入口，不再渲染二级菜单。
- 云页面测试：`FinanceSuite.test.jsx`、`OrgDevelopment.test.jsx`、`CoreHR.test.jsx`、`OperationsSuite.test.jsx` 覆盖云导航页卡片、模块页「返回导航」与细粒度权限过滤；`OrgDevelopment.test.jsx` 额外覆盖组织架构页双栏布局、组织树搜索、详情抽屉、健康预警与新增组织表单。
- `server/src/__tests__/security-hardening.test.js`：AI / BI / Dashboard 权限隔离、组织与自审批、提权防护、生产与物流库存闭环。
- `server/src/__tests__/users.test.js`：补充角色创建 / 更新 / 删除、用户多角色分配与部门创建 / 删除覆盖。
- `client/src/__tests__/components/FormControls.test.jsx`：FormField 标签 / 必填 / 错误、TextInput / NumberInput / SelectInput / TextArea 事件、SearchInput 回车 / 清空 / Esc、MasterDataSelect 搜索 / 选择 / 清空 / 键盘、AttachmentPanel 选择 / 校验 / 预览 / 移除。

### 3. 最近一次完整验证

| 范围 | 测试文件 |                    结果 |
| ---- | -------: | ----------------------: |
| 后端 |       40 | **729 passed + 3 todo** |
| 前端 |       43 |          **286 passed** |

- 前端生产构建通过；前后端 ESLint 0 error；依赖审计无 high/critical；Docker 镜像构建与冒烟通过；Playwright E2E 6 项通过。
- 测试数据库按 Jest worker + 测试文件隔离（`test-<workerId>-<file>.db`），启动前清理旧库，避免残留数据互相影响。
- Playwright 验证：登录 → 云导航页卡片进入模块 → 返回导航 → 细粒度角色可见性 → 暗色模式 → 移动端 → 普通员工仅见自助服务中心；组织架构页双栏布局、组织树搜索 / 展开 / 折叠 / 拖拽、表格筛选 / 排序 / 列设置 / 分页、详情 / 健康预警 / 表单抽屉与历史回溯；控制台 0 error、接口 0 4xx/5xx、移动端无横向溢出。

---

## 七、后续演进

1. **物理分库分表**：按 `tenantBucket` 拆分 MySQL/PostgreSQL 实例，按 `shard_key` 月份分区；补齐 `hr_secondment_logs`、`audit_logs`、`gl_vouchers`、`shared_task_logs` 的 `shard_key` 写入与归档任务。
2. **组织发展云读写分离**：当前 `org_dev.<module>` 同时覆盖读写，后续可拆分只读 / 写权限（如 `org_dev.<module>.read` / `.write`），进一步支持只读观察员角色。
3. **跨分片事务**：引入幂等键 + 事件补偿，避免分布式事务；对跨租户统计走离线汇总表。
4. **可观测性**：为分片路由、事务回滚、权限拒绝增加指标与慢查询告警。
