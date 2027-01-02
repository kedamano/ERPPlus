/**
 * 请求取消信号工具（独立模块，避免被测试里对 utils/api 的 mock 影响）
 *
 * ambientSignal：在同步执行 loader 期间注入 AbortSignal，使 loader 内部调用的 api.get
 * 自动携带取消信号，无需逐个改造上百处 loader。
 */

let ambientSignal = null;

/** 获取当前同步执行上下文里的取消信号（无则 null） */
export function getAmbientSignal() {
  return ambientSignal;
}

/** 在同步执行 fn 期间注入 AbortSignal */
export function withRequestSignal(signal, fn) {
  const prev = ambientSignal;
  ambientSignal = signal || null;
  try {
    return fn(signal);
  } finally {
    ambientSignal = prev;
  }
}

/** 归一化的「请求已取消」错误（不是业务错误，UI 不应展示） */
export function createCanceledError() {
  const err = new Error('请求已取消');
  err.name = 'CanceledError';
  err.code = 'ERR_CANCELED';
  err.isCanceled = true;
  return err;
}

export function isCanceledError(err) {
  return Boolean(
    err
    && (err.isCanceled
      || err.code === 'ERR_CANCELED'
      || err.name === 'CanceledError'
      || err.name === 'AbortError')
  );
}
