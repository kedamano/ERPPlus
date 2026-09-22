const fs = require('fs');
const path = require('path');

describe('数据库连接配置', () => {
  const originalDbPath = process.env.DB_PATH;

  afterEach(() => {
    try {
      const database = require('../database/db');
      database.closeDb?.();
    } catch {}
    jest.resetModules();
    if (originalDbPath === undefined) {
      delete process.env.DB_PATH;
    } else {
      process.env.DB_PATH = originalDbPath;
    }
  });

  it('优先使用环境变量指定的数据库路径', () => {
    const configuredPath = path.join(__dirname, '../../data/database-path-test.db');
    process.env.DB_PATH = configuredPath;
    jest.resetModules();

    const { getDatabasePath } = require('../database/db');

    expect(getDatabasePath()).toBe(path.resolve(configuredPath));
  });

  it('关闭连接后会在下次访问时建立新连接', () => {
    const configuredPath = path.join(__dirname, '../../data/database-close-test.db');
    process.env.DB_PATH = configuredPath;
    jest.resetModules();
    const { getDb, closeDb } = require('../database/db');

    const firstConnection = getDb();
    closeDb();
    const secondConnection = getDb();

    expect(firstConnection.open).toBe(false);
    expect(secondConnection.open).toBe(true);
    expect(secondConnection).not.toBe(firstConnection);

    closeDb();
    for (const suffix of ['', '-wal', '-shm']) {
      fs.rmSync(configuredPath + suffix, { force: true });
    }
  });
});
