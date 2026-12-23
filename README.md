# Gardu Coffee POS

Kasir React/Vite lokal-first untuk Gardu Coffee. Dexie/IndexedDB menyimpan katalog, keranjang, transaksi, dan outbox di perangkat. Checkout dan cetak struk tetap berjalan saat jaringan atau API Cloudflare tidak tersedia. Cloudflare Pages Functions dengan Hono menyediakan akses tenant terbatas ke Cloudflare D1.

## Jalankan aplikasi

```sh
bun install
bun run dev
```

Build production: `bun run build`. Pemeriksaan lint: `bun run lint`. Buka register, pilih menu, checkout Tunai/QRIS, dan cetak struk tanpa perlu D1.

## Sinkronisasi

ID toko perangkat diatur di pengaturan lokal dan harus sama dengan `SHOP_ID` pada `wrangler.jsonc`. Nilai bawaan demo adalah `gardu-coffee-demo`. Konfigurasikan satu Pages environment per tenant; endpoint menolak `shop_id` selain tenant tersebut. Browser perlu secret `X-Sync-Secret` untuk menggunakan semua endpoint, termasuk health. Tekan **Sinkronkan sekarang** dan masukkan secret yang diterbitkan untuk environment itu; nilai hanya disimpan di `sessionStorage` tab aktif. Perangkat tidak dapat menerima update saat offline; ia akan menarik katalog/stok lagi ketika sync berjalan.

Transaksi, pembayaran, item penjualan, koreksi, register, kas, dan stok dikirim append-first. Outbox memakai operation ID stabil dan D1 mencatat mutasi yang diterima. Katalog dan pengaturan memakai kebijakan perubahan terbaru; perubahan lokal pending tidak ditimpa oleh pull. Penghapusan kategori/varian disinkronkan sebagai nonaktif agar referensi riwayat dan transaksi tetap ada. Stok transaksi dipotong lewat ledger idempoten, bukan dari snapshot produk yang dikirim saat edit katalog. Pull memakai cursor snapshot dan pagination sehingga data katalog besar tetap dapat diterapkan bertahap.

## Siapkan D1 dan Pages

1. Buat database Cloudflare D1 dan catat ID yang dikembalikan:

   ```sh
   bunx wrangler d1 create gardu-coffee-pos
   ```

2. Ganti `REPLACE_WITH_D1_DATABASE_ID` pada `wrangler.jsonc` dengan ID database yang dibuat. Pastikan `SHOP_ID` di `vars` sesuai tenant yang akan digunakan. Jangan menaruh `SYNC_SECRET` di `vars` atau bundle frontend.

3. Terapkan migrasi ke D1 lokal dan inspeksi tabel:

   ```sh
   bunx wrangler d1 migrations apply gardu-coffee-pos --local
   bunx wrangler d1 execute gardu-coffee-pos --local --command "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name"
   ```

4. Jalankan Pages lokal dengan Vite output build dan Functions:

   ```sh
   bun run build
   bunx wrangler pages dev ./dist
   ```

   Buat secret lokal melalui `.dev.vars` di root project (jangan commit file ini):

   ```dotenv
   SYNC_SECRET=secret-lokal-yang-panjang
   ```

5. Terapkan migrasi remote setelah memastikan akun, database ID, dan environment target benar. Lalu atur secret Pages:

   ```sh
   bunx wrangler d1 migrations apply gardu-coffee-pos --remote
   bunx wrangler pages secret put SYNC_SECRET --project-name gardu-coffee-pos
   ```

6. Deploy ke Pages setelah menghubungkan project ke Git atau memakai Wrangler:

   ```sh
   bunx wrangler pages deploy ./dist --project-name gardu-coffee-pos
   ```

Sesuaikan nama project dengan project Pages yang benar. Pastikan D1 binding `DB`, `SHOP_ID`, dan secret `SYNC_SECRET` tersedia untuk environment production/preview yang diuji. Jangan gunakan secret demo untuk operasional.

## Kuota dan pemulihan

IndexedDB menjadi salinan kerja perangkat, bukan cadangan cloud yang selalu mutakhir. Gunakan menu Backup lokal secara berkala dan simpan ekspor di lokasi aman. Saat jaringan/kuota Cloudflare tidak tersedia, kasir dapat tetap menjual secara lokal; badge menunjukkan offline/gagal dan outbox dicoba kembali dengan backoff. D1 Cloudflare memiliki batas ukuran database, operasi baca/tulis, dan jumlah statement batch sesuai paket/konfigurasi akun. Pantau dashboard Cloudflare untuk kuota terbaru sebelum mengaktifkan beberapa perangkat.

## Struktur

- `src/db/`: schema Dexie, seed demo, repository transaksi, dan backup lokal.
- `src/sync/syncEngine.ts`: status jaringan, outbox, retry, bootstrap, dan pull katalog/stok.
- `functions/api/[[route]].ts`: API Hono Pages Functions.
- `migrations/`: migrasi Cloudflare D1.
- `PROMPT.md`: pemetaan domain dan tahapan implementasi.
