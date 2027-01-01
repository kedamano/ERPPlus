const express = require('express');
require('dotenv').config({ path: require('path').join(__dirname, '../.env') });
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const path = require('path');

const { logger, requestLogger, errorLogger } = require('./utils/logger');
const { requestContext } = require('./middleware/requestContext');
const { apiLogger } = require('./middleware/apiLogger');
const { swaggerUi, specs } = require('./utils/swagger');
require('./utils/swagger-docs');
const { createAuthRouter } = require('./features/auth/auth.router');
const usersRouter = require('./features/users/users.router');
const hrRouter = require('./features/hr/hr.router');
const crmRouter = require('./features/crm/crm.router');
const inventoryRouter = require('./features/inventory/inventory.router');
const salesRouter = require('./features/sales/sales.router');
const financeRouter = require('./features/finance/finance.router');
const glRouter = require('./features/finance-suite/gl.router');
const assetsRouter = require('./features/finance-suite/assets.router');
const reportsRouter = require('./features/finance-suite/reports.router');
const sharedCenterRouter = require('./features/finance-suite/shared-center.router');
const digitalEmployeesRouter = require('./features/finance-suite/digital-employees.router');
const inventoryAccountingRouter = require('./features/finance-suite/inventory-accounting.router');
const expensesRouter = require('./features/finance-suite/expenses.router');
const apRouter = require('./features/finance-suite/ap.router');
const arRouter = require('./features/finance-suite/ar.router');
const cashRouter = require('./features/finance-suite/cash.router');
const projectsRouter = require('./features/projects/projects.router');
const dashboardRouter = require('./features/dashboard/dashboard.router');
const biRouter = require('./features/bi/bi.router');
const { createAIRouter } = require('./features/ai/ai.router');
const { createSystemRouter } = require('./features/system/system.router');
const { createExportRouter } = require('./features/export/export.router');
const { createImportRouter } = require('./features/import/import.router');
const { createWebhookRouter } = require('./features/webhooks/webhooks.router');
const { createInsightsRouter } = require('./features/insights/insights.router');
const { createOcrRouter } = require('./features/ocr/ocr.router');
const { createSearchRouter } = require('./features/search/search.router');
const organizationsRouter = require('./features/organizations/organizations.router');
const orgDevRouter = require('./features/org-dev');
const coreHrRouter = require('./features/core-hr');
const currenciesRouter = require('./features/currencies/currencies.router');
const operationsRouter = require('./features/operations');
const { startWebhookDispatcher } = require('./utils/webhookDispatcher');
const { metricsMiddleware, metricsEndpoint } = require('./middleware/metrics');

const app = express();

// 反向代理场景（Nginx / 网关）下正确识别客户端 IP，供限流与审计使用
const trustProxyEnv = process.env.TRUST_PROXY;
if (trustProxyEnv) {
  if (trustProxyEnv === 'true') app.set('trust proxy', true);
  else if (trustProxyEnv === 'false') app.set('trust proxy', false);
  else if (Number.isFinite(Number(trustProxyEnv))) app.set('trust proxy', Number(trustProxyEnv));
  else app.set('trust proxy', trustProxyEnv);
}
app.disable('x-powered-by');

app.use(helmet({ crossOriginEmbedderPolicy: false }));

// CORS 来源：生产环境通过 CORS_ORIGINS 环境变量配置（逗号分隔），开发环境保留 localhost 默认值
const corsOrigins = process.env.CORS_ORIGINS
  ? process.env.CORS_ORIGINS.split(',').map(s => s.trim())
  : ['http://localhost:5173', 'http://localhost:3000', 'http://127.0.0.1:5173'];
app.use(cors({
  origin: corsOrigins,
  credentials: true,
  exposedHeaders: ['X-Request-Id'],
}));
const { COMMON } = require('../../services/shared/src/errors');

// 请求追踪与访问日志放在限流之前，确保 429 响应也带 X-Request-Id 并可追踪
app.use(requestContext);
app.use(requestLogger);

// 全局 API 速率限制：每 IP 每分钟最多 N 次请求（可经 RATE_LIMIT_MAX 覆盖，便于压测/网关前置限流）
// 测试环境默认放开（压测需要大量请求），生产环境保持严格的默认值
const API_RATE_LIMIT_MAX = Number(process.env.RATE_LIMIT_MAX) || (process.env.NODE_ENV === 'test' ? 0 : 120);
if (API_RATE_LIMIT_MAX > 0) {
  app.use('/api/', rateLimit({
    windowMs: 60 * 1000,
    max: API_RATE_LIMIT_MAX,
    message: { error: COMMON.RATE_LIMITED.message, code: COMMON.RATE_LIMITED.code },
    standardHeaders: true,
    legacyHeaders: false,
  }));
}
// 登录接口更严格限流：每 15 分钟最多 10 次（同时覆盖版本化与别名路径）
// 测试环境同样放开，避免压测登录被拦截
if (process.env.NODE_ENV !== 'test') {
  const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,
    message: { error: '登录尝试次数过多，请 15 分钟后再试', code: COMMON.RATE_LIMITED.code },
  });
  app.use('/api/auth/login', loginLimiter);
  app.use('/api/v1/auth/login', loginLimiter);
}
app.use(metricsMiddleware);
app.use(apiLogger());
app.use(express.json({ limit: process.env.JSON_BODY_LIMIT || '10mb' }));
app.use(express.urlencoded({ extended: true, limit: process.env.JSON_BODY_LIMIT || '10mb' }));
// API 响应默认不缓存，避免代理/浏览器缓存敏感业务数据
app.use((req, res, next) => {
  if (req.path === '/api' || req.path.startsWith('/api/')) res.setHeader('Cache-Control', 'no-store');
  next();
});
app.use('/uploads', express.static(path.join(__dirname, '../uploads')));

