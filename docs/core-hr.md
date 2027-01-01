# 核心人力云：从入职到离职的员工全生命周期

> 目标：参考金蝶「核心人力云产品规划蓝图」，在既有 HR 模块与组织发展云之上，把核心人事从「员工档案 + 招聘 + 绩效 + 培训」升级为覆盖入职、试用转正、调配、外派、劳动合同、离职、人员信息、员工自助、分析洞察、用工风控与人事基础服务的完整核心人力云。

---

## 一、蓝图能力映射

| 蓝图能力                              | ERPPlus 模块    | 前端入口                     | 后端接口                                                                                                                |
| ------------------------------------- | --------------- | ---------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| HR 智能助手 / 团队成员 / 部门报到接收 | 01 人事工作台   | `/hr-suite?module=workbench` | `GET /api/core-hr/workbench`、`/team-members`、`/department-reports`、`POST /department-reports/:id/receive`            |
| 入职管理                              | 02 入职管理     | `?module=onboarding`         | `/api/core-hr/onboarding`、`/:id/appointment`、`/collect`、`/review`、`/report`、`/guide`、`/complete`                  |
| 试用和转正                            | 03 试用与转正   | `?module=probation`          | `/api/core-hr/probation`、`/:id/regularize`、`/extend`、`/inquiry`、`/inquiry-response`、`/terminate`                   |
| 调配管理                              | 04 调配管理     | `?module=transfers`          | `/api/core-hr/transfers`、`/:id/approve`、`/reject`、`/complete`                                                        |
| 外派管理                              | 05 外派管理     | `?module=secondments`        | `/api/core-hr/secondments`、`/:id/dispatch`、`/station`、`/return`、`/change`                                           |
| 劳动合同和协议                        | 06 劳动合同     | `?module=contracts`          | `/api/core-hr/contracts`、`/:id/sign`、`/change`、`/renew`、`/terminate`、`/esign`；`/contract-templates`               |
| 离职管理                              | 07 离职管理     | `?module=offboarding`        | `/api/core-hr/offboarding`、`/:id/approve`、`/reject`、`/handover`、`/interview`、`/certificate`、`/guide`、`/complete` |
| 人员信息                              | 08 人员信息     | `?module=people`             | `/api/core-hr/people`、`/roster`、`/views`、`/:id`、`/:id/collect`；`/info-changes`、`/:id/approve`、`/reject`          |
| HR 自助服务中心                       | 09 自助服务中心 | `?module=self-service`       | `/api/core-hr/self-service/summary`、`/requests`、`/:id/cancel`、`/approve`、`/reject`                                  |
| 分析洞察                              | 10 分析洞察     | `?module=analytics`          | `/api/core-hr/analytics/structure`、`/flow`、`/attrition`                                                               |
| 用工风控                              | 11 用工风控     | `?module=risk`               | `/api/core-hr/risk`、`/:id/resolve`；`/blacklist`                                                                       |
| 人事业务基础服务 / 业务输出           | 12 基础服务     | `?module=basic`              | `/api/core-hr/basic/configs`、`/basic/outputs`                                                                          |

所有接口同时支持 `/api/v1/core-hr/*` 兼容路径。

---

## 二、数据模型

### 1. 核心人力云表

在 `server/src/database/schema.js` 中幂等新增：

