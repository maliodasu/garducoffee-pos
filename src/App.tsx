import { useEffect, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  Archive, Banknote, Bell, Check, ChevronDown, CircleHelp, Coffee,
  DatabaseBackup, Grid2X2, History, Leaf, Minus, Plus, Search, Settings2, ShoppingBag,
  ShoppingCart, Trash2, Wifi, WifiOff, X, ArrowDownToLine, ArrowUpFromLine, Ban,
} from 'lucide-react'
import { db, seedDemoData } from './db/database'
import { addSalePayment, adjustSale, closeRegister, finishSale, openRegister, parkOrder, recordCashMovement, restoreParkedOrder } from './db/repository'
import { formatMoney } from './domain/money'
import { calculateSaleTotals } from './domain/totals'
import { newId } from './domain/ids'
import type { CartProduct, PaymentMethod, SaleBundle } from './domain/types'
import { PaymentDialog } from './features/checkout/PaymentDialog'
import { ReceiptDialog } from './features/checkout/ReceiptDialog'
import { RegisterDialog } from './features/register/RegisterDialog'
import { CatalogManager } from './features/catalog/CatalogManager'
import { BackupManager } from './features/backup/BackupManager'
import { syncEngine, type SyncStatus } from './sync/syncEngine'
import './App.css'

