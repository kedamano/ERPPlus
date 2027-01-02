import { describe, it, expect } from 'vitest'
import {
  withRequestSignal,
  getAmbientSignal,
  createCanceledError,
  isCanceledError,
} from '@/utils/requestSignal'

describe('requestSignal', () => {
  it('withRequestSignal 在同步执行期间暴露信号并在结束后恢复', () => {
    const controller = new AbortController()
    expect(getAmbientSignal()).toBeNull()
    const result = withRequestSignal(controller.signal, (signal) => {
      expect(getAmbientSignal()).toBe(controller.signal)
      expect(signal).toBe(controller.signal)
      return 'ok'
    })
    expect(result).toBe('ok')
    expect(getAmbientSignal()).toBeNull()
  })

  it('withRequestSignal 在 fn 抛错时仍会恢复外层信号', () => {
    const outer = new AbortController()
    const inner = new AbortController()
    expect(() => withRequestSignal(outer.signal, () => {
      expect(() => withRequestSignal(inner.signal, () => { throw new Error('boom') })).toThrow('boom')
      expect(getAmbientSignal()).toBe(outer.signal)
    })).not.toThrow()
    expect(getAmbientSignal()).toBeNull()
  })

  it('createCanceledError 生成的错误可被 isCanceledError 识别', () => {
    const err = createCanceledError()
    expect(err.isCanceled).toBe(true)
    expect(err.code).toBe('ERR_CANCELED')
    expect(err.name).toBe('CanceledError')
    expect(isCanceledError(err)).toBe(true)
  })

  it('isCanceledError 兼容 AbortError / CanceledError 与普通错误', () => {
    const abortErr = new Error('aborted')
    abortErr.name = 'AbortError'
    expect(isCanceledError(abortErr)).toBe(true)
    const axiosCanceled = { code: 'ERR_CANCELED' }
    expect(isCanceledError(axiosCanceled)).toBe(true)
    expect(isCanceledError(new Error('network'))).toBe(false)
    expect(isCanceledError(null)).toBe(false)
    expect(isCanceledError(undefined)).toBe(false)
  })
})