- `hr_onboarding`：入职记录（候选人、预约、信息采集、审核、报到、指引、完成入职）
- `hr_probation`：试用期记录（起止日期、评估、问询、延长、转正、终止）
- `hr_transfers`：调配记录（内部 / 跨公司 / 兼职、原部门与目标部门、审批与生效）
- `hr_secondments`、`hr_secondment_logs`：外派计划、派出 / 派驻 / 派返 / 变更日志
- `hr_contract_templates`、`hr_contracts`：合同模板与劳动合同 / 非雇员协议 / 附属协议（签署、变更、续签、终止、电子签署）
- `hr_offboarding`：离职申请、审批、交接、访谈、离职证明、指引与完成
- `hr_self_service_requests`：员工自助申请（转正 / 调动 / 离职 / 信息变更）与审批
- `hr_employee_info_changes`：员工信息变更申请与审批
- `hr_employment_changes`：全流程人事变动事务（入职、转正、调配、外派、合同、离职、信息变更）
- `hr_blacklist`：招聘黑名单
- `hr_risk_events`：用工风险事件（合规 / 隐私 / 黑名单 / 事务预警）
- `hr_basic_configs`：人事业务基础配置（人事管理组织、法律实体、用人单位、用工关系、任职状态、国家地区、员工组、多视图方案、采集配置、电子签署服务）

### 2. 员工档案扩展

`employees` 幂等新增：`org_id`、`employment_type`、`employment_status`、`assignment_type`、`assignment_status`、`legal_entity_id`、`employer_unit_id`、`employee_group`、`nationality`、`work_location`、`probation_end_date`、`regularization_date`、`leave_date`、`leave_reason`、`contract_start`、`contract_no`、`contract_status`、`education`、`marital_status`、`bank_account`、`emergency_contact_phone`。

---

## 三、权限与多组织隔离

- **管理接口**：按模块要求 `hr` 或 `hr.<module>`（`modulePermission(moduleKey)`），例如 `hr.onboarding` 只能访问入职模块；父级 `hr` 覆盖全部子模块，子级不反向覆盖父级；普通员工访问管理接口返回 403。
- **自助服务**：`/self-service/summary`、`/self-service/requests`、提交与撤回登录即可访问；审批 / 驳回要求 `hr` 或 `hr.self_service`；HR 可通过 `?all=1` 查看全部申请。
- **组织隔离**：所有核心人力数据带 `org_id`，按 `X-Org-Id` 组织上下文过滤与写入；华东分公司默认无核心人力数据。
- **分片键**：`hr_employment_changes` 写入 `shard_key = org_id:YYYY-MM`，并建 `(org_id, shard_key, created_at)` 索引；旧库幂等补列并回填。
- **事务边界**：非 GET 请求由 `wrap` 使用 `db.transaction` 包裹，任一步抛错整体回滚；审计日志在事务外执行。
- **前端**：`/hr-suite` 对所有登录用户开放；侧边栏「核心人力云」一级入口进入独立云导航页，功能卡片按 `hr.<module>` 过滤，普通员工仅看到「自助服务中心」；模块页提供「返回导航」。
- **兼容**：保留既有 `/api/hr/*` 与前端 `/hr`「人力资源」页面，不破坏原有员工档案、招聘、候选人、绩效与培训功能；旧 `/hr` 入口只对拥有父级 `hr` 菜单的用户显示。

---

## 四、演示数据

首次启动由 `server/src/database/seed-core-hr.js` 写入（在组织发展云种子之后）：

| 数据            |                                   数量 |
| --------------- | -------------------------------------: |
| 员工档案        | 11（新增实习生、非雇员、离职员工各 1） |
| 入职记录        |                                      5 |
| 试用期记录      |                                      4 |
| 调配记录        |                                      4 |
| 外派记录 / 日志 |                                  3 / 6 |
| 合同模板 / 合同 |                                 5 / 11 |
| 离职记录        |                                      3 |
| 自助申请        |                                      5 |
| 信息变更        |                                      2 |
| 黑名单          |                                      2 |
| 风险事件        |                                      5 |
| 基础配置        |                                     39 |
| 人事变动事务    |                                     31 |

既有 8 名员工扩展了用工类型、用工状态、任职类型、法人主体、工作地点、合同与学历等字段，并按邮箱关联用户账号，用于自助服务中心演示。

---

## 五、前端体验

