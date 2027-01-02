# 组织发展云：集团组织与矩阵管理

> 目标：参考金蝶「组织发展云业务蓝图整体规划」，把 ERPPlus 的组织管理从单层部门表升级为集团级、矩阵式的组织发展平台，覆盖行政组织、项目团队、工作组、编制管控、岗位设置、职位体系、样板间、矩阵管理、洞察对标、业务协同与三类工作台。

---

## 一、蓝图能力映射

| 蓝图能力                 | ERPPlus 模块             | 前端入口                                                 | 后端接口                                                                                              |
| ------------------------ | ------------------------ | -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| 组织架构 / 行政组织      | 01 组织架构、02 行政组织 | `/org-dev/overview`、`/org-dev/admin`（兼容 `?module=`） | `GET /api/org-dev/units?unit_type=admin`、`GET /api/org-dev/org-chart`、`GET /api/organizations/tree` |
| 项目团队                 | 03 项目团队              | `?module=project`                                        | `GET/POST/PUT/DELETE /api/org-dev/units`（`unit_type=project`）                                       |
| 工作组                   | 04 工作组                | `?module=team`                                           | `GET/POST/PUT/DELETE /api/org-dev/units`（`unit_type=team`）                                          |
| 编制管控                 | 05 编制管控              | `?module=headcount`                                      | `/api/org-dev/headcount/plans`、`/usage`、`/rules`、`/overview`                                       |
| 岗位设置                 | 06 岗位设置              | `?module=positions`                                      | `/api/org-dev/positions`、`/positions/reporting-tree`                                                 |
| 职位体系                 | 07 职位体系              | `?module=job-system`                                     | `/api/org-dev/job-systems`、`/job-positions`、`/standard-positions`                                   |
| 样板间                   | 08 样板间                | `?module=templates`                                      | `/api/org-dev/templates`、`/templates/usage`、`/templates/:id/apply`                                  |
| 矩阵管理                 | 09 矩阵管理              | `?module=matrix`                                         | `/api/org-dev/matrix/assignments`、`/relations`、`/overview`、`/conflicts`、`/graph`                  |
| 洞察对标 / 外部服务      | 10 洞察对标              | `?module=insights`                                       | `/api/org-dev/insights`、`/external/benchmarks`、`/external/diagnostics`                              |
| 业务协同 / 数据服务      | 11 业务协同              | `?module=collaboration`                                  | `/api/org-dev/collaboration`、`/services`                                                             |
| HRBP / 经理人 / 自助门户 | 12 工作台                | `?module=workspace`                                      | `/api/org-dev/workspace/hrbp`、`/workspace/manager`、`/search`                                        |

所有接口同时支持 `/api/v1/org-dev/*` 兼容路径。

---

## 二、数据模型

### 1. 集团组织层级（`organizations` 扩展）

在既有 `organizations` 表上幂等新增：

- `parent_id`：上级组织，形成集团 → 区域公司 → 分公司 → 部门层级
- `org_type`：`group / company / branch / department`
- `level`、`path`：层级与物化路径，创建 / 移动时自动维护
- `leader_id`：组织负责人
- `effective_from`、`effective_to`：生效区间
- `sort_order`、`description`：排序与说明

接口：`GET /api/organizations`（含 `leader_name`、`parent_name`、`children_count`）、`GET /api/organizations/tree`、`GET /api/organizations/:id`、`POST/PUT /api/organizations`。

### 2. 组织单元（`org_units`）

统一承载行政组织、项目团队与工作组：

- `unit_type`：`group / company / branch / department / project / team`
- `parent_id`、`level`、`path`、`sort_order`、`leader_id`、`cost_center`
- `legal_entity_id`、`department_id`：关联法人主体与部门
- `status`、`effective_from`、`effective_to`、`description`

支持组织树、组织架构图、停用 / 启用、删除约束（存在下级 / 岗位 / 任职 / 编制计划时禁止删除）、变更历史与回溯。

组织架构页（`/org-dev/overview`）采用「左侧组织树 + 右侧组织信息与数据表格」双栏布局：

