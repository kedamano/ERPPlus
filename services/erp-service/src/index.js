process.env.SERVICE_NAME = 'erp-service'
require('dotenv').config({ path: require('path').join(__dirname, '../../../.env') })

const express = require('express')
const cors = require('cors')

const hrRouter = require('./features/hr.router')
const crmRouter = require('./features/crm.router')
const inventoryRouter = require('./features/inventory.router')
const financeRouter = require('./features/finance.router')
const projectsRouter = require('./features/projects.router')
const dashboardRouter = require('./features/dashboard.router')
const biRouter = require('./features/bi.router')
const aiRouter = require('./features/ai.router')
const exportRouter = require('./features/export.router')
const { bootstrapDatabase } = require('../../shared/src/db/bootstrap')
const { logger } = require('../../shared/src/utils/logger')

const app = express()
const PORT = process.env.ERP_PORT || 3003

app.use(cors({ origin: ['http://localhost:5174', 'http://localhost:5173', 'http://localhost:3000'], credentials: true }))
app.use(express.json())
bootstrapDatabase()

app.get('/health', (req, res) => res.json({ status: 'ok', service: 'erp-service', time: new Date().toISOString() }))

app.use('/hr', hrRouter)
app.use('/crm', crmRouter)
app.use('/inventory', inventoryRouter)
app.use('/finance', financeRouter)
app.use('/projects', projectsRouter)
app.use('/dashboard', dashboardRouter)
app.use('/bi', biRouter)
app.use('/ai', aiRouter)
app.use('/export', exportRouter)

const server = app.listen(PORT, () => {
  logger.info(`ERP Service 启动成功`, { port: PORT })
  console.log(`ERP Service 运行在 http://localhost:${PORT}`)
})

module.exports = app
