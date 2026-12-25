# Rencana pengembangan TMail multi-tenant

Status: rancangan untuk ditinjau, belum diimplementasikan. Semua alamat `.example` di bawah hanya ilustrasi.

## 1. Model layanan

Satu instalasi platform melayani banyak pelanggan. Dalam versi pertama, **satu akun pelanggan memiliki satu tenant, dan satu tenant memiliki satu website**. Tenant adalah batas kepemilikan data dan konfigurasi. Pengunjung website yang membuat alias email tidak perlu mendaftar sebagai pelanggan platform.

Pendaftaran langsung mengaktifkan website tanpa pembayaran atau persetujuan super admin. Pelanggan mendapat subdomain platform dan dapat membuka `/admin` untuk mengatur websitenya. Aktivasi website dan kesiapan menerima email adalah dua status berbeda: inbox baru bisa menerima pesan setelah ada domain email aktif.

| Contoh alamat | Pengguna dan fungsi |
| --- | --- |
| `tmail.example/register` | Pendaftaran pelanggan |
| `tmail.example/login` | Login pelanggan, lalu diarahkan ke website miliknya |
| `console.tmail.example` | Dashboard super admin platform |
| `toko.tmail.example` | Website email sementara untuk pengunjung |
| `toko.tmail.example/admin` | Dashboard pemilik Toko |
| `inbox.contoh.id` | Contoh domain website milik pelanggan yang menunjuk ke Toko |
| `nama@contoh.id` | Contoh alias pada domain email Toko |

Subdomain bawaan tetap tersedia setelah pelanggan memasang domain sendiri. Usulan awal: `/admin` selalu memakai subdomain platform. Jika dibuka lewat domain pelanggan, arahkan ke alamat admin resmi yang tersimpan. Ini menyederhanakan pengelolaan sesi login dan callback Supabase.

## 2. Peran dan fitur

| Peran | Hak akses |
| --- | --- |
| Super admin | Melihat daftar pelanggan dan website, menelusuri status domain dan kegagalan routing, menangguhkan atau mengaktifkan website, mengatur paket dan batas penggunaan, melihat statistik serta audit platform. Akses isi inbox lintas pelanggan tidak diberikan secara default. |
| Admin pelanggan | Mengelola website sendiri: statistik, alias, PIN, filter, inbox, detail dan log email, domain, tema, keamanan, API key, serta audit. Tambahan: pengaturan domain website, panduan DNS, status routing dan informasi paket. |
| Pengunjung | Memilih domain aktif website, membuat atau membuka alias, membaca inbox dan OTP sesuai aturan PIN, memakai notifikasi dan fitur salin seperti UI saat ini. |
| Mitra API | Memakai API v1 sesuai pemilik key, izin, domain, batas penggunaan dan alias yang dialokasikan untuk key tersebut. |

Panel super admin harus menampilkan alasan dan riwayat perubahan status. Penangguhan menghentikan akses publik, API mitra dan penerimaan email tenant itu saja. Pemilik masih dapat masuk untuk melihat status dan langkah pemulihan.

## 3. Monorepo yang diusulkan

```text
apps/
  platform/       # Landing, daftar, login dan dashboard super admin
  admin/          # Dashboard pelanggan pada /admin
  web/            # Antarmuka publik saat ini dan URL /[alias]
  api/            # API publik, admin, mitra, webhook dan tugas provisioning
  email-worker/   # Satu Cloudflare Email Worker untuk semua tenant
packages/
  auth/           # Sesi, peran dan pemeriksaan kepemilikan
  db/             # Akses Supabase dengan konteks tenant
  domains/        # Validasi, pemetaan hostname dan integrasi Cloudflare
  mail/           # Parsing email, alias, OTP dan aturan inbox
  billing/        # Paket, hak fitur dan batas penggunaan
  ui/             # Komponen dan tema bersama
supabase/
  migrations/     # Satu riwayat migrasi untuk seluruh platform
```

Usulan: npm workspaces agar tetap memakai npm. Tiga antarmuka bisa dirilis bersama dari satu repositori. Satu lapisan routing di depan aplikasi meneruskan `console`, halaman platform, `/admin`, `/api` dan halaman publik ke aplikasi yang sesuai. Reservasi rute ini dilakukan sebelum pencocokan `app/[alias]`. Pastikan aset Next.js tiap aplikasi memiliki jalur yang tidak bertabrakan. Tidak ada salinan kode, build atau deployment per pelanggan.

