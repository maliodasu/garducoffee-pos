import { db } from './database'
import { makeReceiptNumber, newId } from '../domain/ids'
import { calculateSaleTotals } from '../domain/totals'
import type { CashMovement, CartProduct, ParkedOrder, PaymentMethod, SaleAdjustment, SaleBundle, SaleItem } from '../domain/types'

export async function openRegister(openingFloat: number, cashierName: string, registerName: string): Promise<string> {
  if (!Number.isFinite(openingFloat) || openingFloat < 0) throw new Error('Uang awal harus berupa angka nol atau lebih.')
  if (!Number.isInteger(openingFloat)) throw new Error('Uang awal harus berupa Rupiah bulat.')
  return db.transaction('rw', [db.registerSessions, db.syncQueue], async () => {
    const existing = await db.registerSessions.where('status').equals('open').first()
    if (existing) return existing.id
    const id = newId()
    const session = {
      id, registerName, cashierName, openingFloat, status: 'open',
      openedAt: new Date().toISOString(), closedAt: null,
      expectedCash: null, countedCash: null, overShort: null,
    } as const
    await db.registerSessions.add(session)
    const operationId = newId()
    await db.syncQueue.add({
      id: newId(), operationId, entity: 'register', entityId: id,
      payload: { action: 'opened', session }, status: 'pending', attempts: 0,
      createdAt: session.openedAt, lastAttemptAt: null,
    })
    return id
  })
}

export async function closeRegister(sessionId: string, countedCash: number): Promise<void> {
  if (!Number.isFinite(countedCash) || !Number.isInteger(countedCash) || countedCash < 0) throw new Error('Jumlah uang dihitung harus berupa Rupiah bulat nol atau lebih.')
  await db.transaction('rw', [db.registerSessions, db.sales, db.salePayments, db.saleAdjustments, db.cashMovements, db.syncQueue], async () => {
    const session = await db.registerSessions.get(sessionId)
    if (!session || session.status !== 'open') throw new Error('Sesi register tidak ditemukan atau sudah ditutup.')
    const sales = await db.sales.toArray()
    const sessionSales = sales.filter((sale) => sale.registerSessionId === sessionId)
    const salesById = new Map(sales.map((sale) => [sale.id, sale]))
    const allPayments = await db.salePayments.toArray()
    const payments = allPayments.filter((payment) => payment.method === 'cash')
    const adjustments = await db.saleAdjustments.toArray()
    const cashSales = payments.reduce((sum, payment) => {
      const sale = salesById.get(payment.saleId)
      if (!sale || (payment.registerSessionId ? payment.registerSessionId !== sessionId : sale.registerSessionId !== sessionId)) return sum
      const originalCash = payments.filter((entry) => entry.saleId === sale.id && (!entry.registerSessionId || entry.registerSessionId === sale.registerSessionId)).reduce((paid, entry) => paid + entry.amount, 0)
      const belongsToOriginalSale = !payment.registerSessionId || payment.registerSessionId === sale.registerSessionId
      return sum + payment.amount - (belongsToOriginalSale ? Math.min(payment.amount, originalCash ? sale.changeDue * payment.amount / originalCash : 0) : 0)
    }, 0)
    const cashRefunds = adjustments.filter((entry) => (entry.type === 'refund' || entry.type === 'void') && entry.method === 'cash' && (entry.registerSessionId === sessionId || (!entry.registerSessionId && sessionSales.some((sale) => sale.id === entry.saleId)))).reduce((sum, entry) => sum + (entry.cashAmount ?? entry.amount), 0)
    const movements = await db.cashMovements.where('registerSessionId').equals(sessionId).toArray()
    const cashMovements = movements.reduce((sum, movement) => sum + (movement.direction === 'in' ? movement.amount : -movement.amount), 0)
    const expectedCash = session.openingFloat + cashSales - cashRefunds + cashMovements
    const closedAt = new Date().toISOString()
    const overShort = countedCash - expectedCash
    await db.registerSessions.update(sessionId, {
      status: 'closed', closedAt, expectedCash, countedCash, overShort,
    })
    const operationId = newId()
    await db.syncQueue.add({
      id: newId(), operationId, entity: 'register', entityId: sessionId,
      payload: { action: 'closed', sessionId, closedAt, expectedCash, countedCash, overShort },
      status: 'pending', attempts: 0, createdAt: closedAt, lastAttemptAt: null,
    })
  })
}

