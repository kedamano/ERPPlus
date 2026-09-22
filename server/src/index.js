require('dotenv').config({ path: require('path').join(__dirname, '../.env') });
const { logger } = require('./utils/logger');
const { bootstrapDatabase } = require('./bootstrap');
const app = require('./app');

const PORT = process.env.PORT || 3001;

bootstrapDatabase();

const server = app.listen(PORT, () => {
  logger.info('ERP后端服务启动成功', { port: PORT, env: process.env.NODE_ENV || 'development' });
  console.log('ERP后端服务启动成功');
  console.log(`服务地址: http://localhost:${PORT}`);
  console.log(`API文档: http://localhost:${PORT}/api-docs`);
  console.log('登录账号: admin / Admin@123');
});

module.exports = server;
