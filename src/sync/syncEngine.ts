import { db } from '../db/database'
import type { Category, Product, ProductVariant, ShopSettings, SyncMutation } from '../domain/types'
import { newId } from '../domain/ids'

export type SyncStatus = {
  online: boolean
  running: boolean
  pending: number
  lastSyncedAt: string | null
  error: string | null
}

type Listener = (status: SyncStatus) => void
class SyncHttpError extends Error {
  readonly status: number
  readonly code: string | undefined

  constructor(status: number, code: string | undefined, message: string) {
    super(message)
    this.status = status
    this.code = code
    this.name = 'SyncHttpError'
  }
}
type PullPayload = {
  categories: Array<Record<string, unknown>>
  products: Array<Record<string, unknown>>
  variants: Array<Record<string, unknown>>
  inventory: Array<Record<string, unknown>>
  settings: Array<Record<string, unknown>>
  cursor: string
  hasMore?: boolean
}

const SECRET_KEY = 'garducoffee-pos-sync-secret'
const CURSOR_PREFIX = 'garducoffee-pos-sync-cursor:'
const LAST_SYNC_KEY = 'garducoffee-pos-last-synced'
const BOOTSTRAP_PREFIX = 'garducoffee-pos-cloud-bootstrap:'
const PUSH_BATCH_SIZE = 50
const MAX_BACKOFF_MS = 5 * 60 * 1000

const status: SyncStatus = { online: navigator.onLine, running: false, pending: 0, lastSyncedAt: localStorage.getItem(LAST_SYNC_KEY), error: null }
const listeners = new Set<Listener>()
let retryTimer = 0
let started = false
let runningPromise: Promise<void> | null = null
let retryAttempt = 0

function publish(next: Partial<SyncStatus>) {
  Object.assign(status, next)
  for (const listener of listeners) listener({ ...status })
}

function getSecret(allowPrompt: boolean): string | null {
  const cached = sessionStorage.getItem(SECRET_KEY)
  if (cached) return cached
  if (!allowPrompt) return null
  const entered = window.prompt('Masukkan secret sinkronisasi dari administrator toko. Secret hanya disimpan selama tab ini terbuka.')
  if (!entered?.trim()) return null
  sessionStorage.setItem(SECRET_KEY, entered.trim())
  return entered.trim()
}

async function request<T>(path: string, init: RequestInit = {}, allowPrompt = false): Promise<T> {
  const secret = getSecret(allowPrompt)
  if (!secret) throw new Error('Secret sync belum dimasukkan. Tekan Sinkronkan sekarang untuk memasukkannya.')
  const settings = await db.shopSettings.get('shop')
  if (!settings?.shopId) throw new Error('ID toko belum dikonfigurasi pada pengaturan perangkat.')
  const url = new URL(path, window.location.origin)
  url.searchParams.set('shop_id', settings.shopId)
  const response = await fetch(url, {
    ...init,
    headers: { 'Content-Type': 'application/json', 'X-Sync-Secret': secret, ...init.headers },
  })
  if (!response.ok) {
    if (response.status === 401) sessionStorage.removeItem(SECRET_KEY)
    const data = await response.json().catch(() => null) as { error?: string; code?: string } | null
    throw new SyncHttpError(response.status, data?.code, 'HTTP ' + response.status + ': ' + (data?.error || 'Server sync gagal merespons.'))
  }
  return response.json() as Promise<T>
}

function toCategory(row: Record<string, unknown>): Category {
  return { id: String(row.id), name: String(row.name ?? ''), sortOrder: Number(row.sortOrder ?? row.sort_order ?? 0), active: row.active === 1 || row.active === true, createdAt: String(row.createdAt ?? row.created_at ?? row.updatedAt ?? row.updated_at ?? new Date().toISOString()), updatedAt: String(row.updatedAt ?? row.updated_at ?? new Date().toISOString()) }
}

