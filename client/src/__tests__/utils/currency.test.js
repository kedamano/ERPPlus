import { describe, it, expect } from 'vitest'
import { formatMoney, currencySymbol, normalizeCurrencyList } from '@/utils/currency'

describe('currency utils', () => {
  it('formats CNY with symbol and thousands separator', () => {
    expect(formatMoney(12000, 'CNY')).toBe('¥12,000')
    expect(formatMoney(1130.5, 'CNY')).toBe('¥1,130.5')
  })

  it('formats foreign currencies with their symbols', () => {
    expect(formatMoney(5400, 'USD')).toBe('$5,400')
    expect(formatMoney(100, 'EUR')).toBe('€100')
    expect(formatMoney(100, 'HKD')).toBe('HK$100')
  })

  it('falls back to currency code for unknown currencies', () => {
    expect(currencySymbol('GBP')).toBe('GBP')
    expect(formatMoney(10, 'GBP')).toBe('GBP10')
  })

  it('normalizes currency list payloads', () => {
    expect(normalizeCurrencyList([{ code: 'CNY' }])).toHaveLength(1)
    expect(normalizeCurrencyList({ data: [{ code: 'USD' }] })).toHaveLength(1)
    expect(normalizeCurrencyList(null)).toEqual([])
  })
})
