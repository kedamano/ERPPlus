const express = require('express');
const { authenticate } = require('../../middleware/auth');
const { logAudit } = require('../../middleware/audit');
const { publish } = require('../../utils/events');
const { hasModuleAccess } = require('../insights/actions.service');
const { DOC_TYPES, DOC_TYPE_LABELS, MAX_IMAGE_BYTES, isConfigured, getModel, extractDocument } = require('./ocr.service');

const MODULE_BY_TYPE = {
  invoice: 'finance',
  receipt: 'finance',
  purchase_order: 'inventory',
  sales_order: 'crm',
};

function sendError(res, e, fallback = '单据识别失败') {
  if (e && e.status && e.code) {
    return res.status(e.status).json({ error: e.message, code: e.code });
  }
  return res.status(500).json({ error: `${fallback}: ${e?.message || '未知错误'}` });
}

function createOcrRouter() {
  const router = express.Router();
  router.use(authenticate);

  /** GET /api/ocr/status — 识别服务状态与支持的单据类型 */
  router.get('/status', (req, res) => {
    res.json({
      configured: isConfigured(),
      model: getModel(),
      supportedTypes: DOC_TYPES.map(key => ({ key, label: DOC_TYPE_LABELS[key], module: MODULE_BY_TYPE[key] })),
      maxSizeMB: Math.round(MAX_IMAGE_BYTES / 1024 / 1024),
    });
  });

  /** POST /api/ocr/extract — 识别单据图片并返回结构化字段（不落库） */
  router.post('/extract', async (req, res) => {
    try {
      const docType = req.body?.docType || req.body?.doc_type || 'invoice';
      if (!DOC_TYPES.includes(docType)) {
        return res.status(400).json({ error: '不支持的单据类型', code: 1010000006 });
      }
      const module = MODULE_BY_TYPE[docType];
      if (!hasModuleAccess(req.authz, module)) {
        return res.status(403).json({ error: '无权识别该类型单据', code: 10010000003 });
      }
      const result = await extractDocument({ image: req.body?.image, docType });
      logAudit(req.user?.id, 'ocr_extract', 'ocr', result.docType, {
        document_no: result.documentNo,
        counterparty: result.counterparty,
        total: result.total,
        confidence: result.confidence,
        model: result.model,
      }, req.ip);
      publish('ocr.extracted', {
        docType: result.docType,
        documentNo: result.documentNo,
        counterparty: result.counterparty,
        total: result.total,
        confidence: result.confidence,
      }, { actorId: req.user?.id });
      res.json(result);
    } catch (e) {
      sendError(res, e, '单据识别失败');
    }
  });

  return router;
}

module.exports = { createOcrRouter };
