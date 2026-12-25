export const CURRENCY_SYMBOLS = {
  CNY: '¥',
  USD: '$',
  EUR: '€',
  HKD: 'HK$',
  JPY: 'JP¥',
}

export function currencySymbol(code) {
  const normalized = String(code || 'CNY').toUpperCase()
  return CURRENCY_SYMBOLS[normalized] || normalized
}

export function formatMoney(amount, currency = 'CNY') {
  const value = Number(amount) || 0
  const formatted = value.toLocaleString(undefined, { maximumFractionDigits: 2 })
  return `${currencySymbol(currency)}${formatted}`
}

export function normalizeCurrencyList(payload) {
  if (Array.isArray(payload)) return payload
  if (Array.isArray(payload?.data)) return payload.data
  return []
}
