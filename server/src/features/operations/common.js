const { getDb } = require('../../database/db');
const { currentOrgId } = require('../../utils/org');
const { parsePagination, paginate } = require('../../middleware/pagination');
const { auditLog } = require('../../middleware/audit');
const { v4: uuidv4 } = require('uuid');

const pad = (n) => String(n).padStart(2, '0');
const fmtDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => fmtDate(new Date());
const genNo = (prefix) => prefix + new Date().toISOString().slice(0, 10).replace(/-/g, '') + String(Date.now()).slice(-5);

function parseJson(value, fallback) {
  if (value === null || value === undefined || value === '') return fallback;
  if (typeof value === 'object') return value;
  try { return JSON.parse(value); } catch { return fallback; }
}

function wrap(fn) {
  return (req, res) => {
    try {
      const db = getDb();
      const run = req.method === 'GET' ? () => fn(req, res) : db.transaction(() => fn(req, res));
      const result = run();
      if (result !== undefined && !res.headersSent) res.json(result);
    } catch (e) {
      if (!res.headersSent) res.status(e.status || 500).json({ error: e.message || '服务器内部错误' });
    }
  };
}

function badRequest(message, status = 400) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function pagedQuery(db, { req, select, from, where = 'WHERE 1=1', params = [], orderBy = 'created_at DESC' }) {
  const { page, limit, offset } = parsePagination(req.query);
  const total = db.prepare(`SELECT COUNT(*) as cnt FROM ${from} ${where}`).get(...params).cnt;
  const data = db.prepare(`SELECT ${select} FROM ${from} ${where} ORDER BY ${orderBy} LIMIT ? OFFSET ?`).all(...params, limit, offset);
  return paginate(data, total, page, limit);
}

function requireFields(body, fields) {
  for (const field of fields) {
    const value = body?.[field];
    if (value === undefined || value === null || String(value).trim() === '') {
      throw badRequest(`字段 ${field} 不能为空`);
    }
  }
}

function toNumber(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

module.exports = {
  getDb, currentOrgId, uuidv4, today, genNo, parseJson, wrap, badRequest,
  pagedQuery, parsePagination, paginate, auditLog, requireFields, toNumber,
};