export async function recordCashMovement(input: Omit<CashMovement, 'id' | 'createdAt'>): Promise<void> {
  if (!Number.isFinite(input.amount) || !Number.isInteger(input.amount) || input.amount <= 0) throw new Error('Jumlah kas harus berupa Rupiah bulat lebih dari nol.')
  if (!input.reason.trim()) throw new Error('Isi alasan kas masuk atau keluar.')
  const now = new Date().toISOString()
  await db.transaction('rw', [db.cashMovements, db.registerSessions, db.syncQueue], async () => {
    const session = await db.registerSessions.get(input.registerSessionId)
    if (!session || session.status !== 'open') throw new Error('Register tidak terbuka.')
    const movement: CashMovement = { ...input, id: newId(), createdAt: now, reason: input.reason.trim() }
    await db.cashMovements.add(movement)
    const operationId = newId()
    await db.syncQueue.add({ id: newId(), operationId, entity: 'register', entityId: session.id, payload: { action: 'cash-movement', movement }, status: 'pending', attempts: 0, createdAt: now, lastAttemptAt: null })
  })
}

export async function parkOrder(order: ParkedOrder): Promise<void> {
  if (!order.lines.length) throw new Error('Tambahkan item sebelum memarkir pesanan.')
  const exists = await db.parkedOrders.get(order.id)
  if (exists) throw new Error('ID pesanan parkir sudah digunakan.')
  await db.parkedOrders.add(order)
}

export async function restoreParkedOrder(orderId: string): Promise<void> {
  await db.transaction('rw', [db.parkedOrders, db.activeCart, db.products, db.productVariants], async () => {
    const order = await db.parkedOrders.get(orderId)
    if (!order) throw new Error('Pesanan parkir tidak ditemukan.')
    const current = await db.activeCart.get('active')
    if (current?.lines.length) throw new Error('Parkir atau kosongkan pesanan aktif sebelum memulihkan pesanan lain.')
    for (const line of order.lines) {
      const product = await db.products.get(line.productId)
      if (!product || !product.active) throw new Error('Produk pada pesanan parkir sudah tidak tersedia: ' + (product?.name ?? line.productId))
      if (line.variantId) {
        const variant = await db.productVariants.get(line.variantId)
        if ((!variant || !variant.active) && line.variantPriceDelta === undefined) throw new Error('Ukuran pesanan tidak ditemukan dan tidak memiliki snapshot harga.')
      }
    }
    await db.activeCart.put({ id: 'active', lines: order.lines, discount: order.discount, updatedAt: new Date().toISOString() })
    await db.parkedOrders.delete(orderId)
  })
}

