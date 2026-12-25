import { describe, it, expect } from 'vitest'
import { normalizeName, matchByName, matchOcrItems } from '@/utils/ocrMatch'

describe('ocrMatch', () => {
  const parties = [
    { id: 'c1', name: '武汉钢铁集团有限公司' },
    { id: 'c2', name: '深圳比亚迪电子有限公司' },
  ]
  const products = [
    { id: 'p1', name: '智能传感器模块A型', sale_price: 1200, cost_price: 800 },
    { id: 'p2', name: '防腐涂料HG-01', sale_price: 300, cost_price: 180 },
  ]

  it('normalizeName 去除空白与常见标点', () => {
    expect(normalizeName(' 武汉钢铁（集团）有限公司 ')).toBe('武汉钢铁集团有限公司')
  })

  it('matchByName 支持精确与包含匹配', () => {
    expect(matchByName(parties, '武汉钢铁集团有限公司')?.id).toBe('c1')
    expect(matchByName(parties, '武汉钢铁')?.id).toBe('c1')
    expect(matchByName(parties, '不存在的公司')).toBeNull()
    expect(matchByName([], '武汉钢铁')).toBeNull()
  })

  it('matchOcrItems 匹配产品并回退到产品价格', () => {
    const matched = matchOcrItems(products, [
      { name: '智能传感器模块A型', quantity: 5, unitPrice: 0 },
      { name: '防腐涂料HG-01', quantity: 2, unitPrice: 250 },
      { name: '未知产品', quantity: 1, unitPrice: 10 },
    ], 'sale_price')
    expect(matched).toEqual([
      { product_id: 'p1', quantity: 5, unit_price: 1200 },
      { product_id: 'p2', quantity: 2, unit_price: 250 },
    ])
  })

  it('matchOcrItems 处理空明细', () => {
    expect(matchOcrItems(products, [], 'cost_price')).toEqual([])
    expect(matchOcrItems(products, null, 'cost_price')).toEqual([])
  })
})
