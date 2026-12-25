/**
 * 批量导入 —— 解析与校验
 *
 * 两步式导入的核心：先 analyze 出"哪些行能进、哪些行不行、哪些已存在"，
 * 前端看过再调 importRows 真正落库。两个阶段共用同一套校验，避免预览与实际不一致。
 */
const XLSX = require('xlsx');
const { ENTITIES, MAX_ROWS } = require('./specs');

/** CSV / Excel 的容错表头：允许去掉空格、括号与单位后缀 */
const normalizeHeader = (h) => String(h ?? '').trim().toLowerCase().replace(/[\s（）()【】[\]]/g, '');

/**
 * 把上传的二进制文件解析为二维数组。
 * 首行视为表头，其余为数据行；完全空白的行直接丢弃（Excel 末尾常有幽灵行）。
 * @returns {{ headers: string[], rows: Array<{ rowNo: number, values: string[] }> }}
 */
function parseBuffer(buffer, filename = '') {
  const isCsv = /\.csv$/i.test(filename);

  // 魔数校验：只看扩展名的话，把任意文本改名成 .xlsx 就能骗进解析器，
  // 而 SheetJS 对非表格内容会"成功"解析出一堆垃圾行（静默错误比报错更难查）。
  if (!isCsv) {
    const isZip = buffer[0] === 0x50 && buffer[1] === 0x4b;                       // xlsx（zip）
    const isOle = buffer[0] === 0xd0 && buffer[1] === 0xcf && buffer[2] === 0x11;  // xls（OLE）
    if (!isZip && !isOle) return { error: 'PARSE_FAILED' };
  }

  let workbook;
  try {
    workbook = XLSX.read(buffer, { type: 'buffer', raw: false, ...(isCsv ? { codepage: 65001 } : {}) });
  } catch {
    return { error: 'PARSE_FAILED' };
  }
  const sheetName = workbook.SheetNames?.[0];
  if (!sheetName) return { error: 'PARSE_FAILED' };
  const sheet = workbook.Sheets[sheetName];

  // header:1 → 每行一个数组；defval 让空单元格也有占位，避免列错位
  const matrix = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', blankrows: false });
  if (!Array.isArray(matrix) || matrix.length === 0) return { error: 'EMPTY_FILE' };

  const headers = (matrix[0] || []).map((h) => String(h ?? '').trim());
  if (headers.every((h) => !h)) return { error: 'MISSING_COLUMNS' };

  const rows = [];
  for (let i = 1; i < matrix.length; i++) {
    const values = matrix[i].map((c) => (c === null || c === undefined ? '' : String(c).trim()));
    if (values.every((v) => v === '')) continue; // 跳过整行空白
    // rowNo 用 Excel 里的真实行号（表头是第 1 行），方便用户对照文件定位
    rows.push({ rowNo: i + 1, values });
  }
  return { headers, rows };
}

/**
 * 把表头映射为实体列 key。
 * 同时接受中文标签和英文 key，这样用户手改表头（比如从导出文件改）也能导入。
 * @returns {{ mapping: Record<string, number>, missing: string[] }}
 */
function mapColumns(spec, headers) {
  const normalized = headers.map(normalizeHeader);
  const mapping = {};
  for (const col of spec.columns) {
    const candidates = [normalizeHeader(col.label), normalizeHeader(col.key)];
    const idx = normalized.findIndex((h) => candidates.includes(h));
    if (idx >= 0) mapping[col.key] = idx;
  }
  const missing = spec.columns.filter((c) => c.required && mapping[c.key] === undefined).map((c) => c.label);
  return { mapping, missing };
}

/** 业务键的中文称呼，用于拼错误文案 */
const DEDUPE_LABEL = { code: '产品编码', employee_no: '工号', name: '名称' };

/**
 * 逐行校验 + 去重判定。
 * 返回的行对象结构固定（前端表格直接按此渲染）：
 *   { rowNo, data, errors: string[], action: 'create' | 'update' | 'skip', existingId }
 *
 * data 有意保持"用户填的原始值"而不是 normalize 之后的库字段：
 * 预览结果会原样回传给 commit，若在这里预先归一化，
 * supplier_name / department_name 这类"名称 → id"的关联字段在往返中会丢失。
 * 归一化统一在落库前做一次。
 */