export async function adjustSale(input: {
  saleId: string
  registerSessionId?: string
  type: 'void' | 'refund'
  amount: number
  reason: string
  cashierName: string
  method?: PaymentMethod
}): Promise<void> {
  if (!Number.isFinite(input.amount) || !Number.isInteger(input.amount) || input.amount <= 0) throw new Error('Jumlah void/refund harus berupa Rupiah bulat lebih dari nol.')
  if (input.type === 'void' && input.amount !== (await db.sales.get(input.saleId))?.total) throw new Error('Void harus mencakup seluruh total transaksi.')
  if (!input.reason.trim()) throw new Error('Alasan wajib dicatat.')
  const now = new Date().toISOString()
  await db.transaction('rw', [db.sales, db.saleItems, db.salePayments, db.saleAdjustments, db.registerSessions, db.products, db.inventory, db.stockMovements, db.syncQueue], async () => {
    const sale = await db.sales.get(input.saleId)
    if (!sale || sale.status !== 'completed') throw new Error('Hanya transaksi selesai yang dapat dikoreksi.')
    const prior = await db.saleAdjustments.where('saleId').equals(sale.id).toArray()
    const refunded = prior.filter((entry) => entry.type === 'refund').reduce((sum, entry) => sum + entry.amount, 0)
    const refundable = Math.max(0, sale.amountPaid - sale.changeDue - refunded)
    const remaining = input.type === 'void' ? sale.total : refundable
    if (input.amount > remaining) throw new Error('Jumlah melebihi sisa nilai transaksi ' + remaining + '.')
    const salePayments = await db.salePayments.where('saleId').equals(sale.id).toArray()
    const cashTender = salePayments.filter((payment) => payment.method === 'cash' && (!payment.registerSessionId || payment.registerSessionId === sale.registerSessionId)).reduce((sum, payment) => sum + payment.amount, 0)
    const qrisTender = salePayments.filter((payment) => payment.method === 'qris').reduce((sum, payment) => sum + payment.amount, 0)
    const priorCashRefunds = prior.filter((entry) => entry.type === 'refund' && entry.method === 'cash').reduce((sum, entry) => sum + (entry.cashAmount ?? entry.amount), 0)
    const priorQrisRefunds = prior.filter((entry) => entry.type === 'refund' && entry.method === 'qris').reduce((sum, entry) => sum + entry.amount, 0)
    const cashRefundCapacity = Math.max(0, cashTender - Math.min(cashTender, sale.changeDue) - priorCashRefunds)
    const qrisRefundCapacity = Math.max(0, qrisTender - priorQrisRefunds)
    if (input.type === 'refund' && input.amount > ((input.method ?? 'cash') === 'cash' ? cashRefundCapacity : qrisRefundCapacity)) throw new Error('Jumlah refund melebihi dana yang diterima melalui metode ini.')
    if (input.type === 'refund' && input.amount > refundable) throw new Error('Lunasi sisa tagihan terlebih dahulu sebelum refund.')
    if (input.type === 'refund' && (input.method ?? 'cash') === 'cash' && input.amount > Math.max(0, cashTender - Math.min(cashTender, sale.changeDue) - priorCashRefunds)) throw new Error('Saldo tunai tidak cukup untuk refund ini.')
    const cashAmount = input.type === 'void' ? Math.max(0, cashTender - Math.min(cashTender, sale.changeDue)) : input.type === 'refund' && (input.method ?? 'cash') === 'cash' ? input.amount : 0
    let cashSessionId = input.registerSessionId ?? null
    if (cashAmount > 0) {
      if (!cashSessionId && input.type === 'void') cashSessionId = sale.registerSessionId
      const cashSession = cashSessionId ? await db.registerSessions.get(cashSessionId) : undefined
      if (!cashSession || cashSession.status !== 'open') throw new Error('Buka register untuk mencatat pengembalian uang tunai.')
    }
    const fullVoid = input.type === 'void' && input.amount === sale.total && prior.length === 0
    if (input.type === 'void' && !fullVoid) throw new Error('Void harus membatalkan seluruh transaksi sekaligus.')
    if (fullVoid && salePayments.some((payment) => payment.registerSessionId && payment.registerSessionId !== sale.registerSessionId)) throw new Error('Void penuh tidak tersedia setelah pembayaran dicatat pada register lain. Catat refund pada register yang menerima pembayaran.')
    const items = await db.saleItems.where('saleId').equals(sale.id).toArray()
    const restocked = fullVoid
    const isFullyRefunded = input.type === 'refund' && (sale.outstanding ?? 0) === 0 && refunded + input.amount >= sale.amountPaid - sale.changeDue
    const priorQrisVoids = prior.filter((entry) => entry.type === 'void').reduce((sum, entry) => sum + (entry.qrisAmount ?? (entry.method === 'qris' ? entry.amount : 0)), 0)
    const qrisAmount = input.type === 'void' ? Math.max(0, qrisTender - priorQrisRefunds - priorQrisVoids) : input.type === 'refund' && (input.method ?? 'cash') === 'qris' ? input.amount : 0
    const adjustment: SaleAdjustment = { id: newId(), saleId: sale.id, registerSessionId: cashSessionId ?? sale.registerSessionId, type: input.type, amount: input.amount, cashAmount, qrisAmount, reason: input.reason.trim(), restocked, createdAt: now, cashierName: input.cashierName, method: cashAmount > 0 ? 'cash' : input.type === 'void' ? 'qris' : input.method ?? 'qris' }
    await db.saleAdjustments.add(adjustment)
    await db.sales.update(sale.id, { status: fullVoid ? 'voided' : isFullyRefunded ? 'refunded' : 'completed' })
    if (restocked) {
      const operationId = newId()
      const restockByProduct = new Map<string, number>()
      for (const item of items) restockByProduct.set(item.productId, (restockByProduct.get(item.productId) ?? 0) + item.quantity)
      for (const [productId, restockQuantity] of restockByProduct) {
        const product = await db.products.get(productId)
        if (!product?.trackInventory || product.stock === null) continue
        const quantity = product.stock + restockQuantity
        await db.products.update(product.id, { stock: quantity, updatedAt: now })
        await db.inventory.put({ id: product.id, productId: product.id, quantity, reorderLevel: 3, updatedAt: now })
        await db.stockMovements.add({ id: newId(), productId: product.id, saleId: sale.id, operationId: operationId + ':' + product.id, quantityDelta: restockQuantity, reason: 'adjustment', createdAt: now })
      }
    }
    const operationId = newId()
    const saleStatus = fullVoid ? 'voided' : isFullyRefunded ? 'refunded' : 'completed'
    await db.syncQueue.add({ id: newId(), operationId, entity: 'sale', entityId: sale.id, payload: { action: 'adjustment', adjustment, saleStatus }, status: 'pending', attempts: 0, createdAt: now, lastAttemptAt: null })
  })
}

