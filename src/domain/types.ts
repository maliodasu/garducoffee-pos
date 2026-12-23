export type PaymentMethod = 'cash' | 'qris'
export type SaleStatus = 'completed' | 'voided' | 'refunded'

export interface Category {
  id: string
  name: string
  sortOrder: number
  active: boolean
  createdAt: string
  updatedAt: string
}

export interface ProductVariant {
  id: string
  productId: string
  name: string
  priceDelta: number
  active: boolean
  sortOrder: number
}

export interface Product {
  id: string
  name: string
  description: string
  categoryId: string
  price: number
  sku: string
  barcode: string
  icon: string
  color: string
  active: boolean
  trackInventory: boolean
  stock: number | null
  createdAt: string
  updatedAt: string
}

export interface Sale {
  id: string
  receiptNumber: string
  status: SaleStatus
  subtotal: number
  discount: number
  tax: number
  total: number
  amountPaid: number
  outstanding: number
  changeDue: number
  customerName: string | null
  cashierName: string
  registerSessionId: string
  createdAt: string
  syncStatus: 'pending' | 'synced' | 'failed'
}

export interface SaleItem {
  id: string
  saleId: string
  productId: string
  productName: string
  sku: string
  quantity: number
  unitPrice: number
  discount: number
  tax: number
  total: number
  variantName: string | null
  note: string | null
}

export interface SalePayment {
  id: string
  saleId: string
  registerSessionId?: string
  method: PaymentMethod
  amount: number
  reference: string | null
  createdAt: string
}

export interface SaleAdjustment {
  id: string
  saleId: string
  registerSessionId?: string
  type: 'void' | 'refund'
  amount: number
  cashAmount?: number
  qrisAmount?: number
  reason: string
  restocked: boolean
  createdAt: string
  cashierName: string
  method?: PaymentMethod
}

export interface CashMovement {
  id: string
  registerSessionId: string
  direction: 'in' | 'out'
  amount: number
  reason: string
  createdAt: string
  cashierName: string
}

export interface Customer {
  id: string
  name: string
  phone: string
  email: string
  address: string
  createdAt: string
  updatedAt: string
}

export interface Cashier {
  id: string
  displayName: string
  role: 'owner' | 'manager' | 'cashier'
  active: boolean
}

export interface StaffShift {
  id: string
  cashierId: string
  cashierName: string
  status: 'open' | 'closed'
  clockIn: string
  clockOut: string | null
  breakMinutes: number
  registerSessionId: string | null
  note: string | null
}

export interface RegisterSession {
  id: string
  registerName: string
  cashierName: string
  openingFloat: number
  status: 'open' | 'closed'
  openedAt: string
  closedAt: string | null
  expectedCash: number | null
  countedCash: number | null
  overShort: number | null
}

export interface InventoryRecord {
  id: string
  productId: string
  quantity: number
  reorderLevel: number
  updatedAt: string
}

export interface StockMovement {
  id: string
  productId: string
  saleId: string | null
  operationId: string
  quantityDelta: number
  reason: 'sale' | 'restock' | 'adjustment'
  createdAt: string
}

export interface ShopSettings {
  id: 'shop'
  shopId: string
  shopName: string
  currency: string
  currencyDigits: number
  timezone: string
  taxRate: number
  cashierName: string
  registerName: string
  updatedAt: string
}

export interface SyncMutation {
  id: string
  operationId: string
  entity: 'sale' | 'catalog' | 'register'
  entityId: string
  payload: unknown
  status: 'pending' | 'synced' | 'failed'
  attempts: number
  createdAt: string
  lastAttemptAt: string | null
}

export interface CartLine {
  productId: string
  variantId?: string | null
  variantName?: string | null
  variantPriceDelta?: number
  quantity: number
}

export interface ActiveCart {
  id: 'active'
  lines: CartLine[]
  discount: number
  updatedAt: string
}

export interface ParkedOrder {
  id: string
  name: string
  lines: CartLine[]
  discount: number
  createdAt: string
  updatedAt: string
  cashierName: string
}

export interface CartProduct extends Product {
  quantity: number
  variantId?: string | null
  variantName?: string | null
}

export interface SaleBundle {
  sale: Sale
  items: SaleItem[]
  payments: SalePayment[]
  register?: RegisterSession
  adjustments?: SaleAdjustment[]
}