function analyzeRows(db, spec, headers, rows, strategy, actor, orgId = 'org-hq') {
  const { mapping, missing } = mapColumns(spec, headers);
  if (missing.length > 0) return { error: 'MISSING_COLUMNS', missing };

  const result = [];
  const seenKeys = new Set();   // 文件内部重复
  const existingStmt = spec.orgScoped
    ? db.prepare(`SELECT id FROM ${spec.table} WHERE ${spec.dedupeKey} = ? AND org_id = ?`)
    : db.prepare(`SELECT id FROM ${spec.table} WHERE ${spec.dedupeKey} = ?`);

  for (const { rowNo, values } of rows) {
    const raw = {};
    for (const col of spec.columns) {
      const idx = mapping[col.key];
      raw[col.key] = idx === undefined ? '' : (values[idx] ?? '');
    }

    const errors = spec.validate(db, raw, orgId);
    const dedupeValue = String(raw[spec.dedupeKey] ?? '').trim();

    // 文件内部重复：同一批里出现两次同样的业务键，后一条会覆盖前一条，
    // 这种"静默覆盖"比报错更危险，直接拦下来让用户改文件
    if (dedupeValue && seenKeys.has(dedupeValue)) {
      errors.push(`${DEDUPE_LABEL[spec.dedupeKey] || '业务编码'}在文件内重复：「${dedupeValue}」`);
    }
    if (dedupeValue) seenKeys.add(dedupeValue);

    let action = 'create';
    let existingId = null;
    if (errors.length === 0 && dedupeValue) {
      const existing = spec.orgScoped ? existingStmt.get(dedupeValue, orgId) : existingStmt.get(dedupeValue);
      if (existing) {
        existingId = existing.id;
        action = strategy === 'update' ? 'update' : 'skip';
      }
    }

    result.push({ rowNo, data: raw, errors, action, existingId });
  }
  return { rows: result };
}

/**
 * 真正写入。整批放在一个事务里：要么全成，要么全不成，
 * 避免"导了一半失败"留下难以核对的数据。
 */
function importRows(db, spec, rows, actor, orgId = 'org-hq') {
  const created = [];
  const updated = [];
  const skipped = [];

  const run = db.transaction(() => {
    for (const row of rows) {
      if (row.errors?.length) continue;   // 有错的行不写
      const key = row.data?.[spec.dedupeKey];
      if (key === undefined) continue;

      if (row.action === 'skip') { skipped.push({ rowNo: row.rowNo, key }); continue; }

      if (row.action === 'update' && row.existingId) {
        spec.update(db, row.existingId, row.data, orgId);
        updated.push({ rowNo: row.rowNo, id: row.existingId, key });
        continue;
      }

      // 服务端重新确认一次"是否已存在"：预览与提交之间可能有人手工插入，
      // 留 dangling 会导致后续覆盖成重复数据（按组织隔离去重）
      const existing = spec.orgScoped
        ? db.prepare(`SELECT id FROM ${spec.table} WHERE ${spec.dedupeKey} = ? AND org_id = ?`).get(key, orgId)
        : db.prepare(`SELECT id FROM ${spec.table} WHERE ${spec.dedupeKey} = ?`).get(key);
      if (existing) { skipped.push({ rowNo: row.rowNo, key }); continue; }

      const id = require('uuid').v4();
      spec.insert(db, id, row.data, actor, orgId);
      created.push({ rowNo: row.rowNo, id, key });
    }
  });
  run();

  return { created, updated, skipped };
}

/** 生成模板（xlsx Buffer）：表头 + 一行示例 + 列宽，用户填完直接上传 */
function buildTemplateBuffer(spec) {
  const header = spec.columns.map((c) => c.label);
  const example = spec.columns.map((c) => c.example ?? '');
  const sheet = XLSX.utils.aoa_to_sheet([header, example]);
  sheet['!cols'] = spec.columns.map((c) => ({ wch: c.width || 16 }));

  // 必填列加醒目标注，避免用户漏填
  const requiredIdx = spec.columns.map((c, i) => (c.required ? i : -1)).filter((i) => i >= 0);
  for (const i of requiredIdx) {
    const cell = sheet[XLSX.utils.encode_cell({ r: 0, c: i })];
    if (cell) cell.s = { font: { bold: true, color: { rgb: 'FFB91C1C' } } };
  }

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, sheet, spec.label);
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
}

/** 生成 CSV 模板（UTF-8 BOM，Excel 直接打开不乱码） */
function buildTemplateCsv(spec) {
  const escape = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const header = spec.columns.map((c) => escape(c.label)).join(',');
  const example = spec.columns.map((c) => escape(c.example ?? '')).join(',');
  return '﻿' + header + '\r\n' + example + '\r\n';
}

module.exports = {
  parseBuffer,
  mapColumns,
  analyzeRows,
  importRows,
  buildTemplateBuffer,
  buildTemplateCsv,
  normalizeHeader,
  ENTITIES,
  MAX_ROWS,
};
