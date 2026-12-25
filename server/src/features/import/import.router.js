/**
 * 批量导入路由
 *
 * 契约（两步式，先预览后落库）：
 *   GET  /import/:entity/template?format=xlsx|csv   下载模板
 *   POST /import/:entity/analyze                    上传文件，返回将写入/将跳过/出错的行（不落库）
 *   POST /import/:entity/commit                     提交预览结果，真正写库
 *
 * 权限按实体映射到对应模块（产品/供应商→inventory，客户→crm，员工→hr），
 * 实体在 specs.js 里登记，路由与前端自动获得模板、预览、导入能力。
 */
const express = require('express');
const multer = require('multer');
const { authenticate, requirePermission } = require('../../middleware/auth');
const { logAudit } = require('../../middleware/audit');
const { getDb } = require('../../database/db');
const { orgContext } = require('../../middleware/org');
const { currentOrgId } = require('../../utils/org');
const { AppError, IMPORT } = require('../../../../services/shared/src/errors');
const svc = require('./import.service');

const { ENTITIES, MAX_ROWS } = svc;
const ALLOWED_EXT = /\.(xlsx|xls|csv)$/i;

// 内存存储：导入文件不落盘，避免临时文件堆积与清理责任
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => {
    const name = String(file.originalname || '');
    // 文件名只用于判断扩展名与安全性，绝不参与任何路径拼接
    if (!ALLOWED_EXT.test(name)) return cb(new AppError(IMPORT.UNSUPPORTED_FILE_TYPE.code, IMPORT.UNSUPPORTED_FILE_TYPE.message, 400));
    if (name.includes('..') || /[\\/]/.test(name)) return cb(new AppError(IMPORT.UNSUPPORTED_FILE_TYPE.code, '文件名包含非法字符', 400));
    cb(null, true);
  },
});

/** 解析实体；未登记实体一律 404，避免未知表名有机会进入 SQL 拼接 */
function resolveEntity(req, res) {
  const spec = ENTITIES[req.params.entity];
  if (!spec) {
    res.status(IMPORT.ENTITY_NOT_SUPPORTED.status).json(IMPORT.ENTITY_NOT_SUPPORTED.toJSON());
    return null;
  }
  return spec;
}

/** 按实体声明校验权限：实体表里配了什么就要求什么，新增实体不会漏配 */
const entityPermission = (req, res, next) => {
  const spec = resolveEntity(req, res);
  if (!spec) return undefined;
  return requirePermission(spec.permission)(req, res, next);
};

/** multer 的错误（超限、类型不符）落成统一错误码，而不是让全局兜底成 500 */
function uploadSingle(field) {
  return (req, res, next) => {
    upload.single(field)(req, res, (err) => {
      if (!err) return next();
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({ error: IMPORT.FILE_TOO_LARGE.message, code: IMPORT.FILE_TOO_LARGE.code });
      }
      // AppError 由 fileFilter 抛出，自带业务码
      if (err instanceof AppError) {
        return res.status(err.status).json({ error: err.message, code: err.code });
      }
      const message = err.code === 'LIMIT_UNEXPECTED_FILE'
        ? '上传字段名不正确，应为 file'
        : (err.message || IMPORT.PARSE_FAILED.message);
      return res.status(400).json({ error: message, code: IMPORT.PARSE_FAILED.code });
    });
  };
}

