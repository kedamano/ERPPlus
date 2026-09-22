const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

describe('应用生命周期', () => {
  const dataDir = path.join(__dirname, '../../data');

  function runIsolated(script, databaseName) {
    const databasePath = path.join(dataDir, databaseName);
    for (const suffix of ['', '-wal', '-shm']) fs.rmSync(databasePath + suffix, { force: true });
    const result = spawnSync(process.execPath, ['-e', script], {
      cwd: path.join(__dirname, '../..'),
      encoding: 'utf8',
      env: { ...process.env, NODE_ENV: 'test', DB_PATH: databasePath, JWT_SECRET: 'test-jwt-secret-key-at-least-32-characters-long', LOG_LEVEL: 'error' },
    });
    return { result, databasePath };
  }

  it('导入 Express 应用不会创建数据库文件', () => {
    const { result, databasePath } = runIsolated(
      "require('./src/app'); process.stdout.write(String(require('fs').existsSync(process.env.DB_PATH)));",
      'app-import-test.db'
    );
    expect(result.status).toBe(0);
    expect(result.stdout.trim().endsWith('false')).toBe(true);
    expect(fs.existsSync(databasePath)).toBe(false);
  });

  it('显式 bootstrap 会初始化一次数据库并保持幂等', () => {
    const script = [
      "const { bootstrapDatabase } = require('./src/bootstrap');",
      "const { getDb, closeDb } = require('./src/database/db');",
      'bootstrapDatabase(); bootstrapDatabase();',
      `const count = getDb().prepare("SELECT COUNT(*) AS count FROM users WHERE username='admin'").get().count;`,
      'process.stdout.write(String(count)); closeDb();',
    ].join(' ');
    const { result, databasePath } = runIsolated(script, 'bootstrap-test.db');
    expect(result.status).toBe(0);
    expect(result.stdout.endsWith('1')).toBe(true);
    expect(fs.existsSync(databasePath)).toBe(true);
    for (const suffix of ['', '-wal', '-shm']) fs.rmSync(databasePath + suffix, { force: true });
  });
});
