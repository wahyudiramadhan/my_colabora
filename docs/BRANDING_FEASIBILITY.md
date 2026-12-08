# Branding Feasibility — Pandora Office (Fase 1)

Tanggal: 2026-12-08. Dasar hukum per item ada di [LICENSE_AUDIT.md](LICENSE_AUDIT.md). Lokasi source ada di [SOURCE_ANALYSIS.md](SOURCE_ANALYSIS.md) §5.

## 1. Dua jalur teknis

| | Jalur A — image CODE stok + overlay branding (kondisi sekarang) | Jalur B — build sendiri dari source (target PRD §5) |
|---|---|---|
| Cara | Ganti `branding.js/css`, ikon, logo di `browser/dist/` | `configure --with-app-name="Pandora Office" --with-vendor=… --disable-branding` atau `--with-app-branding=<dir>`, tanpa `--with-welcome-url` |
| Nama di UI | Bisa, lewat `brandProductName` | Bisa, lewat `user_interface.brandProductName` / `branding.js` |
| `productName` di capabilities | **Tidak bisa**, tetap "Collabora Online Development Edition" | Bisa (`--with-app-name`) |
| Popup Welcome/Feedback | Muncul, kecuali `home_mode` dinyalakan | Tidak ada, karena build tanpa welcome |
| Batas koneksi | Tanpa batas formal **atau** 20/10 jika `home_mode` | Default `MAX_CONNECTIONS`/`MAX_DOCUMENTS` (9999) |
| `logo_url`, `%PRODUCT_BRANDING_NAME%` dari config | Dipaksa kosong di build CODE (`FileServer.cpp:1681-1701`) | Berfungsi |
| Biaya | Rendah, sudah berjalan | Tinggi: build COOL + engine lama dan butuh mesin besar, plus maintenance upstream |
| Kesesuaian PRD | Memenuhi branding; tidak memenuhi "Default Mode tanpa popup dan tanpa batas" sekaligus | Memenuhi seluruh PRD |

## 2. Elemen per elemen

| Elemen | Sumber | Status sekarang (repo / 10.98.1.16) | Boleh diubah? | Mekanisme |
|---|---|---|---|---|
| Logo header | `#document-header > a.document-logo` | Pandora / Pandora | Ya | `theme.css` `--doc-icon-url` (Jalur A dan B) |
| Logo layar loading | `ProgressOverlay.js` (`--spinner-logo`, canvas) | Pandora (belum di-commit) / "C" Collabora | Ya | `theme.css` (A) atau `logoURL` (B) |
| Nama di layar loading | `brandProductName` | "Pandora Office" / **"Collabora Online Development Edition (CODE)"** | Ya | `branding.js` |
| Judul dan nama About | `Control.AboutDialog.ts:119-132` | "Pandora Office" / About disembunyikan | Ya | `brandProductName` |
| Logo About (`#product-logo`, `.img-coda-app-logo`) | `cool.html.m4:262` | Pandora | Ya | `theme.css` |
| Baris copyright About | `Control.AboutDialog.ts:203-208` (`--with-vendor`) | tampil / tersembunyi | ⚠ Pertahankan | A: tidak bisa diubah. B: bisa, tunggu keputusan legal |
| Versi dan git hash About | `Control.AboutDialog.ts:141-148` | tampil / tersembunyi | Pertahankan (traceability) | — |
| Baris tambahan "Based on Collabora Online (MPL-2.0)" | — | belum ada | Dianjurkan | `branding.js` menyisipkan baris ke `#about-dialog-info` (ditulis sendiri) |
| Warna dan toolbar | `css_variables`, `theme.css` | Pandora | Ya | sudah ada |
| Ikon toolbar | `images/*.svg` | Lucide | Ya | sudah ada |
| Favicon | belum dipetakan | ⚠ belum dicek | Ya | ganti file favicon di `dist/images` (A) atau branding dir (B) |
| Judul tab browser | `cool.html` `<title>`, ditimpa nama dokumen | "Online Editor" sebelum dokumen termuat | Ya | WOPI host / template (B) |
| `productName` capabilities | `configure.ac:1262` | "Collabora Online Development Edition" | Ya, hanya di B | `--with-app-name` |
| Popup Welcome/Feedback | `Map.Welcome.js`, `Map.Feedback.js` | dimatikan via `home_mode` | Ya, itu pilihan build | B: build tanpa `--with-welcome-url` |
| Link Help/Forum/Feedback ke situs Collabora | Help tab | disembunyikan | Ya | `theme.css` (bukan notice lisensi) |
| Watermark nama/email | Laravel overlay | overlay frontend | Ya | lebih kuat pakai `WatermarkText` di CheckFileInfo |

## 3. Jawaban spesifik: tulisan "Development Edition" di About dialog

**Dapat dikustomisasi atau dihilangkan secara sah.** Alasannya:

1. Teks itu adalah **nama produk/merek** yang diambil dari `brandProductName`, dengan fallback "Collabora Online Development Edition (unbranded)" (`Control.AboutDialog.ts:126`). Teks ini bukan notice lisensi atau copyright, jadi MPL-2.0 §3.4 tidak melindunginya.
2. Kebijakan trademark Collabora melarang Marks (termasuk "Collabora Online Development Edition (CODE)") dipakai di nama produk sendiri (§4), dan mewajibkan Marks dihapus dari binary termodifikasi yang didistribusikan (§7).
3. Upstream menyediakan mekanisme resmi untuk mengganti nama ini (`branding.js`, `--with-app-name`), tanpa perlu patch.

Syaratnya: baris **copyright vendor**, **versi/git hash**, dan **atribusi "Based on Collabora Online"** tetap tersedia di About.

Untuk Jalur A, satu sisa label "Development Edition" tetap ada di `/hosting/capabilities` (`productName`). Label ini tidak terlihat pengguna dan hanya bisa diubah di Jalur B.

## 4. Struktur branding yang diusulkan

Mengikuti PRD §4.4, tanpa memindahkan yang sudah berfungsi:

```text
custom/branding/          (sudah ada: logo.svg, brand.json, portal.css, pdf-editor.*)
├── logo.svg              ← sumber tunggal logo
├── favicon.ico / .png    ← baru
├── brand.json            ← productName, vendor, atribusi
└── README.md             ← baru: cara ganti logo/warna + aturan lisensi
custom/theme/             (sudah ada: theme.css, branding.js, make.py output)
```

Untuk Jalur B, `custom/branding` dipakai sebagai `--with-app-branding=<dir>`, dan perubahan pada file MPL masuk ke `patches/`.