function toProduct(row: Record<string, unknown>): Product {
  return { id: String(row.id), name: String(row.name ?? ''), description: String(row.description ?? ''), categoryId: String(row.categoryId ?? row.category_id ?? ''), price: Number(row.price ?? 0), sku: String(row.sku ?? ''), barcode: String(row.barcode ?? ''), icon: String(row.icon ?? ''), color: String(row.color ?? ''), active: row.active === 1 || row.active === true, trackInventory: row.trackInventory === 1 || row.trackInventory === true || row.track_inventory === 1, stock: typeof row.stock === 'number' ? row.stock : null, createdAt: String(row.createdAt ?? row.created_at ?? row.updatedAt ?? row.updated_at ?? new Date().toISOString()), updatedAt: String(row.updatedAt ?? row.updated_at ?? new Date().toISOString()) }
}

function toVariant(row: Record<string, unknown>): ProductVariant {
  return { id: String(row.id), productId: String(row.productId ?? row.product_id ?? ''), name: String(row.name ?? ''), priceDelta: Number(row.priceDelta ?? row.price_delta ?? 0), active: row.active === 1 || row.active === true, sortOrder: Number(row.sortOrder ?? row.sort_order ?? 0) }
}

async function applyPull(data: PullPayload) {
  const pendingCatalog = new Set((await db.syncQueue.where('status').anyOf('pending', 'failed').toArray()).filter((entry) => entry.entity === 'catalog').map((entry) => entry.entityId))
  await db.transaction('rw', [db.categories, db.products, db.productVariants, db.inventory, db.shopSettings, db.syncQueue], async () => {
    for (const row of data.categories) {
      const category = toCategory(row)
      if (!pendingCatalog.has(category.id)) {
        if (category.active) await db.categories.put(category)
        else await db.categories.delete(category.id)
      }
    }
    for (const row of data.products) {
      const product = toProduct(row)
      if (!pendingCatalog.has(product.id)) await db.products.put(product)
    }
    for (const row of data.variants) {
      const variant = toVariant(row)
      if (!pendingCatalog.has(variant.productId)) {
        if (variant.active) await db.productVariants.put(variant)
        else await db.productVariants.delete(variant.id)
      }
    }
    for (const row of data.inventory) {
      const productId = String(row.productId ?? row.product_id ?? '')
      if (!pendingCatalog.has(productId)) {
        const quantity = Number(row.quantity ?? 0)
        const updatedAt = String(row.updatedAt ?? row.updated_at ?? new Date().toISOString())
        await db.inventory.put({ id: String(row.id), productId, quantity, reorderLevel: Number(row.reorderLevel ?? row.reorder_level ?? 3), updatedAt })
        const product = await db.products.get(productId)
        if (product?.trackInventory) await db.products.update(productId, { stock: quantity, updatedAt })
      }
    }
    const settingsRow = data.settings.at(-1)
    if (settingsRow) {
      const current = await db.shopSettings.get('shop')
      if (current && !pendingCatalog.has('shop')) {
        const next: ShopSettings = { ...current, shopId: String(settingsRow.shopId ?? settingsRow.shop_id ?? current.shopId), shopName: String(settingsRow.shopName ?? settingsRow.shop_name ?? current.shopName), currency: String(settingsRow.currency ?? current.currency), currencyDigits: Number(settingsRow.currencyDigits ?? settingsRow.currency_digits ?? current.currencyDigits), timezone: String(settingsRow.timezone ?? current.timezone), taxRate: Number(settingsRow.taxRate ?? settingsRow.tax_rate ?? current.taxRate), cashierName: String(settingsRow.cashierName ?? settingsRow.cashier_name ?? current.cashierName), registerName: String(settingsRow.registerName ?? settingsRow.register_name ?? current.registerName), updatedAt: String(settingsRow.updatedAt ?? settingsRow.updated_at ?? current.updatedAt) }
        await db.shopSettings.put(next)
      }
    }
  })
}

