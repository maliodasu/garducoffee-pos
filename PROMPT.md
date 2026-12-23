# Gardu Coffee POS — Rencana Implementasi

## Tujuan

Bangun aplikasi kasir SPA modern bernama Gardu Coffee POS dengan React, TypeScript, Vite, Tailwind CSS, Dexie.js/IndexedDB, Cloudflare Pages Functions, dan Cloudflare D1. Kasir harus tetap dapat mencatat penjualan lokal ketika internet atau API tidak tersedia. IndexedDB adalah penyimpanan kerja perangkat; Pages Functions menjadi satu-satunya jalur ke D1 saat online.

Folder POS hanya digunakan sebagai referensi dan tidak boleh diubah. Seluruh implementasi berada di garducoffee-pos. Proyek target sudah memiliki kerangka React/Vite/TypeScript beserta dependency React, Dexie, Tailwind CSS, dan lucide-react; lanjutkan kerangka itu setelah meninjau konfigurasi yang ada.

## Temuan POS yang menjadi acuan

Panduan POS/docs/USER_GUIDE.md menjabarkan alur kasir: buat kategori dan item, buka register dengan uang awal, cari atau scan produk, ubah kuantitas, pilih metode pembayaran dan hitung kembalian, cetak struk, lalu tutup register dan cocokkan uang laci. Fitur harian mencakup Quick Sale, Return Sale, pembayaran sebagian, dan Sales History. Pelanggan opsional; walk-in adalah alur normal.

Layar kasir ada di POS/frontend/modules/sales_write.html, dengan modul baru di POS/frontend/modern/new-sale.mjs dan gaya di POS/frontend/modern/sale.css. Model yang dibaca: item.model.js, category.model.js, sale.model.js, customer.model.js, inventory.model.js, variant.model.js, register.model.js, dan shift.model.js di POS/api/src/models/. POS mencakup jauh lebih banyak domain daripada kebutuhan awal kedai kopi; implementasi mengambil alur kasir inti dan menunda fitur akuntansi, restoran kompleks, marketplace, dan integrasi eksternal.

## Pemetaan model POS ke Gardu Coffee POS

POS menggunakan MongoDB. Dokumen sales menyimpan array item dan data pembayaran. Aplikasi baru menormalkan data ke tabel D1; Dexie menyimpan entitas lokal ber-ID stabil untuk operasi yang sama. Nama tabel D1 berikut adalah rancangan target, bukan nama koleksi POS. Nilai uang disimpan sebagai integer satuan minor (default rupiah) untuk menghindari selisih floating point.

