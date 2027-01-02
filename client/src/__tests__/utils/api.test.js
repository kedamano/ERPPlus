import { describe, it, expect, vi, beforeEach } from 'vitest'

const { fakeGet, fakeInstance } = vi.hoisted(() => {
  const fakeGet = vi.fn()
  const fakeInstance = {
    get: fakeGet,
    interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } },
  }
  return { fakeGet, fakeInstance }
})

vi.mock('axios', () => ({ default: { create: vi.fn(() => fakeInstance) } }))

import api, { withRequestSignal, isCanceledError } from '@/utils/api'

function deferred() {
  let resolve
  let reject
  const promise = new Promise((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

describe('api.get 去重与请求取消', () => {
  beforeEach(() => {
    fakeGet.mockReset()
    localStorage.clear()
  })

  it('相同 key 的并发 GET 复用同一个底层请求，结果同时返回给所有调用方', async () => {
    const d = deferred()
    fakeGet.mockReturnValueOnce(d.promise)
    const p1 = api.get('/dedupe-items', { params: { page: 1 } })
    const p2 = api.get('/dedupe-items', { params: { page: 1 } })
    expect(fakeGet).toHaveBeenCalledTimes(1)
    d.resolve({ data: [1, 2], total: 2 })
    await expect(p1).resolves.toEqual({ data: [1, 2], total: 2 })
    await expect(p2).resolves.toEqual({ data: [1, 2], total: 2 })
  })

  it('_noDedupe 或不同参数不会复用请求', async () => {
    fakeGet.mockResolvedValue({ data: [] })
    await api.get('/dedupe-items', { params: { page: 2 } })
    await api.get('/dedupe-items', { params: { page: 2 }, _noDedupe: true })
    expect(fakeGet).toHaveBeenCalledTimes(2)
  })

  it('多个订阅方只取消其中一个时，不中断被其他方复用的底层请求', async () => {
    const d = deferred()
    fakeGet.mockReturnValueOnce(d.promise)
    const c1 = new AbortController()
    const c2 = new AbortController()
    const p1 = api.get('/shared', { params: { page: 1 }, signal: c1.signal })
    const p2 = api.get('/shared', { params: { page: 1 }, signal: c2.signal })
    expect(fakeGet).toHaveBeenCalledTimes(1)
    const underlyingSignal = fakeGet.mock.calls[0][1].signal
    c1.abort()
    await expect(p1).rejects.toSatisfy(isCanceledError)
    expect(underlyingSignal.aborted).toBe(false)
    d.resolve({ data: ['ok'] })
    await expect(p2).resolves.toEqual({ data: ['ok'] })
  })

  it('所有订阅方都取消时才真正 abort 底层请求，且新请求会重新发起', async () => {
    const d = deferred()
    fakeGet.mockReturnValueOnce(d.promise)
    const c1 = new AbortController()
    const c2 = new AbortController()
    const p1 = api.get('/shared-all', { params: { page: 1 }, signal: c1.signal })
    const p2 = api.get('/shared-all', { params: { page: 1 }, signal: c2.signal })
    const underlyingSignal = fakeGet.mock.calls[0][1].signal
    c1.abort()
    expect(underlyingSignal.aborted).toBe(false)
    c2.abort()
    expect(underlyingSignal.aborted).toBe(true)
    await expect(p1).rejects.toSatisfy(isCanceledError)
    await expect(p2).rejects.toSatisfy(isCanceledError)

    fakeGet.mockResolvedValueOnce({ data: ['fresh'] })
    await expect(api.get('/shared-all', { params: { page: 1 } })).resolves.toEqual({ data: ['fresh'] })
    expect(fakeGet).toHaveBeenCalledTimes(2)
  })

  it('已 abort 的信号不会发起请求', async () => {
    const c = new AbortController()
    c.abort()
    await expect(api.get('/never', { signal: c.signal })).rejects.toSatisfy(isCanceledError)
    expect(fakeGet).not.toHaveBeenCalled()
  })

  it('withRequestSignal 注入的取消信号对同步发起的 api.get 生效', async () => {
    const d = deferred()
    fakeGet.mockReturnValueOnce(d.promise)
    const c = new AbortController()
    const p = withRequestSignal(c.signal, () => api.get('/ambient'))
    const underlyingSignal = fakeGet.mock.calls[0][1].signal
    c.abort()
    expect(underlyingSignal.aborted).toBe(true)
    await expect(p).rejects.toSatisfy(isCanceledError)
  })
})
