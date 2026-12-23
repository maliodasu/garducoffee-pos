import type { Category, Product, ShopSettings } from '../domain/types'

const now = new Date().toISOString()

export const demoCategories: Category[] = [
  { id: 'coffee', name: 'Coffee', sortOrder: 1, active: true, createdAt: now, updatedAt: now },
  { id: 'non-coffee', name: 'Non Coffee', sortOrder: 2, active: true, createdAt: now, updatedAt: now },
  { id: 'pastry', name: 'Pastry', sortOrder: 3, active: true, createdAt: now, updatedAt: now },
  { id: 'food', name: 'Light Bites', sortOrder: 4, active: true, createdAt: now, updatedAt: now },
]

const product = (
  id: string,
  name: string,
  categoryId: string,
  price: number,
  sku: string,
  icon: string,
  color: string,
  description: string,
  stock: number | null = null,
): Product => ({
  id, name, categoryId, price, sku, barcode: 'GC-' + id.toUpperCase(), icon, color, description,
  active: true, trackInventory: stock !== null, stock, createdAt: now, updatedAt: now,
})

export const demoProducts: Product[] = [
  product('p-espresso', 'Espresso', 'coffee', 22000, 'GC-CF-001', '☕', 'coffee', 'Double shot · 18g house blend'),
  product('p-americano', 'Americano', 'coffee', 26000, 'GC-CF-002', '◉', 'americano', 'Espresso, hot water, no fuss'),
  product('p-cappuccino', 'Cappuccino', 'coffee', 32000, 'GC-CF-003', '☁', 'cappuccino', 'Equal parts espresso and velvet foam'),
  product('p-latte', 'Cafe Latte', 'coffee', 34000, 'GC-CF-004', '◒', 'latte', 'A double shot with silky milk'),
  product('p-gula-aren', 'Kopi Gula Aren', 'coffee', 35000, 'GC-CF-005', '◐', 'palm', 'Cold brew, fresh milk, house-made aren'),
  product('p-coldbrew', 'Cold Brew', 'coffee', 30000, 'GC-CF-006', '❄', 'cold', 'Slow steeped for eighteen hours'),
  product('p-matcha', 'Matcha Latte', 'non-coffee', 36000, 'GC-NC-001', '✳', 'matcha', 'Stone-ground Uji matcha, oat or dairy'),
  product('p-chocolate', 'Dark Chocolate', 'non-coffee', 32000, 'GC-NC-002', '◈', 'chocolate', '70% cocoa, steamed with fresh milk'),
  product('p-croissant', 'Butter Croissant', 'pastry', 28000, 'GC-PS-001', '🥐', 'pastry', 'Baked fresh every morning', 12),
  product('p-banana', 'Banana Bread', 'pastry', 24000, 'GC-PS-002', '▰', 'bread', 'Brown butter, ripe local bananas', 8),
  product('p-toast', 'Avocado Toast', 'food', 42000, 'GC-FD-001', '🥑', 'toast', 'Sourdough, smashed avo, chilli oil'),
  product('p-sandwich', 'Chicken Sando', 'food', 48000, 'GC-FD-002', '◧', 'sandwich', 'Crispy thigh, slaw, house sauce'),
]

export const demoSettings: ShopSettings = {
  id: 'shop', shopId: 'gardu-coffee-demo', shopName: 'Gardu Coffee',
  currency: 'IDR', currencyDigits: 0, timezone: 'Asia/Jakarta', taxRate: 0,
  cashierName: 'Ican Cani', registerName: 'Bar Counter', updatedAt: now,
}