| Model/koleksi POS | Entitas Dexie → tabel D1 | Pemetaan |
| --- | --- | --- |
| categories (Category) | categories → categories | ID, nama, urutan, aktif, waktu perubahan. Dipakai menyaring grid menu. |
| items (Item) | products → products | Nama, barcode, SKU, kategori, harga jual, unit, pajak/diskon, gambar, status, pelacakan dan kuantitas stok. Simpan snapshot nama/harga pada baris transaksi. |
| variants (Variant) dan items.selling_units | productVariants → product_variants | Ukuran seperti Regular/Large dengan delta harga. Pilihan dan harga akhir disalin ke detail penjualan. MVP boleh mulai dari variasi ukuran sederhana. |
| sales (Sale) | sales → sales | Header struk: ID, nomor struk, waktu, status, pelanggan opsional, subtotal/diskon/pajak/total, jumlah bayar/kembalian, sesi register, kasir, status sync. Satu header per struk. |
| sales.items[] (saleItemSchema) | saleItems → sale_items | Pecah array menjadi baris berisi sale_id, produk, snapshot nama/barcode, kuantitas, harga satuan, diskon, pajak, total, varian, dan catatan. Kuantitas dapat desimal untuk produk timbang. |
| sales.multi_payment / pembayaran sale | salePayments → sale_payments | Satu baris per metode tender. Tunai (cash) dan QRIS (qris) adalah metode pembayaran utama Gardu Coffee POS; metode lain dapat ditambahkan saat kebutuhan tersedia. Simpan jumlah, referensi dan waktu, serta dukung pembayaran campuran/sebagian pada tahap berikutnya. |
| customers (Customer) | customers → customers | Nama, telepon, email, alamat ringkas, waktu perubahan. Walk-in tidak memerlukan record; salin snapshot pelanggan yang diperlukan ke transaksi. |
| cashregister (RegisterModel) | registerSessions → register_sessions; opsional registers → registers | Pisahkan identitas register perangkat dari sesi buka/tutup. Sesi mencatat status, float awal, pengguna, waktu, kas masuk/keluar, hitung penutupan, ekspektasi dan selisih (closing_expected, closing_counted, over_short). Tunai dan QRIS menjadi metode pembayaran utama di Gardu Coffee POS. |
| shifts (ShiftModel) | shifts → shifts | Clock-in/out, kasir, istirahat, catatan, relasi opsional sesi register. Shift berbeda dari sesi register: satu shift dapat melintasi beberapa sesi. Lanjutan setelah alur transaksi stabil. |
| inventory (InventoryItem) | inventory → inventory | Kuantitas, komitmen/tersedia dan ambang stok per produk. Stok yang tidak dilacak tidak boleh memblokir transaksi. |
| stock_movements (StockMovement) | stockMovements → stock_movements | Ledger bertanda waktu untuk perubahan stok, jumlah, alasan, dan referensi sale. Kunci operasi mencegah pengurangan ganda saat retry. |
| users (profil kasir minimum) | cashiers → cashiers | ID, nama tampilan, peran/status. Jangan menyalin hash kredensial POS. Autentikasi cloud harus dirancang terpisah sebelum penggunaan multi-user. |
| Pengaturan branches/settings | shopSettings → shop_settings | Identitas toko, ID toko/tenant, mata uang, zona waktu dan preferensi struk/register. Identitas tenant harus eksplisit sebelum sync. |
| Tidak ada model POS langsung | syncQueue (Dexie) → sync_mutations/sync_state (D1) | Outbox berisi ID operasi unik, entitas, payload/versi, waktu, percobaan dan status. Ini mekanisme sinkronisasi, bukan data domain kasir. |

### Konsistensi offline dan transaksi

- Checkout menyimpan sale, baris, pembayaran, perubahan stok/ledger (jika aktif), dan operasi outbox dalam satu transaksi Dexie. Bila penyimpanan gagal, jangan tampilkan sukses atau cetak struk selesai.
- Buat ID sale dan kunci idempotensi di klien sebelum enqueue. Retry Pages Function harus aman; constraint unik D1 melindungi sale dan efek stok/pembayaran dari duplikasi.
- Saat offline, perangkat bekerja dari Dexie. D1 tidak bisa mengirim perubahan ke browser yang sedang terputus; sinkronisasi berjalan lagi setelah koneksi pulih.
- Sale selesai bersifat append-first. Refund/koreksi dicatat sebagai aksi baru, tidak mengubah snapshot sale diam-diam. Katalog dapat memakai versi terbaru dengan penanda konflik; transaksi perangkat lain tidak boleh menimpa sale selesai.
- Semua query D1 dibatasi tenant. Kredensial binding/secret hanya berada di Cloudflare Pages Functions, tidak pernah di bundle browser atau Dexie.

## Rencana bertahap

### Fase 1 — Fondasi dan kasir offline

1. Tinjau package.json, konfigurasi Vite/Tailwind, entry point dan starter UI. Susun struktur fitur seperti app, features/catalog, features/cart, features/checkout, db, domain, dan components; pertahankan dependency yang sudah sesuai.
2. Tetapkan tipe domain dan aturan hitung uang/kuantitas. Buat Dexie schema berversi untuk produk, kategori, varian, sales, sale items, payments, pelanggan, sesi register, inventory, stock movements, settings, dan outbox. Tambahkan katalog demo Gardu Coffee yang dapat direset.
3. Bangun UI kasir responsif: navigasi sederhana, pencarian dan input barcode keyboard-wedge, filter kategori, grid produk, keranjang, pengubah kuantitas, diskon dasar, pajak terkonfigurasi, total, pembayaran tunai dan QRIS, serta hitung kembalian tunai. Konfirmasi QRIS manual oleh kasir sampai gateway resmi tersedia. Nyaman untuk layar sentuh dan keyboard.
4. Persistensikan keranjang aktif lokal agar refresh tidak menghilangkan order. Tampilkan status offline/online secara jujur, state loading/error/kosong, dan struk selesai yang bisa dicetak lewat dialog print browser.
5. Selesaikan alur minimum tanpa API: buka register dengan float awal, pilih produk, checkout lokal, lihat penjualan terbaru, dan cetak struk.

