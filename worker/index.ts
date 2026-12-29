import { Hono } from 'hono'
type D1Result<T = Record<string, unknown>> = { results: T[]; success: boolean; meta?: Record<string, unknown> }
type D1PreparedStatement = { bind(...values: unknown[]): D1PreparedStatement; first<T = Record<string, unknown>>(): Promise<T | null>; all<T = Record<string, unknown>>(): Promise<D1Result<T>> }
type D1Database = { prepare(query: string): D1PreparedStatement; batch<T = unknown>(statements: D1PreparedStatement[]): Promise<T[]> }
type Fetcher = { fetch(request: Request): Promise<Response> }
type Bindings = { DB: D1Database; SYNC_SECRET: string; SHOP_ID: string; ASSETS: Fetcher }
type Mutation = { id: string; operationId: string; entity: 'sale' | 'catalog' | 'register'; entityId: string; payload: RecordValue; createdAt: string }
type RecordValue = Record<string, unknown>

const api = new Hono<{ Bindings: Bindings }>().basePath('/api')
const app = api
const MAX_BATCH_SIZE = 50
const MAX_BODY_BYTES = 512 * 1024
const isRecord = (value: unknown): value is RecordValue => Boolean(value) && typeof value === 'object' && !Array.isArray(value)
const text = (value: unknown, max = 500): string => typeof value === 'string' ? value.slice(0, max) : ''
const number = (value: unknown): number => typeof value === 'number' && Number.isFinite(value) ? value : 0
const bool = (value: unknown): number => value === true || value === 1 ? 1 : 0
function databaseFailure(error: unknown): { error: string; code: string; status: 400 | 503 } {
  const message = error instanceof Error ? error.message : ''
  const permanent = /no such (?:table|column)|has no column named|foreign key constraint failed|unique constraint failed|check constraint failed|not null constraint failed|datatype mismatch|constraint failed/i.test(message)
  return permanent
    ? { error: 'Skema atau constraint D1 menolak mutasi.', code: 'D1_SCHEMA_OR_CONSTRAINT', status: 400 }
    : { error: 'Penyimpanan D1 sementara tidak tersedia.', code: 'D1_UNAVAILABLE', status: 503 }
}

function parseMutation(value: unknown): Mutation | null {
  if (!isRecord(value) || !isRecord(value.payload)) return null
  if (typeof value.id !== 'string' || !value.id || typeof value.operationId !== 'string' || !value.operationId || typeof value.entityId !== 'string' || !value.entityId) return null
  if (value.entity !== 'sale' && value.entity !== 'catalog' && value.entity !== 'register') return null
  if (typeof value.createdAt !== 'string' || Number.isNaN(Date.parse(value.createdAt))) return null
  return { id: value.id, operationId: value.operationId, entity: value.entity, entityId: value.entityId, payload: value.payload, createdAt: value.createdAt }
}

async function readJsonWithin(request: Request, maxBytes: number): Promise<unknown> {
  const reader = request.body?.getReader()
  if (!reader) throw new Error('Body batch kosong.')
  const chunks: Uint8Array[] = []
  let length = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    length += value.byteLength
    if (length > maxBytes) { await reader.cancel(); throw new RangeError('Batch terlalu besar.') }
    chunks.push(value)
  }
  const bytes = new Uint8Array(length)
  let offset = 0
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength }
  return JSON.parse(new TextDecoder().decode(bytes)) as unknown
}

function upsertCategory(db: D1Database, shopId: string, value: unknown, now: string): D1PreparedStatement {
  if (!isRecord(value) || typeof value.id !== 'string' || typeof value.name !== 'string' || !value.id || !value.name.trim()) throw new Error('Kategori tidak valid.')
  return db.prepare("INSERT INTO categories (id,shop_id,name,sort_order,active,created_at,updated_at) VALUES (?,?,?,?,?,?,?) ON CONFLICT(shop_id,id) DO UPDATE SET name=excluded.name,sort_order=excluded.sort_order,active=excluded.active,updated_at=excluded.updated_at")
    .bind(value.id, shopId, value.name.slice(0, 160), number(value.sortOrder), bool(value.active), text(value.createdAt, 40) || now, now)
}

