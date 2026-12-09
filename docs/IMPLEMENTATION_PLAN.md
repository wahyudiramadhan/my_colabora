# Implementation Plan — Pandora Office

Tanggal: 2026-12-08. Status: **menunggu persetujuan**. Belum ada implementasi atau deployment yang dijalankan.
Dasar: [SOURCE_ANALYSIS.md](SOURCE_ANALYSIS.md), [LICENSE_AUDIT.md](LICENSE_AUDIT.md), [BRANDING_FEASIBILITY.md](BRANDING_FEASIBILITY.md).

## 0. Keputusan yang dibutuhkan sebelum mulai

| # | Keputusan | Pilihan | Rekomendasi |
|---|---|---|---|
| K1 | Jalur build | A: image CODE stok + overlay, home_mode mati → popup Welcome/Feedback muncul. B: build sendiri dari source | **B** untuk produksi (satu-satunya cara memenuhi PRD §8 tanpa popup dan tanpa batas). A sebagai jembatan sementara |
| K2 | Perbaikan lisensi darurat di `10.98.1.16` | Deploy ulang dari repo yang sudah diperbaiki, atau tunggu fase 6 | **Segera** (Fase 0), karena kode "All Rights Reserved" dan About tersembunyi masih aktif di sana |
| K3 | Baris copyright vendor di About | Pertahankan, ganti, atau lengkapi | **Pertahankan + tambah atribusi** sampai legal menjawab |
| K4 | Teks atribusi | "Powered by Collabora Online" atau "Based on Collabora Online (MPL-2.0)" | **"Based on …"** |
| K5 | Mesin build untuk Jalur B | Server build Linux x86_64 (≥ 8 core, 16 GB RAM, 100 GB disk) | Tentukan host |
| K6 | Perbaikan WOPI di Laravel | Masuk proyek ini atau dikerjakan tim Pandora | Tim Pandora, dengan daftar di Fase 4 |

## Fase 0 — Stabilisasi dan kepatuhan (kecil, dikerjakan dulu)

1. Commit perubahan lokal yang tertunda: logo loading, About tampil, `branding.js` bersih, `.gitignore`/Dockerfile, `docs/`.
2. Kunci base image di Dockerfile ke `collabora/code:26.04.6.2` + digest `sha256:a2f5d4e8…5342b`.
3. **Dengan persetujuan:** rebuild dan deploy `10.98.1.16` dari commit tersebut.
   - Backup dulu konfigurasi dan image lama (`docker save`, salin compose/env).
   - Jangan sentuh volume atau dokumen.
   - Rollback: jalankan kembali image lama dengan tag cadangan.
4. Verifikasi di `10.98.1.16`:
   - About tampil dengan copyright;
   - nama "Pandora Office" di layar loading;
   - tidak ada lagi blok `onkeyup` salinan.
5. ~~Putuskan home_mode untuk masa jembatan (K1-A)~~: diputuskan 2026-12-09, home_mode mati (tanpa batas, popup muncul).

## Fase 1 — Struktur repository (sesuai PRD §5.1, disesuaikan)

```text
my_colabora/                 (repo ini; tidak di-rename agar riwayat tetap)
├── upstream/                ← git submodule online.mirror @ cp-26.04.6-2 (38e5d6eb)
├── patches/                 ← patch terhadap file MPL (header MPL utuh), diterapkan via script
├── custom/                  ← branding & tema (sudah ada)
├── deployment/              ← docker, nginx, keycloak (sudah ada)
├── scripts/                 ← build.sh, start.sh, stop.sh, update.sh, healthcheck.sh
├── docs/                    ← laporan + panduan PRD §11
└── documentation/           ← LICENSING.md lama, dipindah ke docs/ lalu dihapus
```

## Fase 2 — Branding (Jalur A sekarang, dipakai ulang di Jalur B)

1. Siapkan favicon Pandora dan petakan file favicon CODE.
2. About: `branding.js` menyisipkan baris "Based on Collabora Online, © Collabora Productivity and contributors — MPL-2.0" dengan link ke source internal. Ditulis sendiri, tanpa menyalin kode stok.
3. `custom/branding/README.md`: cara mengganti logo dan warna, plus aturan lisensi.
4. Verifikasi di browser: logo, favicon, judul, warna, About (copyright, versi, atribusi).

