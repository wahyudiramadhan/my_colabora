# License Audit — Pandora Office (Fase 1)

Tanggal: 2026-12-08. Ini analisis teknis, **bukan nasihat hukum**. Poin bertanda ⚠ perlu dikonfirmasi tim legal.
Basis: source `cp-26.04.6-2` (commit `38e5d6eb…`), image `collabora/code` 26.04.6-2, serta halaman resmi yang dikutip di bawah (diakses 2026-12-08).

## 1. Daftar lisensi komponen

| Komponen | Lisensi | Sumber bukti |
|---|---|---|
| Collabora Online (C++ `wsd/`, `common/`, JS/TS `browser/src`, `cool.html.m4`) | MPL-2.0 | `COPYING`; header SPDX, mis. `wsd/COOLWSD.cpp:2-10`, `Control.AboutDialog.ts:4-11` |
| Tema resmi `browser/branding/` | Apache-2.0 | `browser/branding/LICENSE`, `README.md:3-5` |
| `branding.js` / `branding.css` / logo **di dalam image** | "(C) Collabora Productivity 2026, All Rights Reserved" | baris pertama file di image. Kemungkinan dari repo privat `online-branding` (inferensi, belum diverifikasi) |
| Engine Office (`engine/`) | MPL-2.0 / LGPLv3 / GPLv3 (campuran) | `engine/COPYING*`, `readlicense_oo/license/` |
| Leaflet (`browser/`) | BSD-2 | `browser/LICENSE` |
| Dependensi server (POCO, OpenSSL, dll.) | Boost, Apache-2.0, dll. | `THIRDPARTYLICENSES` |
| Ikon Pandora (`custom/icons/`) | ISC (Lucide) | `custom/icons/LICENSE-lucide` |
| Keycloak 26.4 | Apache-2.0 | image upstream |
| nginx 1.29 | BSD-2 | image upstream |
| Node.js 24 | MIT | image upstream |

⚠ `engine/` memuat `EULA_en-US.rtf` (Collabora Office subscription). Belum dicek apakah file ini ikut di image CODE atau berlaku untuknya.

## 2. Ketentuan modifikasi

- **MPL-2.0 (berbasis file):**
  - File MPL boleh dimodifikasi, tetapi file yang dimodifikasi tetap MPL.
  - File baru milik sendiri (tema, ikon, `branding.js` buatan sendiri) boleh berlisensi lain ("Larger Work", §3.3).
  - §3.4: header lisensi/copyright di Source Code Form tidak boleh dihapus atau diubah substansinya.
- **Apache-2.0 (`browser/branding/`):** boleh dimodifikasi. Saat didistribusikan, sertakan LICENSE dan beri tanda pada file yang diubah (§4).
- **File "All Rights Reserved" di image:** jangan disalin dan jangan dimodifikasi. **Ganti seluruhnya dengan file buatan sendiri.** Ini yang sekarang dilakukan repo, dan pelanggaran di revisi lama sudah dibersihkan (lihat §7).

## 3. Ketentuan distribusi

