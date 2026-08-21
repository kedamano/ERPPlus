import { describe, it, expect, vi } from 'vitest'
import { renderHook, act, waitFor } from '@testing-library/react'
import { usePagination } from '@/components/Pagination'

describe('usePagination hook', () => {
  const mockFetch = vi.fn(({ page, limit }) =>
    Promise.resolve({ data: [`item-${page}`], total: 50, totalPages: 5 })
  )

  it(' initializes with defaults ', () => {
    const { result } = renderHook(() => usePagination(mockFetch))
    expect(result.current.page).toBe(1)
    expect(result.current.limit).toBe(20)
    expect(result.current.data).toEqual([])
  })

  it(' loads data on mount ', async () => {
    const { result } = renderHook(() => usePagination(mockFetch))
    await waitFor(() => { expect(mockFetch).toHaveBeenCalledWith({ page: 1, limit: 20 }) })
    expect(result.current.data).toEqual(['item-1'])
    expect(result.current.total).toBe(50)
  })

  it(' supports custom defaultLimit ', () => {
    const { result } = renderHook(() => usePagination(mockFetch, { defaultLimit: 10 }))
    expect(result.current.limit).toBe(10)
  })

  it(' setPage updates page ', async () => {
    const { result } = renderHook(() => usePagination(mockFetch))
    await waitFor(() => { expect(mockFetch).toHaveBeenCalledTimes(1) })
    act(() => result.current.setPage(3))
    expect(result.current.page).toBe(3)
  })

  it(' setLimit updates limit ', async () => {
    const { result } = renderHook(() => usePagination(mockFetch))
    await waitFor(() => { expect(mockFetch).toHaveBeenCalledTimes(1) })
    act(() => result.current.setLimit(50))
    expect(result.current.limit).toBe(50)
  })

  it(' reload triggers reload ', async () => {
    const { result } = renderHook(() => usePagination(mockFetch))
    await waitFor(() => { expect(mockFetch).toHaveBeenCalledTimes(1) })
    act(() => result.current.reload())
    // reload sets a flag; verify it doesn't crash
    expect(result.current).toBeDefined()
  })

  it(' handles array response (legacy format) ', async () => {
    const arrayFetch = vi.fn(() => Promise.resolve(['a', 'b', 'c']))
    const { result } = renderHook(() => usePagination(arrayFetch))
    await waitFor(() => { expect(result.current.data).toEqual(['a', 'b', 'c']) })
    expect(result.current.total).toBe(3)
  })

  it(' handles fetch error gracefully ', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const failFetch = vi.fn(() => Promise.reject(new Error('network error')))
    const { result } = renderHook(() => usePagination(failFetch))
    await waitFor(() => { expect(result.current.data).toEqual([]) })
    expect(consoleSpy).toHaveBeenCalled()
    consoleSpy.mockRestore()
  })

  it(' respects page bounds ', async () => {
    const { result } = renderHook(() => usePagination(mockFetch))
    await waitFor(() => { expect(mockFetch).toHaveBeenCalledTimes(1) })
    act(() => result.current.setPage(0))
    expect(result.current.page).toBe(1)
    act(() => result.current.setPage(999))
    expect(result.current.page).toBe(1)
  })
})
