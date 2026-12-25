/** OCR 识别结果与业务档案的模糊匹配工具 */

export function normalizeName(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[\s（）()·.,，。、"'"'“”‘’\-_/\\]/g, '')
}

/** 按名称匹配客户/供应商/产品：优先精确匹配，其次包含匹配 */
export function matchByName(list, name) {
  const target = normalizeName(name)
  if (!target || !Array.isArray(list) || list.length === 0) return null
  const exact = list.find(item => normalizeName(item.name) === target)
  if (exact) return exact
  const contains = list.find(item => {
    const candidate = normalizeName(item.name)
    return candidate && (candidate.includes(target) || target.includes(candidate))
  })
  return contains || null
}

/**
 * 把 OCR 明细匹配为业务明细行。
 * @param {Array} products 产品列表
 * @param {Array} ocrItems OCR 识别出的明细
 * @param {'sale_price'|'cost_price'} priceKey 未识别到单价时使用的产品价格字段
 */
export function matchOcrItems(products, ocrItems, priceKey = 'sale_price') {
  if (!Array.isArray(ocrItems) || ocrItems.length === 0) return []
  const matched = []
  for (const item of ocrItems) {
    const product = matchByName(products, item.name)
    if (!product) continue
    const quantity = Number(item.quantity) > 0 ? Number(item.quantity) : 1
    const ocrPrice = Number(item.unitPrice ?? item.unit_price)
    const unitPrice = ocrPrice > 0 ? ocrPrice : Number(product[priceKey]) || 0
    matched.push({ product_id: product.id, quantity, unit_price: unitPrice })
  }
  return matched
}
