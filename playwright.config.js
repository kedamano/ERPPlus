// @ts-check
const { defineConfig, devices } = require('@playwright/test');
const path = require('path');
const os = require('os');

// E2E 使用独立数据库，不污染开发/生产数据
const E2E_DB = process.env.E2E_DB_PATH || path.join(os.tmpdir(), 'erpplus-e2e.db');

module.exports = defineConfig({
  testDir: './e2e',
  fullyParallel: false, // 共享同一数据库，串行避免相互干扰
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  timeout: 60000,
  use: {
    baseURL: 'http://localhost:5173',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
  ],
  webServer: [
    {
      command: 'node server/src/index.js',
      url: 'http://localhost:3001/health',
      reuseExistingServer: !process.env.CI,
      timeout: 60000,
      env: {
        PORT: '3001',
        DB_PATH: E2E_DB,
        JWT_SECRET: 'e2e-test-secret-key-at-least-32-characters-long',
        LOG_LEVEL: 'error',
        NODE_ENV: 'test',
      },
    },
    {
      command: 'npm --prefix client run dev',
      url: 'http://localhost:5173',
      reuseExistingServer: !process.env.CI,
      timeout: 90000,
    },
  ],
});