export async function addSalePayment(input: { saleId: string; registerSessionId: string; method: PaymentMethod; amount: number; cashierName: string }): Promise<void> {
  if (!Number.isFinite(input.amount) || !Number.isInteger(input.amount) || input.amount <= 0) throw new Error('Jumlah pembayaran harus berupa Rupiah bulat lebih dari nol.')
  const now = new Date().toISOString()
  await db.transaction('rw', [db.sales, db.salePayments, db.registerSessions, db.syncQueue], async () => {
    const register = await db.registerSessions.get(input.registerSessionId)
    if (!register || register.status !== 'open') throw new Error('Buka register sebelum menerima pelunasan.')
    const sale = await db.sales.get(input.saleId)
    if (!sale || sale.status !== 'completed' || sale.outstanding <= 0) throw new Error('Transaksi tidak memiliki sisa tagihan.')
    if (input.amount > sale.outstanding) throw new Error('Jumlah melebihi sisa tagihan ' + sale.outstanding + '.')
    const payment = { id: newId(), saleId: sale.id, registerSessionId: input.registerSessionId, method: input.method, amount: input.amount, reference: input.method === 'qris' ? 'QRIS dikonfirmasi kasir' : null, createdAt: now }
    await db.salePayments.add(payment)
    await db.sales.update(sale.id, { amountPaid: sale.amountPaid + input.amount, outstanding: sale.outstanding - input.amount })
    const operationId = newId()
    await db.syncQueue.add({ id: newId(), operationId, entity: 'sale', entityId: sale.id, payload: { action: 'payment', payment, cashierName: input.cashierName }, status: 'pending', attempts: 0, createdAt: now, lastAttemptAt: null })
  })
}

export async function adjustStock(productId: string, delta: number): Promise<void> {
  if (!Number.isInteger(delta) || delta === 0) throw new Error('Perubahan stok harus bilangan bulat selain nol.')
  const now = new Date().toISOString()
  await db.transaction('rw', [db.products, db.inventory, db.stockMovements, db.syncQueue], async () => {
    const product = await db.products.get(productId)
    if (!product || !product.trackInventory) throw new Error('Pelacakan stok produk tidak aktif.')
    const quantity = (product.stock ?? 0) + delta
    if (quantity < 0) throw new Error('Stok tidak dapat menjadi negatif.')
    const operationId = newId()
    await db.products.update(productId, { stock: quantity, updatedAt: now })
    await db.inventory.put({ id: productId, productId, quantity, reorderLevel: 3, updatedAt: now })
    await db.stockMovements.add({ id: newId(), productId, saleId: null, operationId, quantityDelta: delta, reason: delta > 0 ? 'restock' : 'adjustment', createdAt: now })
    await db.syncQueue.add({ id: newId(), operationId, entity: 'catalog', entityId: productId, payload: { action: 'stock-adjustment', productId, delta, quantity }, status: 'pending', attempts: 0, createdAt: now, lastAttemptAt: null })
  })
}

