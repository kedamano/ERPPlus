/**
 * 单据 OCR —— 上传发票 / 采购单 / 销售单 / 收据图片，由 GLM-4V 抽取结构化字段。
 *
 * 设计边界：
 *  - 只做「识别 + 预填」，不直接落库；最终由用户在表单中确认后保存。
 *  - 未配置 GLM_API_KEY 时返回明确错误（503），不影响其他功能。
 *  - 图片只以 base64 传给模型，不落盘；校验 MIME 与文件魔数，限制 8MB。
 */
const { AppError, OCR } = require('../../../../services/shared/src/errors');

const GLM_API_URL = 'https://open.bigmodel.cn/api/paas/v4/chat/completions';
const DOC_TYPES = ['invoice', 'purchase_order', 'sales_order', 'receipt'];
const DOC_TYPE_LABELS = {
  invoice: '发票',
  purchase_order: '采购订单',
  sales_order: '销售订单',
  receipt: '收据',
};
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const SUPPORTED_MIME = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'];

function isConfigured() {
  return !!process.env.GLM_API_KEY;
}

function getModel() {
  return process.env.GLM_VISION_MODEL || 'glm-4v-flash';
}

function detectMime(buf) {
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png';
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

function parseImage(image) {
  if (typeof image !== 'string' || !image.trim()) throw AppError.of(OCR.INVALID_IMAGE);
  const trimmed = image.trim();
  let mime = null;
  let base64 = trimmed;
  const match = /^data:([^;]+);base64,(.+)$/s.exec(trimmed);
  if (match) {
    mime = match[1].toLowerCase();
    base64 = match[2];
  }
  if (mime && !SUPPORTED_MIME.includes(mime)) throw AppError.of(OCR.INVALID_IMAGE);
  if (!/^[A-Za-z0-9+/=\s]+$/.test(base64)) throw AppError.of(OCR.INVALID_IMAGE);
  const buf = Buffer.from(base64.replace(/\s/g, ''), 'base64');
  if (!buf.length) throw AppError.of(OCR.INVALID_IMAGE);
  if (buf.length > MAX_IMAGE_BYTES) throw AppError.of(OCR.IMAGE_TOO_LARGE);
  const detected = detectMime(buf);
  if (!detected) throw AppError.of(OCR.INVALID_IMAGE);
  if (mime && mime !== 'image/jpg' && mime !== detected) throw AppError.of(OCR.INVALID_IMAGE);
  const finalMime = detected;
  return {
    mime: finalMime,
    base64: buf.toString('base64'),
    dataUrl: `data:${finalMime};base64,${buf.toString('base64')}`,
    size: buf.length,
  };
}

function toNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value !== 'string') return 0;
  const cleaned = value.replace(/[¥￥,\s]/g, '').replace(/元$/, '');
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : 0;
}

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function normalizeDate(value) {
  if (typeof value !== 'string') return null;
  const m = /(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})/.exec(value.trim());
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const dt = new Date(y, mo - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return null;
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function parseModelJson(content) {
  if (typeof content !== 'string') return null;
  let text = content.trim();
  const fence = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(text);
  if (fence) text = fence[1].trim();
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
}

function normalizeResult(raw, docTypeHint) {
  const data = raw && typeof raw === 'object' ? raw : {};
  const rawType = typeof data.doc_type === 'string' ? data.doc_type : (typeof data.docType === 'string' ? data.docType : '');
  const docType = DOC_TYPES.includes(rawType) ? rawType : (DOC_TYPES.includes(docTypeHint) ? docTypeHint : 'invoice');

  const tax = Math.max(0, round2(toNumber(data.tax)));
  let total = Math.max(0, round2(toNumber(data.total)));
  let amount = Math.max(0, round2(toNumber(data.amount)));
  if (!amount && total) amount = Math.max(0, round2(total - tax));
  if (!total && amount) total = round2(amount + tax);

  const items = Array.isArray(data.items)
    ? data.items.slice(0, 50).map(item => {
      const name = typeof item?.name === 'string' ? item.name.trim().slice(0, 120) : '';
      const quantity = Math.max(0, round2(toNumber(item?.quantity)));
      const unitPrice = Math.max(0, round2(toNumber(item?.unit_price ?? item?.unitPrice)));
      const itemAmount = Math.max(0, round2(toNumber(item?.amount) || quantity * unitPrice));
      return { name, quantity, unitPrice, amount: itemAmount };
    }).filter(item => item.name)
    : [];

  const confidenceRaw = toNumber(data.confidence);
  const confidence = confidenceRaw > 1 ? Math.min(1, confidenceRaw / 100) : Math.min(1, Math.max(0, confidenceRaw || 0.8));

  return {
    docType,
    docTypeLabel: DOC_TYPE_LABELS[docType],
    documentNo: typeof data.document_no === 'string' ? data.document_no.trim().slice(0, 64) : (typeof data.documentNo === 'string' ? data.documentNo.trim().slice(0, 64) : ''),
    date: normalizeDate(data.date),
    dueDate: normalizeDate(data.due_date ?? data.dueDate),
    counterparty: typeof data.counterparty === 'string' ? data.counterparty.trim().slice(0, 120) : '',
    amount,
    tax,
    total,
    currency: typeof data.currency === 'string' ? data.currency.trim().slice(0, 8).toUpperCase() || 'CNY' : 'CNY',
    items,
    confidence: round2(confidence),
    notes: typeof data.notes === 'string' ? data.notes.trim().slice(0, 300) : '',
  };
}

function buildPrompt(docType) {
  const hint = DOC_TYPE_LABELS[docType] || '发票';
  return [
    `请识别这张企业单据图片（优先按「${hint}」理解），只输出一个 JSON 对象，不要输出 Markdown 或解释。`,
    'JSON 字段：',
    '{',
    '  "doc_type": "invoice | purchase_order | sales_order | receipt",',
    '  "document_no": "单据号/发票号，没有则空字符串",',
    '  "date": "开票/下单日期，格式 YYYY-MM-DD，没有则 null",',
    '  "due_date": "到期/交付日期，格式 YYYY-MM-DD，没有则 null",',
    '  "counterparty": "客户或供应商名称",',
    '  "amount": 不含税金额（数字，没有则 0）,',
    '  "tax": 税额（数字，没有则 0）,',
    '  "total": 含税合计（数字）,',
    '  "currency": "CNY",',
    '  "items": [{ "name": "商品/服务名称", "quantity": 数量, "unit_price": 单价, "amount": 小计 }],',
    '  "confidence": 0 到 1 之间的识别置信度,',
    '  "notes": "其他需要说明的信息"',
    '}',
    '金额只保留数字，不要带货币符号或千分位；看不清的字段用空字符串、null 或 0，不要编造。',
  ].join('\n');
}

async function extractDocument({ image, docType = 'invoice' }) {
  if (!DOC_TYPES.includes(docType)) throw AppError.of(OCR.INVALID_DOC_TYPE);
  const parsed = parseImage(image);
  if (!isConfigured()) throw AppError.of(OCR.NOT_CONFIGURED);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25000);
  let response;
  try {
    response = await fetch(GLM_API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${process.env.GLM_API_KEY}`,
      },
      body: JSON.stringify({
        model: getModel(),
        messages: [
          {
            role: 'system',
            content: '你是严谨的企业单据识别助手。只根据图片中可见内容抽取字段，输出严格 JSON，不编造数据。',
          },
          {
            role: 'user',
            content: [
              { type: 'image_url', image_url: { url: parsed.dataUrl } },
              { type: 'text', text: buildPrompt(docType) },
            ],
          },
        ],
        temperature: 0.1,
        max_tokens: 1500,
        stream: false,
      }),
      signal: controller.signal,
    });
  } catch (e) {
    if (e?.name === 'AbortError') throw AppError.of(OCR.RECOGNITION_TIMEOUT);
    throw AppError.of(OCR.RECOGNITION_FAILED);
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) throw AppError.of(OCR.RECOGNITION_FAILED);
  let payload;
  try {
    payload = await response.json();
  } catch {
    throw AppError.of(OCR.RECOGNITION_FAILED);
  }
  const content = payload?.choices?.[0]?.message?.content;
  const raw = parseModelJson(content);
  if (!raw) throw AppError.of(OCR.RECOGNITION_FAILED);

  return {
    ...normalizeResult(raw, docType),
    model: getModel(),
    provider: 'glm',
    imageSize: parsed.size,
  };
}

module.exports = {
  DOC_TYPES,
  DOC_TYPE_LABELS,
  MAX_IMAGE_BYTES,
  isConfigured,
  getModel,
  parseImage,
  normalizeResult,
  extractDocument,
};
