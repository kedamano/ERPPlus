/**
 * SQLite 在线备份 / 校验 / 恢复工具
 *
 * 备份使用 better-sqlite3 的在线 backup API，可在服务运行中执行；
 * 备份完成后立即做 PRAGMA integrity_check，校验失败会删除损坏文件并抛错。
 */
const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');

function backupTimestamp(date = new Date()) {
  const pad = (n, len = 2) => String(n).padStart(len, '0');
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}-${pad(date.getMilliseconds(), 3)}`;
}

function resolveDbPath(dbPath) {
  if (dbPath) return path.resolve(dbPath);
  const { getDatabasePath } = require('../database/db');
  return getDatabasePath();
}

function listBackups(backupDir, label = 'erp') {
  if (!fs.existsSync(backupDir)) return [];
  const prefix = `${label}-`;
  return fs.readdirSync(backupDir)
    .filter(name => name.startsWith(prefix) && name.endsWith('.db'))
    .map(name => {
      const file = path.join(backupDir, name);
      const stat = fs.statSync(file);
      return { file, name, size: stat.size, mtimeMs: stat.mtimeMs };
    })
    .sort((a, b) => b.mtimeMs - a.mtimeMs || b.name.localeCompare(a.name));
}

function pruneBackups(backupDir, keep = 14, label = 'erp') {
  const keepCount = Math.max(1, Number(keep) || 14);
  const backups = listBackups(backupDir, label);
  const removed = [];
  for (const item of backups.slice(keepCount)) {
    for (const suffix of ['', '-wal', '-shm']) fs.rmSync(item.file + suffix, { force: true });
    removed.push(item.name);
  }
  return removed;
}

function verifyBackup(file) {
  const resolved = path.resolve(file);
  if (!fs.existsSync(resolved)) {
    return { ok: false, result: ['backup file not found'] };
  }
  let db;
  try {
    db = new Database(resolved, { readonly: true, fileMustExist: true });
    const rows = db.prepare('PRAGMA integrity_check').all();
    const result = rows.map(row => Object.values(row)[0]);
    return { ok: result.length === 1 && result[0] === 'ok', result };
  } catch (e) {
    return { ok: false, result: [e.message] };
  } finally {
    if (db) db.close();
  }
}

async function createBackup(options = {}) {
  const source = resolveDbPath(options.dbPath);
  if (!fs.existsSync(source)) {
    throw new Error(`数据库文件不存在: ${source}`);
  }
  const backupDir = path.resolve(options.backupDir || path.join(path.dirname(source), 'backups'));
  const label = options.label || 'erp';
  const keep = options.keep ?? 14;
  fs.mkdirSync(backupDir, { recursive: true });

  const dest = path.join(backupDir, `${label}-${backupTimestamp()}.db`);
  const db = new Database(source, { fileMustExist: true });
  try {
    await db.backup(dest);
  } finally {
    db.close();
  }
  // 备份文件转为 DELETE journal，避免恢复时依赖 -wal/-shm 旁文件
  const backupDb = new Database(dest, { fileMustExist: true });
  try {
    backupDb.pragma('journal_mode = DELETE');
  } finally {
    backupDb.close();
  }
  for (const suffix of ['-wal', '-shm']) fs.rmSync(dest + suffix, { force: true });

  const verification = verifyBackup(dest);
  if (!verification.ok) {
    fs.rmSync(dest, { force: true });
    throw new Error(`备份校验失败: ${verification.result.join('; ')}`);
  }
  const pruned = pruneBackups(backupDir, keep, label);
  return {
    file: dest,
    size: fs.statSync(dest).size,
    verification,
    pruned,
  };
}

async function restoreBackup(options = {}) {
  if (!options.file) throw new Error('必须指定备份文件');
  const source = path.resolve(options.file);
  const verification = verifyBackup(source);
  if (!verification.ok) {
    throw new Error(`备份文件校验失败: ${verification.result.join('; ')}`);
  }
  const target = resolveDbPath(options.dbPath);
  const targetDir = path.dirname(target);
  fs.mkdirSync(targetDir, { recursive: true });

  let safetyBackup = null;
  if (fs.existsSync(target)) {
    const backupDir = path.resolve(options.backupDir || path.join(targetDir, 'backups'));
    fs.mkdirSync(backupDir, { recursive: true });
    safetyBackup = path.join(backupDir, `pre-restore-${backupTimestamp()}.db`);
    const current = new Database(target, { fileMustExist: true });
    try {
      await current.backup(safetyBackup);
    } finally {
      current.close();
    }
    const safetyDb = new Database(safetyBackup, { fileMustExist: true });
    try {
      safetyDb.pragma('journal_mode = DELETE');
    } finally {
      safetyDb.close();
    }
    for (const suffix of ['-wal', '-shm']) fs.rmSync(safetyBackup + suffix, { force: true });
  }

  for (const suffix of ['-wal', '-shm']) {
    fs.rmSync(target + suffix, { force: true });
  }
  fs.copyFileSync(source, target);
  return { restored: target, safetyBackup, verification };
}

module.exports = {
  backupTimestamp,
  listBackups,
  pruneBackups,
  verifyBackup,
  createBackup,
  restoreBackup,
};
