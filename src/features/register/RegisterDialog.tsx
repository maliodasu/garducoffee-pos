import { useState } from 'react'
import { Banknote, X } from 'lucide-react'

interface RegisterDialogProps {
  cashierName: string
  registerName: string
  onClose: () => void
  onOpen: (openingFloat: number) => Promise<void>
}

export function RegisterDialog({ cashierName, registerName, onClose, onOpen }: RegisterDialogProps) {
  const [openingFloat, setOpeningFloat] = useState('500000')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      await onOpen(Number(openingFloat) || 0)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Register gagal dibuka.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="dialog-backdrop" role="presentation">
      <section className="dialog register-dialog" role="dialog" aria-modal="true" aria-labelledby="register-title">
        <button className="icon-button dialog-close" onClick={onClose} aria-label="Tutup"><X size={18} /></button>
        <div className="dialog-symbol"><Banknote size={24} /></div>
        <p className="dialog-kicker">MULAI SHIFT</p>
        <h2 id="register-title">Buka register</h2>
        <p className="dialog-copy">Hitung uang di laci sebelum mulai menerima pesanan.</p>
        <form onSubmit={submit}>
          <label className="field-label" htmlFor="opening-float">Uang awal di laci</label>
          <div className="money-input"><span>Rp</span><input id="opening-float" type="number" min="0" step="1000" value={openingFloat} onChange={(event) => setOpeningFloat(event.target.value)} autoFocus /></div>
          <div className="register-meta"><span>Kasir</span><strong>{cashierName}</strong><span>Register</span><strong>{registerName}</strong></div>
          {error && <p className="form-error" role="alert">{error}</p>}
          <button className="button button-primary button-wide" disabled={busy}>{busy ? 'Membuka…' : 'Buka register'}</button>
        </form>
      </section>
    </div>
  )
}
