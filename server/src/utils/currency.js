/**
 * 多币种辅助：读取币种汇率并折算为本位币。
 * currencies.rate_to_base 表示 1 单位该币种折合本位币金额。
 */
const { getDb } = require('../database/db');

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

function listCurrencies(db = getDb()) {
  return db.prepare('SELECT * FROM currencies ORDER BY is_base DESC, code').all();
}

function getCurrency(code, db = getDb()) {
  const normalized = String(code || 'CNY').trim().toUpperCase();
  return db.prepare('SELECT * FROM currencies WHERE code = ?').get(normalized) || null;
}

/**
 * 解析单据币种与汇率。
 * @returns {{ currency: string, exchangeRate: number, error?: string }}
 */
function resolveCurrency(input, db = getDb()) {
  const code = String(input || 'CNY').trim().toUpperCase();
  const row = getCurrency(code, db);
  if (!row) return { currency: code, exchangeRate: 1, error: `不支持的币种：${code}` };
  const rate = Number(row.rate_to_base);
  if (!Number.isFinite(rate) || rate <= 0) {
    return { currency: code, exchangeRate: 1, error: `币种 ${code} 汇率配置无效` };
  }
  return { currency: code, exchangeRate: rate };
}

function convertToBase(amount, currencyCode, db = getDb()) {
  const { exchangeRate, error } = resolveCurrency(currencyCode, db);
  if (error) return { amount: 0, exchangeRate: 1, error };
  return { amount: round2((Number(amount) || 0) * exchangeRate), exchangeRate };
}

module.exports = { round2, listCurrencies, getCurrency, resolveCurrency, convertToBase };