export async function finishSale(input: {
  products: CartProduct[]
  method: PaymentMethod
  cashReceived?: number
  discount?: number
  payments?: Array<{ method: PaymentMethod; amount: number; reference?: string }>
  allowPartial?: boolean
  cashierName: string
  registerSessionId: string
  taxRate: number
}): Promise<SaleBundle> {
    if (input.products.length === 0) throw new Error('Keranjang masih kosong.')
  if (!input.registerSessionId) throw new Error('Buka register sebelum menerima pembayaran.')
  const totals = calculateSaleTotals(input.products, input.discount ?? 0, input.taxRate)
  const { subtotal, discount, tax, total } = totals
    const paymentsInput = input.payments?.length
    ? input.payments
    : [{ method: input.method, amount: input.method === 'cash' ? (input.cashReceived ?? total) : total }]
  const amountPaid = paymentsInput.reduce((sum, payment) => sum + payment.amount, 0)
  if (paymentsInput.some((payment) => !Number.isFinite(payment.amount) || payment.amount < 0 || !Number.isInteger(payment.amount))) throw new Error('Jumlah pembayaran harus berupa Rupiah bulat yang valid.')
  if (amountPaid > 0 && amountPaid < total && !input.allowPartial) throw new Error('Pembayaran masih kurang dari total.')
  if (paymentsInput.every((payment) => payment.method === 'cash') && amountPaid < total && !input.allowPartial) throw new Error('Jumlah uang tunai kurang dari total.')
  const changeDue = Math.max(0, amountPaid - total)
  const cashTender = paymentsInput.filter((payment) => payment.method === 'cash').reduce((sum, payment) => sum + payment.amount, 0)
  if (changeDue > cashTender) throw new Error('Kembalian harus dapat dibayarkan dari bagian tunai.')
  const now = new Date().toISOString()
  const saleId = newId()
  const sale = {
    id: saleId, receiptNumber: makeReceiptNumber(), status: 'completed' as const,
    subtotal, discount, tax, total, amountPaid, outstanding: Math.max(0, total - amountPaid), changeDue,
    customerName: null, cashierName: input.cashierName, registerSessionId: input.registerSessionId,
    createdAt: now, syncStatus: 'pending' as const,
  }
  const items: SaleItem[] = input.products.map((line, index) => ({
    id: newId(), saleId, productId: line.id, productName: line.name, sku: line.sku,
    quantity: line.quantity, unitPrice: line.price, discount: totals.lines[index].discount, tax: totals.lines[index].tax,
      total: totals.lines[index].total, variantName: line.variantName ?? null, note: null,
  }))
  const payments = paymentsInput.filter((payment) => payment.amount > 0).map((payment) => ({
      id: newId(), saleId, registerSessionId: input.registerSessionId, method: payment.method, amount: payment.amount,
    reference: payment.reference ?? (payment.method === 'qris' ? 'QRIS dikonfirmasi kasir' : null), createdAt: now,
  }))
  const registerSession = await db.registerSessions.get(input.registerSessionId)
  if (!registerSession || registerSession.status !== 'open') throw new Error('Register sudah ditutup. Buka sesi baru sebelum checkout.')
  const operationId = newId()

  await db.transaction('rw', [db.sales, db.saleItems, db.salePayments, db.syncQueue, db.products, db.inventory, db.stockMovements, db.registerSessions, db.activeCart], async () => {
    const session = await db.registerSessions.get(input.registerSessionId)
    if (!session || session.status !== 'open') throw new Error('Register sudah ditutup. Buka sesi baru sebelum checkout.')
    await db.sales.add(sale)
    await db.saleItems.bulkAdd(items)
    await db.salePayments.bulkAdd(payments)
    await db.syncQueue.add({
      id: newId(), operationId, entity: 'sale', entityId: saleId,
      payload: { sale, items, payments }, status: 'pending', attempts: 0,
      createdAt: now, lastAttemptAt: null,
    })
    for (const line of input.products) {
      if (!line.trackInventory || line.stock === null) continue
      const product = await db.products.get(line.id)
      if (!product) continue
      const totalQuantity = input.products.filter((entry) => entry.id === line.id).reduce((sum, entry) => sum + entry.quantity, 0)
      if (input.products.findIndex((entry) => entry.id === line.id) !== input.products.indexOf(line)) continue
      const nextStock = product.stock ?? 0
      if (!Number.isInteger(nextStock)) throw new Error('Stok ' + product.name + ' harus berupa jumlah unit bulat.')
      if (nextStock < totalQuantity) throw new Error('Stok ' + product.name + ' tidak cukup. Sisa ' + nextStock + '.')
      await db.products.update(line.id, { stock: nextStock - totalQuantity, updatedAt: now })
      await db.inventory.put({ id: line.id, productId: line.id, quantity: nextStock - totalQuantity, reorderLevel: 3, updatedAt: now })
      await db.stockMovements.add({
        id: newId(), productId: line.id, saleId, operationId: operationId + ':' + line.id,
        quantityDelta: -totalQuantity, reason: 'sale', createdAt: now,
      })
    }
    await db.activeCart.put({ id: 'active', lines: [], discount: 0, updatedAt: now })
  })
  return { sale, items, payments, register: registerSession }
}

export async function listRecentSales(limit = 20): Promise<SaleBundle[]> {
  const sales = await db.sales.orderBy('createdAt').reverse().limit(limit).toArray()
  return Promise.all(sales.map(async (sale) => ({
    sale,
    items: await db.saleItems.where('saleId').equals(sale.id).toArray(),
    payments: await db.salePayments.where('saleId').equals(sale.id).toArray(),
    register: await db.registerSessions.get(sale.registerSessionId),
    adjustments: await db.saleAdjustments.where('saleId').equals(sale.id).toArray(),
  })))
}