- MPL-2.0 §3.1–3.2 baru berlaku saat **mendistribusikan** source atau binary.
- MPL **tidak** punya klausul network-use seperti AGPL. Karyawan memakai server lewat jaringan **bukan** distribusi menurut teks MPL (https://www.mozilla.org/en-US/MPL/2.0/).
- Jika image/binary diberikan ke pihak lain, wajib:
  - menawarkan source file MPL (termasuk yang dimodifikasi);
  - menyertakan `COPYING`, `THIRDPARTYLICENSES`, dan NOTICE.
- ⚠ Belum jelas apakah memberi image ke kontraktor, afiliasi, atau infrastruktur yang dioperasikan entitas hukum lain dihitung sebagai distribusi.
- PRD §2.2 mengecualikan distribusi ke pihak eksternal. Dengan cakupan itu, kewajiban source-offer MPL secara praktis tidak terpicu. Kewajiban menjaga notice di source tetap berlaku.

## 4. Ketentuan trademark

Sumber: https://www.collaboraonline.com/trademark-policy/

- **§1 — daftar Marks:** "Collabora", "Collabora Productivity", "Collabora Office", "Collabora Online", **"Collabora Online Development Edition (CODE)"**, dan logo Collabora Productivity.
- **§4:** Marks tidak boleh dipakai di **nama produk/layanan sendiri** tanpa izin tertulis.
- **§4.1:** Marks boleh dipakai untuk menyebut fungsi integrasi, tanpa menyiratkan endorsement.
- **§3:** penggunaan tidak boleh menyiratkan hubungan yang lebih dekat dari yang sebenarnya.
- **§6:** binary yang **tidak dimodifikasi** (termasuk Docker image) boleh tetap memakai Marks.
- **§7:** saat **mendistribusikan binary yang dimodifikasi**, semua penggunaan Marks **wajib dihapus** dari versi tersebut.
- **Celah:** kebijakan ini tidak membahas penggunaan internal yang tidak didistribusikan. §9 menyatakan Collabora yang menentukan kepatuhan. Kontak: trademark@collaboraoffice.com (§10).
- **Logo:** https://www.collaboraonline.com/branding-guidelines/ hanya mengatur logo, tidak membahas white-label.
- **LibreOffice/TDF:** produk turunan sebaiknya disebut "based on", bukan memakai nama LibreOffice. Sumbernya salinan arsip 2021; halaman live memblokir akses otomatis. ⚠ Belum diverifikasi ke teks terkini. Rilis ini tidak menampilkan nama LibreOffice di UI.

## 5. Status CODE untuk produksi (rekomendasi, bukan kewajiban lisensi)

- https://www.collaboraonline.com/code/ dan https://www.collaboraonline.com/faqs/ menyebut CODE untuk testing, rumahan, dan tim kecil, serta "not recommended for production". Sebagian besar kode MPLv2 dan boleh di-build sendiri.
- Ini **rekomendasi dukungan**, bukan larangan lisensi.
- ⚠ Syarat unduhan Docker Hub (`hub.docker.com/r/collabora/code`) belum ditinjau.

## 6. Identitas: wajib dipertahankan vs boleh dikustomisasi

| Item | Status | Dasar |
|---|---|---|
| Header lisensi/copyright di file source MPL/Apache | **Wajib dipertahankan** | MPL §3.4, Apache §4 |
| `COPYING`, `THIRDPARTYLICENSES`, NOTICE engine | **Wajib** ikut jika didistribusikan; dianjurkan selalu disimpan di image | MPL/Apache/BSD/Boost |
| Atribusi "based on Collabora Online, © Collabora Productivity and contributors, MPL-2.0" di About | **Dianjurkan kuat** (bukan kewajiban tegas) | menghindari klaim menyesatkan; TM §3 |
| Baris "Copyright © 2026, Collabora Productivity Limited." di About | ⚠ **Pertahankan** sampai legal memutuskan | Teks ini label build `--with-vendor`, bukan notice §3.4, tetapi menghapusnya berisiko dianggap menghapus atribusi |
| Nama "Collabora Online Development Edition (CODE)" di UI | **Boleh diganti**; wajib dihapus jika binary termodifikasi didistribusikan | TM §4, §7 |
| Logo Collabora | **Boleh dan sebaiknya diganti**; jangan dipakai di branding Pandora | TM §4, §7 |
| `productName` di `/hosting/capabilities` | **Boleh diganti** pada build sendiri (`--with-app-name`) | label produk, bukan notice |
| Popup Welcome/Feedback | Fitur build, bukan kewajiban lisensi | `configure.ac:400, 1489-1503` |
| Teks "not for production" / "built on a great technology base" | Rekomendasi / pemasaran | §5 |
| `branding.js` / `branding.css` / logo stok di image | **Jangan disalin atau diubah**, ganti total | header "All Rights Reserved" |

## 7. Temuan kepatuhan pada deployment saat ini

| # | Temuan | Lokasi | Status |
|---|---|---|---|
| 1 | `branding.js` memuat blok kode yang disalin dari `branding.js` stok "All Rights Reserved" | repo lama dan **10.98.1.16** | Diperbaiki di repo (belum di-commit). **Masih aktif di 10.98.1.16** |
| 2 | About dialog disembunyikan sehingga copyright dan versi tidak terlihat | repo lama dan **10.98.1.16** | Diperbaiki di repo. **Masih aktif di 10.98.1.16** |
| 3 | Build termodifikasi menampilkan nama "Collabora Online Development Edition (CODE)" (`brandProductName` diisi manual) | **10.98.1.16** | Bertentangan dengan semangat TM §7 (jika dianggap distribusi) dan §3. Di repo sudah "Pandora Office" |
| 4 | Image berbasis `collabora/code:latest` tanpa versi terkunci | `deployment/collabora/Dockerfile` | Risiko reproduksibilitas, bukan lisensi |
| 5 | `deployment/collabora/Dockerfile` ter-ignore git, sehingga modifikasi tidak terlacak | `.gitignore` | Diperbaiki (belum di-commit) |

## 8. Kesimpulan: tulisan "Development Edition"

1. **Nama di About dialog (`#product-name`): boleh diganti atau dihapus secara sah.**
   - Nama ini adalah **merek dagang**, bukan notice lisensi atau copyright, sehingga MPL §3.4 tidak melindunginya.
   - Upstream sendiri menyediakan mekanismenya: `brandProductName`, dan bahkan fallback "(unbranded)".
   - Untuk build termodifikasi yang didistribusikan, kebijakan trademark (§7) justru **mewajibkan** nama itu dihapus.
   - Untuk penggunaan internal saja, kebijakan trademark tidak mengatur. Mengganti nama tetap aman, karena tidak ada aturan yang mewajibkan nama CODE dipertahankan.
2. **Layar loading:** sama, boleh diganti (`ProgressOverlay.js`).
3. **`productName` di `/hosting/capabilities`:** boleh diganti pada server yang di-build sendiri (`--with-app-name`). Ini titik kompatibilitas (integrator membacanya), bukan titik hukum.
4. **Yang tidak boleh dihapus:** header lisensi di source, file lisensi pihak ketiga, dan (sampai ada keputusan legal) baris copyright vendor di About.
5. **Yang tidak boleh dilakukan:** memakai "Collabora"/"CODE" di nama produk Pandora, menyiratkan versi Enterprise, menyalin aset "All Rights Reserved", atau memanipulasi mekanisme batas koneksi.

## 9. Risiko hukum

| Risiko | Tingkat | Mitigasi |
|---|---|---|
| Kode "All Rights Reserved" masih tersaji di 10.98.1.16 | Sedang | Deploy ulang dari repo yang sudah diperbaiki (butuh persetujuan) |
| Atribusi dan copyright tidak terlihat di 10.98.1.16 | Sedang | Sama seperti di atas |
| Kalimat "Powered by Collabora Online" di About (target PRD §4.3) | Rendah ⚠ | Penggunaan nominatif yang wajar menurut §4.1, tapi sebaiknya pakai "Based on Collabora Online" atau minta izin |
| Status internal-use vs distribusi belum terdefinisi | Rendah–sedang ⚠ | Konfirmasi legal; jangan berikan image ke entitas lain |
| CODE dipakai produksi tanpa dukungan vendor | Operasional, bukan hukum | Terima risiko atau langganan |

## 10. Rekomendasi implementasi

1. Ganti semua aset branding stok dengan aset sendiri. Jangan menyunting file "All Rights Reserved".
2. About dialog: nama "Pandora Office", lalu baris "Based on Collabora Online (MPL-2.0)", versi dan git hash, serta baris copyright vendor upstream.
3. Simpan `COPYING`, `THIRDPARTYLICENSES`, dan lisensi Lucide di image.
4. Untuk menghapus batas home_mode tanpa popup, gunakan **build sendiri dari source tanpa `--with-welcome-url`**. Ini opsi build resmi, bukan bypass.
5. Catat setiap patch terhadap file MPL di `patches/`, dengan header MPL tetap utuh.

## 11. Pertanyaan untuk tim legal

1. Apakah penggunaan internal oleh satu entitas (dan anak perusahaan, jika ada) dihitung sebagai distribusi menurut MPL dan kebijakan trademark Collabora?
2. Bolehkah baris "Copyright © …, Collabora Productivity Limited." diganti dengan vendor sendiri pada build sendiri, atau cukup dilengkapi atribusi tambahan?
3. Apakah kalimat "Powered by Collabora Online" butuh izin tertulis (TM §4/§4.1)?
4. Apakah EULA Collabora Office di `engine/` ikut di image atau berlaku untuk CODE?
5. Apakah ada syarat kontraktual di Docker Hub / halaman unduhan CODE?