function upsertProduct(db: D1Database, shopId: string, value: unknown, now: string): D1PreparedStatement {
  if (!isRecord(value) || typeof value.id !== 'string' || typeof value.name !== 'string' || !value.id || !value.name.trim() || typeof value.categoryId !== 'string' || !value.categoryId || number(value.price) < 0) throw new Error('Produk tidak valid.')
  return db.prepare("INSERT INTO products (id,shop_id,name,description,category_id,price,sku,barcode,icon,color,active,track_inventory,stock,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(shop_id,id) DO UPDATE SET name=excluded.name,description=excluded.description,category_id=excluded.category_id,price=excluded.price,sku=excluded.sku,barcode=excluded.barcode,icon=excluded.icon,color=excluded.color,active=excluded.active,track_inventory=excluded.track_inventory,stock=CASE WHEN excluded.track_inventory=0 THEN NULL WHEN products.stock IS NULL THEN excluded.stock ELSE products.stock END,updated_at=excluded.updated_at")
    .bind(value.id, shopId, value.name.slice(0, 180), text(value.description, 2000), value.categoryId, Math.round(number(value.price)), text(value.sku, 120), text(value.barcode, 120), text(value.icon, 40), text(value.color, 40), bool(value.active), bool(value.trackInventory), typeof value.stock === 'number' ? value.stock : null, text(value.createdAt, 40) || now, now)
}

function upsertVariant(db: D1Database, shopId: string, value: unknown, now: string): D1PreparedStatement {
  if (!isRecord(value) || typeof value.id !== 'string' || typeof value.productId !== 'string' || typeof value.name !== 'string' || !value.id || !value.productId || !value.name.trim()) throw new Error('Varian produk tidak valid.')
  return db.prepare("INSERT INTO product_variants (id,shop_id,product_id,name,price_delta,active,sort_order,updated_at) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(shop_id,id) DO UPDATE SET product_id=excluded.product_id,name=excluded.name,price_delta=excluded.price_delta,active=excluded.active,sort_order=excluded.sort_order,updated_at=excluded.updated_at")
    .bind(value.id, shopId, value.productId, value.name.slice(0, 120), Math.round(number(value.priceDelta)), bool(value.active), number(value.sortOrder), now)
}