async function hasPendingFor(entityId: string): Promise<boolean> {
  const queued = await db.syncQueue.where('status').anyOf('pending', 'failed').toArray()
  return queued.some((mutation) => mutation.entity === 'catalog' && mutation.entityId === entityId)
}

async function pushPending(force = false) {
  const rows = await db.syncQueue.where('status').anyOf('pending', 'failed').sortBy('createdAt')
  const ready = rows.filter((mutation) => force || mutation.status === 'pending' || Date.now() - Date.parse(mutation.lastAttemptAt ?? mutation.createdAt) >= Math.min(MAX_BACKOFF_MS, 1000 * 2 ** Math.min(mutation.attempts, 8)))
  const priority = (mutation: SyncMutation): number => {
    if (mutation.entity === 'register') return 0
    const action = (mutation.payload as { action?: string }).action ?? ''
    if (mutation.entity === 'catalog') {
      if (action === 'category-upsert' || action === 'settings-upsert' || action === 'shop-settings') return 1
      if (action === 'product-upsert') return 2
      if (action === 'variant-upsert') return 3
      if (action === 'stock-adjustment') return 4
      return 5
    }
    return 6
  }
  const batch = ready.sort((left, right) => priority(left) - priority(right) || left.createdAt.localeCompare(right.createdAt)).slice(0, PUSH_BATCH_SIZE)
  if (!batch.length) return 0
  const transferable = batch
  let result: { accepted: string[] }
  try {
    result = await request<{ accepted: string[] }>('/api/sync/push', { method: 'POST', body: JSON.stringify({ mutations: transferable }) }, force)
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('Secret sync belum')) throw error
    const now = new Date().toISOString()
    await db.transaction('rw', db.syncQueue, async () => {
      for (const mutation of transferable) await db.syncQueue.update(mutation.id, { status: 'failed', lastAttemptAt: now, attempts: mutation.attempts + 1 })
    })
    throw error
  }
  const accepted = new Set(result.accepted)
  const now = new Date().toISOString()
  await db.transaction('rw', [db.syncQueue, db.sales], async () => {
    for (const mutation of transferable) {
      if (accepted.has(mutation.operationId)) {
        await db.syncQueue.update(mutation.id, { status: 'synced', lastAttemptAt: now, attempts: mutation.attempts + 1 })
        if (mutation.entity === 'sale') await db.sales.update(mutation.entityId, { syncStatus: 'synced' })
      } else await db.syncQueue.update(mutation.id, { status: 'failed', lastAttemptAt: now, attempts: mutation.attempts + 1 })
    }
  })
  if (accepted.size !== batch.length) throw new Error('Server belum mengonfirmasi semua mutasi dalam batch.')
  return batch.length
}

async function pullChanges(allowPrompt = false) {
  const settings = await db.shopSettings.get('shop')
  if (!settings?.shopId) return
  const cursorKey = CURSOR_PREFIX + settings.shopId
  const cursor = localStorage.getItem(cursorKey) || '1970-01-01T00:00:00.000Z'
  let nextCursor = cursor
  let pages = 0
  let hasMore = true
  while (hasMore && pages < 100) {
    const url = new URL('/api/sync/pull', window.location.origin)
    url.searchParams.set('since', nextCursor)
    const data = await request<PullPayload>(url.pathname + url.search, {}, allowPrompt)
    await applyPull(data)
    if (data.cursor) {
      nextCursor = data.cursor
      localStorage.setItem(cursorKey, nextCursor)
    }
    pages += 1
    hasMore = data.hasMore ?? false
  }
}

