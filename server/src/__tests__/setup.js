/**
 * Jest 测试环境配置
 */
const path = require('path');

// 设置测试环境变量
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-jwt-secret-key-at-least-32-characters-long';
process.env.LOG_LEVEL = 'error'; // 测试时只输出错误日志

// 每个 Jest worker 使用独立测试数据库，避免并行执行时互相清理/写入导致偶发失败
const workerId = process.env.JEST_WORKER_ID || '1';
process.env.DB_PATH = path.join(__dirname, `../../data/test-${workerId}.db`);

// 全局测试超时
jest.setTimeout(30000);

const { bootstrapDatabase } = require('../bootstrap');
const { closeDb } = require('../database/db');

beforeAll(() => {
  bootstrapDatabase();
});

// 测试完成后清理
afterAll(async () => {
  closeDb();
  // 清理测试数据库
  const fs = require('fs');
  for (const suffix of ['', '-wal', '-shm']) {
    try {
      fs.rmSync(process.env.DB_PATH + suffix, { force: true });
    } catch {
      // 忽略清理错误
    }
  }
});