Basis migrasi: `app/page.jsx` dan `app/[alias]/page.jsx` untuk publik, `app/admin/` untuk dashboard pelanggan, `app/api/` untuk endpoint, `lib/server/runtime.js` untuk logika bisnis, serta `cloudflare/email-worker.js` untuk email masuk. Pindahkan fungsi bertahap setelah batas akses data ditetapkan. Pertahankan kontrak API v1 yang sudah digunakan.

## 4. Pendaftaran dan identitas website

1. Pelanggan mengisi email, kata sandi dan nama subdomain. Validasi format dan tolak nama khusus seperti `www`, `api`, `console`, `admin` dan `app`.
2. Buat identitas Supabase Auth. Buat tenant, pemilik, website, hostname bawaan, tema awal dan paket gratis dalam satu transaksi database. Gunakan ID pengguna sebagai kunci untuk mencegah website ganda saat permintaan diulang. Jika transaksi gagal, izinkan melanjutkan pendaftaran dengan akun yang sudah ada.
3. Setelah berhasil, tampilkan tautan website dan dashboard. Gunakan wildcard DNS dan sertifikat untuk `*.tmail.example` agar subdomain tidak perlu disiapkan manual. Email verifikasi dapat dikirim tanpa menunda aktivasi versi pertama; sesuaikan pengaturan Supabase Auth dengan keputusan ini.
4. Login di platform mengarahkan pengguna ke `/admin` miliknya melalui pertukaran kode sekali pakai berumur pendek. Batasi tujuan ke hostname terdaftar dan gunakan cookie khusus host. Jangan berbagi cookie super admin ke subdomain pelanggan.
5. Dashboard menampilkan status awal dan panduan menambah domain. Jika belum ada domain email aktif, halaman publik menampilkan informasi bahwa layanan belum siap dan menonaktifkan pembuatan alias.

## 5. Satu database Supabase, data terpisah

Gunakan satu proyek Supabase PostgreSQL dan skema bersama. Hindari tabel baru per pelanggan. Nama tabel berikut adalah rancangan, bukan migrasi final.

| Data | Fungsi dan aturan utama |
| --- | --- |
| `tenants` | ID, pemilik Auth unik, status, waktu dibuat dan alasan penangguhan. |
| `sites` | `tenant_id` unik, slug unik, nama, tema dan pengaturan website. |
| `platform_admins` | ID Auth dengan hak platform yang hanya dapat diberikan melalui proses internal. |
| `domains` | Nama domain ternormalisasi, pemilik tenant, bukti kontrol DNS, ID zona Cloudflare dan status delegasi. Satu domain tidak boleh diklaim dua tenant. |
| `site_hosts` | Hostname unik, tenant, jenis bawaan/kustom, status DNS dan TLS. |
| `email_domains` | Domain penerima, tenant, status MX, Email Routing dan rule Worker. Satu domain boleh berfungsi untuk web dan email tenant yang sama. |
| `provisioning_jobs` | Langkah konfigurasi domain, jumlah percobaan, waktu coba ulang dan pesan kesalahan tanpa rahasia. |
| `plans`, `subscriptions` | Paket, batas fitur, status langganan dan referensi penyedia pembayaran opsional. |
| Tabel aplikasi yang ada | Tambahkan `tenant_id` ke `app_aliases`, `app_messages`, `app_logs`, `app_audit`, `app_api_keys`, `app_partner_aliases` dan `app_partner_access_logs`. Migrasikan `app_domains` ke model domain baru dan pisahkan pengaturan per tenant di `app_kv` dari konfigurasi platform. |

### Aturan isolasi yang wajib berlaku

- Request publik: ambil hostname dari ingress tepercaya, cocokkan persis dengan `site_hosts` aktif. Host tidak dikenal mendapat 404. Jangan gunakan website pertama sebagai fallback.
- Request admin: cocokkan sesi Auth, pemilik tenant dan hostname. Login pelanggan A tidak memberi akses `/admin` pelanggan B. Ganti `ADMIN_EMAILS` global untuk akses pelanggan dengan relasi kepemilikan.
- API mitra: tenant berasal dari key terverifikasi. Jika endpoint memakai hostname website, tenant key dan host wajib sama. Batasi cakupan key pada domain tenant itu.
- Semua operasi data termasuk pencarian berdasarkan ID, statistik, ekspor, perubahan PIN dan penghapusan harus dibatasi tenant. Gunakan foreign key gabungan seperti `(tenant_id, alias_id)` dan indeks sesuai pola query, misalnya `(tenant_id, alias_id, received_at)`.
- Terapkan Row Level Security (RLS) untuk sesi pengguna. Kunci `service_role` dapat melewati RLS, sehingga akses server tetap wajib memfilter tenant. Jangan kirim kunci ini ke browser atau Worker. Akses inbox publik melalui API yang memeriksa alias dan PIN.
- Pisahkan cache, event SSE, pembatasan request, log, penyimpanan lokal browser dan pekerjaan latar berdasarkan tenant. Hindari fallback file JSON, token Gmail atau email cadangan global yang mencampur pesan pelanggan.

