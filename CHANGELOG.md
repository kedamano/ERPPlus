# 变更日志

本文件记录 ERPPlus 的重要变更，格式遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本号遵循 [SemVer](https://semver.org/lang/zh-CN/)。

## [Unreleased]

### Added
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
- 全局错误中间件、参数校验、限流、认证/授权失败响应均输出错误码
- 业务页的 `alert`/`prompt` 替换为 Toast 与弹窗内联校验，错误提示样式统一
- 行尾一次性 renormalize，消除历史 CRLF 造成的 diff 噪声

### Fixed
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
