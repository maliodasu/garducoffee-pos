import { useMemo, useState } from 'react'
import { Banknote, Check, CreditCard, X } from 'lucide-react'
import type { PaymentMethod } from '../../domain/types'
import { formatMoney } from '../../domain/money'

interface PaymentDialogProps {
  total: number
  onClose: () => void
  onConfirm: (payments: Array<{ method: PaymentMethod; amount: number }>, allowPartial: boolean) => Promise<void>
}

export function PaymentDialog({ total, onClose, onConfirm }: PaymentDialogProps) {
  const [cashReceived, setCashReceived] = useState(String(total))
  const [qrisReceived, setQrisReceived] = useState('0')
  const [useCash, setUseCash] = useState(true)
  const [useQris, setUseQris] = useState(false)
  const [allowPartial, setAllowPartial] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const received = Number(cashReceived) || 0
  const qrisAmount = Number(qrisReceived) || 0
  const acceptedQris = useQris ? Math.min(total, qrisAmount) : 0
  const cashDue = Math.max(0, total - acceptedQris)
  const acceptedCash = useCash ? received : 0
  const tendered = acceptedCash + acceptedQris
  const change = useCash && acceptedQris === 0 ? Math.max(0, received - total) : useCash ? Math.max(0, received - cashDue) : 0
  const cashOptions = useMemo(() => [...new Set([total, Math.ceil(total / 10000) * 10000, Math.ceil(total / 50000) * 50000, Math.ceil(total / 100000) * 100000])], [total])

  async function submit() {
    const payments = [
      ...(useCash && acceptedCash > 0 ? [{ method: 'cash' as const, amount: acceptedCash }] : []),
      ...(useQris && acceptedQris > 0 ? [{ method: 'qris' as const, amount: acceptedQris }] : []),
    ]
    if (!payments.length) {
      setError('Pilih setidaknya satu metode pembayaran dan isi jumlahnya.')
      return
    }
    if (useQris && qrisAmount > total) { setError('Jumlah QRIS tidak boleh melebihi total; QRIS tidak menyediakan kembalian.'); return }
    const paid = payments.reduce((sum, payment) => sum + payment.amount, 0)
    if (paid < total && !allowPartial) { setError('Pembayaran belum menutup total. Aktifkan pembayaran sebagian jika pelanggan akan melunasi nanti.'); return }
    setBusy(true)
    setError('')
    try {
      await onConfirm(payments, allowPartial)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Pembayaran belum tersimpan.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="dialog-backdrop" role="presentation">
      <section className="dialog payment-dialog" role="dialog" aria-modal="true" aria-labelledby="payment-title">
        <button className="icon-button dialog-close" onClick={onClose} aria-label="Tutup"><X size={18} /></button>
        <p className="dialog-kicker">PEMBAYARAN</p>
        <h2 id="payment-title">Pilih cara bayar</h2>
        <div className="payment-total"><span>Total yang harus dibayar</span><strong>{formatMoney(total)}</strong></div>
        <div className="payment-methods" role="group" aria-label="Metode pembayaran">
          <button type="button" className={'payment-method' + (useCash ? ' selected' : '')} onClick={() => setUseCash(!useCash)}>
            <span className="method-icon cash-icon"><Banknote size={20} /></span><span><strong>Tunai</strong><small>Uang langsung</small></span>{useCash && <Check size={17} />}
          </button>
          <button type="button" className={'payment-method' + (useQris ? ' selected' : '')} onClick={() => setUseQris(!useQris)}>
            <span className="method-icon qris-icon"><QrMark /></span><span><strong>QRIS</strong><small>Scan &amp; bayar</small></span>{useQris && <Check size={17} />}
          </button>
        </div>
        {useCash && (
          <div className="cash-entry">
            <label className="field-label" htmlFor="cash-received">Uang diterima</label>
            <div className="money-input"><span>Rp</span><input id="cash-received" type="number" min="0" step="1000" value={cashReceived} onChange={(event) => setCashReceived(event.target.value)} autoFocus /></div>
            <div className="cash-shortcuts">{cashOptions.map((amount) => <button key={amount} onClick={() => setCashReceived(String(amount))}>{amount === total ? 'Uang pas' : formatMoney(amount)}</button>)}</div>
          </div>
        )}
        {useQris && (
          <div className="cash-entry">
            <label className="field-label" htmlFor="qris-received">Jumlah QRIS diterima</label>
            <div className="money-input"><span>Rp</span><input id="qris-received" type="number" min="0" step="1000" value={qrisReceived} onChange={(event) => setQrisReceived(event.target.value)} /></div>
            <div className="qris-confirm">
            <div className="qris-large"><QrMark /></div>
            <p>Minta pelanggan scan QRIS Gardu Coffee dari stand QR, lalu pastikan pembayaran masuk di aplikasi merchant.</p>
            <small>Konfirmasi dilakukan oleh kasir. Aplikasi belum membuat QR atau terhubung ke payment gateway.</small>
          </div>
          </div>
        )}
        {useCash && <div className="change-row"><span>Kembalian</span><strong>{formatMoney(change)}</strong></div>}
        <label className="partial-payment-toggle"><input type="checkbox" checked={allowPartial} onChange={(event) => setAllowPartial(event.target.checked)} /><span><strong>Simpan sebagai pembayaran sebagian</strong><small>Sisa {formatMoney(Math.max(0, total - tendered))} dicatat sebagai tagihan.</small></span></label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="button button-primary button-wide payment-confirm" onClick={submit} disabled={busy}>
          {busy ? 'Menyimpan…' : <><CreditCard size={18} /> Simpan pembayaran</>}
        </button>
        <button className="button button-quiet button-wide" onClick={onClose} disabled={busy}>Kembali ke keranjang</button>
      </section>
    </div>
  )
}

function QrMark() {
  return <span className="qr-mark" aria-hidden="true">QR</span>
}
