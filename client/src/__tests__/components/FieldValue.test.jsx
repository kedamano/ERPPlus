import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import FieldValue, { maskValue } from '@/components/ui/FieldValue'

describe('maskValue', () => {
  it('手机号保留前三后四', () => {
    expect(maskValue('13800138000', 'phone')).toBe('138****8000')
  })

  it('邮箱保留首字母与域名', () => {
    expect(maskValue('alice@example.com', 'email')).toBe('a***@example.com')
  })

  it('身份证保留前四后四', () => {
    expect(maskValue('110101199001011234', 'idcard')).toBe('1101**********1234')
  })

  it('姓名只保留姓氏', () => {
    expect(maskValue('张三丰', 'name')).toBe('张**')
  })

  it('后端已掩码的值不重复处理', () => {
    expect(maskValue('138****8000', 'phone')).toBe('138****8000')
  })

  it('masked=false 时返回原值', () => {
    expect(maskValue('13800138000', 'phone', false)).toBe('13800138000')
  })

  it('未知类型退化为通用掩码', () => {
    expect(maskValue('abcdefgh', 'unknown')).toBe('a******h')
  })
})

describe('FieldValue', () => {
  it('渲染掩码后的手机号', () => {
    render(<FieldValue value="13800138000" type="phone" />)
    expect(screen.getByText('138****8000')).toBeInTheDocument()
  })

  it('空值渲染占位符', () => {
    render(<FieldValue value="" />)
    expect(screen.getByText('-')).toBeInTheDocument()
  })
})
