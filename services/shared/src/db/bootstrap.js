/**
 * 数据库初始化引导 — 每个服务启动时调用
 */
const { initDatabase } = require('./schema')
const { seedDatabase } = require('./seed')

function bootstrapDatabase() {
  initDatabase()
  seedDatabase()
}

module.exports = { bootstrapDatabase }
