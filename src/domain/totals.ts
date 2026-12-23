import { roundMoney } from './money'
import type { CartProduct } from './types'

export interface LineAmount {
  gross: number
  discount: number
  tax: number
  total: number
}

export interface SaleTotals {
  subtotal: number
  discount: number
  tax: number
  total: number
  lines: LineAmount[]
}

export function calculateSaleTotals(
  products: CartProduct[],
  requestedDiscount: number,
  taxRate: number,
): SaleTotals {
  const subtotal = products.reduce((sum, line) => sum + line.price * line.quantity, 0)
  const discount = Math.min(subtotal, Math.max(0, Math.round(requestedDiscount)))
  const grossAmounts = products.map((product) => product.price * product.quantity)
  const shares = grossAmounts.map((gross, index) => ({
    index,
    fraction: subtotal > 0 ? gross * discount / subtotal : 0,
  }))
  const lineDiscounts = shares.map((share) => Math.floor(share.fraction))
  let remainingDiscount = discount - lineDiscounts.reduce((sum, amount) => sum + amount, 0)
  const remainderOrder = shares
    .map((share) => ({ index: share.index, fraction: share.fraction - lineDiscounts[share.index] }))
    .sort((a, b) => b.fraction - a.fraction)
  for (let index = 0; remainingDiscount > 0; index += 1, remainingDiscount -= 1) {
    lineDiscounts[remainderOrder[index].index] += 1
  }
  const lines = products.map((_product, index): LineAmount => {
    const gross = grossAmounts[index]
    const lineDiscount = lineDiscounts[index]
    const tax = roundMoney((gross - lineDiscount) * taxRate / 100)
    return { gross, discount: lineDiscount, tax, total: gross - lineDiscount + tax }
  })
  const tax = lines.reduce((sum, line) => sum + line.tax, 0)
  const total = lines.reduce((sum, line) => sum + line.total, 0)
  return { subtotal, discount, tax, total, lines }
}
