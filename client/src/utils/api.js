import axios from 'axios';

const api = axios.create({
  baseURL: '/api',
  timeout: 15000,
});

// 同一权限、组织、参数下的 GET 请求复用进行中的 Promise，避免快速切换页面时重复打满限流。
const inFlightGet = new Map();

function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`;
}

function getRequestKey(url, config = {}) {
  const token = localStorage.getItem('erp_token') || '';
  const orgId = localStorage.getItem('erp_org_id') || '';
  const params = config.params ? stableStringify(config.params) : '';
  return `GET:${url}:${params}:${orgId}:${token}`;
}

const originalGet = api.get.bind(api);
api.get = (url, config = {}) => {
  if (config?._noDedupe || config?.signal) return originalGet(url, config);
  const key = getRequestKey(url, config);
  if (inFlightGet.has(key)) return inFlightGet.get(key);
  const promise = originalGet(url, config).finally(() => {
    if (inFlightGet.get(key) === promise) inFlightGet.delete(key);
  });
  inFlightGet.set(key, promise);
  return promise;
};

// 是否正在刷新 Token（防止多个并发请求同时触发刷新）
let isRefreshing = false;
// 等待刷新完成的请求队列
let refreshSubscribers = [];

/**
 * 将等待中的请求推入队列（等待 Token 刷新后重试）
 */
function subscribeTokenRefresh(callback) {
  refreshSubscribers.push(callback);
}

/**
 * Token 刷新完成后，通知队列中的请求使用新 Token 重试
 */
function onTokenRefreshed(newToken) {
  refreshSubscribers.forEach(cb => cb(newToken));
  refreshSubscribers = [];
}

/**
 * 生成幂等键。写请求（POST/PUT/PATCH）自动携带，
 * 使网络重试/用户连点不会造成重复业务副作用（重复付款、重复收货等）。
 * 401 刷新后的重试复用同一 config，因此键不变——重放命中服务端幂等记录，行为正确。
 */
function newIdempotencyKey() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return 'idem-' + Date.now() + '-' + Math.random().toString(36).slice(2, 12);
}

api.interceptors.request.use(config => {
  const token = localStorage.getItem('erp_token');
  if (token) config.headers.Authorization = `Bearer ${token}`;
  const orgId = localStorage.getItem('erp_org_id');
  if (orgId) config.headers['X-Org-Id'] = orgId;
  const method = (config.method || 'get').toLowerCase();
  if (['post', 'put', 'patch'].includes(method) && !config.headers['Idempotency-Key']) {
    config.headers['Idempotency-Key'] = newIdempotencyKey();
  }
  return config;
});

api.interceptors.response.use(
  res => res.data,
  async err => {
    const originalRequest = err.config;

    // 401 且不是刷新接口本身 → 尝试自动刷新 Token
    if (err.response?.status === 401 && !originalRequest._retry && !originalRequest.url.includes('/auth/refresh')) {
      originalRequest._retry = true;

      if (!isRefreshing) {
        isRefreshing = true;
        try {
          const currentToken = localStorage.getItem('erp_token');
          if (!currentToken) throw new Error('No token');

          const res = await fetch('/api/auth/refresh', {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${currentToken}` },
          }).then(r => r.json());

          if (res.token) {
            localStorage.setItem('erp_token', res.token);
            if (res.user) localStorage.setItem('erp_user', JSON.stringify(res.user));
            onTokenRefreshed(res.token);
            originalRequest.headers.Authorization = `Bearer ${res.token}`;
            return api(originalRequest);
          }
          throw new Error('Refresh failed');
        } catch (_refreshError) {
          // 刷新失败，清除会话并跳转登录
          localStorage.removeItem('erp_token');
          localStorage.removeItem('erp_user');
          window.location.href = '/login';
          return Promise.reject(_refreshError);
        } finally {
          isRefreshing = false;
        }
      }

      // 如果已经在刷新中，将当前请求排队等待
      return new Promise(resolve => {
        subscribeTokenRefresh(newToken => {
          originalRequest.headers.Authorization = `Bearer ${newToken}`;
          resolve(api(originalRequest));
        });
      });
    }

    // 非 401 错误或无 Token，直接返回错误
    if (err.response?.status === 401) {
      localStorage.removeItem('erp_token');
      localStorage.removeItem('erp_user');
      window.location.href = '/login';
    }
    const status = err.response?.status;
    const payload = err.response?.data;
    const normalized = payload && typeof payload === 'object' && !Array.isArray(payload)
      ? { ...payload }
      : { error: typeof payload === 'string' && payload ? payload : (err.message || '请求失败') };
    normalized.status = status;
    normalized.isRateLimit = status === 429;
    normalized.retryAfter = err.response?.headers?.['retry-after'] || null;
    return Promise.reject(normalized);
  }
);

/**
 * 与 axios 实例行为一致：附带 Bearer、遇 401 清会话并跳转登录。
 * 用于流式接口、上传等不宜走 axios 的场景。
 */
export function apiFetch(input, init = {}) {
  const headers = new Headers(init.headers ?? undefined);
  const token = localStorage.getItem('erp_token');
  if (token) headers.set('Authorization', `Bearer ${token}`);
  const orgId = localStorage.getItem('erp_org_id');
  if (orgId) headers.set('X-Org-Id', orgId);
  return fetch(input, { ...init, headers }).then(res => {
    if (res.status === 401) {
      localStorage.removeItem('erp_token');
      localStorage.removeItem('erp_user');
      window.location.href = '/login';
      return Promise.reject(new Error('Unauthorized'));
    }
    return res;
  });
}

export default api;
