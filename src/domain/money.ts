export function formatMoney(amount: number, currency = 'IDR', digits = 0): string {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(amount)
}

export function roundMoney(amount: number, digits = 0): number {
  const factor = 10 ** digits
  return Math.round((amount + Number.EPSILON) * factor) / factor
}