function saleStatements(db: D1Database, shopId: string, sale: unknown, items: unknown[], payments: unknown[], now: string): D1PreparedStatement[] {
  if (!isRecord(sale) || typeof sale.id !== 'string' || typeof sale.receiptNumber !== 'string' || typeof sale.registerSessionId !== 'string') throw new Error('Transaksi tidak valid.')
  const statements = [db.prepare("INSERT INTO sales (id,shop_id,receipt_number,status,subtotal,discount,tax,total,amount_paid,outstanding,change_due,customer_name,cashier_name,register_session_id,created_at,updated_at,sync_status) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(shop_id,id) DO NOTHING")
    .bind(sale.id, shopId, sale.receiptNumber.slice(0, 100), text(sale.status, 30) || 'completed', Math.round(number(sale.subtotal)), Math.round(number(sale.discount)), Math.round(number(sale.tax)), Math.round(number(sale.total)), Math.round(number(sale.amountPaid)), Math.round(number(sale.outstanding)), Math.round(number(sale.changeDue)), typeof sale.customerName === 'string' ? sale.customerName.slice(0, 180) : null, text(sale.cashierName, 180), sale.registerSessionId, text(sale.createdAt, 40) || now, now, 'synced')]
  for (const item of items) {
    if (!isRecord(item) || typeof item.id !== 'string' || typeof item.productId !== 'string' || !item.id || !item.productId || number(item.quantity) <= 0 || number(item.unitPrice) < 0 || number(item.total) < 0) throw new Error('Item transaksi tidak valid.')
    statements.push(db.prepare('INSERT INTO sale_items (id,shop_id,sale_id,product_id,product_name,sku,quantity,unit_price,discount,tax,total,variant_name,note,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(shop_id,id) DO NOTHING')
      .bind(item.id, shopId, sale.id, item.productId, text(item.productName, 180), text(item.sku, 120), number(item.quantity), Math.round(number(item.unitPrice)), Math.round(number(item.discount)), Math.round(number(item.tax)), Math.round(number(item.total)), typeof item.variantName === 'string' ? item.variantName.slice(0, 100) : null, typeof item.note === 'string' ? item.note.slice(0, 1000) : null, now))
  }
  for (const payment of payments) {
    if (!isRecord(payment) || typeof payment.id !== 'string' || !payment.id || !['cash', 'qris'].includes(String(payment.method)) || number(payment.amount) < 0) throw new Error('Pembayaran transaksi tidak valid.')
    statements.push(db.prepare('INSERT INTO sale_payments (id,shop_id,sale_id,register_session_id,method,amount,reference,created_at) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(shop_id,id) DO NOTHING')
      .bind(payment.id, shopId, sale.id, typeof payment.registerSessionId === 'string' ? payment.registerSessionId : sale.registerSessionId, payment.method === 'qris' ? 'qris' : 'cash', Math.round(number(payment.amount)), typeof payment.reference === 'string' ? payment.reference.slice(0, 240) : null, text(payment.createdAt, 40) || now))
  }
  const productIds = [...new Set(items.filter(isRecord).map((item) => text(item.productId, 180)).filter(Boolean))]
  for (const productId of productIds) {
    const quantity = items.filter((item) => isRecord(item) && item.productId === productId).reduce<number>((sum, item) => sum + (isRecord(item) ? number(item.quantity) : 0), 0)
    const operationId = text(sale.id, 180) + ':' + productId + ':sale'
    statements.push(db.prepare("INSERT INTO stock_movements (id,shop_id,product_id,sale_id,operation_id,quantity_delta,reason,applied,created_at) SELECT ?,?,id,?,?,?,'sale',0,? FROM products WHERE shop_id=? AND id=? AND track_inventory=1 ON CONFLICT(shop_id,operation_id) DO NOTHING")
      .bind(operationId, shopId, sale.id, operationId, -quantity, now, shopId, productId))
    statements.push(db.prepare("UPDATE products SET stock=MAX(0,COALESCE(stock,0)+?),updated_at=? WHERE shop_id=? AND id=? AND track_inventory=1 AND EXISTS(SELECT 1 FROM stock_movements WHERE shop_id=? AND operation_id=? AND applied=0)")
      .bind(-quantity, now, shopId, productId, shopId, operationId))
    statements.push(db.prepare('UPDATE stock_movements SET applied=1 WHERE shop_id=? AND operation_id=? AND applied=0').bind(shopId, operationId))
    statements.push(db.prepare('INSERT INTO inventory (id,shop_id,product_id,quantity,reorder_level,updated_at) SELECT id,shop_id,id,stock,3,updated_at FROM products WHERE shop_id=? AND id=? AND track_inventory=1 ON CONFLICT(shop_id,product_id) DO UPDATE SET quantity=excluded.quantity,updated_at=excluded.updated_at')
      .bind(shopId, productId))
  }
  return statements
}

function registerStatement(db: D1Database, shopId: string, session: unknown, now: string): D1PreparedStatement {
  if (!isRecord(session) || typeof session.id !== 'string') throw new Error('Sesi register tidak valid.')
  return db.prepare("INSERT INTO register_sessions (id,shop_id,register_name,cashier_name,opening_float,status,opened_at,closed_at,expected_cash,counted_cash,over_short,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(shop_id,id) DO NOTHING")
    .bind(session.id, shopId, text(session.registerName, 120), text(session.cashierName, 180), Math.round(number(session.openingFloat)), session.status === 'closed' ? 'closed' : 'open', text(session.openedAt, 40) || now, typeof session.closedAt === 'string' ? session.closedAt : null, typeof session.expectedCash === 'number' ? Math.round(session.expectedCash) : null, typeof session.countedCash === 'number' ? Math.round(session.countedCash) : null, typeof session.overShort === 'number' ? Math.round(session.overShort) : null, text(session.closedAt, 40) || text(session.openedAt, 40) || now)
}