// 生产模式托管前端静态文件（Docker 单容器部署前提）
const clientDist = path.join(__dirname, '../../client/dist');
if (process.env.NODE_ENV === 'production') {
  app.use(express.static(clientDist));
}

const healthPayload = () => ({
  status: 'ok',
  time: new Date().toISOString(),
  uptime: Math.round(process.uptime()),
  version: process.env.npm_package_version || '1.0.0',
});
app.get('/health', (req, res) => res.json(healthPayload()));
app.get('/health/live', (req, res) => res.json(healthPayload()));
app.get('/health/ready', (req, res) => {
  const { checkDbHealth } = require('./database/db');
  const dbOk = checkDbHealth();
  res.status(dbOk ? 200 : 503).json({
    status: dbOk ? 'ready' : 'not_ready',
    db: dbOk ? 'ok' : 'error',
    time: new Date().toISOString(),
    uptime: Math.round(process.uptime()),
  });
});
// Prometheus 指标（可通过 METRICS_TOKEN 限制访问；部署时也应在反向代理层限制）
app.get('/metrics', (req, res, next) => {
  const token = process.env.METRICS_TOKEN;
  if (token) {
    const auth = req.headers.authorization || '';
    const provided = auth.startsWith('Bearer ') ? auth.slice(7) : req.query.token;
    if (provided !== token) {
      return res.status(401).json({ error: '未授权访问指标', code: COMMON.UNAUTHORIZED.code });
    }
  }
  return metricsEndpoint(req, res, next);
});

// 启动 Webhook 分发器（订阅事件总线）
startWebhookDispatcher();

if (process.env.NODE_ENV !== 'production') {
  app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(specs, {
    explorer: true,
    customCss: '.swagger-ui .topbar { display: none }',
    customSiteTitle: 'ERPPlus API 文档',
  }));
}

// ===== API 版本化 =====
// 规范路径为 /api/v1/*；/api/* 作为无版本别名保留一个版本周期（向后兼容）。
// 未来破坏性变更引入 /api/v2 时，/api 别名指向最新稳定版。
const API_ROUTERS = [
  ['/auth', createAuthRouter()],
  ['/users', usersRouter],
  ['/hr', hrRouter],
  ['/crm', crmRouter],
  ['/inventory', inventoryRouter],
  ['/sales', salesRouter],
  ['/finance/gl', glRouter],
  ['/finance/assets', assetsRouter],
  ['/finance/reports', reportsRouter],
  ['/finance/shared-center', sharedCenterRouter],
  ['/finance/digital-employees', digitalEmployeesRouter],
  ['/finance/inventory-accounting', inventoryAccountingRouter],
  ['/finance/expenses', expensesRouter],
  ['/finance/ap', apRouter],
  ['/finance/ar', arRouter],
  ['/finance/cash', cashRouter],
  ['/finance', financeRouter],
  ['/projects', projectsRouter],
  ['/dashboard', dashboardRouter],
  ['/bi', biRouter],
  ['/ai', createAIRouter()],
  ['/system', createSystemRouter()],
  ['/export', createExportRouter()],
  ['/import', createImportRouter()],
  ['/webhooks', createWebhookRouter()],
  ['/insights', createInsightsRouter()],
  ['/ocr', createOcrRouter()],
  ['/search', createSearchRouter()],
  ['/organizations', organizationsRouter],
  ['/org-dev', orgDevRouter],
  ['/core-hr', coreHrRouter],
  ['/currencies', currenciesRouter],
  ['/operations', operationsRouter],
];
for (const [prefix, router] of API_ROUTERS) {
  app.use(`/api/v1${prefix}`, router);
  app.use(`/api${prefix}`, router);
}

// SPA 回退：生产模式下非 API/静态资源请求返回 index.html。
// 必须放在 /health、/metrics 与 API 路由之后，否则这些端点会被 index.html 覆盖。
if (process.env.NODE_ENV === 'production') {
  app.use((req, res, next) => {
    if (req.method !== 'GET') return next();
    if (req.path.startsWith('/api') || req.path.startsWith('/uploads') || req.path.startsWith('/api-docs')) return next();
    if (req.path === '/health' || req.path === '/metrics') return next();
    res.sendFile(path.join(clientDist, 'index.html'));
  });
}

app.use(errorLogger);
// 全局错误处理：AppError 携带业务错误码原样输出；其余错误统一为 SERVER_ERROR
// 生产环境不返回内部错误 detail，避免泄露 SQL/堆栈；响应携带 requestId 便于排障
app.use((err, req, res, next) => {
  const requestId = req.id;
  if (err && err.code && err.status) {
    return res.status(err.status).json({ error: err.message, code: err.code, requestId });
  }
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({ error: '请求体不是合法 JSON', code: COMMON.INVALID_PARAM.code, requestId });
  }
  if (err?.type === 'entity.too.large') {
    return res.status(413).json({ error: '请求体过大', code: COMMON.INVALID_PARAM.code, requestId });
  }
  const status = err.status || 500;
  const body = {
    error: status === 400 ? '请求格式错误' : COMMON.SERVER_ERROR.message,
    code: status === 400 ? COMMON.INVALID_PARAM.code : COMMON.SERVER_ERROR.code,
    requestId,
  };
  if (process.env.NODE_ENV !== 'production' && err.message) body.detail = err.message;
  res.status(status).json(body);
});
app.use((req, res) => {
  logger.warn('Route not found', { method: req.method, url: req.originalUrl, requestId: req.id });
  res.status(404).json({ error: '接口不存在', code: COMMON.NOT_FOUND.code, requestId: req.id });
});

module.exports = app;