- 新增 `/hr-suite` 页面与「核心人力云」一级入口；`/hr-suite` 使用 `CloudHub` 展示 12 个模块卡片（员工全生命周期 / 人员与自助 / 分析与风控），按 `hr.<module>` 过滤；点击卡片进入 `/hr-suite/:moduleId` 模块页，模块页使用 `CloudWorkspace` 壳并提供「返回导航」，兼容旧 `?module=` 链接；无权限模块展示空态。
- 子模块位于 `client/src/pages/core-hr/`，复用财务云 `fs-` 设计 token 与公共组件，新增 `chr-` 样式命名空间。
- 人事工作台：8 张 KPI、HR 智能助手待办卡片（可跳转模块）、团队成员、部门报到接收、近期人事变动。
- 入职 / 试用 / 调配 / 外派 / 合同 / 离职：列表筛选、新建 / 编辑弹窗、按状态渲染操作按钮、详情与日志弹窗。
- 人员信息：人员列表分页与筛选、花名册与多视图、信息采集、信息变更审批、人员详情（合同与变动记录）。
- 自助服务中心：员工卡片、申请统计、四类申请入口、我的申请 / 全部申请、撤回 / 审批 / 驳回。
- 分析洞察：人员结构（部门 / 用工类型 / 状态 / 性别 / 司龄 / 年龄）、人员流动（近 6 个月趋势与汇总）、人员流失（离职率、部门离职率、原因分布、流失预警）。
- 用工风控：风险类型分布、风险事件列表与处理、黑名单管理。
- 基础服务：基础配置 CRUD 与业务输出模块卡片。
- 支持暗色模式与移动端，弹窗支持 Esc / 遮罩关闭。

---

## 六、验证记录

| 层级   | 新增 / 更新                 | 覆盖点                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ------ | --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 后端   | `core-hr.test.js`（120 例） | 权限 401/403、v1 路径、组织隔离、工作台、入职全流程、试用转正 / 延长 / 问询 / 终止、调配审批 / 完成 / 驳回 / 删除、外派派出 / 派驻 / 变更 / 派返 / 日志、合同签署 / 变更 / 续签 / 电子签 / 终止与模板 CRUD、离职审批 / 交接 / 访谈 / 证明 / 指引 / 完成、人员分页 / 花名册 / 视图 / 详情 / 创建 / 更新 / 采集、信息变更审批 / 驳回、自助四类申请提交 / 撤回 / 审批 / 驳回、分析洞察三接口、风险事件与黑名单、基础配置 CRUD 与业务输出 |
| 前端   | `CoreHR.test.jsx`（16 例）  | 12 模块渲染与工作台、部门报到接收、入职新增与预约、转正、调配审批与完成、外派派出 / 日志 / 派返、合同签署 / 续签 / 模板新增、离职审批与完成、人员新增与信息变更审批、自助申请提交与审批、分析洞察三标签、风险处理与黑名单、基础配置与业务输出、细粒度 `hr.onboarding` 模块过滤、`hr.self_service` 审批视图、普通员工仅见自助服务                                                                                                      |
| 端到端 | Playwright                  | 登录 → 核心人力云 12 模块逐一切换 → 自助申请弹窗 → 暗色模式 → 移动端 → 普通员工仅见自助服务中心；控制台 0 error、接口 0 4xx/5xx、移动端无横向溢出                                                                                                                                                                                                                                                                                     |

**全量回归**：后端 34 套件 **661 passed + 3 todo**（行覆盖率 87.98%）；前端 40 文件 **269 passed**（行覆盖率 60.32%）；生产构建与前后端 ESLint 通过。

截图见 `docs/images/core-hr-*.png`：工作台、入职管理、劳动合同、自助服务中心、分析洞察、用工风控、暗色模式、移动端与普通员工自助服务。

---

## 七、后续可扩展

- 入职电子offer与背景调查、入职材料附件上传
- 合同到期自动提醒与批量续签、电子签第三方服务对接
- 外派补贴与薪酬核算联动、外派成本分摊
- 人员结构 / 流动 / 流失趋势图表与导出
- 用工合规规则可配置化与风险自动处置建议
- 与组织发展云编制、岗位、矩阵任职的深度联动