function mutationStatements(db: D1Database, shopId: string, mutation: Mutation, now: string): D1PreparedStatement[] {
  const payload = mutation.payload
  const action = text(payload.action, 60)
  const out: D1PreparedStatement[] = []
  if (mutation.entity === 'sale' && !action) {
    if (!Array.isArray(payload.items) || payload.items.length > 80 || !Array.isArray(payload.payments) || payload.payments.length > 10) throw new Error('Transaksi melebihi batas 80 item atau 10 pembayaran.')
    out.push(...saleStatements(db, shopId, payload.sale, Array.isArray(payload.items) ? payload.items : [], Array.isArray(payload.payments) ? payload.payments : [], now))
  } else if (mutation.entity === 'sale' && action === 'payment') {
    const payment = payload.payment
    if (!isRecord(payment) || typeof payment.id !== 'string') throw new Error('Pelunasan tidak valid.')
    out.push(db.prepare('UPDATE sales SET amount_paid=amount_paid+?, outstanding=MAX(0,outstanding-?), updated_at=? WHERE shop_id=? AND id=? AND NOT EXISTS (SELECT 1 FROM sale_payments WHERE shop_id=? AND id=?)')
      .bind(Math.round(number(payment.amount)), Math.round(number(payment.amount)), now, shopId, mutation.entityId, shopId, payment.id))
    out.push(db.prepare('INSERT INTO sale_payments (id,shop_id,sale_id,register_session_id,method,amount,reference,created_at) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(shop_id,id) DO NOTHING')
      .bind(payment.id, shopId, mutation.entityId, typeof payment.registerSessionId === 'string' ? payment.registerSessionId : null, payment.method === 'qris' ? 'qris' : 'cash', Math.round(number(payment.amount)), typeof payment.reference === 'string' ? payment.reference.slice(0, 240) : null, text(payment.createdAt, 40) || now))
  } else if (mutation.entity === 'sale' && action === 'adjustment') {
    const adjustment = payload.adjustment
    if (!isRecord(adjustment) || typeof adjustment.id !== 'string') throw new Error('Koreksi transaksi tidak valid.')
    out.push(db.prepare('INSERT INTO sale_adjustments (id,shop_id,sale_id,register_session_id,type,amount,cash_amount,qris_amount,reason,restocked,created_at,cashier_name,method) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(shop_id,id) DO NOTHING')
      .bind(adjustment.id, shopId, mutation.entityId, typeof adjustment.registerSessionId === 'string' ? adjustment.registerSessionId : null, adjustment.type === 'void' ? 'void' : 'refund', Math.round(number(adjustment.amount)), Math.round(number(adjustment.cashAmount)), Math.round(number(adjustment.qrisAmount)), text(adjustment.reason, 2000), bool(adjustment.restocked), text(adjustment.createdAt, 40) || now, text(adjustment.cashierName, 180), text(adjustment.method, 20) || null))
    const saleStatus = payload.saleStatus === 'voided' || payload.saleStatus === 'refunded' ? payload.saleStatus : 'completed'
    out.push(db.prepare('UPDATE sales SET status=?, updated_at=? WHERE shop_id=? AND id=? AND EXISTS (SELECT 1 FROM sale_adjustments WHERE shop_id=? AND id=?)')
      .bind(saleStatus, now, shopId, mutation.entityId, shopId, adjustment.id))
    if (adjustment.restocked) {
      const stockOperationId = mutation.operationId + ':restock'
      out.push(db.prepare("INSERT INTO stock_movements (id,shop_id,product_id,sale_id,operation_id,quantity_delta,reason,applied,created_at) SELECT ? || ':' || product_id,shop_id,product_id,sale_id,? || ':' || product_id,SUM(quantity),'adjustment',0,? FROM sale_items WHERE shop_id=? AND sale_id=? GROUP BY shop_id,sale_id,product_id ON CONFLICT(shop_id,operation_id) DO NOTHING")
        .bind(mutation.id + ':restock', stockOperationId, now, shopId, mutation.entityId))
      out.push(db.prepare("UPDATE products SET stock=COALESCE(stock,0)+(SELECT sm.quantity_delta FROM stock_movements sm WHERE sm.shop_id=products.shop_id AND sm.product_id=products.id AND sm.operation_id=? || ':' || products.id),updated_at=? WHERE shop_id=? AND track_inventory=1 AND EXISTS (SELECT 1 FROM stock_movements sm WHERE sm.shop_id=products.shop_id AND sm.product_id=products.id AND sm.operation_id=? || ':' || products.id AND sm.applied=0)")
        .bind(stockOperationId, now, shopId, stockOperationId))
      out.push(db.prepare("UPDATE stock_movements SET applied=1 WHERE shop_id=? AND operation_id LIKE ? AND applied=0").bind(shopId, stockOperationId + ':%'))
      out.push(db.prepare("INSERT INTO inventory (id,shop_id,product_id,quantity,reorder_level,updated_at) SELECT p.id,p.shop_id,p.id,p.stock,3,? FROM products p WHERE p.shop_id=? AND p.track_inventory=1 AND p.id IN (SELECT product_id FROM sale_items WHERE shop_id=? AND sale_id=?) ON CONFLICT(shop_id,product_id) DO UPDATE SET quantity=excluded.quantity,updated_at=excluded.updated_at")
        .bind(now, shopId, shopId, mutation.entityId))
    }
  } else if (mutation.entity === 'catalog') {
    if ((action === 'shop-settings' || action === 'settings-upsert') && isRecord(payload.settings)) {
      const settings = payload.settings
      out.push(db.prepare('INSERT INTO shop_settings (id,shop_id,shop_name,currency,currency_digits,timezone,tax_rate,cashier_name,register_name,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?) ON CONFLICT(shop_id,id) DO UPDATE SET shop_name=excluded.shop_name,currency=excluded.currency,currency_digits=excluded.currency_digits,timezone=excluded.timezone,tax_rate=excluded.tax_rate,cashier_name=excluded.cashier_name,register_name=excluded.register_name,updated_at=excluded.updated_at')
        .bind(shopId + ':settings', shopId, text(settings.shopName, 180), text(settings.currency, 8) || 'IDR', number(settings.currencyDigits), text(settings.timezone, 80) || 'Asia/Jakarta', number(settings.taxRate), text(settings.cashierName, 180), text(settings.registerName, 120), now))
    }
    if (action === 'category-upsert') out.push(upsertCategory(db, shopId, payload.category, now))
    if (action === 'product-upsert' && isRecord(payload.product)) {
      out.push(upsertProduct(db, shopId, payload.product, now))
      if (!bool(payload.product.trackInventory)) out.push(db.prepare('DELETE FROM inventory WHERE shop_id=? AND product_id=?').bind(shopId, text(payload.product.id, 180)))
      if (typeof payload.product.stock === 'number') out.push(db.prepare('INSERT INTO inventory (id,shop_id,product_id,quantity,reorder_level,updated_at) VALUES (?,?,?,?,?,?) ON CONFLICT(shop_id,product_id) DO NOTHING')
        .bind(payload.product.id, shopId, payload.product.id, payload.product.stock, 3, now))
    }
    if (action === 'variant-upsert') out.push(upsertVariant(db, shopId, payload.variant, now))
    if (action === 'category-delete') out.push(db.prepare('UPDATE categories SET active=0,updated_at=? WHERE shop_id=? AND id=?').bind(now, shopId, text(payload.id, 180)))
    if (action === 'variant-delete') out.push(db.prepare('UPDATE product_variants SET active=0,updated_at=? WHERE shop_id=? AND id=?').bind(now, shopId, text(payload.variantId, 180)))
    if (action === 'stock-adjustment') {
      const productId = text(payload.productId, 180)
      const operationId = mutation.operationId + ':adjust'
      out.push(db.prepare('INSERT INTO stock_movements (id,shop_id,product_id,sale_id,operation_id,quantity_delta,reason,applied,created_at) VALUES (?,?,?,?,?,?,?,0,?) ON CONFLICT(shop_id,operation_id) DO NOTHING').bind(mutation.id + ':stock', shopId, productId, null, operationId, number(payload.delta), number(payload.delta) >= 0 ? 'restock' : 'adjustment', mutation.createdAt))
      out.push(db.prepare('UPDATE products SET stock=MAX(0,COALESCE(stock,0)+?),updated_at=? WHERE shop_id=? AND id=? AND track_inventory=1 AND EXISTS(SELECT 1 FROM stock_movements WHERE shop_id=? AND operation_id=? AND applied=0)').bind(number(payload.delta), now, shopId, productId, shopId, operationId))
      out.push(db.prepare('UPDATE stock_movements SET applied=1 WHERE shop_id=? AND operation_id=? AND applied=0').bind(shopId, operationId))
      out.push(db.prepare('INSERT INTO inventory (id,shop_id,product_id,quantity,reorder_level,updated_at) SELECT id,shop_id,id,stock,3,updated_at FROM products WHERE shop_id=? AND id=? AND track_inventory=1 ON CONFLICT(shop_id,product_id) DO UPDATE SET quantity=excluded.quantity,updated_at=excluded.updated_at').bind(shopId, productId))
    }
  } else if (mutation.entity === 'register') {
    if (action === 'opened') out.push(registerStatement(db, shopId, payload.session, now))
    if (action === 'closed') out.push(db.prepare("UPDATE register_sessions SET status='closed',closed_at=?,expected_cash=?,counted_cash=?,over_short=?,updated_at=? WHERE shop_id=? AND id=?")
      .bind(text(payload.closedAt, 40) || now, number(payload.expectedCash), number(payload.countedCash), number(payload.overShort), now, shopId, mutation.entityId))
    if (action === 'cash-movement' && isRecord(payload.movement)) {
      const movement = payload.movement
      out.push(db.prepare('INSERT INTO cash_movements (id,shop_id,register_session_id,direction,amount,reason,created_at,cashier_name) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(shop_id,id) DO NOTHING')
        .bind(movement.id, shopId, movement.registerSessionId, movement.direction === 'out' ? 'out' : 'in', Math.round(number(movement.amount)), text(movement.reason, 1000), text(movement.createdAt, 40) || now, text(movement.cashierName, 180)))
    }
  }
  const validActions: Record<Mutation['entity'], string[]> = {
    sale: ['', 'payment', 'adjustment'],
    catalog: ['shop-settings', 'settings-upsert', 'category-upsert', 'category-delete', 'product-upsert', 'variant-upsert', 'variant-delete', 'stock-adjustment'],
    register: ['opened', 'closed', 'cash-movement'],
  }
  if (!validActions[mutation.entity].includes(action)) throw new Error('Aksi mutasi tidak didukung.')
  if (!out.length) throw new Error('Payload mutasi tidak lengkap.')
  return out
}

