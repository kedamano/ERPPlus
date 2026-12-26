# 部署指南

本文覆盖三种部署形态：**Docker（推荐）**、**Node 进程守护（pm2 / systemd）**、**开发模式**。所有形态共用同一套环境变量与数据目录约定。

---

## 0. 部署前检查清单

- [ ] 已生成强随机 `JWT_SECRET`（≥32 字符）：`node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`
- [ ] 已修改全部演示账号密码（`admin` 等 6 个账号默认 `Admin@123`）
- [ ] 生产环境设置 `NODE_ENV=production`（关闭 Swagger UI）
- [ ] 配置 `CORS_ORIGINS` 为真实前端域名（逗号分隔），不要保留 localhost
- [ ] 前置反向代理时设置 `TRUST_PROXY=1`，确保限流与审计拿到真实客户端 IP
- [ ] 设置 `METRICS_TOKEN` 保护 `/metrics`（或在反向代理层限制访问）
- [ ] 数据目录（`server/data`、`server/uploads`、`server/logs`）位于持久化磁盘并已纳入备份
- [ ] 配置每日备份任务（`npm --prefix server run backup`）并演练恢复
- [ ] 前置 HTTPS 反向代理（Nginx / Caddy / 云 LB），后端只监听内网
- [ ] 不要在生产环境设置 `WEBHOOK_ALLOW_PRIVATE=true`（默认禁止 Webhook 指向内网/本机）
- [ ] 如启用 AI 助手，评估业务数据外发至智谱 GLM 的合规性

---

## 1. Docker 部署（推荐）

### 1.1 准备

```bash
git clone https://github.com/kedamano/ERPPlus.git
cd ERPPlus
cp server/.env.example .env
# 编辑 .env：填写 JWT_SECRET、CORS_ORIGINS、可选 GLM_API_KEY
```

### 1.2 启动

```bash
docker compose up -d --build
docker compose ps          # 确认 healthy
docker compose logs -f erpplus
```

访问 `http://<host>:3001`。生产模式下单容器同时提供 API 与前端静态文件（`NODE_ENV=production` 时 Express 托管 `client/dist` 并做 SPA 回退）。

### 1.3 数据持久化

compose 已声明三个命名卷：

| 卷                | 容器内路径            | 内容                    |
| ----------------- | --------------------- | ----------------------- |
| `erpplus-data`    | `/app/server/data`    | SQLite 主库（WAL）      |
| `erpplus-uploads` | `/app/server/uploads` | AI 上传文件             |
| `erpplus-logs`    | `/app/server/logs`    | 按天轮转的应用/错误日志 |

### 1.4 备份与恢复

备份脚本使用 better-sqlite3 在线 backup API，可在服务运行中执行；备份完成后自动做 `PRAGMA integrity_check`，默认保留最近 14 份。

```bash
# 宿主机 / Node 部署
npm --prefix server run backup -- --keep 14
npm --prefix server run restore -- --file server/data/backups/erp-YYYYMMDD-HHmmss-SSS.db

# Docker 部署
docker compose exec erpplus node scripts/backup.js --keep 14
docker compose cp erpplus:/app/server/data/backups ./backups
# 恢复：停服 → 挂载备份目录执行恢复（脚本会自动生成 pre-restore 安全备份）→ 起服
docker compose down
docker compose run --rm -v "$(pwd)/backups:/backups" erpplus \
  node scripts/restore.js --file /backups/erp-YYYYMMDD-HHmmss-SSS.db
docker compose up -d
```

建议用 cron 每日备份并异地留存；恢复流程**必须演练**，未演练的备份等于没有备份。

### 1.5 升级

```bash
git pull
docker compose up -d --build     # 启动时自动执行幂等数据库迁移
```

迁移是幂等的（建表/补列/回填均有存在性检查），可安全重复执行。升级前请先按 1.4 备份。

---

## 2. Node 进程守护部署

适用不便使用 Docker 的虚拟机/裸金属。要求 Node 20 LTS。

### 2.1 pm2

```bash
npm i -g pm2
cd ERPPlus
npm --prefix server ci --omit=dev
npm --prefix client ci && npm --prefix client run build   # 前端产物由后端托管

pm2 start server/src/index.js --name erpplus --env NODE_ENV=production
pm2 save
pm2 startup        # 开机自启
```

### 2.2 systemd（无 pm2 时）

`/etc/systemd/system/erpplus.service`：

```ini
[Unit]
Description=ERPPlus backend
After=network.target

[Service]
WorkingDirectory=/opt/ERPPlus/server
EnvironmentFile=/opt/ERPPlus/.env
ExecStart=/usr/bin/node src/index.js
Restart=always
RestartSec=3
User=erpplus

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload && sudo systemctl enable --now erpplus
```

