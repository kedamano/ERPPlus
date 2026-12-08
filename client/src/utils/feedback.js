import { toast } from '../components/ui/Toast'

/**
 * 统一错误文案提取。
 *
 * 后端错误体约定为 { error, code, status, details? }，axios 拦截器已把
 * response.data 作为 reject 值抛出；网络层错误则是原生 Error。
 * 页面只需要 `notifyError(e, '保存失败')`，不必各写一套 e.error || '...'。
 */
export function errorMessage(err, fallback = '操作失败') {
  if (!err) return fallback
  if (typeof err === 'string') return err || fallback

  const raw = err.error || err.message
  if (raw && typeof raw === 'string') {
    // axios 原生错误文案是英文，替换成可读提示
    if (/network\s*error/i.test(raw)) return '网络异常，请检查网络连接后重试'
    if (/timeout/i.test(raw)) return '请求超时，请稍后重试'
    return raw
  }
  if (err.code === 'ECONNABORTED') return '请求超时，请稍后重试'
  return fallback
}

/** 提取错误码（便于后续按错误码做差异化处理或埋点） */
export function errorCode(err) {
  return err?.code ?? null
}

/** 弹出错误提示，并返回文案，方便调用方同时记录/展示 */
export function notifyError(err, fallback = '操作失败') {
  const message = errorMessage(err, fallback)
  toast.error(message)
  return message
}

export function notifySuccess(message) {
  if (message) toast.success(message)
}

export function notifyInfo(message) {
  if (message) toast.info(message)
}