async function bootstrapIfNeeded(allowPrompt: boolean) {
    const settings = await db.shopSettings.get('shop')
  if (!settings) return
  const flagKey = BOOTSTRAP_PREFIX + settings.shopId
  if (localStorage.getItem(flagKey)) return
  const data = await request<{ categories: Array<Record<string, unknown>>; products: Array<Record<string, unknown>>; variants: Array<Record<string, unknown>>; inventory: Array<Record<string, unknown>>; settings: Record<string, unknown> | null }>('/api/bootstrap', {}, allowPrompt)
  await applyPull({ ...data, settings: data.settings ? [data.settings] : [], cursor: new Date().toISOString() })
  if (!data.categories.length && !data.products.length && !data.variants.length) {
    const [categories, products, variants] = await Promise.all([db.categories.toArray(), db.products.toArray(), db.productVariants.toArray()])
    const queuedMutations = await db.syncQueue.where('status').anyOf('pending', 'failed').toArray()
    const alreadyQueued = new Set(queuedMutations.map((row) => row.entity === 'catalog' ? row.entityId : ''))
    const queued: SyncMutation[] = []
    const now = new Date().toISOString()
    const add = (entityId: string, payload: unknown): void => {
      if (!alreadyQueued.has(entityId)) queued.push({ id: newId(), operationId: newId(), entity: 'catalog', entityId, payload, status: 'pending', attempts: 0, createdAt: now, lastAttemptAt: null })
    }
    for (const category of categories) add(category.id, { action: 'category-upsert', category })
    for (const product of products) {
      add(product.id, { action: 'product-upsert', product })
      if (product.trackInventory && product.stock !== null) add('stock:' + product.id, { action: 'stock-adjustment', productId: product.id, delta: 0, quantity: product.stock })
    }
    for (const variant of variants) add('variant:' + variant.id, { action: 'variant-upsert', variant })
    add('shop', { action: 'settings-upsert', settings })
    if (queued.length) await db.syncQueue.bulkAdd(queued)
  } else {
    const cloudCategories = new Set(data.categories.map((row) => String(row.id)))
    const cloudProducts = new Set(data.products.map((row) => String(row.id)))
    const cloudVariants = new Set(data.variants.map((row) => String(row.id)))
    const pending = await db.syncQueue.where('status').anyOf('pending', 'failed').toArray()
    const pendingCategories = new Set(pending.filter((row) => row.entity === 'catalog' && (row.payload as { action?: string }).action?.startsWith('category-')).map((row) => row.entityId))
    const pendingProducts = new Set(pending.filter((row) => row.entity === 'catalog' && ['product-upsert', 'stock-adjustment'].includes(String((row.payload as { action?: string }).action))).map((row) => row.entityId))
    const pendingVariants = new Set(pending.filter((row) => row.entity === 'catalog' && String((row.payload as { action?: string }).action).startsWith('variant-')).map((row) => {
      const payload = row.payload as { variant?: { id?: string }; variantId?: string }
      return payload.variant?.id ?? payload.variantId ?? ''
    }))
    await db.transaction('rw', [db.categories, db.products, db.productVariants], async () => {
      for (const category of await db.categories.toArray()) if (!cloudCategories.has(category.id) && !pendingCategories.has(category.id)) await db.categories.delete(category.id)
      for (const product of await db.products.toArray()) if (!cloudProducts.has(product.id) && !pendingProducts.has(product.id)) await db.products.delete(product.id)
      for (const variant of await db.productVariants.toArray()) if (!cloudVariants.has(variant.id) && !pendingVariants.has(variant.id)) await db.productVariants.delete(variant.id)
    })
  }
  localStorage.setItem(flagKey, 'true')
}

