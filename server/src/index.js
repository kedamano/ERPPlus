require('dotenv').config({ path: require('path').join(__dirname, '../.env') });
const { logger } = require('./utils/logger');
const { bootstrapDatabase } = require('./bootstrap');
const { closeDb } = require('./database/db');
const { stopWebhookDispatcher } = require('./utils/webhookDispatcher');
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

// 生产基线：限制慢请求与头部等待时间，避免连接被长期占用
server.requestTimeout = Number(process.env.REQUEST_TIMEOUT_MS) || 30000;
server.headersTimeout = Number(process.env.HEADERS_TIMEOUT_MS) || 15000;
server.keepAliveTimeout = Number(process.env.KEEP_ALIVE_TIMEOUT_MS) || 65000;

let shuttingDown = false;

function shutdown(signal, exitCode = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info('收到退出信号，开始优雅关闭', { signal });
  const forceTimer = setTimeout(() => {
    logger.error('优雅关闭超时，强制退出', { signal });
    process.exit(1);
  }, Number(process.env.SHUTDOWN_TIMEOUT_MS) || 10000);
  forceTimer.unref();

  server.close(() => {
    try {
      stopWebhookDispatcher();
      closeDb();
    } catch (e) {
      logger.error('关闭资源失败', { error: e.message });
    }
    clearTimeout(forceTimer);
    logger.info('服务已优雅关闭', { signal });
    process.exit(exitCode);
  });
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('unhandledRejection', (reason) => {
  logger.error('Unhandled rejection', { error: reason instanceof Error ? reason.message : String(reason) });
});
process.on('uncaughtException', (err) => {
  logger.error('Uncaught exception', { error: err.message, stack: err.stack });
  shutdown('uncaughtException', 1);
});

module.exports = server;