function App() {
  const [ready, setReady] = useState(false)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    const savedState = window.localStorage.getItem('garducoffee-pos-sidebar-collapsed')
    return savedState === null ? window.matchMedia('(max-width: 1023px)').matches : savedState === 'true'
  })
  const [category, setCategory] = useState('all')
  const [search, setSearch] = useState('')
  const [salesSearch, setSalesSearch] = useState('')
  const [page, setPage] = useState<'pos' | 'sales' | 'catalog' | 'backup'>('pos')
  const [showRegister, setShowRegister] = useState(false)
  const [showCloseRegister, setShowCloseRegister] = useState(false)
  const [showPayment, setShowPayment] = useState(false)
  const [variantProduct, setVariantProduct] = useState<string | null>(null)
  const [paymentSale, setPaymentSale] = useState<{ saleId: string; outstanding: number } | null>(null)
  const [settlementMethod, setSettlementMethod] = useState<PaymentMethod>('cash')
  const [settlementAmount, setSettlementAmount] = useState('')
  const [receipt, setReceipt] = useState<SaleBundle | null>(null)
  const [notice, setNotice] = useState('')
  const [cashCounted, setCashCounted] = useState('')
  const [cashDialog, setCashDialog] = useState<'in' | 'out' | null>(null)
  const [cashAmount, setCashAmount] = useState('')
  const [cashReason, setCashReason] = useState('')
  const [saleAction, setSaleAction] = useState<{ saleId: string; type: 'void' | 'refund' } | null>(null)
  const [actionAmount, setActionAmount] = useState('')
  const [actionReason, setActionReason] = useState('')
  const [isOnline, setIsOnline] = useState(navigator.onLine)
  const [syncStatus, setSyncStatus] = useState<SyncStatus>(syncEngine.getStatus())
  const productVariants = useLiveQuery(async () => (await db.productVariants.toArray()).filter((variant) => variant.active), [], [])

  const categories = useLiveQuery(() => db.categories.orderBy('sortOrder').toArray(), [], [])
  const products = useLiveQuery(async () => (await db.products.toArray()).filter((product) => product.active), [], [])
  const activeCart = useLiveQuery(() => db.activeCart.get('active'), [], undefined)
  const register = useLiveQuery(() => db.registerSessions.where('status').equals('open').first(), [], undefined)
  const settings = useLiveQuery(() => db.shopSettings.get('shop'), [], undefined)
  const shopId = settings?.shopId
  const parkedOrders = useLiveQuery(() => db.parkedOrders.orderBy('updatedAt').reverse().toArray(), [], [])
  const registerMovements = useLiveQuery(async () => register ? db.cashMovements.where('registerSessionId').equals(register.id).toArray() : [], [register?.id], [])
  const registerSales = useLiveQuery(async () => register ? db.sales.where('registerSessionId').equals(register.id).toArray() : [], [register?.id], [])
  const registerPayments = useLiveQuery(() => db.salePayments.toArray(), [], [])
  const allAdjustments = useLiveQuery(() => db.saleAdjustments.toArray(), [], [])
  const recentSales = useLiveQuery(async () => {
    const sales = await db.sales.orderBy('createdAt').reverse().toArray()
    return Promise.all(sales.map(async (sale) => ({
      sale,
      payments: await db.salePayments.where('saleId').equals(sale.id).toArray(),
      items: await db.saleItems.where('saleId').equals(sale.id).toArray(),
      register: await db.registerSessions.get(sale.registerSessionId),
      adjustments: await db.saleAdjustments.where('saleId').equals(sale.id).toArray(),
    })))
  }, [], [])
  const pendingCount = useLiveQuery(() => db.syncQueue.where('status').equals('pending').count(), [], 0)
  const outstandingSyncCount = Math.max(syncStatus.pending, pendingCount ?? 0)
  const connectionError = syncStatus.error

  useEffect(() => {
    window.localStorage.setItem('garducoffee-pos-sidebar-collapsed', String(sidebarCollapsed))
  }, [sidebarCollapsed])

  useEffect(() => {
    const unsubscribe = syncEngine.subscribe(setSyncStatus)
    void syncEngine.start()
    return () => { unsubscribe(); syncEngine.stop() }
  }, [])

  useEffect(() => {
    if (pendingCount > 0) void syncEngine.syncIfConfigured()
  }, [pendingCount])

  useEffect(() => {
    if (ready && shopId) void syncEngine.syncIfConfigured()
  }, [ready, shopId])

  useEffect(() => {
    seedDemoData().then(() => setReady(true)).catch((error: unknown) => {
      setNotice(error instanceof Error ? error.message : 'Penyimpanan lokal tidak bisa dibuka.')
      setReady(true)
    })
  }, [])

  useEffect(() => {
    function handleShortcut(event: KeyboardEvent) {
      if (event.key === 'F2') {
        event.preventDefault()
      setPage('pos')
      } else if (event.key === '/' && !(event.target instanceof HTMLInputElement)) {
        event.preventDefault()
        document.querySelector<HTMLInputElement>('.search-box input')?.focus()
      } else if (event.key === 'Escape') {
        setShowPayment(false)
        setShowRegister(false)
      }
    }
    window.addEventListener('keydown', handleShortcut)
    return () => window.removeEventListener('keydown', handleShortcut)
  }, [])

  useEffect(() => {
    let buffer = ''
    let resetTimer = 0
    function handleScanner(event: KeyboardEvent) {
      const target = event.target
      const searchInput = target instanceof HTMLInputElement && target.matches('.search-box input')
      if (event.key === 'Enter') {
        const code = (searchInput ? (target as HTMLInputElement).value : buffer).trim()
        const match = (products ?? []).find((product) => product.barcode && product.barcode.toLowerCase() === code.toLowerCase())
        if (match) {
          event.preventDefault()
          const productId = match.id
          window.dispatchEvent(new CustomEvent('gardu:add-product', { detail: productId }))
          setSearch('')
        }
        buffer = ''
        return
      }
      if (event.key.length !== 1 || event.ctrlKey || event.altKey || event.metaKey || (target instanceof HTMLInputElement && !searchInput)) return
      buffer += event.key
      window.clearTimeout(resetTimer)
      resetTimer = window.setTimeout(() => { buffer = '' }, 90)
    }
    function addProduct(event: Event) {
      const productId = (event as CustomEvent<string>).detail
      void db.transaction('rw', db.activeCart, async () => {
        const cart = await db.activeCart.get('active')
        const lines = cart?.lines ?? []
        const current = lines.find((line) => line.productId === productId && !line.variantId)?.quantity ?? 0
        const next = lines.filter((line) => !(line.productId === productId && !line.variantId))
        next.push({ productId, variantId: null, variantName: null, variantPriceDelta: 0, quantity: current + 1 })
        await db.activeCart.put({ id: 'active', lines: next, discount: cart?.discount ?? 0, updatedAt: new Date().toISOString() })
      })
    }
    window.addEventListener('gardu:add-product', addProduct)
    window.addEventListener('keydown', handleScanner)
    return () => {
      window.removeEventListener('keydown', handleScanner)
      window.removeEventListener('gardu:add-product', addProduct)
      window.clearTimeout(resetTimer)
    }
  }, [products])

  useEffect(() => {
    const online = () => setIsOnline(true)
    const offline = () => setIsOnline(false)
    window.addEventListener('online', online)
    window.addEventListener('offline', offline)
    return () => {
      window.removeEventListener('online', online)
      window.removeEventListener('offline', offline)
    }
  }, [])

  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(''), 4000)
    return () => window.clearTimeout(timer)
  }, [notice])

  const cartProducts: CartProduct[] = useMemo(() => {
    return (activeCart?.lines ?? []).flatMap((line) => {
      const product = (products ?? []).find((item) => item.id === line.productId)
      if (!product) return []
      const variant = (productVariants ?? []).find((item) => item.id === line.variantId)
      const priceDelta = line.variantPriceDelta ?? variant?.priceDelta ?? 0
      return [{ ...product, price: product.price + priceDelta, quantity: line.quantity, variantId: line.variantId ?? null, variantName: line.variantName ?? variant?.name ?? null }]
    })
  }, [activeCart, products, productVariants])

  const visibleProducts = useMemo(() => {
    const query = search.trim().toLocaleLowerCase('id')
    return (products ?? []).filter((product) =>
      (category === 'all' || product.categoryId === category) &&
      (!query || [product.name, product.sku, product.barcode].some((value) => value.toLocaleLowerCase('id').includes(query))),
    )
  }, [category, products, search])

  const totals = calculateSaleTotals(cartProducts, activeCart?.discount ?? 0, settings?.taxRate ?? 0)
  const { subtotal, discount, tax, total } = totals
  const itemCount = cartProducts.reduce((sum, line) => sum + line.quantity, 0)

  async function updateCart(productId: string, delta: number, variantId: string | null = null) {
    await db.transaction('rw', db.activeCart, async () => {
      const cart = await db.activeCart.get('active')
      const lines = cart?.lines ?? []
      const current = lines.find((line) => line.productId === productId && (line.variantId ?? null) === variantId)?.quantity ?? 0
      const quantity = Math.max(0, current + delta)
      const next = lines.filter((line) => !(line.productId === productId && (line.variantId ?? null) === variantId))
      if (quantity > 0) {
        const variant = (productVariants ?? []).find((item) => item.id === variantId)
        next.push({ productId, variantId, variantName: variant?.name ?? null, variantPriceDelta: variant?.priceDelta ?? 0, quantity })
      }
      await db.activeCart.put({ id: 'active', lines: next, discount: cart?.discount ?? 0, updatedAt: new Date().toISOString() })
    })
  }

  async function clearCart() {
    await db.activeCart.put({ id: 'active', lines: [], discount: 0, updatedAt: new Date().toISOString() })
  }

  async function updateDiscount(value: number) {
    await db.activeCart.put({
      id: 'active', lines: activeCart?.lines ?? [],
      discount: Math.min(subtotal, Math.max(0, Math.round(value))),
      updatedAt: new Date().toISOString(),
    })
  }

  async function handleOpenRegister(openingFloat: number) {
    await openRegister(openingFloat, settings?.cashierName ?? 'Kasir', settings?.registerName ?? 'Register 1')
    setShowRegister(false)
    setNotice('Register dibuka. Selamat bertugas!')
  }

  async function handleCheckout(payments: Array<{ method: PaymentMethod; amount: number }>, allowPartial: boolean) {
    if (!register || !settings) throw new Error('Buka register sebelum menyelesaikan transaksi.')
    const method = payments[0]?.method ?? 'cash'
    const bundle = await finishSale({
      products: cartProducts, method, payments, allowPartial, discount,
      cashierName: register.cashierName, registerSessionId: register.id,
      taxRate: settings.taxRate,
    })
    setShowPayment(false)
    setReceipt(bundle)
  }

  async function handleCloseRegister() {
    if (!register) return
    await closeRegister(register.id, Number(cashCounted) || 0)
    setShowCloseRegister(false)
    setCashCounted('')
    setNotice('Register ditutup. Sesi kasir sudah tersimpan.')
  }

  async function handleCashMovement(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!register) return
    try {
      await recordCashMovement({ registerSessionId: register.id, direction: cashDialog ?? 'in', amount: Number(cashAmount), reason: cashReason, cashierName: register.cashierName })
      setCashDialog(null); setCashAmount(''); setCashReason(''); setNotice(cashDialog === 'in' ? 'Kas masuk dicatat.' : 'Kas keluar dicatat.')
    } catch (reason) { setNotice(reason instanceof Error ? reason.message : 'Mutasi kas gagal dicatat.') }
  }

  async function handleParkOrder() {
    if (!register || !activeCart?.lines.length) return
    const name = window.prompt('Nama untuk pesanan parkir', 'Pesanan ' + new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }))
    if (!name?.trim()) return
    await parkOrder({ id: newId(), name: name.trim(), lines: activeCart.lines, discount: activeCart.discount, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), cashierName: register.cashierName })
    await clearCart(); setNotice('Pesanan diparkir dan keranjang siap untuk pelanggan berikutnya.')
  }

  async function handleRestoreOrder(id: string) {
    try { await restoreParkedOrder(id); setNotice('Pesanan parkir dipulihkan.') }
    catch (reason) { setNotice(reason instanceof Error ? reason.message : 'Pesanan tidak dapat dipulihkan.') }
  }

  async function handleSaleAdjustment(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!saleAction) return
    try {
      const sale = await db.sales.get(saleAction.saleId)
      await adjustSale({ saleId: saleAction.saleId, registerSessionId: register?.id, type: saleAction.type, amount: Number(actionAmount), reason: actionReason, method: settlementMethod, cashierName: register?.cashierName ?? settings?.cashierName ?? 'Kasir' })
      if (sale) {
          const [items, payments, adjustments, saleRegister] = await Promise.all([
          db.saleItems.where('saleId').equals(sale.id).toArray(), db.salePayments.where('saleId').equals(sale.id).toArray(),
          db.saleAdjustments.where('saleId').equals(sale.id).toArray(), db.registerSessions.get(sale.registerSessionId),
        ])
        const refreshed = await db.sales.get(sale.id)
        setReceipt({ sale: { ...sale, ...(refreshed ?? {}), status: saleAction.type === 'void' ? 'voided' : (refreshed?.status ?? 'completed') }, items, payments, register: saleRegister, adjustments })
      }
      setSaleAction(null); setActionAmount(''); setActionReason(''); setNotice(saleAction.type === 'void' ? 'Void tercatat.' : 'Refund tercatat.')
    } catch (reason) { setNotice(reason instanceof Error ? reason.message : 'Koreksi transaksi gagal.') }
  }

  async function handleAdditionalPayment(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!paymentSale || !register) return
    try {
      await addSalePayment({ saleId: paymentSale.saleId, method: settlementMethod, amount: Number(settlementAmount), cashierName: register.cashierName, registerSessionId: register.id })
      const bundle = await db.sales.get(paymentSale.saleId)
      if (bundle) {
        const [items, payments, adjustments, saleRegister] = await Promise.all([db.saleItems.where('saleId').equals(bundle.id).toArray(), db.salePayments.where('saleId').equals(bundle.id).toArray(), db.saleAdjustments.where('saleId').equals(bundle.id).toArray(), db.registerSessions.get(bundle.registerSessionId)])
        setReceipt({ sale: bundle, items, payments, adjustments, register: saleRegister })
      }
      setPaymentSale(null); setSettlementAmount(''); setNotice('Pembayaran lanjutan tersimpan.')
    } catch (reason) { setNotice(reason instanceof Error ? reason.message : 'Pembayaran gagal disimpan.') }
  }

  const registerCashSales = (registerPayments ?? []).filter((payment) => payment.method === 'cash' && (payment.registerSessionId ? payment.registerSessionId === register?.id : (registerSales ?? []).some((sale) => sale.id === payment.saleId))).reduce((sum, payment) => {
    const sale = (recentSales ?? []).find((entry) => entry.sale.id === payment.saleId)?.sale ?? (registerSales ?? []).find((entry) => entry.id === payment.saleId)
    const priorCash = (registerPayments ?? []).filter((entry) => entry.saleId === payment.saleId && entry.method === 'cash' && (!entry.registerSessionId || entry.registerSessionId === sale?.registerSessionId)).reduce((cash, entry) => cash + entry.amount, 0)
    const changeShare = sale && priorCash && (!payment.registerSessionId || payment.registerSessionId === sale.registerSessionId) ? Math.min(payment.amount, sale.changeDue * payment.amount / priorCash) : 0
    return sum + payment.amount - changeShare
  }, 0)
  const registerCashRefunds = (allAdjustments ?? []).filter((adjustment) => (adjustment.type === 'refund' || adjustment.type === 'void') && adjustment.method === 'cash' && (adjustment.registerSessionId === register?.id || (!adjustment.registerSessionId && (registerSales ?? []).some((sale) => sale.id === adjustment.saleId)))).reduce((sum, adjustment) => sum + (adjustment.cashAmount ?? adjustment.amount), 0)
  const registerCashIn = (registerMovements ?? []).filter((movement) => movement.direction === 'in').reduce((sum, movement) => sum + movement.amount, 0)
  const registerCashOut = (registerMovements ?? []).filter((movement) => movement.direction === 'out').reduce((sum, movement) => sum + movement.amount, 0)
  const registerQrisSales = Math.max(0, (registerPayments ?? []).filter((payment) => payment.method === 'qris' && (payment.registerSessionId === register?.id || (!payment.registerSessionId && (registerSales ?? []).some((sale) => sale.id === payment.saleId)))).reduce((sum, payment) => sum + payment.amount, 0) - (allAdjustments ?? []).filter((adjustment) => adjustment.registerSessionId === register?.id && (adjustment.type === 'refund' || adjustment.type === 'void')).reduce((sum, adjustment) => sum + (adjustment.qrisAmount ?? (adjustment.method === 'qris' ? adjustment.amount : 0)), 0))
  const expectedCash = (register?.openingFloat ?? 0) + registerCashSales - registerCashRefunds + registerCashIn - registerCashOut
  const filteredSales = (recentSales ?? []).filter(({ sale }) => {
    const query = salesSearch.trim().toLocaleLowerCase('id')
    return !query || [sale.receiptNumber, sale.cashierName, sale.customerName ?? ''].some((value) => value.toLocaleLowerCase('id').includes(query))
  })

  if (!ready) {
    return <div className="boot-screen"><span className="brand-stamp">g.</span><p>Menyiapkan kasir lokal…</p></div>
  }

  return (
    <div className="app-shell">
      <aside className={'sidebar' + (sidebarCollapsed ? ' collapsed' : '')}>
        <button className="brand-lockup" type="button" aria-label={sidebarCollapsed ? 'Perluas sidebar' : 'Ciutkan sidebar'} title={sidebarCollapsed ? 'Perluas sidebar' : 'Ciutkan sidebar'} onClick={() => setSidebarCollapsed((collapsed) => !collapsed)}><span className="brand-stamp">g.</span><span><strong>gardu</strong><small>COFFEE ROASTERS</small></span></button>
        <div className="sidebar-rule" />
        <p className="nav-caption">KASIR</p>
        <nav className="primary-nav" aria-label="Navigasi utama">
          <button className={'nav-item' + (page === 'pos' ? ' active' : '')} title="Kasir" aria-label="Kasir" onClick={() => setPage('pos')}><Grid2X2 size={18} /><span>Kasir</span><kbd>F2</kbd></button>
          <button className={'nav-item' + (page === 'sales' ? ' active' : '')} title="Penjualan" aria-label="Penjualan" onClick={() => setPage('sales')}><History size={18} /><span>Penjualan</span></button>
          <button className={'nav-item' + (page === 'catalog' ? ' active' : '')} title="Menu produk" aria-label="Menu produk" onClick={() => setPage('catalog')}><ShoppingBag size={18} /><span>Menu produk</span></button>
          <button className={'nav-item' + (page === 'backup' ? ' active' : '')} title="Backup data" aria-label="Backup data" onClick={() => setPage('backup')}><DatabaseBackup size={18} /><span>Backup data</span></button>
        </nav>
        <div className="sidebar-bottom">
          <button className="nav-item subtle-nav" title="Pusat bantuan" aria-label="Pusat bantuan" onClick={() => setNotice('Data demo Gardu Coffee tersimpan di browser ini melalui IndexedDB.')}><CircleHelp size={18} /><span>Pusat bantuan</span></button>
          <div className="sidebar-profile"><div className="avatar" title={register?.cashierName ?? settings?.cashierName ?? 'Kasir'}>{(register?.cashierName ?? settings?.cashierName ?? 'A').slice(0, 1)}</div><span><strong>{register?.cashierName ?? settings?.cashierName ?? 'Kasir'}</strong><small>{register ? register.registerName : 'Register tutup'}</small></span><button className="icon-button" aria-label="Pengaturan kasir" title="Pengaturan kasir" onClick={() => setShowRegister(true)}><Settings2 size={17} /></button></div>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="breadcrumbs"><span>Gardu Coffee</span><span className="crumb-slash">/</span><strong>{{ pos: 'Kasir', sales: 'Penjualan', catalog: 'Menu produk', backup: 'Backup lokal' }[page]}</strong></div>
          <div className="topbar-right">
            <span className={'connection-pill' + (!syncStatus.online || connectionError ? ' offline' : '')} title={connectionError ?? undefined}><span className="connection-dot" />{!syncStatus.online ? <><WifiOff size={14} /> Offline</> : syncStatus.running ? <><Wifi size={14} /> Menyinkronkan {outstandingSyncCount} data...</> : connectionError ? <><WifiOff size={14} /> Sync gagal</> : outstandingSyncCount > 0 ? <><Wifi size={14} /> {outstandingSyncCount} data menunggu</> : syncStatus.lastSyncedAt ? <><Wifi size={14} /> Online · Tersinkron</> : <><Wifi size={14} /> Online · Lokal</>}</span>
            {syncStatus.online && <button className="sync-pill sync-action" type="button" onClick={() => void syncEngine.syncNow()} disabled={syncStatus.running} title={connectionError ? 'Sync gagal: ' + connectionError : 'Sinkronkan data lokal sekarang'}>{syncStatus.running ? 'Menyinkronkan…' : outstandingSyncCount > 0 ? outstandingSyncCount + ' data · Sinkronkan sekarang' : 'Sinkronkan sekarang'}</button>}
            {connectionError && <span className="sync-error" title={connectionError}>{connectionError}</span>}
            <button className="icon-button notification-button" aria-label="Notifikasi" onClick={() => setNotice(isOnline ? 'Semua perubahan tersimpan di perangkat ini.' : 'Anda offline. Penjualan tetap tersimpan lokal.')}><Bell size={18} /><i /></button>
            <div className="topbar-date"><span>Gardu Coffee · Bandung</span></div>
            {register && <div className="register-actions" aria-label="Mutasi kas"><button className="register-action-button" aria-label="Kas masuk" title="Kas masuk" onClick={() => setCashDialog('in')}><ArrowDownToLine size={14} /><span>Kas masuk</span></button><button className="register-action-button" aria-label="Kas keluar" title="Kas keluar" onClick={() => setCashDialog('out')}><ArrowUpFromLine size={14} /><span>Kas keluar</span></button></div>}
          </div>
        </header>

        {page === 'pos' ? (
          <div className="pos-layout">
            <section className="catalog-area">
              <div className="greeting-row"><div><p className="eyebrow">SELAMAT DATANG KEMBALI</p><h1>Siap racik pesanan?</h1><p className="subheading">Pilih menu, masukin keranjang, lalu lanjut pembayaran.</p></div><div className="greeting-mark"><Coffee size={23} /><span>Roasted slow.<br />Served with care.</span></div></div>
              <div className="catalog-toolbar"><div className="section-title"><div><h2>Menu hari ini</h2><span>{visibleProducts.length} pilihan untuk kamu</span></div></div><label className="search-box"><Search size={18} /><input id="product-search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Cari menu atau scan barcode…" aria-label="Cari produk atau scan barcode" /><kbd>/</kbd></label></div>
              <div className="category-tabs" role="tablist" aria-label="Kategori menu">
                <button role="tab" aria-selected={category === 'all'} className={category === 'all' ? 'selected' : ''} onClick={() => setCategory('all')}>Semua menu</button>
                {(categories ?? []).map((item) => <button key={item.id} role="tab" aria-selected={category === item.id} className={category === item.id ? 'selected' : ''} onClick={() => setCategory(item.id)}>{item.name}</button>)}
              </div>
              {visibleProducts.length ? <div className="product-grid">{visibleProducts.map((product) => {
                const quantity = cartProducts.filter((line) => line.id === product.id).reduce((sum, line) => sum + line.quantity, 0)
                const hasVariants = (productVariants ?? []).some((variant) => variant.productId === product.id)
                return <button key={product.id} className={'product-card' + (quantity ? ' in-cart' : '')} onClick={() => hasVariants ? setVariantProduct(product.id) : void updateCart(product.id, 1)}>
                  <span className={'product-art art-' + product.color}><span>{product.icon}</span>{quantity > 0 && <i>{quantity}</i>}</span>
                  <span className="product-info"><strong>{product.name}</strong><small>{product.description}{product.trackInventory && product.stock !== null ? ' · Stok ' + product.stock : ''}</small><b>{formatMoney(product.price)}</b></span>
                  <span className="product-add"><Plus size={16} /></span>
                </button>
              })}</div> : <div className="empty-catalog"><Search size={24} /><strong>Menu tidak ditemukan</strong><span>Coba kata lain atau pilih kategori berbeda.</span></div>}
              <div className="catalog-footnote"><Leaf size={15} /><span>Beans lokal pilihan, diseduh segar setiap hari.</span><span className="footnote-dot">·</span><span>Harga dalam Rupiah</span></div>
            </section>

            <aside className="cart-panel" aria-label="Keranjang belanja">
              <div className="cart-heading"><div><div className="cart-title-line"><h2>Pesanan</h2><span className="item-count">{itemCount}</span></div><p>{register ? 'Bar Counter · Dine in' : 'Buka register untuk mulai'}</p></div><div className="cart-heading-actions"><button className="icon-button" aria-label="Parkir pesanan" title="Parkir pesanan" disabled={!itemCount || !register} onClick={() => void handleParkOrder()}><Archive size={16} /></button><button className="icon-button" aria-label="Kosongkan keranjang" disabled={!itemCount} onClick={clearCart}><Trash2 size={17} /></button></div></div>
              {(parkedOrders ?? []).length > 0 && <button className="parked-quick-link" onClick={() => { setPage('sales'); setNotice('Pilih pesanan di bagian Pesanan parkir untuk memulihkannya.') }}><Archive size={14} /> {parkedOrders?.length} pesanan diparkir · lihat daftar</button>}
              {!register && <button className="register-callout" onClick={() => setShowRegister(true)}><Banknote size={18} /><span><strong>Register belum dibuka</strong><small>Masukkan uang awal sebelum transaksi.</small></span><ChevronDown size={16} /></button>}
              {cartProducts.length ? <div className="cart-lines">{cartProducts.map((line) => <div className="cart-line" key={line.id + ':' + (line.variantId ?? 'base')}><div className={'cart-thumb art-' + line.color}>{line.icon}</div><div className="cart-line-main"><strong>{line.name}{line.variantName ? ' · ' + line.variantName : ''}</strong><small>{formatMoney(line.price)} / item</small><div className="quantity-control"><button aria-label={'Kurangi ' + line.name} onClick={() => updateCart(line.id, -1, line.variantId ?? null)}><Minus size={13} /></button><span>{line.quantity}</span><button aria-label={'Tambah ' + line.name} onClick={() => updateCart(line.id, 1, line.variantId ?? null)}><Plus size={13} /></button></div></div><strong className="line-total">{formatMoney(line.price * line.quantity)}</strong></div>)}</div> : <div className="empty-cart"><div className="empty-cart-icon"><ShoppingCart size={22} /></div><strong>Keranjang masih kosong</strong><span>Pilih menu di sebelah kiri<br />untuk mulai pesanan.</span></div>}
              <div className="cart-bottom"><button className="customer-link" onClick={() => setNotice('Pelanggan opsional; transaksi walk-in tersimpan sebagai penjualan umum.')}><span className="customer-plus">+</span> Tambah pelanggan <span>Opsional</span></button><div className="totals-block"><div><span>Subtotal</span><strong>{formatMoney(subtotal)}</strong></div><label className="discount-row"><span>Diskon</span><span className="discount-input-wrap"><span>Rp</span><input id="cart-discount" aria-label="Diskon nominal" type="number" min="0" max={subtotal} step="1000" value={discount || ''} placeholder="0" onChange={(event) => void updateDiscount(Number(event.target.value))} /></span></label>{tax > 0 && <div><span>Pajak</span><strong>{formatMoney(tax)}</strong></div>}<div className="total-row"><span>Total bayar</span><strong>{formatMoney(total)}</strong></div></div><button className="button button-primary checkout-button" disabled={!itemCount || !register} onClick={() => setShowPayment(true)}><span>Lanjut pembayaran</span><span>{formatMoney(total)} <span className="checkout-arrow">→</span></span></button><p className="secure-note"><Check size={13} /> Transaksi tersimpan aman di perangkat ini</p></div>
            </aside>
          </div>
        ) : page === 'sales' ? (
          <section className="sales-page"><div className="page-heading"><div><p className="eyebrow">RIWAYAT LOKAL</p><h1>Penjualan</h1><p className="subheading">Transaksi, pembayaran, parkir, dan koreksi yang tersimpan di perangkat ini.</p></div><button className="button button-secondary" onClick={() => setPage('pos')}><ShoppingCart size={16} /> Kembali ke kasir</button></div><label className="search-box sales-search"><Search size={17} /><input value={salesSearch} onChange={(event) => setSalesSearch(event.target.value)} placeholder="Cari nomor struk atau kasir" aria-label="Cari penjualan" /></label><div className="sales-table-wrap"><table className="sales-table"><thead><tr><th>No. struk</th><th>Waktu</th><th>Kasir</th><th>Pembayaran</th><th>Total</th><th>Sisa</th><th>Status</th><th>Aksi</th></tr></thead><tbody>{(recentSales ?? []).length ? filteredSales.map(({ sale, payments, items, register: session, adjustments }) => <tr key={sale.id}><td><strong>{sale.receiptNumber}</strong></td><td>{new Date(sale.createdAt).toLocaleString('id-ID')}</td><td>{sale.cashierName}</td><td><span className="method-tag">{payments.map((payment) => payment.method === 'qris' ? 'QRIS' : 'Tunai').join(' + ') || 'Belum dibayar'}</span></td><td><strong>{formatMoney(sale.total)}</strong></td><td>{sale.outstanding > 0 ? formatMoney(sale.outstanding) : '—'}</td><td><span className="status-tag">{sale.status === 'completed' ? 'Selesai' : sale.status === 'voided' ? 'Void' : 'Refund'}</span></td><td><div className="table-actions"><button className="reprint-link" onClick={() => setReceipt({ sale, items, payments, register: session, adjustments })}>Struk</button>{sale.status === 'completed' && <>{sale.outstanding > 0 && <button className="reprint-link" disabled={!register} onClick={() => { setPaymentSale({ saleId: sale.id, outstanding: sale.outstanding }); setSettlementAmount(String(sale.outstanding)); setSettlementMethod('cash') }}>Lunasi</button>}<button className="reprint-link" onClick={() => { setSaleAction({ saleId: sale.id, type: 'refund' }); setActionAmount(String(Math.max(0, sale.amountPaid - sale.changeDue - adjustments.filter((entry) => entry.type === 'refund').reduce((sum, entry) => sum + entry.amount, 0)))); setActionReason(''); setSettlementMethod('cash') }}>Refund</button><button className="reprint-link danger-link" onClick={() => { setSaleAction({ saleId: sale.id, type: 'void' }); setActionAmount(String(sale.total)); setActionReason(''); setSettlementMethod('cash') }}>Void</button></>}</div></td></tr>) : <tr><td colSpan={8} className="sales-empty">Belum ada transaksi. Penjualan selesai akan tampil di sini.</td></tr>}</tbody></table></div><div className="parked-orders-panel"><div className="panel-heading"><div><h2>Pesanan parkir</h2><p>Pulihkan pesanan tertunda setelah keranjang aktif dikosongkan atau diparkir.</p></div></div>{(parkedOrders ?? []).length ? <div className="parked-order-list">{parkedOrders?.map((order) => <div className="manage-row" key={order.id}><span><strong>{order.name}</strong><small>{order.lines.reduce((sum, line) => sum + line.quantity, 0)} item · {new Date(order.updatedAt).toLocaleString('id-ID')}</small></span><button className="button button-secondary compact-button" onClick={() => void handleRestoreOrder(order.id)}>Pulihkan</button></div>)}</div> : <p className="empty-hint">Belum ada pesanan parkir.</p>}</div></section>
        ) : page === 'catalog' ? <CatalogManager notify={setNotice} /> : <BackupManager notify={setNotice} />}
      </main>

      {showRegister && <RegisterDialog cashierName={settings?.cashierName ?? 'Ican Cani'} registerName={settings?.registerName ?? 'Bar Counter'} onClose={() => setShowRegister(false)} onOpen={handleOpenRegister} />}
      {showPayment && <PaymentDialog total={total} onClose={() => setShowPayment(false)} onConfirm={handleCheckout} />}
      {variantProduct && <div className="dialog-backdrop"><section className="dialog variant-picker" role="dialog" aria-modal="true" aria-labelledby="variant-title"><button className="icon-button dialog-close" onClick={() => setVariantProduct(null)} aria-label="Tutup"><X size={18} /></button><p className="dialog-kicker">PILIH UKURAN</p><h2 id="variant-title">{(products ?? []).find((item) => item.id === variantProduct)?.name}</h2><div className="variant-choice-list">{(productVariants ?? []).filter((variant) => variant.productId === variantProduct).map((variant) => { const product = (products ?? []).find((item) => item.id === variantProduct); return <button key={variant.id} className="variant-choice" onClick={() => { void updateCart(variantProduct, 1, variant.id); setVariantProduct(null) }}><span>{variant.name}</span><strong>{formatMoney((product?.price ?? 0) + variant.priceDelta)}</strong></button> })}</div></section></div>}
      {paymentSale && <div className="dialog-backdrop"><form className="dialog" onSubmit={handleAdditionalPayment}><button type="button" className="icon-button dialog-close" onClick={() => setPaymentSale(null)} aria-label="Tutup"><X size={18} /></button><p className="dialog-kicker">PELUNASAN</p><h2>Terima pembayaran</h2><p className="dialog-copy">Sisa tagihan {formatMoney(paymentSale.outstanding)}. Pembayaran dicatat ke register aktif.</p><label className="field-label">Metode pembayaran</label><select className="text-field" value={settlementMethod} onChange={(event) => setSettlementMethod(event.target.value as PaymentMethod)}><option value="cash">Tunai</option><option value="qris">QRIS</option></select><label className="field-label settlement-amount-label" htmlFor="settlement-amount">Jumlah diterima</label><div className="money-input"><span>Rp</span><input id="settlement-amount" type="number" min="1" max={paymentSale.outstanding} value={settlementAmount} onChange={(event) => setSettlementAmount(event.target.value)} required autoFocus /></div><button className="button button-primary button-wide">Simpan pelunasan</button></form></div>}
      {receipt && settings && <ReceiptDialog bundle={receipt} settings={settings} onClose={() => setReceipt(null)} />}
      {showCloseRegister && register && <div className="dialog-backdrop"><section className="dialog close-dialog" role="dialog" aria-modal="true" aria-labelledby="close-title"><button className="icon-button dialog-close" onClick={() => setShowCloseRegister(false)} aria-label="Tutup"><X size={18} /></button><p className="dialog-kicker">AKHIR SHIFT</p><h2 id="close-title">Tutup register</h2><p className="dialog-copy">Cocokkan kas di laci sebelum mengakhiri sesi.</p><div className="register-summary"><div><span>Float awal</span><strong>{formatMoney(register.openingFloat)}</strong></div><div><span>Penjualan tunai bersih</span><strong>+ {formatMoney(registerCashSales)}</strong></div><div><span>Penerimaan QRIS</span><strong>{formatMoney(registerQrisSales)}</strong></div><div><span>Refund tunai</span><strong>− {formatMoney(registerCashRefunds)}</strong></div><div><span>Kas masuk</span><strong>+ {formatMoney(registerCashIn)}</strong></div><div><span>Kas keluar</span><strong>− {formatMoney(registerCashOut)}</strong></div><div className="register-expected"><span>Ekspektasi kas</span><strong>{formatMoney(expectedCash)}</strong></div></div><label className="field-label" htmlFor="cash-counted">Uang dihitung aktual</label><div className="money-input"><span>Rp</span><input id="cash-counted" type="number" min="0" step="1" value={cashCounted} onChange={(event) => setCashCounted(event.target.value)} autoFocus /></div><div className="register-variance"><span>Selisih saat ini</span><strong className={Number(cashCounted) - expectedCash < 0 ? 'variance-short' : ''}>{formatMoney((Number(cashCounted) || 0) - expectedCash)}</strong></div><button className="button button-primary button-wide" onClick={handleCloseRegister}>Simpan hitung &amp; tutup register</button></section></div>}
      {cashDialog && <div className="dialog-backdrop"><form className="dialog" onSubmit={handleCashMovement}><button type="button" className="icon-button dialog-close" onClick={() => setCashDialog(null)} aria-label="Tutup"><X size={18} /></button><p className="dialog-kicker">MUTASI LACI</p><h2>{cashDialog === 'in' ? 'Catat kas masuk' : 'Catat kas keluar'}</h2><p className="dialog-copy">Perubahan dicatat pada sesi register yang sedang terbuka.</p><label className="field-label" htmlFor="movement-amount">Jumlah</label><div className="money-input"><span>Rp</span><input id="movement-amount" type="number" min="1" step="1" value={cashAmount} onChange={(event) => setCashAmount(event.target.value)} required autoFocus /></div><label className="field-label movement-reason-label" htmlFor="movement-reason">Alasan</label><input className="text-field" id="movement-reason" value={cashReason} onChange={(event) => setCashReason(event.target.value)} placeholder={cashDialog === 'in' ? 'Contoh: tambahan modal laci' : 'Contoh: beli kebutuhan bar'} required /><button className="button button-primary button-wide">Simpan mutasi kas</button></form></div>}
      {saleAction && <div className="dialog-backdrop"><form className="dialog" onSubmit={handleSaleAdjustment}><button type="button" className="icon-button dialog-close" onClick={() => setSaleAction(null)} aria-label="Tutup"><X size={18} /></button><p className="dialog-kicker">KOREKSI TERCATAT</p><h2>{saleAction.type === 'void' ? 'Void transaksi' : 'Refund transaksi'}</h2><p className="dialog-copy">Tindakan ini menambah catatan koreksi. Alasan dan jumlah wajib disimpan.</p>{saleAction.type === 'refund' && <><label className="field-label" htmlFor="refund-method">Metode pengembalian</label><select id="refund-method" className="text-field" value={settlementMethod} onChange={(event) => setSettlementMethod(event.target.value as PaymentMethod)}><option value="cash">Tunai</option><option value="qris">QRIS</option></select></>}<label className="field-label movement-reason-label" htmlFor="adjustment-amount">Jumlah koreksi</label><div className="money-input"><span>Rp</span><input id="adjustment-amount" type="number" min="1" step="1" value={actionAmount} onChange={(event) => setActionAmount(event.target.value)} required autoFocus /></div><label className="field-label movement-reason-label" htmlFor="adjustment-reason">Alasan</label><textarea className="text-field" id="adjustment-reason" rows={3} value={actionReason} onChange={(event) => setActionReason(event.target.value)} placeholder="Catat alasan koreksi" required /><p className="adjustment-note">Stok dikembalikan otomatis hanya saat seluruh transaksi di-void. Refund dibatasi pada dana yang sudah diterima lewat metode terpilih.</p><button className="button button-primary button-wide"><Ban size={16} /> Catat {saleAction.type === 'void' ? 'void' : 'refund'}</button></form></div>}
      {notice && <div className="toast" role="status"><Check size={16} />{notice}<button className="icon-button" onClick={() => setNotice('')} aria-label="Tutup pesan"><X size={15} /></button></div>}
      {register && <button className="shift-control" onClick={() => setShowCloseRegister(true)} title="Tutup register"><span className="shift-dot" /> Shift aktif <ChevronDown size={14} /></button>}
    </div>
  )
}

export default App
