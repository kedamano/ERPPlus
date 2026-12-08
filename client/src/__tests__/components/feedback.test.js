import { describe, it, expect } from 'vitest'
import { errorMessage, errorCode } from '@/utils/feedback'

describe('feedback.errorMessage', () => {
  it('优先使用后端 error 文案', () => {
    expect(errorMessage({ error: '库存不足，无法出库', code: 1003004001 }, '操作失败'))
      .toBe('库存不足，无法出库')
  })

  it('无 error 时回退 message', () => {
    expect(errorMessage({ message: '保存失败' })).toBe('保存失败')
  })

  it('网络错误转换为中文提示', () => {
    expect(errorMessage(new Error('Network Error'))).toBe('网络异常，请检查网络连接后重试')
  })

  it('超时转换为中文提示', () => {
    expect(errorMessage({ message: 'timeout of 15000ms exceeded' })).toBe('请求超时，请稍后重试')
  })

  it('空错误使用兜底文案', () => {
    expect(errorMessage(null, '加载失败')).toBe('加载失败')
  })

  it('字符串错误直接返回', () => {
    expect(errorMessage('出错了')).toBe('出错了')
  })
})

describe('feedback.errorCode', () => {
  it('返回错误码，缺失时为 null', () => {
    expect(errorCode({ code: 1001001001 })).toBe(1001001001)
    expect(errorCode({})).toBeNull()
  })
})
