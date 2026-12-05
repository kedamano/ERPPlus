## 动机

（这个 PR 解决什么问题？关联哪个 Issue？）

## 方案

（关键设计决策；涉及权限/资金/库存的路径请特别说明）

## 影响面

- [ ] 数据库 schema / 迁移
- [ ] 权限模型（permissions / menus / data_scope / fields）
- [ ] 对外 API 契约（响应结构 / 错误码）
- [ ] 前端交互
- [ ] 部署方式（Docker / 脚本 / 环境变量）

## 自检

- [ ] `npm run lint` 通过
- [ ] `npm --prefix server test` 通过（含覆盖率阈值）
- [ ] `npm --prefix client test` 通过
- [ ] `npm --prefix client run build` 通过
- [ ] 新增/修改行为已补测试（成功、校验失败、未认证、越权四类）
- [ ] 已更新 CHANGELOG.md 的 Unreleased 段
- [ ] 涉及共享逻辑的修改只发生在 services/shared/

## 测试证据

（粘贴关键用例输出或截图）