function camelRow(row: RecordValue, mapping: Record<string, string>): RecordValue {
  const result: RecordValue = {}
  for (const [key, value] of Object.entries(row)) result[mapping[key] ?? key] = value
  return result
}
const categoryFields = { shop_id: 'shopId', sort_order: 'sortOrder', created_at: 'createdAt', updated_at: 'updatedAt' }
const productFields = { shop_id: 'shopId', category_id: 'categoryId', track_inventory: 'trackInventory', created_at: 'createdAt', updated_at: 'updatedAt' }
const variantFields = { shop_id: 'shopId', product_id: 'productId', price_delta: 'priceDelta', sort_order: 'sortOrder', updated_at: 'updatedAt' }
const settingsFields = { shop_id: 'shopId', shop_name: 'shopName', currency_digits: 'currencyDigits', tax_rate: 'taxRate', cashier_name: 'cashierName', register_name: 'registerName', updated_at: 'updatedAt' }
const inventoryFields = { shop_id: 'shopId', product_id: 'productId', reorder_level: 'reorderLevel', updated_at: 'updatedAt' }

api.use('*', async (c, next) => {
  if (!c.env.SYNC_SECRET?.trim() || !c.env.SHOP_ID?.trim()) return c.json({ error: 'Konfigurasi sync server belum lengkap.', code: 'SYNC_CONFIG_MISSING' }, 503)
  if (c.req.header('X-Sync-Secret') !== c.env.SYNC_SECRET.trim()) return c.json({ error: 'Unauthorized' }, 401)
  await next()
})