**Hasil fase:** SPA dapat menjalankan transaksi demo tanpa internet menggunakan katalog seed dan IndexedDB.

### Fase 2 — Operasional kedai dan ketahanan data

1. Tambahkan pengelolaan produk/kategori: tambah/edit/nonaktif, harga, barcode, variasi ukuran dan pelacakan stok opsional. Sediakan impor/ekspor untuk pemulihan lokal.
2. Lengkapi histori dan pencarian, detail serta cetak ulang struk, parkir/pulihkan order, void/refund tercatat, pembayaran campuran/sebagian, dan pelanggan opsional. Beri aturan jelas untuk tindakan sensitif.
3. Lengkapi sesi register: buka/tutup, float awal, kas masuk/keluar, ringkasan per tender, ekspektasi, hitung aktual dan selisih. Hubungkan ke transaksi/kasir. Tambah shift staf bila diperlukan.
4. Terapkan stok opsional: kurangi hanya saat checkout tersimpan, catat ledger, tampilkan stok rendah, dan terapkan kebijakan stok negatif per produk. Operasi harus idempotent.
5. Pastikan reload memulihkan data, migrasi IndexedDB terkelola, pembulatan mata uang konsisten, ID tidak bertabrakan, transaksi batal tidak tercatat sukses, dan ekspor/cadangan lokal tersedia.

**Hasil fase:** alur kedai dari buka hingga tutup register dengan histori yang dapat ditinjau dan data lokal yang dapat dipulihkan.

### Fase 3 — Sinkronisasi Cloudflare Pages Functions dan D1

1. Buat migrasi SQL D1 untuk tabel pemetaan, foreign key, indeks pencarian, constraint unik, waktu perubahan, dan versi skema. Tambahkan shop_id pada data cloud dan wajibkan filter tenant untuk setiap query.
2. Buat Pages Functions untuk health check, bootstrap katalog/settings, upload batch outbox, dan pull perubahan dengan cursor. Validasi payload/ukuran batch, autentikasi, isolasi tenant, dan error aman. D1 binding dan secret hanya di konfigurasi server Cloudflare.
3. Buat sync engine klien: deteksi online, batch retry dengan backoff, deduplikasi operation_id, cursor, status pending/synced/failed, retry manual, dan waktu sinkron terakhir. Penjualan lokal dan cetak struk tetap tersedia ketika sync gagal.
4. Dokumentasikan kebijakan konflik dan versi. Katalog/settings dapat diselaraskan; sales, payments, sale items, stock movements dan penutupan register menjadi transaksi append-only atau koreksi eksplisit. Tangani dua perangkat offline tanpa nomor struk/efek stok ganda.
5. Konfigurasikan deployment SPA ke Cloudflare Pages, binding D1, migrasi dan mode preview/local development. Verifikasi build, putus-sambung jaringan, retry duplikat, dan isolasi dua toko sebelum menyebut sync siap.

**Hasil fase:** SPA Cloudflare Pages dengan checkout lokal offline-first dan sinkronisasi yang aman ke D1 saat online.

## Kriteria selesai

- Kasir dapat membuka register, mencari/scan menu, mengubah order, menerima pembayaran, menyimpan sale dan mencetak struk tanpa internet.
- Reload tidak menghapus katalog, sale selesai atau outbox lokal.
- Retry tidak menggandakan sale, pembayaran, nomor struk atau gerakan stok.
- Penutupan register menghitung ekspektasi, uang aktual dan selisih dari sesi terkait.
- UI nyaman di desktop/tablet kasir dan dapat digunakan dengan keyboard maupun sentuhan.
- Browser hanya mengakses D1 melalui Pages Functions. Dokumentasi menjelaskan kuota layanan gratis dan perilaku saat jaringan/kuota tidak tersedia.

## Referensi

- POS/docs/USER_GUIDE.md — tutorial penjualan dan alur harian.
- POS/frontend/modules/sales_write.html, POS/frontend/modern/new-sale.mjs, POS/frontend/modern/sale.css — layar kasir.
- POS/api/src/models/{item,category,sale,customer,inventory,variant,register,shift}.model.js — model sumber pemetaan.
- garducoffee-pos/package.json dan garducoffee-pos/src/ — baseline proyek target.
