/**
 * Prometheus 指标中间件
 *
 * 暴露 GET /metrics（文本格式）。指标：
 *  - http_requests_total{method,route,status} 请求计数
 *  - http_request_duration_seconds{method,route} 耗时直方图
 *  - erp_slow_queries_total 慢查询计数
 *  - erp_cache_hits_total / erp_cache_misses_total 读缓存命中
 *  - erp_webhook_deliveries_total{status} Webhook 投递结果
 *  - erp_rate_limit_hits_total 限流触发
 *
 * route 标签做归一化（把 /api/users/123 归并为 /api/users/:id），
 * 避免高基数标签撑爆指标存储。
 */
let client = null;
try {
  client = require('prom-client');
} catch {
  client = null;
}

const registry = client ? new client.Registry() : null;

let httpTotal = null;
let httpDuration = null;
const counters = {};

if (client) {
  client.collectDefaultMetrics({ register: registry, prefix: 'erp_' });

  httpTotal = new client.Counter({
    name: 'http_requests_total',
    help: 'HTTP 请求总数',
    labelNames: ['method', 'route', 'status'],
    registers: [registry],
  });

  httpDuration = new client.Histogram({
    name: 'http_request_duration_seconds',
    help: 'HTTP 请求耗时（秒）',
    labelNames: ['method', 'route'],
    buckets: [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
    registers: [registry],
  });

  for (const name of ['erp_slow_queries_total', 'erp_cache_hits_total', 'erp_cache_misses_total', 'erp_webhook_deliveries_total', 'erp_rate_limit_hits_total']) {
    counters[name] = new client.Counter({
      name,
      help: name,
      labelNames: name === 'erp_webhook_deliveries_total' ? ['status'] : (name === 'erp_slow_queries_total' ? ['kind'] : []),
      registers: [registry],
    });
  }
}

/** 路由标签归一化：数字/uuid 段替换为 :id */
function normalizeRoute(path) {
  return path
    .replace(/\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '/:id')
    .replace(/\/\d+(?=\/|$)/g, '/:id')
    .split('?')[0];
}

function metricsMiddleware(req, res, next) {
  if (!client) return next();
  const end = httpDuration.startTimer({ method: req.method, route: normalizeRoute(req.path) });
  res.on('finish', () => {
    const route = normalizeRoute(req.path);
    httpTotal.inc({ method: req.method, route, status: res.statusCode });
    end();
  });
  next();
}

async function metricsEndpoint(req, res) {
  if (!client) {
    return res.status(501).json({ error: '指标未启用（缺少 prom-client 依赖）' });
  }
  res.set('Content-Type', registry.contentType);
  res.end(await registry.metrics());
}

/** 供其他模块递增业务计数（prom-client 缺失时静默忽略） */
function incCounter(name, labels = {}) {
  if (counters[name]) counters[name].inc(labels);
}

module.exports = { metricsMiddleware, metricsEndpoint, incCounter, normalizeRoute, isEnabled: () => !!client };
