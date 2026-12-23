import Dexie, { type EntityTable } from 'dexie'
import type {
  ActiveCart, Cashier, CashMovement, Category, Customer, InventoryRecord,
  ParkedOrder, Product, ProductVariant, RegisterSession, Sale, SaleAdjustment,
  SaleItem, SalePayment, ShopSettings, StaffShift, StockMovement, SyncMutation,
} from '../domain/types'
import { demoCategories, demoProducts, demoSettings } from './seed'

export class GarduDatabase extends Dexie {
  categories!: EntityTable<Category, 'id'>
  products!: EntityTable<Product, 'id'>
  productVariants!: EntityTable<ProductVariant, 'id'>
  sales!: EntityTable<Sale, 'id'>
  saleItems!: EntityTable<SaleItem, 'id'>
  salePayments!: EntityTable<SalePayment, 'id'>
  saleAdjustments!: EntityTable<SaleAdjustment, 'id'>
  parkedOrders!: EntityTable<ParkedOrder, 'id'>
  cashMovements!: EntityTable<CashMovement, 'id'>
  customers!: EntityTable<Customer, 'id'>
  cashiers!: EntityTable<Cashier, 'id'>
  shifts!: EntityTable<StaffShift, 'id'>
  registerSessions!: EntityTable<RegisterSession, 'id'>
  inventory!: EntityTable<InventoryRecord, 'id'>
  stockMovements!: EntityTable<StockMovement, 'id'>
  shopSettings!: EntityTable<ShopSettings, 'id'>
  syncQueue!: EntityTable<SyncMutation, 'id'>
  activeCart!: EntityTable<ActiveCart, 'id'>

  constructor() {
    super('GarduCoffeePOS')
    this.version(4).stores({
      categories: 'id, name, sortOrder, updatedAt',
      products: 'id, name, categoryId, sku, barcode, updatedAt',
      productVariants: 'id, productId, name, active, sortOrder',
      sales: 'id, receiptNumber, status, registerSessionId, createdAt, syncStatus',
      saleItems: 'id, saleId, productId, productName',
      salePayments: 'id, saleId, registerSessionId, method, createdAt',
      saleAdjustments: 'id, saleId, type, createdAt',
      parkedOrders: 'id, name, createdAt, updatedAt',
      cashMovements: 'id, registerSessionId, direction, createdAt',
      customers: 'id, name, phone, email, updatedAt',
      cashiers: 'id, displayName, role, active',
      shifts: 'id, cashierId, status, clockIn, registerSessionId',
      registerSessions: 'id, status, openedAt, cashierName',
      inventory: 'id, productId, updatedAt',
      stockMovements: 'id, productId, saleId, operationId, createdAt',
      shopSettings: 'id, shopId, updatedAt',
      syncQueue: 'id, operationId, entity, entityId, status, createdAt',
      activeCart: 'id, updatedAt',
    }).upgrade(async (transaction) => {
      await transaction.table('sales').toCollection().modify((sale: { total?: number; amountPaid?: number; outstanding?: number }) => {
        sale.outstanding ??= Math.max(0, (sale.total ?? 0) - (sale.amountPaid ?? 0))
      })
    })
    this.version(5).stores({
      categories: 'id, name, sortOrder, updatedAt',
      products: 'id, name, categoryId, sku, barcode, updatedAt',
      productVariants: 'id, productId, name, active, sortOrder',
      sales: 'id, receiptNumber, status, registerSessionId, createdAt, syncStatus',
      saleItems: 'id, saleId, productId, productName',
      salePayments: 'id, saleId, registerSessionId, method, createdAt',
      saleAdjustments: 'id, saleId, registerSessionId, type, createdAt',
      parkedOrders: 'id, name, createdAt, updatedAt',
      cashMovements: 'id, registerSessionId, direction, createdAt',
      customers: 'id, name, phone, email, updatedAt',
      cashiers: 'id, displayName, role, active',
      shifts: 'id, cashierId, status, clockIn, registerSessionId',
      registerSessions: 'id, status, openedAt, cashierName',
      inventory: 'id, productId, updatedAt',
      stockMovements: 'id, productId, saleId, operationId, createdAt',
      shopSettings: 'id, shopId, updatedAt',
      syncQueue: 'id, operationId, entity, entityId, status, createdAt',
      activeCart: 'id, updatedAt',
    })
  }
}

export const db = new GarduDatabase()

export async function seedDemoData(): Promise<void> {
  if (navigator.storage?.persist) void navigator.storage.persist().catch(() => false)
  await db.transaction('rw', db.categories, db.products, db.shopSettings, async () => {
    if ((await db.categories.count()) === 0) await db.categories.bulkAdd(demoCategories)
    if ((await db.products.count()) === 0) await db.products.bulkAdd(demoProducts)
    if (!(await db.shopSettings.get('shop'))) await db.shopSettings.put(demoSettings)
  })
}

export async function clearAndSeedDemoData(): Promise<void> {
  await db.transaction('rw', db.categories, db.products, db.shopSettings, async () => {
    await Promise.all([db.categories.clear(), db.products.clear()])
    await db.categories.bulkAdd(demoCategories)
    await db.products.bulkAdd(demoProducts)
    await db.shopSettings.put(demoSettings)
  })
}
