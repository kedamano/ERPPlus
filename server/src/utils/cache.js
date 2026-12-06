/**
 * 进程内 TTL 读缓存
 *
 * 适用：读多写少、可容忍秒级陈旧的数据（系统配置、BI 概览、部门树）。
 * 失效方式：写操作处显式 invalidate(key/prefix)，或订阅事件总线自动失效。
 *
 * 单实例进程内 Map 即可；多实例部署需换共享存储（接口保持不变）。
 */
const { incCounter } = require('../middleware/metrics');

const store = new Map(); // key -> { value, expiresAt }

function get(key) {
  const entry = store.get(key);
  if (!entry) { incCounter('erp_cache_misses_total'); return undefined; }
  if (entry.expiresAt <= Date.now()) {
    store.delete(key);
    incCounter('erp_cache_misses_total');
    return undefined;
  }
  incCounter('erp_cache_hits_total');
  return entry.value;
}

function set(key, value, ttlMs = 30000) {
  store.set(key, { value, expiresAt: Date.now() + ttlMs });
  return value;
}

/** 精确失效或按前缀批量失效 */
function invalidate(keyOrPrefix) {
  if (store.has(keyOrPrefix)) {
    store.delete(keyOrPrefix);
    return;
  }
  for (const key of store.keys()) {
    if (key.startsWith(keyOrPrefix)) store.delete(key);
  }
}

function clear() {
  store.clear();
}

function size() {
  return store.size;
}

/**
 * 带缓存执行：命中返回缓存，未命中执行 fn 并写入。
 * @param {string} key
 * @param {() => any} fn
 * @param {number} [ttlMs]
 */
function withCache(key, fn, ttlMs = 30000) {
  const hit = get(key);
  if (hit !== undefined) return hit;
  return set(key, fn(), ttlMs);
}

module.exports = { get, set, invalidate, clear, size, withCache };
