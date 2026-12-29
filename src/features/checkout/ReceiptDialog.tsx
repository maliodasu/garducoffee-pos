import { Check, Printer, X } from 'lucide-react'
import type { SaleBundle, ShopSettings } from '../../domain/types'
import { formatMoney } from '../../domain/money'

interface ReceiptDialogProps {
  bundle: SaleBundle
  settings: ShopSettings
  onClose: () => void
}

export function ReceiptDialog({ bundle, settings, onClose }: ReceiptDialogProps) {
  const adjustment = bundle.adjustments?.reduce((sum, entry) => sum + entry.amount, 0) ?? 0
  const payments = bundle.payments
  return (
    <div className="dialog-backdrop receipt-backdrop" role="presentation">
      <section className="dialog receipt-dialog" role="dialog" aria-modal="true" aria-labelledby="receipt-title">
        <button className="icon-button dialog-close" onClick={onClose} aria-label="Tutup"><X size={18} /></button>
        <div className="receipt-success"><span><Check size={20} /></span><div><h2 id="receipt-title">{bundle.sale.status === 'completed' ? 'Ringkasan transaksi' : bundle.sale.status === 'voided' ? 'Transaksi dibatalkan' : 'Transaksi dikoreksi'}</h2><p>Catatan transaksi lokal · {bundle.sale.receiptNumber}</p></div></div>
        <div className="receipt-paper" id="print-receipt">
          <div className="receipt-brand"><span className="brand-stamp small-stamp">g.</span><h3>{settings.shopName}</h3><p>Jl. Jatihandap Timur No.35, RT.03/RW.15, Jatihandap, Kec. Mandalajati, Kota Bandung, Jawa Barat 40195</p></div>
          <div className="receipt-rule" />
          <div className="receipt-meta"><span>No. struk</span><strong>{bundle.sale.receiptNumber}</strong><span>Tanggal</span><strong>{new Date(bundle.sale.createdAt).toLocaleString('id-ID')}</strong><span>Register</span><strong>{bundle.register?.registerName ?? 'Bar Counter'}</strong><span>Kasir</span><strong>{bundle.sale.cashierName}</strong></div>
          <div className="receipt-rule" />
          <div className="receipt-lines">{bundle.items.map((item) => <div className="receipt-line" key={item.id}><span>{item.productName}{item.variantName ? ' · ' + item.variantName : ''}<small>{item.quantity} × {formatMoney(item.unitPrice)}</small></span><strong>{formatMoney(item.total)}</strong></div>)}</div>
          <div className="receipt-rule" />
          <div className="receipt-total-row"><span>Subtotal</span><strong>{formatMoney(bundle.sale.subtotal)}</strong></div>
          {bundle.sale.discount > 0 && <div className="receipt-total-row"><span>Diskon</span><strong>−{formatMoney(bundle.sale.discount)}</strong></div>}
          {bundle.sale.tax > 0 && <div className="receipt-total-row"><span>Pajak</span><strong>{formatMoney(bundle.sale.tax)}</strong></div>}
          <div className="receipt-total-row grand"><span>Total</span><strong>{formatMoney(bundle.sale.total)}</strong></div>
          {payments.map((payment) => <div className="receipt-total-row" key={payment.id}><span>{payment.method === 'cash' ? 'Tunai' : 'QRIS'}{payment.reference ? ' · ' + payment.reference : ''}</span><strong>{formatMoney(payment.amount)}</strong></div>)}
          {bundle.sale.outstanding > 0 && <div className="receipt-total-row"><span>Sisa tagihan</span><strong>{formatMoney(bundle.sale.outstanding)}</strong></div>}
          {bundle.sale.changeDue > 0 && <div className="receipt-total-row"><span>Kembalian</span><strong>{formatMoney(bundle.sale.changeDue)}</strong></div>}
          {adjustment > 0 && <div className="receipt-total-row"><span>Total koreksi</span><strong>−{formatMoney(adjustment)}</strong></div>}
          {(bundle.adjustments ?? []).map((entry) => <div className="receipt-adjustment" key={entry.id}><strong>{entry.type === 'void' ? 'Void' : 'Refund'} · {formatMoney(entry.amount)}</strong><span>{entry.reason} · {new Date(entry.createdAt).toLocaleString('id-ID')}</span>{entry.restocked && <small>Stok item dilacak telah dikembalikan.</small>}</div>)}
          <div className="receipt-rule" />
          <p className="receipt-thanks">Terima kasih sudah mampir.<br />Sampai jumpa di Gardu.</p>
        </div>
        <div className="receipt-actions"><button className="button button-secondary" onClick={onClose}>Selesai</button><button className="button button-primary" onClick={() => window.print()}><Printer size={17} /> Cetak struk</button></div>
      </section>
    </div>
  )
}