function createImportRouter() {
  const router = express.Router();
  router.use(authenticate, orgContext);

  // ---- 模板下载 ----
  router.get('/:entity/template', entityPermission, (req, res) => {
    const spec = resolveEntity(req, res);
    if (!spec) return;

    const filename = encodeURIComponent(`${spec.label}导入模板`);
    if (String(req.query.format || '').toLowerCase() === 'csv') {
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${filename}.csv`);
      return res.send(svc.buildTemplateCsv(spec));
    }
    const buffer = svc.buildTemplateBuffer(spec);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${filename}.xlsx`);
    return res.send(buffer);
  });

  // ---- 预览：解析 + 校验，不落库 ----
  router.post('/:entity/analyze', entityPermission, uploadSingle('file'), (req, res) => {
    const spec = resolveEntity(req, res);
    if (!spec) return;
    if (!req.file?.buffer?.length) {
      return res.status(IMPORT.MISSING_FILE.status).json(IMPORT.MISSING_FILE.toJSON());
    }

    const strategy = req.query.strategy === 'update' ? 'update' : 'skip';
    const parsed = svc.parseBuffer(req.file.buffer, req.file.originalname);
    if (parsed.error) return res.status(400).json(IMPORT[parsed.error].toJSON());

    if (parsed.rows.length === 0) {
      return res.status(400).json({ ...IMPORT.EMPTY_FILE.toJSON(), error: '文件中没有可导入的数据行（只有表头）' });
    }
    if (parsed.rows.length > MAX_ROWS) {
      return res.status(400).json({
        ...IMPORT.TOO_MANY_ROWS.toJSON(),
        error: `本次 ${parsed.rows.length} 行，超过单次 ${MAX_ROWS} 行上限，请拆分文件后分批导入`,
        max: MAX_ROWS,
      });
    }

    const db = getDb();
    const analyzed = svc.analyzeRows(db, spec, parsed.headers, parsed.rows, strategy, req.user, currentOrgId(req));
    if (analyzed.error) {
      return res.status(400).json({
        ...IMPORT.MISSING_COLUMNS.toJSON(),
        error: `文件缺少必填列：${analyzed.missing.join('、')}`,
        missing: analyzed.missing,
      });
    }

    const rows = analyzed.rows;
    const valid = rows.filter(r => r.errors.length === 0);
    res.json({
      entity: spec.key,
      label: spec.label,
      strategy,
      columns: spec.columns.map(c => ({ key: c.key, label: c.label, required: !!c.required })),
      rows,
      summary: {
        total: rows.length,
        valid: valid.length,
        invalid: rows.length - valid.length,
        willCreate: valid.filter(r => r.action === 'create').length,
        willUpdate: valid.filter(r => r.action === 'update').length,
        willSkip: valid.filter(r => r.action === 'skip').length,
      },
    });
  });

  // ---- 提交：按预览结果落库 ----
  router.post('/:entity/commit', entityPermission, (req, res) => {
    const spec = resolveEntity(req, res);
    if (!spec) return;

    const rows = req.body?.rows;
    if (!Array.isArray(rows)) return res.status(400).json(IMPORT.ROWS_NOT_ARRAY.toJSON());
    if (rows.length === 0) return res.status(400).json({ ...IMPORT.EMPTY_FILE.toJSON(), error: '没有可提交的数据行' });
    if (rows.length > MAX_ROWS) return res.status(400).json(IMPORT.TOO_MANY_ROWS.toJSON());

    const strategy = req.body?.strategy === 'update' ? 'update' : 'skip';
    const db = getDb();
    const orgId = currentOrgId(req);

    // 逐行重建：只取属于本实体的列，忽略客户端塞进来的额外字段，
    // 并且不信任客户端的 action / existingId —— 预览与提交之间数据可能已变
    const cleaned = [];
    for (const row of rows) {
      if (!row || typeof row !== 'object') continue;
      if (Array.isArray(row.errors) && row.errors.length > 0) continue;  // 预览已判错的行不写
      const data = {};
      for (const col of spec.columns) data[col.key] = row.data?.[col.key];
      if (spec.validate(db, data, orgId).length > 0) continue;            // 服务端再审一遍

      const key = String(data[spec.dedupeKey] ?? '').trim();
      const existing = key
        ? (spec.orgScoped
          ? db.prepare(`SELECT id FROM ${spec.table} WHERE ${spec.dedupeKey} = ? AND org_id = ?`).get(key, orgId)
          : db.prepare(`SELECT id FROM ${spec.table} WHERE ${spec.dedupeKey} = ?`).get(key))
        : null;
      cleaned.push({
        rowNo: row.rowNo,
        data: spec.normalize(db, data, orgId),
        errors: [],
        action: existing ? (strategy === 'update' ? 'update' : 'skip') : 'create',
        existingId: existing?.id || null,
      });
    }

    if (cleaned.length === 0) return res.status(IMPORT.NO_VALID_ROWS.status).json(IMPORT.NO_VALID_ROWS.toJSON());

    const { created, updated, skipped } = svc.importRows(db, spec, cleaned, req.user, orgId);

    // 用 logAudit 而非 auditLog 中间件：中间件会把整个请求体（可能上千行）写进 detail
    logAudit(req.user?.id, 'batch_import_commit', 'import', spec.key, {
      entity: spec.key,
      strategy,
      created: created.length,
      updated: updated.length,
      skipped: skipped.length,
      keySample: created.slice(0, 5).map(r => r.key),
    }, req.ip);

    res.json({
      entity: spec.key,
      label: spec.label,
      strategy,
      created: created.length,
      updated: updated.length,
      skipped: skipped.length,
      message: `导入完成：新增 ${created.length} 条，更新 ${updated.length} 条，跳过 ${skipped.length} 条`,
    });
  });

  return router;
}

module.exports = { createImportRouter };