- 左侧组织树默认选中集团根节点并展开前两级，支持按名称 / 编码搜索并高亮匹配、展开 / 收起全部、单节点折叠、折叠为侧边栏、拖拽调整宽度与刷新；点击节点切换右侧数据。
- 右侧顶部展示当前组织路径、类型、状态、编码、负责人、直属下级与编制概览，提供查看详情、编辑组织与更多操作；下方标签页包含下级组织、岗位信息、任职人员、编制信息、组织架构图与变更记录。
- 下级组织表格支持名称 / 编码搜索、类型与状态筛选、包含所有下级、排序、列设置、列宽拖拽、分页与刷新；直属下级数量可定位到左侧组织树。
- 组织架构图收纳到「组织架构图」标签页，保留紧凑纵向层级树、搜索、展开 / 收起全部、单节点折叠、缩放（70%–130%）与点击节点查看详情。
- 组织详情、健康预警、新增 / 编辑组织使用抽屉承载；停用 / 启用 / 删除 / 调整上级与历史回溯按 `org_dev.<module>` 权限展示；移动端自动单列且无横向溢出。

### 3. 职位体系与岗位

- `job_systems`：多套职位体系（管理 / 专业 / 操作序列），支持默认体系
- `job_positions`：职位、职级、所属体系
- `standard_positions`：集团标准岗位画像（类别、职级、说明）
- `positions`：实际岗位，关联组织单元、职位、汇报岗位与岗位编制；支持汇报关系树、停用启用、历史回溯

### 4. 编制管控

- `headcount_plans`：年度计划 / 批准编制、状态（草稿 / 已审批）、备注
- `headcount_rules`：总量控制策略与特殊占编规则，条件以 JSON 保存
- 使用情况按 `employee_org_assignments` 中 `status='active' AND counts_headcount=1` 统计
- 超编组织自动进入预警与矩阵冲突检测

### 5. 矩阵管理

- `employee_org_assignments`：同一人员可多组织单元任职
  - `assignment_type`：`admin / project / team / function`
  - `is_primary`：主岗唯一，设置新主岗自动取消旧主岗
  - `allocation_pct`：分配比例，跨任职累计
  - `counts_headcount`：是否占用组织编制
  - `reporting_to_user_id`、`matrix_line`、`start_date / end_date`、`status`
- `matrix_relations`：实线 / 虚线 / 职能 / 项目汇报线
- 冲突检测：多主岗、分配超 100%、缺主岗、自汇报、循环汇报、编制超编
- 矩阵图谱：组织单元与人员节点、任职与汇报边

### 6. 样板间与历史

- `org_templates`：组织 / 岗位模板，`payload_json` 保存组织树与岗位配置
- `org_template_usages`：应用记录（创建组织数、岗位数、操作人）
- `org_change_logs`：组织单元、岗位、职位、编制计划、模板的变更轨迹；`POST /api/org-dev/history/:logId/restore` 支持回溯到历史版本

---

## 三、权限与多组织隔离

- **读接口**：要求 `system`、`org_dev` 或对应 `org_dev.<module>`；跨模块共享的 `/units`、`/positions`、`/job-positions`、`/insights` 允许任一 `org_dev.*` 读取；普通员工返回 403。
- **写接口**：要求 `system`、`org_dev` 或对应 `org_dev.<module>`；组织单元按 `unit_type` 映射 `admin` / `project` / `team`，历史回溯按实体类型映射模块；普通员工写入返回 403。
- **组织隔离**：组织单元、编制计划、任职、汇报关系、模板、变更历史均带 `org_id`；总部与华东分公司各自维护自己的组织发展数据。
- **分片键**：`org_change_logs` 写入 `shard_key = org_id:YYYY-MM`，并建 `(org_id, shard_key, created_at)` 索引；旧库幂等补列并回填。
- **事务边界**：非 GET 请求由 `wrap` 使用 `db.transaction` 包裹，任一步抛错整体回滚；审计日志在事务外执行。
- **前端**：`/org-dev` 路由与「组织发展云」一级入口按 `org_dev` 或子菜单授权；写操作按钮通过 `useCanManage(moduleKey)` 按当前模块 `org_dev.<module>` 展示；云导航页与模块按 `org_dev.<module>` 过滤。

---

## 四、演示数据

首次启动自动写入（`server/src/database/seed-org-dev.js`）：