api.get('/health', async (c) => {
  try { await c.env.DB.prepare('SELECT id FROM shop_settings WHERE shop_id=? LIMIT 1').bind(c.env.SHOP_ID.trim()).first(); return c.json({ status: 'ok', database: 'connected', time: new Date().toISOString() }) }
  catch (error) {
    const failure = databaseFailure(error)
    return c.json({ status: 'degraded', database: 'unavailable', code: failure.code }, failure.status)
  }
})

api.get('/bootstrap', async (c) => {
  const shopId = c.req.query('shop_id')?.trim()
  if (!shopId || shopId.length > 180) return c.json({ error: 'shop_id wajib diisi.' }, 400)
  if (shopId !== c.env.SHOP_ID.trim()) return c.json({ error: 'Toko tidak diizinkan.' }, 403)
  const { DB } = c.env
  try {
    const [settings, categories, products, variants, inventory] = await Promise.all([
      DB.prepare('SELECT * FROM shop_settings WHERE shop_id=? ORDER BY updated_at DESC LIMIT 1').bind(shopId).first(),
      DB.prepare('SELECT * FROM categories WHERE shop_id=? AND active=1 ORDER BY sort_order,name').bind(shopId).all(),
      DB.prepare('SELECT * FROM products WHERE shop_id=? AND active=1 ORDER BY name').bind(shopId).all(),
      DB.prepare('SELECT * FROM product_variants WHERE shop_id=? AND active=1 ORDER BY sort_order,name').bind(shopId).all(),
      DB.prepare('SELECT * FROM inventory WHERE shop_id=? ORDER BY product_id').bind(shopId).all(),
    ])
    return c.json({ settings: settings ? camelRow(settings, settingsFields) : null, categories: categories.results.map((row) => camelRow(row, categoryFields)), products: products.results.map((row) => camelRow(row, productFields)), variants: variants.results.map((row) => camelRow(row, variantFields)), inventory: inventory.results.map((row) => camelRow(row, inventoryFields)) })
  } catch (error) {
    const failure = databaseFailure(error)
    return c.json({ error: failure.error, code: failure.code }, failure.status)
  }
})

