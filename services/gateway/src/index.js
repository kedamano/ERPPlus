process.env.SERVICE_NAME = 'gateway'
require('dotenv').config({ path: require('path').join(__dirname, '../../../.env') })

const express = require('express')
const cors = require('cors')
const http = require('http')
const { logger } = require('../../shared/src/utils/logger')
const { sendError } = require('../../shared/src/utils/response')

const app = express()
const PORT = process.env.GATEWAY_PORT || 3000

// 服务注册表 — stripPrefix: 是否需要从路径中剥离该前缀
const SERVICE_REGISTRY = {
  auth: { host: 'localhost', port: 3001, stripPrefix: true },
  users: { host: 'localhost', port: 3002, stripPrefix: false },
  system: { host: 'localhost', port: 3002, stripPrefix: false },
  hr: { host: 'localhost', port: 3003, stripPrefix: false },
  crm: { host: 'localhost', port: 3003, stripPrefix: false },
  inventory: { host: 'localhost', port: 3003, stripPrefix: false },
  finance: { host: 'localhost', port: 3003, stripPrefix: false },
  projects: { host: 'localhost', port: 3003, stripPrefix: false },
  dashboard: { host: 'localhost', port: 3003, stripPrefix: false },
  bi: { host: 'localhost', port: 3003, stripPrefix: false },
  ai: { host: 'localhost', port: 3003, stripPrefix: false },
  export: { host: 'localhost', port: 3003, stripPrefix: false },
}

app.use(cors({
  origin: ['http://localhost:5174', 'http://localhost:5173', 'http://localhost:3000'],
  credentials: true,
}))
app.use(express.json({ limit: '50mb' }))

// 兼容前端 /api 前缀 — 自动剥离
app.use((req, res, next) => {
  if (req.url.startsWith('/api/')) {
    req.url = req.url.slice(4) // 去掉 /api
    req.originalUrl = req.originalUrl.slice(4)
  }
  next()
})

// 健康检查汇总
app.get('/health', async (req, res) => {
  const services = [
    { name: 'auth-service', url: 'http://localhost:3001/health' },
    { name: 'system-service', url: 'http://localhost:3002/health' },
    { name: 'erp-service', url: 'http://localhost:3003/health' },
  ]
  const results = await Promise.all(services.map(s =>
    new Promise((resolve) => {
      http.get(s.url, { timeout: 3000 }, (r) => {
        let data = ''
        r.on('data', c => data += c)
        r.on('end', () => {
          try { resolve({ name: s.name, status: 'ok', data: JSON.parse(data) }) }
          catch { resolve({ name: s.name, status: 'ok', data: {} }) }
        })
      }).on('error', () => resolve({ name: s.name, status: 'down', data: {} }))
    })
  ))
  res.json({ gateway: 'ok', services: results })
})

// 服务代理函数
function proxyRequest(req, res, serviceKey) {
  const target = SERVICE_REGISTRY[serviceKey]
  if (!target) return res.status(404).json({ error: '未知的服务路由' })

  // 根据 stripPrefix 决定是否剥离路径前缀
  const prefix = serviceKey
  const path = target.stripPrefix
    ? req.originalUrl.replace(new RegExp(`^/${prefix}`), '') || '/'
    : req.originalUrl
  const options = {
    hostname: target.host,
    port: target.port,
    path,
    method: req.method,
    headers: { ...req.headers, host: `localhost:${target.port}` },
    timeout: 30000,
  }

  delete options.headers['content-length']

  const proxy = http.request(options, (proxyRes) => {
    res.writeHead(proxyRes.statusCode, proxyRes.headers)
    proxyRes.pipe(res, { end: true })
  })

  proxy.on('error', (err) => {
    logger.error('Gateway proxy error', { service: serviceKey, error: err.message })
    sendError(res, new Error(`服务暂不可用: ${serviceKey}`), 502)
  })

  proxy.on('timeout', () => {
    proxy.destroy()
    sendError(res, new Error('代理请求超时'), 504)
  })

  if (['POST', 'PUT', 'PATCH'].includes(req.method) && req.body && Object.keys(req.body).length > 0) {
    proxy.write(JSON.stringify(req.body))
  }
  proxy.end()
}

// 公开路径不需要在 Gateway 层验证 JWT
const publicPaths = ['/auth/login', '/auth/refresh', '/auth/directory', '/health']

// 按路径前缀路由
const sortedPrefixes = Object.keys(SERVICE_REGISTRY).sort((a, b) => b.length - a.length)

app.use((req, res, next) => {
  // 路由匹配使用「已剥离 /api 前缀」的路径。
  // 注意：Express 不会因 req.url 被改写而更新 req.path，
  // 因此必须用 req.url（而非 req.path）进行前缀匹配，否则所有路由都会 404。
  const routePath = req.url.split('?')[0]

  // 找到匹配的前缀
  let targetService = null
  for (const prefix of sortedPrefixes) {
    if (routePath === `/${prefix}` || routePath.startsWith(`/${prefix}/`)) {
      targetService = prefix
      break
    }
  }

  if (!targetService) {
    return res.status(404).json({ error: '接口不存在', path: routePath })
  }

  // 公开路径不验证
  if (publicPaths.some(p => routePath.startsWith(p))) {
    return proxyRequest(req, res, targetService)
  }

  // 需要认证
  const authHeader = req.headers.authorization
  if (!authHeader?.startsWith('Bearer ')) {
    return res.status(401).json({ error: '未提供认证令牌' })
  }

  return proxyRequest(req, res, targetService)
})

const server = app.listen(PORT, () => {
  logger.info(`API Gateway running`, { port: PORT })
  console.log(`API Gateway running on http://localhost:${PORT}`)
  console.log(`Routes: /auth -> 3001 | /users /system -> 3002 | /hr /crm /inventory /finance /projects /dashboard /bi /ai /export -> 3003`)
})

module.exports = app