| 数据         |                   数量 |
| ------------ | ---------------------: |
| 组织单元     | 21（总部 16 + 华东 5） |
| 职位体系     |                      4 |
| 职位         |                     11 |
| 标准岗位     |                      5 |
| 岗位         |                     11 |
| 编制计划     |                     21 |
| 编制规则     |                      5 |
| 矩阵任职     | 17（总部 14 + 华东 3） |
| 矩阵汇报关系 |                      9 |
| 样板间模板   |                      4 |
| 模板使用记录 |                      7 |
| 变更历史     |                     67 |

演示数据中每人分配比例合计为 100%，总部矩阵冲突为 0；组织诊断得分 83（B），仅保留岗位空缺、层级偏深与双线汇报等改进项。

---

## 五、前端体验

- 新增 `client/src/pages/OrgDevelopment.jsx` 与 `client/src/pages/org-dev/*` 子模块，复用财务云的 `fs-` 设计 token 与公共组件，新增 `od-` 样式命名空间。
- `/org-dev` 使用 `CloudHub` 展示 12 个模块卡片（组织与岗位 / 编制与矩阵 / 模板与洞察），按 `org_dev.<module>` 过滤；点击卡片进入 `/org-dev/:moduleId` 模块页，模块页使用 `CloudWorkspace` 壳并提供「返回导航」，兼容旧 `?module=` 深链。
- 组织架构页采用左侧组织树 + 右侧数据表格双栏布局：组织树搜索高亮、展开 / 收起、折叠与宽度拖拽；右侧组织信息、标签页（下级组织 / 岗位信息 / 任职人员 / 编制信息 / 组织架构图 / 变更记录）、表格筛选 / 排序 / 列设置 / 列宽拖拽 / 分页、详情 / 健康预警 / 表单抽屉；组织架构图保留搜索、折叠、缩放、编制进度与岗位标签。岗位汇报树、矩阵图谱（SVG 双列布局）、冲突卡片、对标表、诊断建议、服务调用 JSON 预览、自助搜索分组结果保持不变。
- 支持暗色模式与移动端；所有页面无横向溢出。

---

## 六、验证记录

| 层级                               | 结果                                                                                                                                                                                                                                                                                       |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 后端单测 `org-dev.test.js`         | 44 passed                                                                                                                                                                                                                                                                                  |
| 后端全量                           | 40 套件 **729 passed + 3 todo**                                                                                                                                                                                                                                                            |
| 前端单测 `OrgDevelopment.test.jsx` | 12 passed                                                                                                                                                                                                                                                                                  |
| 前端全量                           | 43 文件 **286 passed**                                                                                                                                                                                                                                                                     |
| 前端构建 / lint                    | 构建通过，ESLint 0 error                                                                                                                                                                                                                                                                   |
| Playwright                         | 12 模块切换、组织架构页双栏布局（组织树搜索 / 展开 / 折叠 / 拖拽、表格筛选 / 排序 / 列设置 / 分页、详情 / 健康预警 / 表单抽屉、历史回溯）、行政组织新增 / 删除、编制计划审批、矩阵任职与冲突、样板间应用弹窗、自助搜索、服务调用、暗色模式、移动端；0 console error、0 4xx/5xx、无横向溢出 |

截图：

- `docs/images/org-dev.png`：组织发展云总览
- `docs/images/org-dev-matrix.png`：矩阵总览
- `docs/images/org-dev-graph.png`：矩阵关系图谱
- `docs/images/org-dev-dark.png`：暗色模式
- `docs/images/org-dev-mobile.png`：移动端
- `docs/images/org-chart-overview.png`：组织架构图优化后总览
- `docs/images/org-chart-section.png`：组织架构图（搜索 / 折叠 / 缩放 / 编制进度）
- `docs/images/org-chart-mobile.png`：组织架构图移动端

---

## 七、后续扩展

- 读写权限分离：当前 `org_dev.<module>` 同时覆盖读写，后续可拆分只读 / 写权限（如 `org_dev.<module>.read` / `.write`）。
- 组织变更审批流与生效日期调度。
- 更多行业对标模板与自定义诊断规则。
- 组织发展数据接入 AI 洞察与自然语言取数。
