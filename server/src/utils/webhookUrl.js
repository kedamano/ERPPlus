/**
 * Webhook URL 安全校验
 *
 * 生产环境默认禁止指向本机、内网、链路本地与云元数据地址，降低 SSRF 风险；
 * 开发/测试环境可通过 WEBHOOK_ALLOW_PRIVATE=true 或 NODE_ENV!=production 放行，
 * 便于本地接收端联调。
 */
const dns = require('dns');
const net = require('net');

function isPrivateIp(ip) {
  if (typeof ip !== 'string') return false;
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a === 198 && (b === 18 || b === 19)) return true;
    if (a >= 224) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    if (lower === '::' || lower === '::1') return true;
    if (lower.startsWith('::ffff:')) {
      const mapped = lower.slice(7);
      if (net.isIPv4(mapped)) return isPrivateIp(mapped);
    }
    const first = parseInt(lower.split(':')[0] || '0', 16);
    if ((first & 0xfe00) === 0xfc00) return true;
    if ((first & 0xffc0) === 0xfe80) return true;
    if ((first & 0xff00) === 0xff00) return true;
    return false;
  }
  return false;
}

function isPrivateHostname(hostname) {
  const host = hostname.toLowerCase();
  return host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal');
}

function defaultAllowPrivate() {
  return process.env.NODE_ENV !== 'production' || process.env.WEBHOOK_ALLOW_PRIVATE === 'true';
}

async function validateWebhookUrl(rawUrl, options = {}) {
  const allowPrivate = options.allowPrivate ?? defaultAllowPrivate();
  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error('Webhook URL 格式不正确');
  }
  if (!['http:', 'https:'].includes(url.protocol)) {
    throw new Error('Webhook URL 必须为 http(s) 地址');
  }
  if (url.username || url.password) {
    throw new Error('Webhook URL 不允许包含认证信息');
  }
  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  if (!hostname) throw new Error('Webhook URL 缺少主机名');

  if (isPrivateHostname(hostname)) {
    if (!allowPrivate) throw new Error('Webhook URL 不允许指向本机或内网地址');
    return url.toString();
  }

  if (net.isIP(hostname)) {
    if (!allowPrivate && isPrivateIp(hostname)) {
      throw new Error('Webhook URL 不允许指向内网或保留地址');
    }
    return url.toString();
  }

  if (!allowPrivate) {
    let records;
    try {
      records = await dns.promises.lookup(hostname, { all: true, verbatim: true });
    } catch {
      throw new Error('Webhook URL 主机名无法解析');
    }
    if (!records.length || records.some(record => isPrivateIp(record.address))) {
      throw new Error('Webhook URL 解析到内网或保留地址');
    }
  }
  return url.toString();
}

module.exports = { isPrivateIp, isPrivateHostname, validateWebhookUrl, defaultAllowPrivate };