api.post('/sync/push', async (c) => {
  const shopId = c.req.query('shop_id')?.trim()
  if (!shopId || shopId.length > 180) return c.json({ error: 'shop_id wajib diisi.' }, 400)
  if (shopId !== c.env.SHOP_ID.trim()) return c.json({ error: 'Toko tidak diizinkan.' }, 403)
  const length = Number(c.req.header('content-length') || 0)
  if (length > MAX_BODY_BYTES) return c.json({ error: 'Batch melebihi batas 512 KB.' }, 413)
  let body: unknown
  try { body = await readJsonWithin(c.req.raw, MAX_BODY_BYTES) }
  catch (error) { return c.json({ error: error instanceof RangeError ? error.message : 'JSON batch tidak valid.' }, error instanceof RangeError ? 413 : 400) }
  if (!isRecord(body) || !Array.isArray(body.mutations) || body.mutations.length > MAX_BATCH_SIZE) return c.json({ error: 'Batch harus berisi maksimal 50 mutasi.' }, 400)
  const mutations = body.mutations.map(parseMutation)
  if (mutations.some((item) => item === null)) return c.json({ error: 'Format mutasi tidak valid.' }, 400)
  const batch = mutations as Mutation[]
  if (new Set(batch.map((mutation) => mutation.operationId)).size !== batch.length || new Set(batch.map((mutation) => mutation.id)).size !== batch.length) return c.json({ error: 'id atau operation_id duplikat pada batch.' }, 400)
  const now = new Date().toISOString()
  const accepted: string[] = []
  try {
    for (const mutation of batch) {
      const alreadyApplied = await c.env.DB.prepare('SELECT operation_id FROM sync_mutations WHERE shop_id=? AND operation_id=?').bind(shopId, mutation.operationId).first()
      if (alreadyApplied) { accepted.push(mutation.operationId); continue }
      let effects: D1PreparedStatement[]
      try { effects = mutationStatements(c.env.DB, shopId, mutation, now) }
      catch (error) { return c.json({ error: error instanceof Error ? error.message : 'Mutasi tidak valid.', code: 'INVALID_MUTATION' }, 400) }
      const marker = c.env.DB.prepare('INSERT INTO sync_mutations (id,shop_id,operation_id,entity,entity_id,payload_json,created_at) VALUES (?,?,?,?,?,?,?) ON CONFLICT(shop_id,operation_id) DO NOTHING')
        .bind(mutation.id, shopId, mutation.operationId, mutation.entity, mutation.entityId, JSON.stringify(mutation.payload), mutation.createdAt)
      if (mutation.entity === 'sale' && !text(mutation.payload.action, 60)) {
        const baseCount = 1 + (mutation.payload.items as unknown[]).length + (mutation.payload.payments as unknown[]).length
        await c.env.DB.batch(effects.slice(0, baseCount))
        for (let offset = baseCount; offset < effects.length; offset += 4) await c.env.DB.batch(effects.slice(offset, offset + 4))
        await c.env.DB.batch([marker])
      } else await c.env.DB.batch([...effects, marker])
      accepted.push(mutation.operationId)
    }
    return c.json({ accepted, syncedAt: now })
  } catch (error) {
    console.error('D1 sync batch failed', error instanceof Error ? error.message : 'unknown error')
    const failure = databaseFailure(error)
    return c.json({ error: failure.error, code: failure.code }, failure.status)
  }
})