async function runSync(force = false) {
  if (runningPromise) return runningPromise
  if (!navigator.onLine) { publish({ online: false, error: null }); return }
  runningPromise = (async () => {
    const allowPrompt = force
    publish({ online: true, running: true, error: null })
    try {
      await bootstrapIfNeeded(allowPrompt)
      let uploaded = 0
      do {
        uploaded = await pushPending(force)
        force = false
      } while (uploaded === PUSH_BATCH_SIZE)
      await pullChanges(allowPrompt)
      const remaining = await db.syncQueue.where('status').anyOf('pending', 'failed').count()
      if (!remaining) {
        retryAttempt = 0
        const syncedAt = new Date().toISOString()
        localStorage.setItem(LAST_SYNC_KEY, syncedAt)
        publish({ pending: remaining, lastSyncedAt: syncedAt, error: null })
      } else {
        publish({ pending: remaining, error: null })
        if (navigator.onLine && sessionStorage.getItem(SECRET_KEY)) scheduleRetry()
      }
    } catch (error) {
      const remaining = await db.syncQueue.where('status').anyOf('pending', 'failed').count()
      const message = error instanceof Error ? error.message : 'Sinkronisasi gagal.'
      publish({ pending: remaining, error: message.slice(0, 180) })
      const retryable = !(error instanceof SyncHttpError) || ((error.status >= 500 || error.status === 408 || error.status === 429) && error.code !== 'D1_SCHEMA_OR_CONSTRAINT' && error.code !== 'SYNC_CONFIG_MISSING')
      if (navigator.onLine && sessionStorage.getItem(SECRET_KEY) && retryable) scheduleRetry()
    } finally {
      publish({ running: false, online: navigator.onLine })
      runningPromise = null
      void refreshPending()
    }
  })()
  return runningPromise
}

async function refreshPending() {
  const pending = await db.syncQueue.where('status').anyOf('pending', 'failed').count()
  publish({ pending })
}

function scheduleRetry() {
  window.clearTimeout(retryTimer)
  void db.syncQueue.where('status').anyOf('pending', 'failed').toArray().then((rows) => {
    const now = Date.now()
    const delay = rows.length
      ? Math.min(...rows.map((mutation) => {
        if (mutation.status === 'pending') return 1000
        const backoff = Math.min(MAX_BACKOFF_MS, 1000 * 2 ** Math.min(mutation.attempts, 8))
        return Math.max(1000, backoff - (now - Date.parse(mutation.lastAttemptAt ?? mutation.createdAt)))
      }))
      : Math.min(MAX_BACKOFF_MS, 5000 * 2 ** Math.min(retryAttempt, 6))
    retryAttempt += 1
    retryTimer = window.setTimeout(() => void runSync(), delay)
  })
}

function handleOnline() { publish({ online: true }); void runSync() }
function handleOffline() { window.clearTimeout(retryTimer); publish({ online: false }) }

export const syncEngine = {
  getStatus: () => ({ ...status }),
  subscribe(listener: Listener) { listeners.add(listener); listener({ ...status }); return () => listeners.delete(listener) },
  async start() {
    if (!started) {
      started = true
      window.addEventListener('online', handleOnline)
      window.addEventListener('offline', handleOffline)
      void refreshPending()
    }
    if (navigator.onLine && sessionStorage.getItem(SECRET_KEY)) await runSync()
  },
  async syncNow() { await refreshPending(); await runSync(true) },
  async syncIfConfigured() { if (navigator.onLine && sessionStorage.getItem(SECRET_KEY)) await runSync() },
  async queueCatalog(entityId: string, payload: unknown) {
    const now = new Date().toISOString()
    const existing = await db.syncQueue.where('status').anyOf('pending', 'failed').toArray()
    const prior = existing.find((mutation) => mutation.entity === 'catalog' && mutation.entityId === entityId)
    if (prior) await db.syncQueue.update(prior.id, { payload, status: 'pending', attempts: 0, createdAt: now, lastAttemptAt: null })
    else await db.syncQueue.add({ id: newId(), operationId: newId(), entity: 'catalog', entityId, payload, status: 'pending', attempts: 0, createdAt: now, lastAttemptAt: null })
    await refreshPending()
    if (navigator.onLine) void runSync()
  },
  async shouldPullEntity(entityId: string) { return !await hasPendingFor(entityId) },
  stop() {
    started = false
    window.removeEventListener('online', handleOnline)
    window.removeEventListener('offline', handleOffline)
    window.clearTimeout(retryTimer)
  },
}
