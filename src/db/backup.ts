import { db } from './database'

const backupTables = [
  'categories', 'products', 'productVariants', 'sales', 'saleItems',
  'salePayments', 'saleAdjustments', 'customers', 'cashiers', 'shifts',
  'registerSessions', 'cashMovements', 'inventory', 'stockMovements',
  'shopSettings', 'syncQueue', 'activeCart', 'parkedOrders',
] as const

type TableName = (typeof backupTables)[number]
interface BackupPayload {
  format: 'gardu-coffee-pos-backup'
  version: 1
  exportedAt: string
  tables: Partial<Record<TableName, unknown[]>>
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function validateRows(name: TableName, rows: unknown[]): void {
  const required: Partial<Record<TableName, string[]>> = {
    categories: ['id', 'name', 'sortOrder', 'active'], products: ['id', 'name', 'categoryId', 'price', 'active'],
    productVariants: ['id', 'productId', 'name', 'priceDelta'], sales: ['id', 'receiptNumber', 'total', 'status', 'registerSessionId'],
    saleItems: ['id', 'saleId', 'productId', 'quantity', 'unitPrice', 'total'], salePayments: ['id', 'saleId', 'method', 'amount'],
    saleAdjustments: ['id', 'saleId', 'type', 'amount', 'reason'], parkedOrders: ['id', 'name', 'lines', 'discount'],
    cashMovements: ['id', 'registerSessionId', 'direction', 'amount', 'reason'], registerSessions: ['id', 'status', 'openingFloat'],
    inventory: ['id', 'productId', 'quantity'], stockMovements: ['id', 'productId', 'operationId', 'quantityDelta'],
    shopSettings: ['id', 'shopId', 'shopName'], syncQueue: ['id', 'operationId', 'entity', 'entityId', 'status'],
    activeCart: ['id', 'lines', 'discount'], customers: ['id', 'name'], cashiers: ['id', 'displayName'], shifts: ['id', 'cashierId'],
  }
  for (const row of rows) {
    if (!isRecord(row) || !required[name]?.every((key) => key in row)) throw new Error('Data ' + name + ' berisi baris dengan kolom wajib yang hilang.')
  }
}

export async function exportBackup(): Promise<void> {
  const tables: BackupPayload['tables'] = {}
  for (const name of backupTables) tables[name] = await db.table(name).toArray()
  const payload: BackupPayload = { format: 'gardu-coffee-pos-backup', version: 1, exportedAt: new Date().toISOString(), tables }
  const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = 'gardu-coffee-backup-' + new Date().toISOString().slice(0, 10) + '.json'
  anchor.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export async function importBackup(file: File): Promise<void> {
  if (file.size > 25 * 1024 * 1024) throw new Error('Ukuran backup melewati batas 25 MB.')
  let payload: BackupPayload
  try {
    payload = JSON.parse(await file.text()) as BackupPayload
  } catch {
    throw new Error('File bukan JSON backup yang valid.')
  }
  if (!payload || typeof payload !== 'object' || payload.format !== 'gardu-coffee-pos-backup' || payload.version !== 1 || !payload.tables || typeof payload.tables !== 'object') {
    throw new Error('Format backup tidak dikenal atau versinya tidak didukung.')
  }
  const rows = new Map<TableName, unknown[]>()
  for (const name of backupTables) {
    const value = payload.tables[name]
    if (!Array.isArray(value)) throw new Error('Bagian ' + name + ' pada backup tidak valid.')
    if (value.some((row) => !row || typeof row !== 'object' || !('id' in row))) {
      throw new Error('Data ' + name + ' berisi baris tidak valid.')
    }
    validateRows(name, value)
    rows.set(name, value)
  }
  const categoryIds = new Set((rows.get('categories') ?? []).map((row) => (row as { id: string }).id))
  const productIds = new Set((rows.get('products') ?? []).map((row) => (row as { id: string }).id))
  const saleIds = new Set((rows.get('sales') ?? []).map((row) => (row as { id: string }).id))
  const registerIds = new Set((rows.get('registerSessions') ?? []).map((row) => (row as { id: string }).id))
  const invalidReference = (name: TableName, rowsToCheck: Array<[string, Set<string>]>) => {
    for (const row of rows.get(name) ?? []) {
      const record = row as Record<string, unknown>
      for (const [field, allowed] of rowsToCheck) if (typeof record[field] === 'string' && !allowed.has(record[field] as string)) throw new Error('Referensi ' + field + ' pada ' + name + ' tidak cocok dengan data backup.')
    }
  }
  invalidReference('products', [['categoryId', categoryIds]])
  invalidReference('productVariants', [['productId', productIds]])
  invalidReference('saleItems', [['saleId', saleIds], ['productId', productIds]])
  invalidReference('salePayments', [['saleId', saleIds]])
  invalidReference('saleAdjustments', [['saleId', saleIds]])
  invalidReference('cashMovements', [['registerSessionId', registerIds]])
  invalidReference('stockMovements', [['productId', productIds]])
  await db.transaction('rw', backupTables.map((name) => db.table(name)), async () => {
    for (const name of backupTables) await db.table(name).clear()
    for (const name of backupTables) {
      const entries = rows.get(name) ?? []
      if (entries.length) await db.table(name).bulkAdd(entries)
    }
  })
}
