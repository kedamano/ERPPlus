#!/usr/bin/env node
/**
 * 数据库恢复脚本
 * 用法：npm run restore -- --file <备份文件> [--db <目标库路径>] [--dir <安全备份目录>]
 * 恢复前会自动为当前数据库生成 pre-restore 安全备份。
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });
const { restoreBackup } = require('../src/utils/backup');

function readArg(name) {
  const index = process.argv.indexOf(name);
  return index !== -1 ? process.argv[index + 1] : undefined;
}

const file = readArg('--file');
if (!file) {
  console.error('用法: npm run restore -- --file <备份文件> [--db <目标库路径>]');
  process.exit(1);
}

(async () => {
  try {
    const result = await restoreBackup({
      file,
      dbPath: readArg('--db'),
      backupDir: readArg('--dir'),
    });
    console.log(JSON.stringify(result, null, 2));
  } catch (err) {
    console.error('恢复失败:', err.message);
    process.exit(1);
  }
})();
