# Source Analysis — Pandora Office (Fase 1, reconnaissance)

Tanggal: 2026-12-08. Sifat: read-only. Tidak ada container, volume, database, atau dokumen yang diubah.
Laporan terkait: [LICENSE_AUDIT.md](LICENSE_AUDIT.md), [BRANDING_FEASIBILITY.md](BRANDING_FEASIBILITY.md), [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md).

## 1. Ringkasan

| Lingkungan | Lokasi | Versi CODE | Catatan utama |
|---|---|---|---|
| A. Stack dev repo ini | Mac lokal (colima), `docker-compose.yml` | 26.04.6.2 (hash `38e5d6ebeb`) | Image custom `my_colabora-collabora` = `collabora/code:latest` + tema. Sudah memuat perbaikan lisensi terbaru (belum di-commit). |
| B. Collabora yang dipakai Pandora | `http://10.98.1.16:9980` | 26.04.5.2 (hash `42745e44dd`) | Hasil build revisi lama repo ini. HTTP tanpa TLS. Menampilkan "Collabora Online Development Edition (CODE)", About disembunyikan. |
| C. Laravel Pandora (WOPI host) | `~/sourcecode/pandorabox-web` (remote `git.first-resources.com/Pandora.git`, commit `52dbd33`) | — | WOPI dasar berfungsi; locking palsu, tanpa versi, tanpa proof-key. |

Lingkungan B adalah sumber layar loading "(CODE)" yang dilaporkan. Repo ini tidak menampilkannya lagi.

## 2. Lingkungan A — stack dev repo ini

Container (`docker ps`, 2026-12-08):

| Container | Image | Port | Fungsi |
|---|---|---|---|
| `my_colabora-collabora-1` | `my_colabora-collabora` (build 2026-12-08) | 9980 internal | CODE + tema Pandora |
| `my_colabora-editor-1` | `nginx:1.29-alpine` | `0.0.0.0:9980` | Proxy ke Collabora, no-cache untuk `branding.css/js` |
| `my_colabora-wopi-1` | `node:24.22.3-bookworm-slim` | `0.0.0.0:3080` | Portal demo + WOPI host minimal (`backend/wopi/server.js`) |
| `my_colabora-keycloak-1` | `quay.io/keycloak/keycloak:26.4` | `0.0.0.0:8180` | SSO, `start-dev` (H2, HTTP) |

- Base image: `collabora/code:latest`, digest `sha256:a2f5d4e8…5342b`, dibuat 2026-11-20. `/hosting/capabilities`: `productName` "Collabora Online Development Edition", `productVersion` 26.04.6.2.
- Volume: tidak ada named volume. Dokumen ada di bind mount `./storage`.
- Network: `default` dan `office` (`internal: true`). Collabora masuk ke keduanya agar bisa menjangkau WOPI host Pandora (commit `b4031a0`).
- `aliasgroup1..3`: `http://wopi:3000`, `https://pandora.lenterateknologi.com:443`, `http://10.121.64.64:8000`.
- `extra_params`: SSL off (termination di proxy), `user_interface.mode=tabbed`, **`home_mode.enable=false`** (tanpa batas koneksi/dokumen, popup Welcome/Feedback muncul), update check off, Zotero off.
- Build: `deployment/collabora/Dockerfile` menyalin `custom/icons/images/`, `branding.css`, `branding.js`, `yo-theme.css`, `yo-icons.css` ke `/usr/share/coolwsd/browser/dist/`. Sebelumnya file ini ter-ignore oleh `.gitignore` (`collabora/`); sudah diperbaiki menjadi `/collabora/`, belum di-commit.
- Healthcheck: bawaan image (status `healthy`). Resource limit: tidak ada. Tag versi: `latest`, tidak dikunci.
- Perubahan lokal yang belum di-commit: logo loading, About ditampilkan lagi, penghapusan kode salinan dari `branding.js` stok, catatan di `documentation/LICENSING.md`, `.gitignore`.

## 3. Lingkungan B — Collabora Pandora `10.98.1.16:9980` (hanya dibaca)

