import { useRef, useState } from 'react'
import { AlertTriangle, Download, FileJson2, Upload } from 'lucide-react'
import { exportBackup, importBackup } from '../../db/backup'

export function BackupManager({ notify }: { notify: (message: string) => void }) {
  const fileRef = useRef<HTMLInputElement>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function restore(file?: File) {
    if (!file) return
    if (!window.confirm('Pemulihan akan mengganti seluruh data lokal dengan isi file backup. Lanjutkan?')) {
      if (fileRef.current) fileRef.current.value = ''
      return
    }
    setBusy(true); setError('')
    try {
      await importBackup(file)
      notify('Backup berhasil dipulihkan dari file lokal.')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Backup tidak dapat dipulihkan.')
    } finally {
      setBusy(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  return <section className="management-page"><header className="page-heading"><div><p className="eyebrow">DATA PERANGKAT</p><h1>Backup lokal</h1><p className="subheading">Ekspor data atau pulihkan dari file JSON Gardu Coffee POS.</p></div></header><div className="backup-grid"><article className="management-panel backup-card"><span className="backup-icon"><Download size={21} /></span><h2>Ekspor backup</h2><p>File JSON menyertakan katalog, varian, transaksi, pembayaran, register, stok, pesanan parkir, dan antrean lokal.</p><button className="button button-primary" onClick={() => void exportBackup()}><Download size={16} /> Unduh backup JSON</button></article><article className="management-panel backup-card"><span className="backup-icon"><Upload size={21} /></span><h2>Pulihkan backup</h2><p>Data file divalidasi sebelum mengganti database lokal perangkat ini. Maksimum ukuran file 25 MB.</p><input ref={fileRef} className="visually-hidden-input" type="file" accept="application/json,.json" onChange={(event) => void restore(event.target.files?.[0])} /><button className="button button-secondary" disabled={busy} onClick={() => fileRef.current?.click()}><FileJson2 size={16} /> {busy ? 'Memeriksa file…' : 'Pilih file backup'}</button></article></div><div className="backup-warning"><AlertTriangle size={17} /><span>File backup berisi data operasional. Simpan salinannya di lokasi aman di luar perangkat kasir.</span></div>{error && <p className="form-error" role="alert">{error}</p>}</section>
}
