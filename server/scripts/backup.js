#!/usr/bin/env node
/**
 * 数据库在线备份脚本
 * 用法：npm run backup -- [--dir <备份目录>] [--keep 14] [--label erp]
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });
const { createBackup } = require('../src/utils/backup');

function readArg(name) {
  const index = process.argv.indexOf(name);
  return index !== -1 ? process.argv[index + 1] : undefined;
}

(async () => {
  const result = await createBackup({
    backupDir: readArg('--dir'),
    keep: readArg('--keep') ? Number(readArg('--keep')) : undefined,
    label: readArg('--label'),
  });
  console.log(JSON.stringify(result, null, 2));
})().catch(err => {
  console.error('备份失败:', err.message);
  process.exit(1);
});