- `/hosting/capabilities`: CODE 26.04.5.2, hash `42745e44dd`, Zotero **on**.
- HTTP polos di port 9980, di belakang `nginx/1.29.8`. Port 80/443 tidak menjawab. `/browser/dist/admin/admin.html` dan `/cool/getMetrics` mengembalikan 401.
- `branding.js` yang disajikan adalah versi lama repo ini dengan:
  - `brandProductName = 'Collabora Online Development Edition (CODE)'`: nama dan merek Collabora dipakai pada build yang sudah dimodifikasi;
  - blok `document.onkeyup` yang disalin dari `branding.js` stok berlisensi "All Rights Reserved".
- `yo-theme.css?v=c6a001debe` masih menyembunyikan `[modelId="about"]`.
- Konfigurasi server (home_mode, aliasgroups) tidak bisa dibaca dari luar; perlu akses ke host.

## 4. Lingkungan C — Integrasi WOPI Laravel Pandora

Path relatif ke `pandorabox-web`. WC = `app/Http/Controllers/Api/V1/Shared/WopiController.php`.

- **Route:** `api/v1/wopi/files/{file}` di `routes/api_internal.php:1147-1153` dan `routes/api_external.php:307-313`, di luar `auth:sanctum`, tanpa throttle. Config iframe: `GET collabora/files/{file}/config` (perlu Sanctum).
- **Endpoint:**

  | Endpoint | Status |
  |---|---|
  | CheckFileInfo | ada (WC:165-199) |
  | GetFile | ada (WC:205-215) |
  | PutFile | ada (WC:236-278) |
  | `POST /wopi/files/{id}` | **stub** (WC:284-290): semua override dijawab 200 tanpa menyimpan lock; PUT_RELATIVE/RENAME melaporkan sukses tanpa melakukan apa pun |

- **Token:**
  - `Str::random(40)` disimpan di Cache bersama file, user dan izin, TTL default 480 menit (`config/collabora.php:14`).
  - Izin tulis dihitung ulang di setiap request (WC:295-319, 324-398). Ini baik: pencabutan akses langsung berlaku.
  - Token dikirim lewat **query string GET** (WC:144), jadi masuk ke riwayat browser dan log akses proxy/Collabora. `access_token_ttl` tidak dikirim.
- **CheckFileInfo:**
  - Field yang dikirim: lihat WC:178-198.
  - `WatermarkText` sengaja tidak dikirim (WC:190). Watermark berupa overlay di frontend (`resources/js/pages/internal/shared/CollaboraShell.tsx:233-234`) dan bisa dihapus dari sisi klien.
  - Tidak ada `PostMessageOrigin` dan `BreadcrumbBrandName`.
  - `SupportsLocks=true` padahal lock tidak diimplementasikan.
- **Penyimpanan:**
  - PutFile menimpa file langsung, tanpa versi (WC:257-260). Jalur OnlyOffice memakai versi.
  - Header `X-COOL-WOPI-Timestamp` / `IsModifiedByUser` diabaikan, jadi tidak ada deteksi konflik (409).
  - Tulis selalu ke disk `external`, baca pakai fallback (WC:217-230).
- **Discovery:**
  - `COLLABORA_URL` (default `http://10.98.1.16:9980`), dengan timeout 2 detik dan cache 1 jam di key tetap `collabora_cool_url` (WC:87-101).
  - Fallback hash di-hardcode: `/browser/38e5d6ebeb/` (WC:100) dan `/browser/42745e44dd/` (WC:136).
  - Untuk HTTPS, URL iframe ditulis ulang ke host Pandora berdasarkan `X-Forwarded-Proto`/Referer/Origin (WC:117-139). Ini butuh nginx di host Pandora yang mem-proxy `/browser` dan `/cool`; konfigurasinya **tidak ada di repo**.
