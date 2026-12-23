import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Plus, Save, Tag, Trash2 } from 'lucide-react'
import { db } from '../../db/database'
import { adjustStock } from '../../db/repository'
import { newId } from '../../domain/ids'
import { formatMoney } from '../../domain/money'
import type { Product } from '../../domain/types'

const timestamp = () => new Date().toISOString()

export function CatalogManager({ notify }: { notify: (message: string) => void }) {
  const categories = useLiveQuery(() => db.categories.orderBy('sortOrder').toArray(), [], [])
  const products = useLiveQuery(() => db.products.orderBy('name').toArray(), [], [])
  const variants = useLiveQuery(() => db.productVariants.toArray(), [], [])
  const [editing, setEditing] = useState<Product | null>(null)
  const [name, setName] = useState(''); const [price, setPrice] = useState(''); const [categoryId, setCategoryId] = useState('')
  const [sku, setSku] = useState(''); const [barcode, setBarcode] = useState(''); const [description, setDescription] = useState('')
  const [trackStock, setTrackStock] = useState(false); const [stock, setStock] = useState('0')
  const [categoryName, setCategoryName] = useState(''); const [variantProductId, setVariantProductId] = useState('')
  const [variantName, setVariantName] = useState(''); const [variantDelta, setVariantDelta] = useState('')
  const [stockProductId, setStockProductId] = useState(''); const [stockDelta, setStockDelta] = useState(''); const [stockError, setStockError] = useState('')
  const [error, setError] = useState('')

  function clearForm() {
    setEditing(null); setName(''); setPrice(''); setCategoryId(categories?.find((item) => item.active)?.id ?? '')
    setSku(''); setBarcode(''); setDescription(''); setTrackStock(false); setStock('0'); setError('')
  }

  function edit(product: Product) {
    setEditing(product); setName(product.name); setPrice(String(product.price)); setCategoryId(product.categoryId)
    setSku(product.sku); setBarcode(product.barcode); setDescription(product.description)
    setTrackStock(product.trackInventory); setStock(String(product.stock ?? 0)); setError('')
  }

  async function saveProduct(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const amount = Number(price)
    if (!name.trim() || !Number.isFinite(amount) || amount < 0 || !categoryId) { setError('Isi nama, kategori, dan harga yang valid.'); return }
    const duplicate = (products ?? []).find((item) => item.id !== editing?.id && ((sku && item.sku.toLowerCase() === sku.toLowerCase()) || (barcode && item.barcode.toLowerCase() === barcode.toLowerCase())))
    if (duplicate) { setError('SKU atau barcode tersebut sudah digunakan.'); return }
    const time = timestamp()
    const product: Product = {
      id: editing?.id ?? newId(), name: name.trim(), description: description.trim(), categoryId, price: Math.round(amount),
      sku: sku.trim(), barcode: barcode.trim(), icon: editing?.icon ?? '☕', color: editing?.color ?? 'coffee',
      active: editing?.active ?? true, trackInventory: trackStock, stock: trackStock ? Math.max(0, Number(stock) || 0) : null,
      createdAt: editing?.createdAt ?? time, updatedAt: time,
    }
    await db.transaction('rw', [db.products, db.inventory, db.stockMovements, db.syncQueue], async () => {
      const previous = editing ? await db.products.get(editing.id) : undefined
      await db.products.put(product)
      if (trackStock) {
        await db.inventory.put({ id: product.id, productId: product.id, quantity: product.stock ?? 0, reorderLevel: 3, updatedAt: time })
        const delta = (product.stock ?? 0) - (previous?.stock ?? 0)
        if (delta !== 0 && previous?.trackInventory) {
          const stockOperationId = newId()
          await db.stockMovements.add({ id: newId(), productId: product.id, saleId: null, operationId: stockOperationId, quantityDelta: delta, reason: 'adjustment', createdAt: time })
          await db.syncQueue.add({ id: newId(), operationId: stockOperationId, entity: 'catalog', entityId: product.id, payload: { action: 'stock-adjustment', productId: product.id, delta, quantity: product.stock }, status: 'pending', attempts: 0, createdAt: time, lastAttemptAt: null })
        }
      }
      else await db.inventory.delete(product.id)
      const operationId = newId()
      await db.syncQueue.add({ id: newId(), operationId, entity: 'catalog', entityId: product.id, payload: { action: 'product-upsert', product }, status: 'pending', attempts: 0, createdAt: time, lastAttemptAt: null })
    })
    clearForm(); notify(editing ? 'Perubahan produk tersimpan.' : 'Produk ditambahkan ke katalog.')
  }

  async function addCategory(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); const label = categoryName.trim(); if (!label) return
    if ((categories ?? []).some((item) => item.name.toLowerCase() === label.toLowerCase())) { setError('Nama kategori sudah ada.'); return }
    const time = timestamp(); const id = newId()
    await db.transaction('rw', [db.categories, db.syncQueue], async () => {
      const category = { id, name: label, sortOrder: (categories?.length ?? 0) + 1, active: true, createdAt: time, updatedAt: time }
      await db.categories.add(category)
      const operationId = newId()
      await db.syncQueue.add({ id: newId(), operationId, entity: 'catalog', entityId: id, payload: { action: 'category-upsert', category }, status: 'pending', attempts: 0, createdAt: time, lastAttemptAt: null })
    })
    setCategoryName(''); setCategoryId(id); setError(''); notify('Kategori ditambahkan.')
  }

  async function addVariant(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!variantProductId || !variantName.trim()) return
    const list = await db.productVariants.where('productId').equals(variantProductId).toArray()
    if (list.some((item) => item.name.toLocaleLowerCase('id') === variantName.trim().toLocaleLowerCase('id'))) { setError('Ukuran dengan nama tersebut sudah ada pada produk ini.'); return }
    if (variantDelta.trim() && !Number.isInteger(Number(variantDelta))) { setError('Tambahan harga harus berupa Rupiah bulat.'); return }
    const time = timestamp(); const variant = { id: newId(), productId: variantProductId, name: variantName.trim(), priceDelta: Math.round(Number(variantDelta) || 0), active: true, sortOrder: list.length + 1 }
    await db.transaction('rw', [db.productVariants, db.syncQueue], async () => {
      await db.productVariants.add(variant)
      const operationId = newId()
      await db.syncQueue.add({ id: newId(), operationId, entity: 'catalog', entityId: variantProductId, payload: { action: 'variant-upsert', variant }, status: 'pending', attempts: 0, createdAt: time, lastAttemptAt: null })
    })
    setVariantName(''); setVariantDelta(''); setError(''); notify('Ukuran produk ditambahkan.')
  }

  async function saveStock(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    try { await adjustStock(stockProductId, Number(stockDelta)); setStockDelta(''); setStockError(''); notify('Perubahan stok tersimpan pada ledger.') }
    catch (reason) { setStockError(reason instanceof Error ? reason.message : 'Perubahan stok gagal disimpan.') }
  }

  async function toggleProduct(product: Product) {
    const time = timestamp(); const operationId = newId(); const updated = { ...product, active: !product.active, updatedAt: time }
    await db.transaction('rw', [db.products, db.syncQueue], async () => {
      await db.products.put(updated)
      await db.syncQueue.add({ id: newId(), operationId, entity: 'catalog', entityId: product.id, payload: { action: 'product-upsert', product: updated }, status: 'pending', attempts: 0, createdAt: time, lastAttemptAt: null })
    })
    notify(product.active ? 'Produk dinonaktifkan dari menu kasir.' : 'Produk diaktifkan kembali.')
  }

  async function removeCategory(id: string) {
    if (await db.products.where('categoryId').equals(id).count()) { setError('Kategori masih digunakan produk.'); return }
    const time = timestamp(); const operationId = newId()
    await db.transaction('rw', [db.categories, db.syncQueue], async () => {
      await db.categories.delete(id)
      await db.syncQueue.add({ id: newId(), operationId, entity: 'catalog', entityId: id, payload: { action: 'category-delete', id }, status: 'pending', attempts: 0, createdAt: time, lastAttemptAt: null })
    })
    notify('Kategori dihapus.')
  }

  async function removeVariant(variantId: string) {
    const variant = await db.productVariants.get(variantId)
    if (!variant) return
    const time = timestamp(); const operationId = newId()
    await db.transaction('rw', [db.productVariants, db.syncQueue], async () => {
      await db.productVariants.delete(variantId)
      await db.syncQueue.add({ id: newId(), operationId, entity: 'catalog', entityId: variant.productId, payload: { action: 'variant-delete', variantId }, status: 'pending', attempts: 0, createdAt: time, lastAttemptAt: null })
    })
    notify('Ukuran dihapus dari katalog.')
  }

  async function editVariant(variantId: string) {
    const variant = await db.productVariants.get(variantId)
    if (!variant) return
    const nextName = window.prompt('Nama ukuran', variant.name)?.trim()
    if (!nextName) return
    const nextDeltaText = window.prompt('Tambahan harga dalam Rupiah (gunakan tanda minus untuk potongan)', String(variant.priceDelta))
    if (nextDeltaText === null || !Number.isFinite(Number(nextDeltaText))) return
    const time = timestamp(); const updated = { ...variant, name: nextName, priceDelta: Math.round(Number(nextDeltaText)) }; const operationId = newId()
    await db.transaction('rw', [db.productVariants, db.syncQueue], async () => {
      await db.productVariants.put(updated)
      await db.syncQueue.add({ id: newId(), operationId, entity: 'catalog', entityId: variant.productId, payload: { action: 'variant-upsert', variant: updated }, status: 'pending', attempts: 0, createdAt: time, lastAttemptAt: null })
    })
    notify('Ukuran produk diperbarui.')
  }

  async function renameCategory(id: string, current: string) {
    const next = window.prompt('Nama kategori', current)?.trim()
    if (!next || next === current) return
    if ((categories ?? []).some((category) => category.id !== id && category.name.toLocaleLowerCase('id') === next.toLocaleLowerCase('id'))) { setError('Nama kategori sudah digunakan.'); return }
    const time = timestamp(); const operationId = newId()
    await db.transaction('rw', [db.categories, db.syncQueue], async () => {
      const category = await db.categories.get(id)
      if (!category) return
      const updated = { ...category, name: next, updatedAt: time }
      await db.categories.put(updated)
      await db.syncQueue.add({ id: newId(), operationId, entity: 'catalog', entityId: id, payload: { action: 'category-upsert', category: updated }, status: 'pending', attempts: 0, createdAt: time, lastAttemptAt: null })
    })
    notify('Nama kategori diperbarui.')
  }

  return <section className="management-page">
    <header className="page-heading"><div><p className="eyebrow">KATALOG LOKAL</p><h1>Menu produk</h1><p className="subheading">Atur harga, ukuran, barcode, dan stok yang ingin dilacak.</p></div></header>
    <div className="management-grid">
      <form className="management-panel product-form" onSubmit={saveProduct}>
        <div className="panel-heading"><div><h2>{editing ? 'Edit produk' : 'Tambah produk'}</h2><p>Produk aktif akan muncul di layar kasir.</p></div>{editing && <button type="button" className="text-button" onClick={clearForm}>Batal edit</button>}</div>
        <div className="form-grid"><label>Nama produk<input value={name} onChange={(event) => setName(event.target.value)} required /></label><label>Harga jual (Rp)<input type="number" min="0" step="1" value={price} onChange={(event) => setPrice(event.target.value)} required /></label><label>Kategori<select value={categoryId} onChange={(event) => setCategoryId(event.target.value)} required><option value="">Pilih kategori</option>{(categories ?? []).filter((item) => item.active).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label><label>SKU<input value={sku} onChange={(event) => setSku(event.target.value)} /></label><label>Barcode<input value={barcode} onChange={(event) => setBarcode(event.target.value)} /></label><label className="form-span">Deskripsi<input value={description} onChange={(event) => setDescription(event.target.value)} /></label><label className="stock-toggle form-span"><input type="checkbox" checked={trackStock} onChange={(event) => setTrackStock(event.target.checked)} /><span><strong>Lacak stok produk ini</strong><small>Checkout menolak jumlah yang melebihi stok saat ini.</small></span></label>{trackStock && <label>Stok saat ini<input type="number" min="0" step="1" value={stock} onChange={(event) => setStock(event.target.value)} /></label>}</div>
        {error && <p className="form-error" role="alert">{error}</p>}<button className="button button-primary"><Save size={16} /> {editing ? 'Simpan perubahan' : 'Simpan produk'}</button>
      </form>
      <div className="management-panel"><div className="panel-heading"><div><h2>Kategori</h2><p>Kelompok menu untuk filter kasir.</p></div><Tag size={18} /></div><form className="inline-form" onSubmit={addCategory}><input aria-label="Nama kategori baru" value={categoryName} onChange={(event) => setCategoryName(event.target.value)} placeholder="Kategori baru" /><button className="button button-secondary"><Plus size={15} /> Tambah</button></form><div className="manage-list">{(categories ?? []).map((item) => <div className="manage-row" key={item.id}><span><strong>{item.name}</strong><small>{(products ?? []).filter((product) => product.categoryId === item.id).length} produk</small></span><button className="text-button" onClick={() => void renameCategory(item.id, item.name)}>Ubah nama</button><button className="icon-button danger-icon" onClick={() => void removeCategory(item.id)} aria-label={'Hapus kategori ' + item.name}><Trash2 size={15} /></button></div>)}</div></div>
      <div className="management-panel product-list-panel"><div className="panel-heading"><div><h2>Daftar produk</h2><p>{products?.length ?? 0} produk dalam katalog.</p></div></div><div className="manage-list">{(products ?? []).map((product) => <div className={'manage-row product-manage-row' + (!product.active ? ' inactive-row' : '')} key={product.id}><span className={'mini-product-art art-' + product.color}>{product.icon}</span><span className="product-row-copy"><strong>{product.name}</strong><small>{product.sku || 'Tanpa SKU'} · {product.trackInventory ? 'Stok ' + product.stock : 'Stok bebas'} · {formatMoney(product.price)}</small><small>{(variants ?? []).filter((item) => item.productId === product.id && item.active).map((item) => item.name + ' (' + (item.priceDelta >= 0 ? '+' : '') + formatMoney(item.priceDelta) + ')').join(' · ') || 'Tanpa ukuran'}</small></span><button className="button button-secondary compact-button" onClick={() => edit(product)}>Edit</button><button className="text-button" onClick={() => void toggleProduct(product)}>{product.active ? 'Nonaktifkan' : 'Aktifkan'}</button></div>)}</div></div>
      <div className="management-panel"><div className="panel-heading"><div><h2>Ukuran produk</h2><p>Opsi seperti Regular, Large, atau Extra shot.</p></div></div><form className="variant-form" onSubmit={addVariant}><label>Produk<select value={variantProductId} onChange={(event) => setVariantProductId(event.target.value)} required><option value="">Pilih produk</option>{(products ?? []).filter((product) => product.active).map((product) => <option key={product.id} value={product.id}>{product.name}</option>)}</select></label><div className="inline-form"><input aria-label="Nama ukuran" value={variantName} onChange={(event) => setVariantName(event.target.value)} placeholder="Nama ukuran" required /><input aria-label="Tambahan harga" type="number" value={variantDelta} onChange={(event) => setVariantDelta(event.target.value)} placeholder="Tambah Rp" /><button className="button button-secondary"><Plus size={15} /></button></div></form><div className="manage-list">{(variants ?? []).map((variant) => <div className="manage-row" key={variant.id}><span><strong>{variant.name}</strong><small>{(products ?? []).find((product) => product.id === variant.productId)?.name ?? 'Produk tidak ada'}</small></span><strong className="variant-price">{variant.priceDelta >= 0 ? '+' : ''}{formatMoney(variant.priceDelta)}</strong><button className="text-button" onClick={() => void editVariant(variant.id)}>Ubah</button><button className="icon-button danger-icon" onClick={() => void removeVariant(variant.id)} aria-label={'Hapus ukuran ' + variant.name}><Trash2 size={15} /></button></div>)}</div></div>
      <div className="management-panel stock-panel"><div className="panel-heading"><div><h2>Stok rendah &amp; penyesuaian</h2><p>Ambang stok rendah adalah 3 unit; perubahan dicatat pada ledger.</p></div></div><form className="inline-form stock-adjust-form" onSubmit={saveStock}><select aria-label="Produk untuk perubahan stok" value={stockProductId} onChange={(event) => setStockProductId(event.target.value)} required><option value="">Pilih produk terlacak</option>{(products ?? []).filter((product) => product.trackInventory).map((product) => <option key={product.id} value={product.id}>{product.name} · sisa {product.stock}</option>)}</select><input aria-label="Jumlah perubahan stok" type="number" step="1" value={stockDelta} onChange={(event) => setStockDelta(event.target.value)} placeholder="+ restock / − koreksi" required /><button className="button button-secondary"><Plus size={15} /> Catat</button></form>{stockError && <p className="form-error">{stockError}</p>}<div className="low-stock-list">{(products ?? []).filter((product) => product.trackInventory && (product.stock ?? 0) <= 3).map((product) => <div className="manage-row low-stock-row" key={product.id}><span><strong>{product.name}</strong><small>Perlu restock segera</small></span><b>{product.stock} unit</b></div>)}</div></div>
    </div>
  </section>
}
