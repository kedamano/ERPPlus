/**
 * SQLite 备份 / 校验 / 恢复工具测试
 */
const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');
const { createBackup, verifyBackup, restoreBackup, pruneBackups, listBackups } = require('../utils/backup');

describe('数据库备份与恢复', () => {
  const root = path.join(__dirname, '../../data', `backup-test-${process.pid}-${Date.now()}`);
  const source = path.join(root, 'source.db');
  const backupDir = path.join(root, 'backups');
  const restored = path.join(root, 'restored.db');

  beforeAll(() => {
    fs.mkdirSync(root, { recursive: true });
    const db = new Database(source);
    db.exec('CREATE TABLE items (id INTEGER PRIMARY KEY, name TEXT NOT NULL)');
    db.prepare('INSERT INTO items (name) VALUES (?)').run('alpha');
    db.prepare('INSERT INTO items (name) VALUES (?)').run('beta');
    db.close();
  });

  afterAll(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('在线备份生成可校验文件，并保留数据', async () => {
    const result = await createBackup({ dbPath: source, backupDir, keep: 5 });
    expect(fs.existsSync(result.file)).toBe(true);
    expect(result.size).toBeGreaterThan(0);
    expect(result.verification.ok).toBe(true);
    expect(verifyBackup(result.file).ok).toBe(true);
    expect(fs.existsSync(result.file + '-wal')).toBe(false);
    expect(fs.existsSync(result.file + '-shm')).toBe(false);

    const db = new Database(result.file, { readonly: true });
    const rows = db.prepare('SELECT name FROM items ORDER BY id').all();
    db.close();
    expect(rows.map(r => r.name)).toEqual(['alpha', 'beta']);
  });

  it('按保留数量清理旧备份', async () => {
    await new Promise(r => setTimeout(r, 5));
    await createBackup({ dbPath: source, backupDir, keep: 5 });
    await new Promise(r => setTimeout(r, 5));
    await createBackup({ dbPath: source, backupDir, keep: 5 });
    expect(listBackups(backupDir).length).toBeGreaterThanOrEqual(3);

    const removed = pruneBackups(backupDir, 1);
    expect(removed.length).toBeGreaterThanOrEqual(2);
    expect(listBackups(backupDir).length).toBe(1);
  });

  it('恢复前校验备份并自动生成当前库安全备份', async () => {
    const backup = await createBackup({ dbPath: source, backupDir, keep: 5 });
    const result = await restoreBackup({ file: backup.file, dbPath: restored, backupDir });
    expect(result.restored).toBe(path.resolve(restored));
    expect(result.safetyBackup).toBeNull();
    expect(verifyBackup(restored).ok).toBe(true);

    const db = new Database(restored, { readonly: true });
    expect(db.prepare('SELECT COUNT(*) AS cnt FROM items').get().cnt).toBe(2);
    db.close();

    // 再次恢复时，目标库已存在，应生成 pre-restore 安全备份
    const second = await restoreBackup({ file: backup.file, dbPath: restored, backupDir });
    expect(second.safetyBackup).toBeTruthy();
    expect(fs.existsSync(second.safetyBackup)).toBe(true);
    expect(verifyBackup(second.safetyBackup).ok).toBe(true);
  });

  it('损坏或不存在的备份文件校验失败', async () => {
    const missing = path.join(root, 'missing.db');
    expect(verifyBackup(missing).ok).toBe(false);
    const broken = path.join(root, 'broken.db');
    fs.writeFileSync(broken, 'not a sqlite database');
    expect(verifyBackup(broken).ok).toBe(false);
    await expect(restoreBackup({ file: broken, dbPath: restored })).rejects.toThrow('校验失败');
  });
});
