import type { Category, Product, ShopSettings } from '../domain/types'

const now = new Date().toISOString()

export const demoCategories: Category[] = [
  { id: 'espresso-based', name: 'Espresso Based', sortOrder: 1, active: true, createdAt: now, updatedAt: now },
  { id: 'mocktail', name: 'Mocktail', sortOrder: 2, active: true, createdAt: now, updatedAt: now },
  { id: 'brewed-coffee', name: 'Brewed Coffee', sortOrder: 3, active: true, createdAt: now, updatedAt: now },
  { id: 'non-coffee', name: 'Non-Coffee Drinks', sortOrder: 4, active: true, createdAt: now, updatedAt: now },
  { id: 'add-ons', name: 'Add-Ons', sortOrder: 5, active: true, createdAt: now, updatedAt: now },
  { id: 'ice-cream', name: 'Ice Cream', sortOrder: 6, active: true, createdAt: now, updatedAt: now },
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
  // Espresso Based
  product('p-espresso', 'Espresso', 'espresso-based', 8000, 'GC-EB-001', '☕', 'coffee', 'Single/double shot espresso'),
  product('p-americano', 'Americano', 'espresso-based', 12000, 'GC-EB-002', '◉', 'americano', 'Espresso dengan air panas atau es'),
  product('p-signature-coffee', 'Signature Coffee', 'espresso-based', 17000, 'GC-EB-003', '◐', 'palm', 'Racikan kopi susu signature Gardu Coffee'),
  product('p-coco-coffee', 'Coco Coffee', 'espresso-based', 17000, 'GC-EB-004', '🥥', 'cappuccino', 'Espresso dengan sentuhan kelapa segar'),
  product('p-latte', 'Latte', 'espresso-based', 15000, 'GC-EB-005', '◒', 'latte', 'Espresso dengan susu lembut'),

  // Mocktail
  product('p-apple-coffee', 'Apple Coffee', 'mocktail', 15000, 'GC-MK-001', '🍎', 'toast', 'Mocktail kopi rasa apel segar'),
  product('p-berry-coffee', 'Berry Coffee', 'mocktail', 15000, 'GC-MK-002', '🫐', 'sandwich', 'Mocktail kopi rasa berry'),
  product('p-citrus-coffee', 'Citrus Coffee', 'mocktail', 15000, 'GC-MK-003', '🍊', 'pastry', 'Mocktail kopi dengan kesegaran citrus'),
  product('p-lemoned-coffee', 'Lemoned Coffee', 'mocktail', 15000, 'GC-MK-004', '🍋', 'bread', 'Mocktail kopi dengan perasan lemon'),
  product('p-mont-blanc-coffee', 'Mont Blanc Coffee', 'mocktail', 18000, 'GC-MK-005', '☁', 'cappuccino', 'Kopi mocktail signature dengan krim lembut'),

  // Brewed Coffee
  product('p-manual-brew', 'Manual Brew', 'brewed-coffee', 25000, 'GC-BC-001', '◈', 'coffee', 'Seduh manual pilihan'),
  product('p-cold-brew', 'Cold Brew', 'brewed-coffee', 15000, 'GC-BC-002', '❄', 'cold', 'Kopi seduh dingin'),
  product('p-black-coffee', 'Black Coffee', 'brewed-coffee', 12000, 'GC-BC-003', '◉', 'americano', 'Kopi hitam klasik'),

  // Non-Coffee Drinks
  product('p-chocolate', 'Chocolate', 'non-coffee', 15000, 'GC-NC-001', '◈', 'chocolate', 'Minuman cokelat creamy'),
  product('p-matcha-latte', 'Matcha Latte', 'non-coffee', 17000, 'GC-NC-002', '✳', 'matcha', 'Matcha latte lembut'),

  // Add-Ons
  product('p-extra-shot', 'Extra Shot', 'add-ons', 5000, 'GC-AO-001', '+', 'coffee', 'Tambahan 1 shot espresso'),
  product('p-oat-milk', 'Oat Milk', 'add-ons', 6000, 'GC-AO-002', '◐', 'latte', 'Upgrade susu ke oat milk'),

  // Ice Cream
  product('p-ice-cream', 'Ice Cream', 'ice-cream', 5000, 'GC-IC-001', '🍦', 'pastry', 'Ice cream'),
  product('p-cup', 'Cup', 'ice-cream', 1000, 'GC-IC-002', '◧', 'bread', 'Tambahan cup (+1K)'),
]

export const demoSettings: ShopSettings = {
  id: 'shop', shopId: 'garducoffee-demo', shopName: 'Gardu Coffee',
  currency: 'IDR', currencyDigits: 0, timezone: 'Asia/Jakarta', taxRate: 0,
  cashierName: 'Ican Cani', registerName: 'Bar Counter', updatedAt: now,
}
