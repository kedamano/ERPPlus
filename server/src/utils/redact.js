/**
 * 日志与审计脱敏工具
 *
 * 目标：任何进入日志/审计/错误响应的请求数据，都不应泄露密码、令牌、密钥、
 * 证件号、银行卡等敏感字段；URL 查询串中的 token 同样需要脱敏。
 */
const SENSITIVE_KEY_RE = /(password|passwd|secret|token|authorization|cookie|api[_-]?key|credit[_-]?card|id[_-]?card|bank[_-]?account)/i;
const REDACTED = '***REDACTED***';

function isSensitiveKey(key) {
  return SENSITIVE_KEY_RE.test(String(key));
}

function truncateString(value, maxStringLength) {
  if (typeof value !== 'string') return value;
  if (value.length <= maxStringLength) return value;
  return value.slice(0, maxStringLength) + '...[truncated]';
}

function redact(value, options = {}) {
  const maxDepth = options.maxDepth ?? 6;
  const maxStringLength = options.maxStringLength ?? 2000;
  const seen = new WeakSet();

  function walk(current, depth) {
    if (current === null || current === undefined) return current;
    if (typeof current === 'string') return truncateString(current, maxStringLength);
    if (typeof current !== 'object') return current;
    if (depth >= maxDepth) return '[MaxDepth]';
    if (seen.has(current)) return '[Circular]';
    seen.add(current);

    if (Array.isArray(current)) {
      return current.map(item => walk(item, depth + 1));
    }

    if (current instanceof Date) return current.toISOString();
    if (Buffer.isBuffer(current)) return `[Buffer ${current.length} bytes]`;

    const result = {};
    for (const [key, val] of Object.entries(current)) {
      result[key] = isSensitiveKey(key) ? REDACTED : walk(val, depth + 1);
    }
    return result;
  }

  return walk(value, 0);
}

function sanitizeUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.includes('?')) return rawUrl;
  const queryIndex = rawUrl.indexOf('?');
  const base = rawUrl.slice(0, queryIndex);
  const query = rawUrl.slice(queryIndex + 1);
  const hashIndex = query.indexOf('#');
  const queryPart = hashIndex === -1 ? query : query.slice(0, hashIndex);
  const hashPart = hashIndex === -1 ? '' : query.slice(hashIndex);
  const params = new URLSearchParams(queryPart);
  let changed = false;
  for (const key of [...params.keys()]) {
    if (isSensitiveKey(key)) {
      params.set(key, REDACTED);
      changed = true;
    }
  }
  if (!changed) return rawUrl;
  return `${base}?${params.toString()}${hashPart}`;
}

module.exports = { redact, sanitizeUrl, isSensitiveKey, REDACTED };