api.get('/sync/pull', async (c) => {
  const shopId = c.req.query('shop_id')?.trim()
  const since = c.req.query('since') || '1970-01-01T00:00:00.000Z'
  let cursorState: { since: string; cutoff: string; offsets: Record<string, number> }
  if (since.startsWith('{')) {
    try {
      const parsed = JSON.parse(since) as unknown
      if (!isRecord(parsed) || typeof parsed.since !== 'string' || typeof parsed.cutoff !== 'string' || !isRecord(parsed.offsets)) throw new Error('invalid cursor')
      cursorState = { since: parsed.since, cutoff: parsed.cutoff, offsets: Object.fromEntries(Object.entries(parsed.offsets).map(([key, value]) => [key, Math.max(0, Math.floor(number(value)))])) }
    } catch { return c.json({ error: 'Cursor sinkronisasi tidak valid.' }, 400) }
  } else if (Number.isNaN(Date.parse(since))) return c.json({ error: 'shop_id dan cursor timestamp valid wajib diisi.' }, 400)
  else cursorState = { since, cutoff: new Date().toISOString(), offsets: {} }
  if (!shopId || shopId.length > 180 || Number.isNaN(Date.parse(cursorState.since)) || Number.isNaN(Date.parse(cursorState.cutoff))) return c.json({ error: 'shop_id dan cursor valid wajib diisi.' }, 400)
  if (shopId !== c.env.SHOP_ID.trim()) return c.json({ error: 'Toko tidak diizinkan.' }, 403)
  const { DB } = c.env
  const cutoff = Object.keys(cursorState.offsets).length ? cursorState.cutoff : new Date().toISOString()
  const limit = 100
  const offset = (key: string) => cursorState.offsets[key] ?? 0
  try {
    const [categories, products, variants, inventory, settings] = await Promise.all([
      DB.prepare('SELECT * FROM categories WHERE shop_id=? AND updated_at>=? AND updated_at<=? ORDER BY updated_at,id LIMIT ? OFFSET ?').bind(shopId, cursorState.since, cutoff, limit, offset('categories')).all(),
      DB.prepare('SELECT * FROM products WHERE shop_id=? AND updated_at>=? AND updated_at<=? ORDER BY updated_at,id LIMIT ? OFFSET ?').bind(shopId, cursorState.since, cutoff, limit, offset('products')).all(),
      DB.prepare('SELECT * FROM product_variants WHERE shop_id=? AND updated_at>=? AND updated_at<=? ORDER BY updated_at,id LIMIT ? OFFSET ?').bind(shopId, cursorState.since, cutoff, limit, offset('variants')).all(),
      DB.prepare('SELECT * FROM inventory WHERE shop_id=? AND updated_at>=? AND updated_at<=? ORDER BY updated_at,product_id LIMIT ? OFFSET ?').bind(shopId, cursorState.since, cutoff, limit, offset('inventory')).all(),
      DB.prepare('SELECT * FROM shop_settings WHERE shop_id=? AND updated_at>=? AND updated_at<=? ORDER BY updated_at,id LIMIT ? OFFSET ?').bind(shopId, cursorState.since, cutoff, limit, offset('settings')).all(),
    ])
    const results = { categories, products, variants, inventory, settings }
    const offsets = { ...cursorState.offsets }
    for (const key of Object.keys(results) as Array<keyof typeof results>) if (results[key].results.length === limit) offsets[key] = offset(key) + limit
    const hasMore = Object.keys(offsets).length > 0 && (Object.keys(results) as Array<keyof typeof results>).some((key) => results[key].results.length === limit)
    const nextCursor = hasMore ? JSON.stringify({ since: cursorState.since, cutoff, offsets }) : cutoff
    return c.json({ categories: categories.results.map((row) => camelRow(row, categoryFields)), products: products.results.map((row) => camelRow(row, productFields)), variants: variants.results.map((row) => camelRow(row, variantFields)), inventory: inventory.results.map((row) => camelRow(row, inventoryFields)), settings: settings.results.map((row) => camelRow(row, settingsFields)), cursor: nextCursor, hasMore })
  } catch (error) {
    const failure = databaseFailure(error)
    return c.json({ error: failure.error, code: failure.code }, failure.status)
  }
})

api.all('*', (c) => c.env.ASSETS.fetch(c.req.raw))

export default app