## 6. Domain mandiri dengan satu akun Cloudflare

Platform memegang satu akun Cloudflare dan men-deploy satu Email Worker. Pelanggan tidak membutuhkan token Cloudflare. **Worker dipasang sekali, tetapi zona, DNS dan aturan catch-all tetap dikonfigurasi per domain email.** Rincian awal ada di [rencana provisioning Cloudflare](./cloudflare-domain-provisioning-plan.md).

### Alur dashboard pelanggan

1. Masukkan domain dan pilih fungsi: email, website, atau keduanya. Contoh: email `@contoh.id` dan website `inbox.contoh.id`. Tampilkan status terpisah untuk kedua fungsi.
2. Periksa format, konflik dengan domain platform, tenant lain dan zona induk. Minta TXT unik untuk membuktikan kontrol atas domain sebelum menautkan zona. Jangan mengizinkan pelanggan mengambil alih zona yang sudah ada hanya dengan mengetik namanya.
3. Jika zona belum tersedia, platform membuat zona di akun Cloudflare pusat dan menampilkan nameserver yang diberikan. Pelanggan mengganti nameserver melalui registrar. Untuk zona yang sudah aktif di akun platform, gunakan zona yang telah diverifikasi tanpa membuat ulang.
4. Sebelum delegasi, periksa dan salin record DNS yang masih dibutuhkan, termasuk layanan web, email, dan konfigurasi DNSSEC. Delegasi nameserver memberi platform kontrol DNS seluruh zona. Jelaskan dampaknya dan minta persetujuan. Jika ada MX layanan email lain, hentikan aktivasi email sampai konflik diselesaikan; jangan menimpa otomatis.
5. Saat zona aktif, proses latar menyiapkan fungsi yang dipilih:
   - **Website:** atur DNS menuju ingress platform, validasi TLS dan pemetaan hostname. Aktifkan setelah HTTPS dan identitas website benar.
   - **Email:** siapkan DNS Email Routing yang diperlukan, aktifkan routing dan buat catch-all menuju Worker bersama. Verifikasi rule dan uji penerimaan sebelum domain muncul di pemilih alias.
6. Dashboard menyediakan status, instruksi tindakan manual, waktu pemeriksaan terakhir dan tombol periksa ulang. Pekerjaan yang diulang harus memeriksa konfigurasi yang ada agar tidak membuat rule ganda.
7. Saat domain dilepas, hentikan pemakaian, cabut pemetaan dan rule milik aplikasi, lalu audit perubahan. Jangan menghapus seluruh zona atau record pihak lain. Klaim berikutnya memerlukan bukti kepemilikan baru dan tidak mewarisi inbox lama.

Status zona: `pending_verification → pending_nameservers → active`. Status masing-masing fungsi: `pending → provisioning → active`, dengan `failed` dan `disabled` jika diperlukan. Batasi token API Cloudflare di server sesuai izin yang dibutuhkan. Periksa dukungan paket, batas zona dan kuota API sebelum peluncuran.

### Jalur email masuk

```text
Email ke nama@contoh.id
  → Cloudflare Email Routing pada zona contoh.id
  → catch-all ke satu Worker platform
  → webhook pusat terautentikasi
  → cari tenant dari domain penerima envelope (message.to)
  → cek tenant, domain aktif dan aturan alias
  → simpan pesan dan OTP satu kali di Supabase
  → beri tahu inbox tenant dan alias terkait
```

Gunakan alamat tujuan SMTP, bukan header `To`, untuk menentukan pemilik pesan, termasuk untuk BCC. Tolak domain tidak dikenal dan jangan menerima `tenant_id` dari isi email. Cegah duplikasi saat Worker mencoba ulang dengan kunci penerimaan yang mencakup tenant, penerima dan ID pesan. Catat kegagalan tanpa isi email atau OTP. Tinjau ulang `BACKUP_EMAIL` saat migrasi agar tidak ada satu mailbox cadangan yang menerima semua email pelanggan.

## 7. Persiapan langganan