- **Keamanan:** tidak ada validasi `X-WOPI-Proof` dan tidak ada allowlist IP Collabora.
- **Logging:** buka dan simpan dicatat (WC:49, WC:269). Token tidak masuk log aplikasi, kecuali viewer `?token=` di route config eksternal yang memakai `log.activity` (`api_external.php:88`).
- **Test:** `tests/Feature/CollaboraWopiTest.php`, `WopiAuthorizationTest.php` (21 test), `B01IndependentWopiVerificationTest.php` (28 test). Belum ada test untuk lock, konflik timestamp, atau versi.
- **OnlyOffice:** berjalan paralel, diatur lewat toggle `ENABLE_COLLABORATE` / `ENABLE_COLLABORA`. `fileOpen.ts:27-28` memilih OnlyOffice jika keduanya aktif.

## 5. Repository resmi Collabora Online

- `github.com/CollaboraOnline/online` kini hanya berisi docker/helm. Source dipindah ke Gerrit (`gerrit.collaboraoffice.com`) dengan mirror read-only **`github.com/CollaboraOnline/online.mirror`**.
- Ref yang dianalisis: tag **`cp-26.04.6-2`**, commit **`38e5d6ebeb1ee2ad93ee42a32942e0cc852b6262`**. Cocok persis dengan `productVersionHash` image lokal. `configure.ac:6` → 26.04.6.2. Tag ini juga memuat engine di `engine/`.

### 5.1 Peta source (relatif ke root repo upstream)

| Bagian | Lokasi |
|---|---|
| Template About dialog | `browser/html/cool.html.m4:252-271`. Baris 252: komentar upstream "Remove if you don't want the About dialog"; `<h1 id="product-name">` di 257 |
| Pengisi About dialog | `browser/src/control/Control.AboutDialog.ts`: nama produk 119-132 (`brandProductName`, fallback "Collabora Online Development Edition (unbranded)"); versi dan git hash 141-148; copyright 203-208 (`Copyright © ${copyrightYear}, ${vendor}.`); link "Show license" hanya di aplikasi mobile/desktop (192-201) |
| Asal vendor di copyright | `data-vendor` (`cool.html.m4:345`) ← `--with-vendor` (`configure.ac:390-393`) |
| Layar loading | `browser/src/layer/marker/ProgressOverlay.js:29-43` (`brandProductName`, `logoURL`) |
| `productName` di server | `configure.ac:1262` `APP_NAME="Collabora Online Development Edition"`, diganti lewat `--with-app-name` (378-380) → `common/ConfigUtil.cpp:213` → `wsd/ClientRequestDispatcher.cpp:3617` |
| Hook branding | `wsd/FileServer.cpp:3335-3391` (`branding.css/js`, subfolder tema via field `theme`); placeholder `%BRANDING_CSS%` / `%BRANDING_JS%` (`cool.html.m4:104, 385`) |
| Placeholder nama/logo | `FileServer.cpp:1681-1701`: pada build dengan welcome (CODE), `%PRODUCT_BRANDING_NAME%`, `%PRODUCT_BRANDING_URL%`, `%LOGO_URL%` dipaksa kosong. Pada build lain diisi dari `user_interface.*` |
| Welcome/feedback dan home_mode | `configure.ac:400, 1489-1503` (`--with-welcome-url` → `ENABLE_WELCOME_MESSAGE`); `wsd/COOLWSD.cpp:2612-2628` (home_mode → 20/10; tanpa welcome build → `MAX_CONNECTIONS`/`MAX_DOCUMENTS`, default 9999 di `configure.ac:1442-1458`) |
| Tema resmi | `browser/branding/` (Apache-2.0), `--enable-branding` / `--disable-branding`, `--with-app-branding=<dir>` |

## 6. Hal yang belum diverifikasi

- Konfigurasi aktual `10.98.1.16` (coolwsd.xml, home_mode, aliasgroups, nginx), favicon, dan judul tab: butuh akses host.
- Konfigurasi nginx `/browser`, `/cool` di host Pandora: tidak ada di repo Laravel.
- Isi lengkap body test WOPI Laravel dan driver cache.
- Apakah override runtime `product_name` di coolwsd.xml benar-benar mengubah `productName`. Kodenya membaca key itu, tapi belum dicoba.
