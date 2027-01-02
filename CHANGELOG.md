# 变更日志

本文件记录 ERPPlus 的重要变更，格式遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本号遵循 [SemVer](https://semver.org/lang/zh-CN/)。

## [Unreleased]

### Changed

- **列表筛选下沉服务端**：用户（部门含下级）、库存（低库存 / 关键词 / 类别）、采购订单（单号 / 供应商）与财务（应收状态 / 过期、应收单据关键词 / 账龄 / 最低未收金额、报销状态 / 关键词、预算关键词）的筛选从「仅过滤已加载页」改为服务端过滤并参与分页总数；财务报表（资产负债表 / 利润表 / 现金流量表 / 汇总 / 自定义报表）支持按组织与报告币种折算展示（`currency` 参数，未知币种返回 400）。
- **滚动位置恢复**：新增 `useScrollRestore`，按「组织 + 路径」在 `sessionStorage` 记录并恢复滚动位置，返回顶部时清除记录。
- **请求可取消**：`client/src/utils/api.js` 支持 `config.signal` 中止真实请求（`ERR_CANCELED`）；财务套件 `useLoad` 在依赖变化或卸载时中止旧请求，避免竞态覆盖。
- **组织架构默认地址简化**：`/org-dev/overview` 默认根节点不再自动写入 `?unit=` 参数。
- **组织架构页双栏重构**：`/org-dev/overview` 改为「左侧可拖拽组织树 + 右侧组织信息与数据表格」布局；默认选中集团根节点并展开前两级；组织树支持搜索高亮、展开 / 收起、折叠与宽度拖拽；右侧提供下级组织 / 岗位信息 / 任职人员 / 编制信息 / 组织架构图 / 变更记录标签页，表格支持筛选、排序、列设置、列宽拖拽、分页与包含所有下级；新增组织详情、健康预警、新增 / 编辑组织抽屉；组织架构图收纳到标签页；保留权限、历史回溯与暗黑模式。
- **组织发展云模块级写权限**：写接口从父级 `org_dev` 细化为 `org_dev.<module>`；组织单元按 `unit_type` 映射 `admin` / `project` / `team`，历史回溯按实体类型映射模块；前端 `useCanManage(moduleKey)` 按当前模块展示写操作按钮。
- **云产品导航重构**：移除侧边栏二级菜单与云工作区左侧模块导航，改为「一级侧边栏 + 独立云导航页 + 模块页」；新增 `CloudHub` 导航页与 `cloudRoute` 路由解析，模块页保留「返回导航」并兼容旧 `?module=` 链接；清理旧导航 CSS。
- **README 精简**：README 从 506 行精简到 207 行，更新当前界面截图与 GitHub About 描述。

### Fixed

- **权限与数据隔离加固**：AI / BI / Dashboard 权限与数据范围裁剪、组织详情授权、自审批拦截、用户与角色提权防护、生产与物流库存闭环；组织发展云读接口按 `org_dev.<module>` 授权，普通员工读取返回 403；新增 `security-hardening.test.js`。
- **CI 修复**：共享依赖解析回退到 `server/node_modules`，共享数据库复用单体连接；Jest 测试库按 worker + 测试文件隔离；补充用户角色与部门管理测试，`users.router.js` 行覆盖率提升到 93.71%；修复依赖审计并升级 `react-router-dom` 到 7.18.8。

### Added

- **组织架构图优化**：`/org-dev?module=overview` 的组织架构图改为紧凑纵向层级树，节点展示组织类型、负责人、岗位数、编制进度与岗位标签；新增组织搜索、展开 / 收起全部、单节点折叠、70%–130% 缩放与点击节点查看详情；移动端自动单列且无横向溢出。
- **生产级加固**：
  - **请求追踪与日志脱敏**：新增 `requestContext` 中间件，响应携带 `X-Request-Id` 并写入 `api_logs` / `audit_logs` / `login_logs`；新增 `utils/redact.js` 递归脱敏密码、token、密钥、证件号与银行卡，URL 查询串 token 同样脱敏；生产控制台输出 JSON。
  - **健康检查与优雅关闭**：新增 `/health/live`、`/health/ready`（校验数据库与 schema），保留 `/health`；SIGTERM/SIGINT 优雅关闭 HTTP、Webhook worker 与数据库；限制请求/头部/keep-alive 超时；支持 `TRUST_PROXY` 与 `METRICS_TOKEN`。
  - **账户安全**：连续登录失败锁定（默认 5 次 / 15 分钟，可配置），登录日志记录锁定原因；修改密码要求至少 8 位且包含字母与数字并写审计；登录/刷新/改密错误不再泄露内部异常；用户、角色、部门变更接入审计日志。
  - **Webhook 可靠性**：投递记录先落库（outbox），失败指数退避最多 3 次，超限进入 `dead_letter`；新增 `POST /api/webhooks/:id/deliveries/:deliveryId/replay` 人工重放与投递状态筛选；生产默认禁止内网/本机/云元数据地址且不跟随重定向。
  - **数据库与备份**：SQLite 增加 `busy_timeout=5s`、`synchronous=NORMAL`；新增 `utils/backup.js` 与 `npm run backup` / `npm run restore`，在线备份后执行 `PRAGMA integrity_check`，恢复前自动生成 pre-restore 安全备份。
  - **测试与文档**：新增 `production-hardening.test.js`、`auth-lockout.test.js`、`webhook-reliability.test.js`、`backup.test.js`；更新 `docs/deployment.md` 与 README 生产基线。
- **统一前端控件体系**：新增 `client/src/components/ui/FormControls.jsx` 与 `controls.css`，提供 `FormField`、`TextInput`、`NumberInput`、`TextArea`、`SelectInput`、`SearchInput`、`MasterDataSelect`、`AttachmentPanel`、`Toolbar`；全站 41 个页面 / 组件中的 522 个原生输入、下拉与文本域迁移到统一组件，统一高度、圆角、焦点环、禁用态、暗色 token 与移动端单列布局。
  - **搜索框**：接入 CRM、库存、销售、HR、项目、系统配置、操作日志、用户与三大云列表，支持搜索图标、清空、回车确认与 Esc。
  - **基础资料选择**：`MasterDataSelect` 接入应付供应商、应收客户、合同员工、入职部门、组织上级与负责人，支持搜索、键盘上下 / 回车 / Esc、清空、空态与加载态。
  - **附件面板**：`AttachmentPanel` 接入 AI 单据识别与批量导入，支持点击 / 拖拽上传、大小与数量校验、图片预览与移除，并保留既有 `input[type=file]` 测试契约。
  - **测试与文档**：新增 `FormControls.test.jsx`（7 例）；`docs/cloud-architecture.md` 增加「统一控件」章节与 `controls-*.png` 截图。
- **云产品架构升级（财务云 / 组织发展云 / 核心人力云）**：
  - **二级 / 三级菜单**：侧边栏新增财务云 10 项、组织发展云 12 项、核心人力云 12 项二级菜单；云页面改用 `CloudWorkspace` 左侧分组模块导航（三级导航），模块内保留标签页；面包屑与命令面板同步子模块标题。
  - **模块级权限**：`finance.<module>` / `hr.<module>` / `org_dev.<module>`；父级 `finance` / `hr` / `org_dev` 覆盖子级，子级不反向覆盖父级；新增 `requireAnyPermission`、`hasMenuOrChildAccess`；旧 `/finance`、`/hr` 入口只对父级授权用户显示。
  - **前端模块过滤**：三个云页面按权限过滤模块、分组与头部徽标；URL `?module=` 无权限时自动回退到首个可用模块；普通员工仍只看到核心人力云自助服务中心。
  - **分库分表设计**：新增 `server/src/database/sharding.js`（`SHARD_POLICY`、`buildShardKey`、`parseShardKey`、`resolveShard`、`hashTenant`、`shardTableName`）；`hr_employment_changes` 与 `org_change_logs` 写入 `shard_key = org_id:YYYY-MM` 并建分片索引；旧库幂等补列与回填；三大云补建租户 + 状态 + 时间/到期日复合索引。
  - **事务边界**：财务云、组织发展云、核心人力云 `wrap` 对非 GET 请求统一使用 `db.transaction`，任一步抛错整体回滚；审计日志保持在事务外。
  - **演示角色**：新增财务总账专员（`finance.gl`）、核心人力专员（`hr.onboarding` / `hr.probation` / `hr.people`）、组织发展管理员（`org_dev`）。
  - **测试**：新增 `cloud-architecture.test.js`（分片键、父子权限/菜单、事务回滚、分片键落库）；`permissions.test.js` 增加细粒度 API 403；前端权限工具、Layout 二级菜单与三个云页面增加过滤断言。
  - **文档**：新增 `docs/cloud-architecture.md`，记录业务复杂度、分库分表迁移路径、权限矩阵、事务边界与测试策略。
- **财务云 10 大模块**：新增 30+ 张财务云数据表与演示数据，挂载 `/api/finance/*` 子路由并新增前端「财务云」页面（`/finance-suite`）与导航入口：
  - **01 总账**（`/api/finance/gl`）：会计期间结账/反结账、凭证模板 CRUD、凭证列表与过账、试算平衡表、明细账、总账汇总
  - **02 固定资产**（`/api/finance/assets`）：资产分类与卡片 CRUD、调拨、处置、按期间计提折旧（直线法/双倍余额递减）、折旧记录、变动记录与汇总
  - **03 财务报表**（`/api/finance/reports`）：资产负债表、利润表、现金流量表、自定义报表模板与计算、报表汇总
  - **04 共享任务中心 & 共享运营管理**（`/api/finance/shared-center`）：22 项共享运营能力（任务池、认领、分配、审批、退回、转派、完成、优先级、批量处理、轨迹、备注、附件、服务目录、知识库、质量抽检、路由规则、超时预警、工作量、来源追溯、SLA、运营看板、绩效分析）
  - **05 数字员工管理平台**（`/api/finance/digital-employees`）：数字员工 CRUD、状态切换、任务执行、任务与日志查询、绩效统计
  - **06 存货核算**（`/api/finance/inventory-accounting`）：移动加权平均成本记录、按期间计算、成本调整/跌价准备审批、存货估值与汇总
  - **07 费用核算**（`/api/finance/expenses`）：报销单与明细、提交/审批/退回/付款（可联动出纳流水）、部门预算控制、费用分摊、多币种折算
  - **08 应付管理**（`/api/finance/ap`）：应付单据、付款单与自动/指定核销、供应商对账、账龄分析与汇总
  - **09 应收管理**（`/api/finance/ar`）：应收单据、收款单与自动/指定核销、催收跟进、客户对账、坏账核销、账龄分析与汇总
  - **10 出纳**（`/api/finance/cash`）：资金账户、收支流水（自动更新余额）、银行对账、票据管理、资金汇总
  - 全部财务云接口沿用 `authenticate + requirePermission('finance') + orgContext`，按当前组织隔离；金额支持多币种与本位币折算；写操作写审计日志
- **组织发展云（集团组织 + 矩阵管理）**：参考金蝶组织发展云蓝图，新增 12 张组织发展数据表与演示数据，挂载 `/api/org-dev/*` 子路由并新增前端「组织发展云」页面（`/org-dev`）与导航入口：
  - **组织架构 / 行政组织 / 项目团队 / 工作组**：`organizations` 扩展 `parent_id`、`org_type`、`level`、`path`、`leader_id`、`effective_from`、`effective_to`、`sort_order`、`description`；`GET /api/organizations/tree`、`GET /api/organizations/:id`；`org_units` 统一承载集团 / 公司 / 分公司 / 部门 / 项目团队 / 工作组，支持组织树、架构图、停用启用、删除约束、历史与回溯
  - **编制管控**：`headcount_plans` 年度计划、`headcount_rules` 总量控制与特殊占编规则、`GET /api/org-dev/headcount/usage` 使用情况、审批与超编预警
  - **岗位设置 / 职位体系**：`job_systems`、`job_positions`、`standard_positions`、`positions` 及汇报关系树、禁用启用、历史回溯
  - **矩阵管理**：`employee_org_assignments` 多组织单元任职（主岗唯一、分配比例、占编标记、汇报对象）、`matrix_relations` 实线 / 虚线 / 职能 / 项目汇报；`GET /api/org-dev/matrix/conflicts` 检测多主岗、分配超 100%、缺主岗、自汇报、循环汇报与编制超编；`GET /api/org-dev/matrix/graph` 输出矩阵图谱
  - **样板间**：`org_templates` 组织 / 岗位模板与 `org_template_usages` 使用记录，`POST /api/org-dev/templates/:id/apply` 一键复制组织与岗位
  - **洞察对标 / 业务协同 / 工作台**：组织洞察、行业对标、组织诊断、全文搜索、HRBP 工作台、经理人工作台、业务协同、6 项数据服务与 2 项外部服务
  - 读接口登录即可访问，写接口要求 `system` 权限；所有数据按 `X-Org-Id` 组织上下文隔离
- **核心人力云（12 大模块）**：参考金蝶「核心人力云产品规划蓝图」，新增 14 张核心人力数据表与演示数据，挂载 `/api/core-hr/*` 子路由并新增前端「核心人力云」页面（`/hr-suite`）与导航入口：
  - **01 人事工作台**：HR 智能助手待办、团队成员、部门报到接收、近期人事变动
  - **02 入职管理**：候选人、入职预约、信息采集、资料审核、部门报到、入职指引、完成入职（自动创建员工档案与试用期）
  - **03 试用与转正**：试用期评估、转正问询与回复、延长试用期、转正办理、终止
  - **04 调配管理**：内部调配、跨公司调动、兼职调配、审批、驳回、完成生效
  - **05 外派管理**：外派计划、派出、派驻确认、信息变更、派返与全流程日志
  - **06 劳动合同**：劳动合同 / 非雇员协议 / 附属协议、签署、变更、续签、终止、电子签署与合同模板 CRUD
  - **07 离职管理**：离职申请、审批、工作交接、离职访谈、离职证明、离职指引、完成离职（同步更新员工与合同状态）
  - **08 人员信息**：员工档案、花名册、多视图方案、信息采集、信息变更申请与审批
  - **09 自助服务中心**：员工提交转正 / 调动 / 离职 / 信息变更申请、撤回与审批跟踪；HR 可查看全部申请并审批
  - **10 分析洞察**：人员结构、人员流动（近 6 个月）、人员流失（离职率、部门离职率、原因分布与流失预警）
  - **11 用工风控**：用工合规、数据隐私、黑名单、事务预警；自动识别合同到期、试用期到期、申请积压与黑名单命中
  - **12 基础服务**：人事管理组织、法律实体、用人单位、用工关系、任职状态、国家地区、员工组、多视图方案、采集配置与电子签署服务配置，以及业务输出
  - 管理接口要求 `hr` 权限，自助申请登录即可访问、审批要求 `hr` 权限；所有数据按 `X-Org-Id` 组织隔离；保留既有 `/api/hr/*` 与 `/hr` 页面兼容
- **多组织与多币种**：新增 `organizations` / `user_organizations` / `currencies` 表与 `org_id`、`currency`、`exchange_rate`、`base_total` 迁移；`GET/POST/PUT /api/organizations`、`GET /api/currencies`、`GET /api/currencies/convert`、`POST/PUT /api/currencies`；`X-Org-Id` 组织上下文中间件与成员授权；CRM/供应链/销售/财务/项目/工作台/经营洞察/商业智能 BI/全局搜索/CSV 导出/批量导入按组织隔离；发票、销售单、采购单支持多币种并按本位币汇总；顶栏组织切换器与「系统管理 → 组织与币种」页面；财务/销售/采购表单币种选择与本位币折算展示
- **AI 单据识别（OCR）**：`GET /api/ocr/status`、`POST /api/ocr/extract`；GLM-4V 抽取发票/采购单/销售单/收据字段（单据号、日期、对方单位、金额、税额、明细、置信度），校验图片 MIME 与魔数、限制 8MB、按单据类型校验模块权限、写审计日志并发布 `ocr.extracted` 事件；前端新增 `DocumentOcrModal` 与 `ocrMatch` 匹配工具，接入财务发票、采购订单、销售订单表单预填；命令面板与工作台新增「AI 单据识别」入口
- **洞察订阅与推送**：`insight_subscriptions` 表与 `GET/PUT /api/insights/subscription`、`POST /api/insights/subscription/digest`；新增高优先级洞察自动写入站内通知并发布 `insights.alert`，手动摘要发布 `insights.digest`；洞察页新增订阅卡片（开关 / 最低级别 / 立即推送摘要）
- **洞察历史与趋势**：`insight_snapshots` 每日快照（按用户隔离）、`GET /api/insights/history`、7 天分数变化、风险关闭率、已关闭/新增风险与维度变化；洞察页新增健康度趋势折线图
- **AI 行动中心**：`ai_actions` 表与 `GET/POST /api/insights/actions`、`POST /api/insights/actions/:id/approve|reject`；支持补货、应收催收、滞留订单跟进三类行动，审批后执行、通知相关角色、写审计日志并发布 `ai.action.*` 事件；补货卡片新增「提交审批」双通道
- **自然语言取数**：`POST /api/insights/query` 提供 12 个白名单查询模板（低库存、逾期应收、现金头寸、库存价值、产品销量、销售漏斗、Top 客户、客户区域、近 6 月收支、项目风险、部门人数、采购订单状态），按权限与数据范围隔离，返回摘要 + 表格 + 图表；洞察页新增自然语言取数面板
- **AI 经营洞察引擎**：`GET /api/insights` 输出六维健康度、风险/机会洞察、12 个月趋势与 3 个月线性回归预测、应收账龄、智能补货建议、项目风险雷达与组织效能，按模块权限与数据范围裁剪
- **AI 经营简报**：`POST /api/insights/brief`，配置 GLM 时由大模型润色，未配置或失败时回退规则版
- **洞察到行动**：`POST /api/insights/replenish` 按供应商把低库存建议一键生成 draft 采购单，支持幂等键与审计
- **全局搜索**：`GET /api/search` 跨 10 类实体检索，按权限与数据范围过滤，LIKE 通配符转义
- **命令面板（⌘K / Ctrl+K）**：页面导航、快捷操作、跨模块搜索与一键向 AI 提问
- **AI 副驾驶**：任意页面可唤起的侧边抽屉，自动携带当前页面上下文；无密钥时降级为本地经营洞察简报
- **AI 经营洞察页**（`/insights`）：健康度环、六维评分、洞察卡片、收支预测图、账龄分布、智能补货表、项目风险雷达、销售漏斗与组织效能
- `GET /api/ai/status`：返回 AI 服务是否已配置，供前端决定对话或降级
- 前端公共 UI 层：`DataTable`（分页/排序/权限列/三态）、`Modal`、`StateView`、`FieldValue` 掩码、`Toast` 与 `utils/feedback` 错误文案归一
- `useQueryState`：标签页、页码、筛选条件写入 URL，刷新与分享链接后保持原位置
- 销售订单、库存、财务、CRM 页面迁移到公共组件；财务应收/应付列表、付款弹窗、CRM 搜索与阶段筛选
- 幂等键中间件（`Idempotency-Key` 头）：发票创建/付款、凭证创建、采购下单/收货防重复提交；同键不同体返回 409
- 采购收货业务级幂等守卫：已收货订单重复置为 received 不再重复加库存
- 统一业务错误码：所有失败响应携带稳定 `code`（沿用 yudao 风格分段编号），前端可按码精确处理
- 前端写请求自动携带幂等键（axios 拦截器）
- `docs/deployment.md`：Docker / pm2 / systemd / Nginx / 备份恢复 / 升级 / 运维基线
- `CONTRIBUTING.md`、`.github/ISSUE_TEMPLATE/`、PR 模板
- `.gitattributes`：全仓文本统一 LF，Windows 批处理保留 CRLF

### Changed

- **生产运行基线**：API 响应默认 `Cache-Control: no-store`；错误响应携带 `requestId` 且生产环境隐藏内部 `detail`；API 日志跳过健康检查/指标/静态资源；Webhook 投递改为 outbox + 重试 worker；SQLite 连接启用写锁等待与 WAL 安全同步级别。
- **前端表单与筛选排版**：财务云、核心人力云、组织发展云及 CRM / 销售 / 库存 / 财务 / HR / 项目 / 用户 / 组织 / 公告 / 字典 / 分析等页面统一使用 `ui-field`、`ui-form-grid`、`ui-toolbar`、`ui-search` 布局；弹窗表单在移动端自动单列且无横向溢出。
- **三大云工作区**：财务云 / 组织发展云 / 核心人力云从单页卡片堆叠升级为 `CloudWorkspace` 分组模块导航；侧边栏二级菜单与云工作区三级导航联动；模块级权限与前端过滤、旧入口隔离、事务化写操作与分片键落库同步上线
- **财务云**：新增会计科目 1405 库存商品、1601 固定资产、1602 累计折旧、5001 实收资本、4103 本年利润、6602 管理费用、6603 财务费用；前端新增 `/finance-suite` 路由与「财务云」二级菜单，10 个模块在云工作区左侧分组导航中切换并支持暗色/移动端
- **核心人力云**：前端新增 `/hr-suite` 路由与「核心人力云」导航（所有登录用户可见），HR 看到 12 个模块卡片（人事工作台 / 入职管理 / 试用与转正 / 调配管理 / 外派管理 / 劳动合同 / 离职管理 / 人员信息 / 自助服务中心 / 分析洞察 / 用工风控 / 基础服务），普通员工仅看到自助服务中心；支持列表筛选、新建 / 编辑 / 详情 / 日志弹窗、按状态渲染操作、暗色模式与移动端；演示数据新增 3 名员工（实习生 / 非雇员 / 离职员工）并扩展既有员工用工与合同字段
- **组织发展云**：前端新增 `/org-dev` 路由与「组织发展云」导航（所有登录用户可见），12 个模块卡片切换（组织架构 / 行政组织 / 项目团队 / 工作组 / 编制管控 / 岗位设置 / 职位体系 / 样板间 / 矩阵管理 / 洞察对标 / 业务协同 / 工作台），支持组织树、架构图、汇报树、矩阵图谱、冲突检测、对标诊断、服务调用预览、自助搜索、暗色模式与移动端；演示数据新增 21 个组织单元、4 套职位体系、11 个职位、5 个标准岗位、11 个岗位、21 条编制计划、5 条编制规则、17 条矩阵任职、9 条汇报关系、4 个模板与 67 条变更历史
- **多组织与多币种**：默认组织为总部（`org-hq`）与华东分公司（`org-east`），管理员与张伟可切换；演示数据新增华东分公司客户/供应商/产品/项目与美元发票、美元销售订单；财务统计、工作台与洞察金额改为按本位币 `base_total` 汇总；前端金额统一通过 `utils/currency.js` 格式化
- **前端 UI 彻底重构**：参考 Linear / Vercel Geist / shadcn/ui，采用中性 zinc 表面 + 单一 indigo 强调色、Inter 字体栈、紧凑密度、细边框与统一圆角/阴影；重写全局 token、侧边栏/顶栏、工作台深色聚焦横幅、洞察页、登录页（深色 Linear 风格）、BI 与 AI 助手布局；统一标签页、表格、表单、按钮、徽标、弹窗、分页、空态/骨架屏与 Toast；支持 `:focus-visible` 与 `prefers-reduced-motion`
- 工作台改版：欢迎横幅、快捷入口、真实 KPI 副标题（移除硬编码假环比）、紧凑洞察面板与骨架屏
- 设计系统升级：全局 token、渐变侧边栏、毛玻璃顶栏、暗色模式与移动端适配；登录页品牌与角色快速填充
- 演示数据补齐发票、销售订单、库存流水、凭证、招聘职位与候选人，日期改为相对当前时间生成
- `better-sqlite3` 升级至 `^12.2.0`，支持 Node 20–24；`services/shared` 补齐依赖声明
- 测试数据库按 Jest worker 隔离（`test-<workerId>.db`），并行测试稳定
- 全局错误中间件、参数校验、限流、认证/授权失败响应均输出错误码
- 业务页的 `alert`/`prompt` 替换为 Toast 与弹窗内联校验，错误提示样式统一
- 行尾一次性 renormalize，消除历史 CRLF 造成的 diff 噪声

### Fixed

- 库存统计接口路径错误（`/api/inventory/inventory/stats`）导致统计卡片显示 `-`，现规范为 `/api/inventory/stats` 并保留旧路径兼容；补齐供应商数统计
- CRM 客户类型仅识别 `enterprise` 导致「大型企业/中型企业」全部显示为「个人」
- 系统日志页响应字段解析错误（`res.list` → `res.data`）导致列表始终为空；重写为 DataTable 并补齐审计日志演示数据
- HR 合同类型、财务科目类型（`revenue`）显示英文原值，现映射为中文
- AI 助手页被全局顶栏遮挡、页面高度溢出，现改为全宽布局
- 个人中心面包屑错误显示「工作台」；财务应收账款图标缺失
- 下拉选项请求 `limit=999` 超出分页校验上限导致 400，现统一为 100
- 洞察历史 `days` 过滤使用 SQLite UTC 日期，在跨日时段多返回一天，现改为本地日期计算
- 生产模式 SPA 回退中间件覆盖 `/health` 与 `/metrics`，导致健康检查返回 index.html
- 顶栏用户下拉菜单缺少默认隐藏样式，登录后始终展开
- 财务「应收账款 / 应付账款」标签页因接口键错配始终取不到发票列表
- 财务收支趋势在无数据时展示伪造的兜底曲线，现改为空态
- 库存产品/供应商搜索框输入后不触发列表刷新
- CRM 搜索每输入一个字符就发一次请求；服务工单的客户下拉只包含当前页客户

## [2.1.0] - 2026-12-05

### Added

- RBAC 授权体系：多角色（`user_roles`）、菜单权限、四档数据范围（all/dept_and_child/dept/self）、字段权限（敏感字段默认保护）
- 角色管理界面：功能权限/菜单/数据范围/字段授权矩阵编辑，用户多角色分配
- 数据范围落地到客户/线索/工单/项目/任务/员工/绩效/凭证/发票；CSV 导出同套过滤
- 授权内核 `services/shared/src/middleware/authz.js`（单体与微服务单一来源）
- `authz.test.js` 17 用例覆盖多角色并集、数据范围、字段脱敏与角色保护规则

### Changed

- 角色迁移改为缺省回填，不再每次启动覆盖管理员配置
- README 全面重写：业务价值、架构图、权限模型、部署与测试章节

### Fixed

- BI 测试改为自足数据，不再依赖其他套件遗留状态

## [2.0.1] - 2026-12-05

### Added

- AGPL-3.0 许可证
- 多阶段 Dockerfile、docker-compose（数据/上传/日志卷）、.dockerignore
- GitHub Actions CI（lint / 后端测试 / 前端测试+构建 / 依赖审计 / Docker 冒烟）与 Dependabot
- ESLint 9 flat config（前后端）+ husky/lint-staged/commitlint 提交门禁
- jest 覆盖率阈值（全局 lines 62，middleware/users/finance 80）

### Changed

- CORS 来源改为 `CORS_ORIGINS` 环境变量；生产模式 Express 托管前端静态文件
- 清理 21 处服务端死代码与 16 处客户端死代码；移除死依赖 morgan

### Security

- 根目录 `.env` 移出 git 追踪并补根级 ignore；本地 JWT_SECRET 轮换（历史值视为泄露）

## [2.0.0] - 2026-09-22

### Added

- 微服务架构实验（gateway / auth / system / erp / shared），参考 yudao-cloud
- 商业智能模块：多维分析、趋势、线性回归预测、自定义报表与 CSV 导出
- AI 助手增强：GLM 流式对话、多模态识图、文件上传、ERP 数据上下文、财务报表生成

## [1.1.0] - 2026-08-21

### Added

- 前端 Vitest 测试套件；后端 Jest 覆盖面扩展

## [1.0.1] - 2026-04-18

### Added

- 安全 Markdown 渲染（marked + DOMPurify）

### Changed

- 三阶段代码优化与安全加固：限流、审计日志、上传魔数校验、N+1 查询治理

## [1.0.0] - 2026-04-07

### Added

- 首版：HR / CRM / 供应链 / 财务 / 项目 / 工作台六大模块，JWT 认证与角色权限，SQLite 持久化，种子数据

[Unreleased]: https://github.com/kedamano/ERPPlus/compare/v2.1.0...HEAD
[2.1.0]: https://github.com/kedamano/ERPPlus/releases/tag/v2.1.0
[2.0.1]: https://github.com/kedamano/ERPPlus/releases/tag/v2.0.1
[2.0.0]: https://github.com/kedamano/ERPPlus/releases/tag/v2.0.0
[1.1.0]: https://github.com/kedamano/ERPPlus/releases/tag/v1.1.0
[1.0.1]: https://github.com/kedamano/ERPPlus/releases/tag/v1.0.1
[1.0.0]: https://github.com/kedamano/ERPPlus/releases/tag/v1.0.0