Versi awal menggunakan paket `free` yang langsung aktif, tanpa checkout atau gateway. Satu website per akun adalah batas versi pertama. Simpan batas tambahan seperti jumlah domain, retensi pesan dan akses API sebagai kebijakan paket yang dapat disetel setelah disepakati. Jangan menetapkan harga atau batas komersial dalam kode UI.

Pisahkan `tenant.status` dari status langganan. Server memeriksa hak paket dan status tenant saat pelanggan menambah domain atau memakai fitur. Penangguhan oleh super admin tetap berlaku meskipun langganan aktif. Kelak tambahkan checkout, webhook pembayaran terverifikasi, pencatatan ID event unik, perpanjangan, masa tenggang dan pembatalan tanpa membuat ulang website. Pembayaran gagal tidak otomatis menghapus data.

## 8. Tahapan implementasi dan kriteria selesai

| Tahap | Pekerjaan | Kriteria selesai |
| --- | --- | --- |
| 0. Inventarisasi | Petakan skema Supabase aktual, fallback file, endpoint, konfigurasi Worker, integrasi mitra dan DNS lama. Siapkan staging dan cadangan. | Data lama bisa dipulihkan dan alur lama mempunyai acuan pengujian. |
| 1. Fondasi | Bentuk workspaces, buat model tenant, migrasi awal, aturan RLS dan akses server. Buat dua tenant uji. | Semua jalur data menolak akses silang, termasuk lewat ID langsung dan API key. |
| 2. Pendaftaran dan routing | Tambahkan pendaftaran, login, pembuatan website otomatis, paket gratis, wildcard DNS dan routing `/admin`. | Pendaftaran berulang tidak membuat duplikat; hostname ilegal ditolak. |
| 3. Dashboard dan publik | Pindahkan dashboard lama beserta semua fitur, antarmuka publik dan API mitra. Buat panel super admin untuk status akun, website dan domain. | Dua website menampilkan domain, tema, inbox, statistik dan log masing-masing. Suspend satu website tidak memengaruhi website lain. |
| 4. Cloudflare | Buat alur klaim mandiri, provisioning DNS/TLS/routing serta webhook bersama. | Dua domain tenant berbeda menerima email melalui Worker yang sama. Uji nama alias sama, BCC, duplikasi, konflik MX dan domain tidak aktif. |
| 5. Migrasi produksi | Pindahkan website lama bertahap, alihkan hostname dan Worker, ukur kesalahan dan siapkan rollback. | Jumlah data, login, inbox, OTP dan API mitra cocok dengan kondisi sebelum migrasi. |
| 6. Langganan mendatang | Pilih penyedia pembayaran dan aktifkan mekanisme langganan. | Event pembayaran berulang tidak menggandakan langganan atau website. |

### Migrasi data lama

Untuk setiap instalasi lama, buat pemetaan pemilik, website dan domain ke tenant tujuan. Tambahkan `tenant_id` bertahap, isi data lama, cocokkan relasi dan tangani ID yang bertabrakan sebelum mengaktifkan batasan wajib. Karantina data yang pemiliknya tidak jelas. Jangan menggabungkan inbox dari instalasi berbeda berdasarkan nama alias saja.

Uji migrasi dengan salinan data. Saat beralih, hentikan sementara penulisan lama atau gunakan antrean penerimaan untuk menampung email, salin selisih terakhir, pindahkan routing, lalu proses antrean dengan deduplikasi. Pertahankan cadangan dan pemetaan konfigurasi lama sampai validasi selesai. Jika perlu kembali, rekonsiliasi pesan yang sudah diterima sistem baru sebelum mengalihkan trafik kembali.

## 9. Keputusan yang perlu dikonfirmasi sebelum implementasi

1. Apakah platform menyediakan domain email bersama sejak pendaftaran? Usulan awal: pelanggan menambah domain sendiri. Jika ingin langsung menerima email, sediakan domain unik per website, misalnya `nama@toko.tmail.example`, setelah dukungan routing subdomain dikonfirmasi. Alias yang identik pada satu domain bersama tidak dapat dibedakan berdasarkan penerima saja.
2. Apakah pelanggan hanya mengelola domain khusus TMail, atau juga domain dengan website/DNS lain yang harus tetap berjalan? Untuk versi pertama disarankan domain khusus agar delegasi nameserver tidak mengganggu layanan lain.
3. Apakah website lama perlu dimigrasikan sejak peluncuran pertama, atau platform dimulai dari pelanggan baru? Ini menentukan kebutuhan impor, kompatibilitas URL dan jadwal peralihan Worker.
