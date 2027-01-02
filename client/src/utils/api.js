import axios from 'axios';
import { getAmbientSignal, createCanceledError, isCanceledError } from './requestSignal';

export { withRequestSignal, createCanceledError, isCanceledError } from './requestSignal';

const api = axios.create({
  baseURL: '/api',
  timeout: 15000,
});

// 同一权限、组织、参数下的 GET 请求复用进行中的 Promise，避免快速切换页面时重复打满限流。
// 取消语义：每个调用方通过自己的 AbortSignal 订阅共享请求；仅当所有订阅方都取消时，
// 才真正 abort 底层 XHR —— 这样组件卸载能释放网络请求，又不会误取消被其他页面复用的请求。
// inFlightGet: key -> { controller, promise, waiters }
const inFlightGet = new Map();

function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`;
}

function getRequestKey(url, config = {}) {
  const token = localStorage.getItem('erp_token') || '';
  const orgId = config._orgId || localStorage.getItem('erp_org_id') || '';
  const params = config.params ? stableStringify(config.params) : '';
  return `GET:${url}:${params}:${orgId}:${token}`;
}

const originalGet = api.get.bind(api);
api.get = (url, config = {}) => {
  if (config?._noDedupe) return originalGet(url, config);
  const signal = config?.signal || getAmbientSignal() || null;
  if (signal?.aborted) return Promise.reject(createCanceledError());
  const key = getRequestKey(url, config);
  let entry = inFlightGet.get(key);
  if (!entry) {
    const controller = new AbortController();
    const sharedConfig = { ...config };
    delete sharedConfig.signal;
    const promise = originalGet(url, { ...sharedConfig, signal: controller.signal });
    entry = { controller, promise, waiters: 0 };
    inFlightGet.set(key, entry);
    const cleanup = () => { if (inFlightGet.get(key) === entry) inFlightGet.delete(key); };
    // 用 then(onFulfilled, onRejected) 挂清理，避免把既有的拒绝转成未处理异常。
    promise.then(cleanup, cleanup);
  }
  entry.waiters += 1;
  return new Promise((resolve, reject) => {
    let settled = false;
    const onAbort = () => {
      if (settled) return;
      settled = true;
      entry.waiters -= 1;
      if (entry.waiters <= 0) {
        if (inFlightGet.get(key) === entry) inFlightGet.delete(key);
        entry.controller.abort();
      }
      reject(createCanceledError());
    };
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
    entry.promise.then(
      res => {
        if (settled) return;
        settled = true;
        if (signal) signal.removeEventListener('abort', onAbort);
        resolve(res);
      },
      err => {
        if (settled) return;
        settled = true;
        if (signal) signal.removeEventListener('abort', onAbort);
        reject(err);
      }
    );
  });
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
  const orgId = config._orgId || localStorage.getItem('erp_org_id');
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
    // 主动取消（组件卸载、切换查询条件）不是错误，归一化为可识别的取消标记
    if (isCanceledError(err)) {
      return Promise.reject(createCanceledError());
    }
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