### 2.3 Nginx 反向代理

```nginx
server {
  listen 443 ssl http2;
  server_name erp.example.com;

  ssl_certificate     /etc/ssl/erp/fullchain.pem;
  ssl_certificate_key /etc/ssl/erp/privkey.pem;

  client_max_body_size 12m;   # 覆盖 AI 上传 10MB 上限

  location / {
    proxy_pass http://127.0.0.1:3001;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Request-Id $request_id;
  }

  # AI 流式对话需要关闭缓冲
  location /api/ai/ {
    proxy_pass http://127.0.0.1:3001;
    proxy_buffering off;
    proxy_cache off;
    proxy_read_timeout 300s;
  }
}
```

---

## 3. 开发模式

见 README「快速开始」。要点：

- 后端 `npm --prefix server run dev`（`node --watch`），前端 `npm --prefix client run dev`（Vite 5173，`/api` 代理到 3001）
- `vite.config.js` 设了 `strictPort`：5173 被占用会直接报错而非静默换端口
- 切换 Node 主版本后若报 `NODE_MODULE_VERSION` 不匹配：`npm --prefix server rebuild better-sqlite3`

---

## 4. 运维基线

| 项         | 建议                                                                                                                                                                                            |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 日志       | `server/logs/app-*.log`（14 天）、`error-*.log`（30 天）按天轮转压缩；生产控制台输出 JSON；密码/token/密钥/证件号/银行卡自动脱敏；容器部署建议同时接 stdout 采集                                |
| 请求追踪   | 每个响应携带 `X-Request-Id`（沿用上游合法 ID 或生成 UUID），并写入 `api_logs` / `audit_logs` / `login_logs`                                                                                     |
| 健康检查   | `/health/live` 存活探针；`/health/ready` 校验数据库与 schema；`/health` 保留兼容                                                                                                                |
| 告警基线   | 错误率 >1%、磁盘 >80%、登录限流/账户锁定频繁触发（可能在被爆破）、`/health/ready` 连续失败、Webhook `dead_letter` 增长                                                                          |
| 限流与锁定 | 全局 120 req/min/IP、登录 10 次/15min；连续 5 次密码错误锁定账户 15 分钟（可经 `LOGIN_MAX_FAILED_ATTEMPTS` / `LOGIN_LOCKOUT_MINUTES` 调整）；多实例部署需换共享存储（当前为进程内）             |
| 数据库     | SQLite + WAL、`busy_timeout=5s`、`synchronous=NORMAL` 适合单实例；多实例或高并发写入前评估迁移 C/S 数据库                                                                                       |
| 备份       | `npm --prefix server run backup` 在线备份 + 完整性校验 + 自动清理；恢复前自动生成 pre-restore 安全备份                                                                                          |
| Webhook    | 投递记录先落库（outbox），失败指数退避最多 3 次，超限进入 `dead_letter`，可经 `POST /api/webhooks/:id/deliveries/:deliveryId/replay` 人工重放；生产默认禁止内网/本机/云元数据地址且不跟随重定向 |
| 优雅关闭   | 收到 SIGTERM/SIGINT 后停止接收新连接、关闭 Webhook worker 与数据库，默认 10s 超时强制退出                                                                                                       |
| 密钥轮换   | 轮换 `JWT_SECRET` 会使全部会话失效，安排维护窗口                                                                                                                                                |

---

## 5. 故障排查

| 现象                        | 处理                                                                                     |
| --------------------------- | ---------------------------------------------------------------------------------------- |
| 启动即退出并提示 JWT_SECRET | `.env` 缺失或密钥不足 32 字符                                                            |
| `NODE_MODULE_VERSION` 报错  | Node 主版本变化，`npm rebuild better-sqlite3`                                            |
| 5173 打开空白               | 旧 vite 进程占端口；`strictPort` 下新进程会报错，先杀旧进程                              |
| AI 提示未配置               | 仅影响 AI 模块；设置有效 `GLM_API_KEY` 后重启                                            |
| 跨域报错                    | 检查 `CORS_ORIGINS` 是否包含当前访问域名（含协议与端口）                                 |
| 数据库锁/损坏               | 从备份恢复；日常避免直接拷贝运行中的 `erp.db`（用 SQLite backup）                        |
| 登录返回 429                | 账户连续失败已锁定，等待锁定窗口结束或管理员在库中清空 `locked_until`                    |
| `/health/ready` 返回 503    | 数据库不可用或尚未完成初始化/迁移；检查 `DB_PATH`、磁盘与启动日志                        |
| Webhook 投递失败            | 查看 `GET /api/webhooks/:id/deliveries?status=dead_letter`，修复接收端后调用 replay 接口 |