## Fase 3 — Build sendiri (Jalur B, jika K1 = B)

1. Dockerfile multi-stage:
   - Stage 1: engine (Collabora Office core) + online `cp-26.04.6-2`, dengan `--with-app-name="Pandora Office" --with-vendor="<sesuai K3>" --disable-branding --with-app-branding=custom/branding`, tanpa `--with-welcome-url`.
   - Stage 2: runtime minimal + HEALTHCHECK.
2. Engine: pakai paket/binary core resmi dari tag yang sama jika tersedia, atau build dari `engine/`. Pilihan ini ditentukan saat PoC karena waktu build bisa berjam-jam.
3. Tag image `pandora-office:<upstream>-<rev>`, mis. `26.04.6.2-p1`. `latest` hanya untuk dev.
4. Sertakan `COPYING`, `THIRDPARTYLICENSES`, dan lisensi Lucide di image.
5. Verifikasi:
   - `/hosting/capabilities` → `productName` "Pandora Office";
   - tidak ada Welcome/Feedback;
   - batas koneksi = default build;
   - About sesuai Fase 2.
6. `scripts/update.sh` + `docs/UPSTREAM_UPDATE.md`: ganti tag upstream, terapkan ulang `patches/`, build, jalankan regression test.

## Fase 4 — Integrasi Laravel (rekomendasi untuk tim Pandora)

Prioritas tinggi (risiko kehilangan data):

1. Implementasi lock nyata: LOCK, UNLOCK, REFRESH_LOCK, GET_LOCK, dengan 409 + `X-WOPI-Lock` saat tidak cocok. Atau set `SupportsLocks=false`.
2. Versi file pada PutFile, memakai service versi yang sudah ada di jalur OnlyOffice.
3. Hormati `X-COOL-WOPI-Timestamp` (409 + `COOL_STATUS_DOC_CHANGED`), dan kembalikan `LastModifiedTime`.
4. PUT_RELATIVE/RENAME: kembalikan 501, jangan sukses palsu.

Keamanan:

5. Kirim token lewat form POST, bukan query string. Kirim `access_token_ttl`.
6. Validasi `X-WOPI-Proof` atau allowlist IP Collabora, plus throttle route WOPI.
7. Pindahkan watermark ke `WatermarkText` (server-side) agar tidak bisa dihapus dari klien.
8. Hapus fallback hash yang di-hardcode (WC:100, WC:136). Gagal dengan jelas saat discovery tidak tersedia.
9. Tambah `PostMessageOrigin` (tombol logo "kembali ke dokumen").

Lainnya:

10. Satukan disk baca/tulis.
11. Tambah test untuk lock, konflik, dan versi.

## Fase 5 — Jaringan, keamanan, performa

1. TLS di nginx depan Collabora (`10.98.1.16` saat ini HTTP). Collabora hanya bisa dijangkau dari subnet VPN dan host Laravel.
2. Allowlist WOPI host (`aliasgroup`) hanya untuk host Pandora produksi.
3. Admin console (`/browser/dist/admin`) dibatasi ke IP admin.
4. Resource limit di compose, rotasi log.
5. Load test 10/25/50/100 pengguna → `docs/PERFORMANCE_TEST.md`.
6. Security test sesuai PRD §10.3 → `docs/SECURITY.md`.

## Fase 6 — Produksi (butuh persetujuan deployment terpisah)

1. Backup konfigurasi dan image lama. Volume dan dokumen tidak disentuh.
2. Deploy image bertag versi, lalu smoke test (DOCX/XLSX/PPTX buka-edit-simpan, multi-user, read-only).
3. Siapkan rencana rollback: image lama + compose lama.
4. Dokumentasi: ARCHITECTURE, BUILD_GUIDE, DEPLOYMENT_GUIDE, WOPI_INTEGRATION, TROUBLESHOOTING.

## Risiko utama

- Build Jalur B berat dan setiap update upstream perlu build ulang. Mitigasi: pipeline CI dan patch minimal.
- Laravel tanpa lock/versi bisa kehilangan data saat co-editing. Ini lebih mendesak daripada branding.
- Kapasitas 100 pengguna serentak belum diuji. Tidak ada jaminan sampai Fase 5 selesai.
