# Instalasi dan operasi TMail multi-tenant

**Validasi lokal opsional.** Gunakan proyek Supabase pengujian terpisah dengan skema yang sama. `scripts/verify.cjs` membuat dua akun, memberi salah satunya peran operator sementara, menyimulasikan DNS lewat SQL dan membersihkan fixture. Jangan arahkan ke produksi. Set `QA_PROJECT_REF` ke ref proyek pengujian, `PLATFORM_DOMAIN=localhost`, `DIRECT_URL`, `PORT=3147`, serta secret webhook uji yang sama pada kedua proses. Jalankan `npm run build` lalu `npm start -- -p 3147 -H 127.0.0.1`. Di terminal kedua dengan environment yang sama jalankan `node scripts/verify.cjs`. Untuk uji browser opsional, set `QA_BROWSER` ke lokasi runner `browser.mjs` yang mendukung `--script`. Periksa hasil di `qa-inbox.png` dan `qa-dashboard.png`.

Contoh berikut menggunakan `layanan.id` untuk platform dan `contoh.id` untuk domain kosong milik pelanggan. Ganti dengan domain sebenarnya. Satu deployment Next.js melayani ketiga aplikasi workspace. Semua tenant menggunakan satu proyek Supabase dan satu akun Cloudflare. Pendaftaran tidak membutuhkan persetujuan atau pembayaran. Free: 3 domain; Pro: 25. Pergantian paket masih manual, belum ada penagihan otomatis.

## 1. Supabase

| Nilai di Supabase | Nama variabel |
| --- | --- |
| Project URL | `SUPABASE_URL` dan `NEXT_PUBLIC_SUPABASE_URL` |
| Legacy key `anon` | `NEXT_PUBLIC_SUPABASE_ANON_KEY` |
| Legacy key `service_role` (rahasia server) | `SUPABASE_SERVICE_ROLE_KEY` |

1. Di **Project Settings → API Keys** ambil URL proyek, anon key dan service_role. Gunakan URL yang sama untuk `SUPABASE_URL` dan `NEXT_PUBLIC_SUPABASE_URL`. Hanya URL dan anon key yang boleh memakai awalan `NEXT_PUBLIC_`. Tabel aplikasi dibatasi untuk server. Jangan memberikan akses langsung ke klien browser.
2. **Authentication → Providers → Email**: aktifkan email/password dan pendaftaran. Aktifkan konfirmasi email untuk produksi. Di **URL Configuration** atur Site URL `https://layanan.id` dan izinkan `https://layanan.id/login` serta `https://layanan.id/`. Untuk pengembangan tambahkan `http://localhost:3000`. Jangan izinkan wildcard domain pelanggan untuk redirect Auth.
3. **Authentication → SMTP Settings**: gunakan penyedia SMTP transaksional untuk konfirmasi akun, isi host, port, username, password, alamat pengirim dan nama layanan. Verifikasi SPF/DKIM di domain pengirim. Kirim percobaan ke alamat luar tim. Ini terpisah dari Worker penerima. Jika konfirmasi aktif, pelanggan mengonfirmasi email lalu masuk kembali untuk membuat website.
4. Proyek yang digunakan saat implementasi sudah dimigrasikan. Untuk proyek baru, isi `.env` dari `.env.example`. Ambil **Connect → Direct connection** untuk `DIRECT_URL` (port 5432, URL-encode password). Jika tidak ada IPv6 gunakan Session pooler dengan nama pengguna lengkap `postgres.<project-ref>` di `DATABASE_URL` dan hilangkan `--direct`. Jika perlu, unduh CA dari pengaturan Database dan set `SUPABASE_CA_FILE`. Jangan menonaktifkan verifikasi TLS.

```sh
npm ci
node scripts/database.cjs --direct --apply
```

Runner hanya memasang file baru di `supabase/migrations`, dicatat di `public.schema_versions`. Jangan jalankan ulang SQL lewat editor/CLI, memakai `--adopt-platform`, atau menjalankan `supabase/archive`. Cek `select * from public.schema_versions order by 1;`. URL database hanya dibutuhkan di mesin migrasi.

5. Buat akun **khusus operator** melalui Authentication → Users → Add user, konfirmasi email dan salin UUID pengguna yang benar. Di SQL Editor jalankan:

```sql
insert into public.platform_admins(user_id)
values ('GANTI_DENGAN_UUID_OPERATOR'::uuid) on conflict do nothing;
```

Masuk ke `https://console.layanan.id`. Periksa daftar website, paket, domain, status dan riwayat. Untuk mencabut hak, hapus baris UUID tersebut dari `platform_admins`. Perubahan paket/status dicatat. Jangan mengangkat akun pelanggan untuk pengujian.

## 2. Server dan DNS platform

1. Gunakan Node.js 22 LTS, `npm ci` dari akar repo. Pertahankan `.env` yang sudah ada; tambahkan variabel yang belum ada dari `.env.example`. Di produksi set `PLATFORM_DOMAIN=layanan.id`. Buat tiga secret berbeda dengan menjalankan `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` tiga kali. Simpan sebagai `CRON_SECRET`, `PARTNER_KEY_PEPPER`, `CLOUDFLARE_EMAIL_WEBHOOK_SECRET` di secret manager. Penggantian pepper membuat key lama tidak dapat digunakan. Jangan memasukkan token server ke browser, Git, log, atau build publik.
2. Jalankan `npm run build` lalu `npm start`. Untuk lokal jalankan `npm run dev` dengan `PLATFORM_DOMAIN=localhost`, buka `http://localhost:3000/register`, `http://console.localhost:3000`, `http://toko.localhost:3000/admin`. Gunakan domain produksi untuk uji Cloudflare. Nilai `NEXT_PUBLIC_*` harus tersedia saat build.
3. Di DNS platform buat record apex dan wildcard `*` ke ingress yang sama. Pastikan `console` ikut terlayani. Gunakan sertifikat untuk apex dan wildcard. Ingress harus menerima juga domain khusus yang telah diverifikasi; teruskan **Host asli** termasuk port saat lokal. Contoh Nginx di blok `location /`:

```nginx
proxy_pass http://127.0.0.1:3000;
proxy_http_version 1.1;
proxy_set_header Host $http_host;
proxy_set_header X-Forwarded-Proto $scheme;
proxy_set_header X-Forwarded-For $remote_addr;
proxy_buffering off;
proxy_read_timeout 120s;
```

4. Atur `client_max_body_size 4m;` atau lebih pada server. Izinkan streaming SSE dan koneksi panjang. Gunakan real IP hanya dari proxy tepercaya. Tolak akses langsung yang melewati proxy. Jangan cache lintas Host, API, dashboard, login, inbox, atau response dengan cookie. Matikan Cache Everything untuk aplikasi. Hindari pencatatan PIN, header autentikasi, dan isi email.
5. Untuk zona pelanggan gunakan `CF_WEB_ORIGIN` berupa **hostname DNS saja**, misalnya `origin.layanan.id` (A/AAAA DNS-only menuju ingress, bukan CNAME kembali ke wildcard). Origin harus dapat melayani Host dan SNI setiap domain pelanggan dengan TLS yang sesuai. Gunakan Full (strict), sertifikat per hostname misalnya melalui Caddy on-demand TLS dengan pemeriksaan izin berdasarkan domain terverifikasi. Jika menggunakan hosting terkelola, tambahkan domain dan pastikan sertifikat origin tersedia pada penyedia itu. Kode ini tidak mendaftarkan hostname pada penyedia hosting atau memasang sertifikat origin. Jangan gunakan Flexible. Pastikan `https://contoh.id/api/platform/domain-probe` tidak diblokir login/WAF atau dialihkan ke apex. Web aktif setelah sertifikat edge dan respons probe sesuai.

## 3. Akun pusat Cloudflare

**Sekali per akun:** operator menyiapkan token, Worker, webhook dan scheduler. **Per domain:** pelanggan membuktikan kepemilikan di DNS lama lalu mengganti nameserver di registrar. Aplikasi membuat zona dan mengatur routing. Jangan membuat zona pelanggan atau mengaktifkan catch-all terlebih dahulu. Domain utama platform hanya perlu menerima HTTPS; jangan mengalihkan MX email bisnisnya.

### 3.1 Pilih akun dan salin Account ID

1. Masuk ke [Cloudflare Dashboard](https://dash.cloudflare.com/). Pilih akun khusus layanan. Jika sidebar berbeda, gunakan pencarian `Ctrl+K` atau tautan langsung di bawah. Pastikan akun pada pemilih akun selalu sama.
2. Buka [Workers & Pages](https://dash.cloudflare.com/?to=/:account/workers-and-pages) → **Overview → Account Details → Account ID**, klik ikon salin. Alternatif: **Domains → pilih domain → Overview → API → Account ID**. Jangan salin Zone ID. Lihat [contoh layar Cloudflare](https://developers.cloudflare.com/fundamentals/account/find-account-and-zone-ids/).
3. Simpan ke `CF_ACCOUNT_ID` di environment server. Worker dan semua zona domain pelanggan harus berada di akun ini. Pelanggan tidak memerlukan akses dashboard Cloudflare pusat. Periksa batas jumlah zona dan kuota paket sebelum membuka pendaftaran.

### 3.2 Buat token untuk server aplikasi

1. Buka [Account API tokens](https://dash.cloudflare.com/?to=/:account/settings/api-tokens). Jalur lain: ikon profil kanan atas → **Settings → Account settings → Access management → Account API tokens**. Gunakan akun dengan peran Super Administrator atau izin API Token Provisioning. Token milik akun tetap bisa dipakai ketika operator berganti.
2. Pilih **Create token**. Nama: `tmail-provisioning`. Di **Permission policies** pilih **Start from scratch → Start with a Zone policy** jika pilihan itu muncul. Pada **Scope**, pilih **All Domains** di akun khusus ini. Jangan pilih **Entire Account** untuk mencari izin zona. Jangan pilih **Specified Domains** karena pelanggan baru belum punya zona. Pada tampilan lama padanannya **Zone Resources → Include → All zones from an account → akun khusus**.
3. Tambahkan izin berikut satu per satu pada kebijakan zona. `Edit` di UI dapat tertulis `Write` di referensi API. Jangan gunakan tombol untuk memilih semua izin. Jika akun juga berisi domain perusahaan, pisahkan dahulu: token ini bisa mengubah DNS seluruh zona yang tercakup.

| Cari di daftar izin zona | Pilih | Dipakai untuk |
| --- | --- | --- |
| Zone | Edit | Memeriksa zona dan membuat zona full baru |
| DNS | Edit / Write | Membaca MX, membuat dan melepas CNAME untuk web |
| Zone Settings | Edit | Membaca pengaturan dan [mengaktifkan Email Routing beserta DNS-nya](https://developers.cloudflare.com/api/resources/email_routing/subresources/dns/methods/create/) |
| Email Routing Rules | Edit | Membaca dan mengatur [catch-all](https://developers.cloudflare.com/api/resources/email_routing/subresources/rules/subresources/catch_alls/methods/update/) ke Worker |
| SSL and Certificates | Read | Memeriksa sertifikat edge untuk tujuan web atau keduanya |

4. Aplikasi tidak membutuhkan Global API Key, Workers Scripts Edit, Email Sending, atau akses Destination Addresses pada token ini. Untuk deployment gunakan login Wrangler operator secara terpisah. Jika IP keluar server tetap, batasi **Client IP address filtering** ke IP tersebut. Jika memakai **Token expiration**, jadwalkan penggantian sebelum kedaluwarsa.
5. Pilih **Review token → Create token**. Salin nilainya sekarang, karena hanya ditampilkan sekali. Isi `CF_API_TOKEN` di `.env` lokal atau pengelola secret server. Jangan tambahkan `Bearer ` di depan nilainya. Jangan taruh di `NEXT_PUBLIC_*`, chat, screenshot, atau Worker. Jika hanya tersedia token pengguna, buka **Settings → User settings → API credentials → API tokens** dan batasi ke seluruh zona hanya pada akun layanan. [Panduan token akun](https://developers.cloudflare.com/fundamentals/api/get-started/account-owned-tokens/) dan [token pengguna](https://developers.cloudflare.com/fundamentals/api/get-started/create-token/).

### 3.3 Uji token tanpa mengubah akun

Dari root repo setelah `npm ci`, perintah berikut membaca `.env` melalui konfigurasi Next.js. Tidak mencetak token, nama zona, atau ID. Untuk token pengguna saja, tambahkan `--user` di akhir perintah.

```sh
node scripts/check-cloudflare.cjs
```

Hasil yang diharapkan `Token: OK` lalu `Daftar zona: OK`. Akun kosong bisa mengembalikan daftar kosong. Kedua pemeriksaan hanya menguji status token dan akses daftar zona, bukan kemampuan membuat zona, routing, atau SSL. Jika operator dibantu agen, cukup simpan token di mesin kerja dan sebutkan nama akun, domain yang boleh diubah, serta batas perubahan. Mulai dengan pemeriksaan baca saja.

### 3.4 Deploy satu Email Worker

Pakai modul [cloudflare/email-worker.js](../cloudflare/email-worker.js). Cara yang disarankan: jalankan perintah berikut dari root repo di terminal lokal operator. Ganti `layanan.id` dengan host HTTPS tempat Next.js sudah berjalan. Jalankan `whoami` sebelum deploy dan cocokkan ID. Jika ada beberapa akun, set `CLOUDFLARE_ACCOUNT_ID` milik Wrangler ke nilai `CF_ACCOUNT_ID` pada sesi terminal ini. `CF_API_TOKEN` aplikasi berbeda dari `CLOUDFLARE_API_TOKEN` milik Wrangler.

```sh
npx wrangler login
npx wrangler whoami
npx wrangler deploy cloudflare/email-worker.js --name tmail-inbound --compatibility-date 2025-01-01 --var APP_WEBHOOK_URL:https://layanan.id/api/webhooks/cloudflare-email
npx wrangler secret put WEBHOOK_SECRET --name tmail-inbound
```

Masukkan nilai `CLOUDFLARE_EMAIL_WEBHOOK_SECRET` ketika Wrangler meminta secret. Gunakan nama Worker `tmail-inbound` persis seperti `CF_EMAIL_WORKER` di server. Restart aplikasi setelah menambah env. Jangan pasang HTTP wildcard atau Custom Domain untuk Worker ini. Ia menangani event `email`, bukan permintaan web. URL `workers.dev` bukan URL webhook.

**Jika memilih UI tanpa CLI:** [Workers & Pages](https://dash.cloudflare.com/?to=/:account/workers-and-pages) → **Create application** → pilih Worker sederhana, misalnya **Hello World**, beri nama `tmail-inbound` → **Deploy**. Buka Worker → **Edit code**, ganti seluruh kode contoh dengan isi `cloudflare/email-worker.js`, lalu **Deploy**. Jika editor tidak tersedia pada akun Anda, gunakan perintah Wrangler di atas. Tidak perlu membuat Worker kedua bila sudah deploy lewat CLI.

Pada kedua cara, buka **Workers & Pages → tmail-inbound → Settings → Variables and Secrets**. Periksa versi produksi. Jika belum ada, klik **Add**, pilih tipe, isi nama dan nilai, lalu **Deploy**:

| Nama di Worker | Tipe | Nilai |
| --- | --- | --- |
| `APP_WEBHOOK_URL` | Text | `https://layanan.id/api/webhooks/cloudflare-email` (tanpa redirect, tanpa halaman login) |
| `WEBHOOK_SECRET` | Secret | Nilai yang sama persis dengan `CLOUDFLARE_EMAIL_WEBHOOK_SECRET` pada server, berbeda dari `CF_API_TOKEN` dan `CRON_SECRET` |

Tidak perlu Gmail, alamat tujuan terverifikasi untuk forwarding, atau binding kirim email: Worker mengirim POST ke server. Batas ukuran mentah di kode 2,5 MB. [Panduan menyimpan secret](https://developers.cloudflare.com/workers/configuration/secrets/).

### 3.5 Periksa Email Routing sesudah pelanggan menghubungkan domain

1. Uji pertama dengan domain kosong terpisah. Di dashboard pelanggan pilih **Domain → Email saja**. Jangan tambahkan zona ini lewat **Add a domain** di akun pusat. Buat TXT `_tmail` dengan nilai `tmail=<kode dashboard>` di penyedia DNS lama. Domain tidak boleh mempunyai MX, termasuk MX parkir. Jangan hapus MX layanan email yang masih dipakai.
2. Klik **Periksa DNS / lanjutkan**. Setelah aplikasi menampilkan nameserver, pasang pasangan itu di registrar. Tunggu zona Cloudflare **Active** lalu jalankan pemeriksaan lagi. Biarkan aplikasi membuat DNS Email Routing dan aturan catch-all. Jika memilih website + email, TLS dan probe web harus berhasil lebih dahulu.
3. Di [Compute → Email Service → Email Routing](https://dash.cloudflare.com/?to=/:account/email-service/routing), pilih **domain uji**, bukan domain utama platform. Periksa **Routing Rules → Catch-all rule**: status **Active**, aksi **Send to a Worker**, tujuan `tmail-inbound`. Aturan alamat spesifik aktif mendapat prioritas atas catch-all. Tidak perlu membuat satu aturan per alias. Jangan menimpa atau membuat ulang aturan yang dibuat aplikasi; namanya dipakai sebagai penanda kepemilikan saat domain dilepas.
4. **Onboard Domain → pilih zona → Done** adalah jalur manual Cloudflare, bukan langkah awal untuk domain yang akan dikelola aplikasi. Gunakan hanya sebagai pemulihan zona khusus yang sudah dibuat aplikasi dan aktif jika tahap aktivasi routing otomatis gagal. Periksa dulu kesalahan token dan konflik MX. Jika onboarding manual diperlukan, biarkan aplikasi yang membuat catch-all lewat tombol periksa ulang. Cloudflare dapat memerlukan waktu untuk propagasi DNS.
5. Setelah status `ready`, buat alias di inbox dan kirim pesan teks kecil dari luar. Cocokkan **Email Service → Activity log**, **Workers & Pages → tmail-inbound → Logs → Live** dan pesan di inbox. Jangan mencetak body email atau secret di log. Worker membaca penerima SMTP, bukan header `To:`.

| Gejala | Periksa dahulu |
| --- | --- |
| Verifikasi token gagal | Jenis token dan endpoint verifikasi, Account ID, batas IP serta masa aktif |
| Zona tidak bisa dibuat | Scope seluruh domain di akun yang tepat, izin Zone Edit, zona yang sudah ada, batas akun |
| Cloudflare menolak `/email/routing/dns` | **Zone Settings → Edit**, domain sudah Active, dan MX lama |
| Worker tidak muncul di pilihan | Akun yang sama, deployment produksi dan handler `email` pada modul |
| Worker `Webhook belum dikonfigurasi` atau HTTP 401 | Nama binding, URL HTTPS, nilai secret yang sama, restart aplikasi |
| `Recipient unavailable` | Lihat status POST di server. Worker menolak 400/403/404; periksa alias, domain aktif, status situs dan aturan WAF |
| Email belum masuk saat memilih keduanya | Cek progres `tls`, sertifikat dan `/api/platform/domain-probe` sebelum memeriksa MX |

Rujukan Cloudflare: [aktivasi routing](https://developers.cloudflare.com/email-service/get-started/route-emails/), [catch-all](https://developers.cloudflare.com/email-service/configuration/email-routing-addresses/#catch-all-rule), [log Worker](https://developers.cloudflare.com/workers/observability/logs/real-time-logs/).

### 3.6 Jadwalkan pemeriksaan domain

Jadwalkan **POST** setiap 5 menit dari scheduler privat. Ini berjalan terpisah dari Email Worker. Contoh perintah untuk shell Linux dengan `CRON_SECRET` tersedia di environment scheduler:

```sh
curl --fail-with-body -X POST https://layanan.id/api/platform/cron -H "Authorization: Bearer $CRON_SECRET"
```

Cek respons `processed` dan `failed`. Antrean memproses maksimal 10 item per panggilan; setelah 10 kegagalan gunakan pemeriksaan manual. Domain `ready` tidak dicek berkala oleh antrean: pantau delegasi NS, TLS, MX dan kesehatan pengiriman secara terpisah. Pantau juga ukuran database; belum ada kebijakan hapus otomatis untuk isi email.

## 4. Pelanggan dan tes penerimaan

1. Daftar di `/register`, pilih slug seperti `toko`, masuk lewat `/login` dan buka `https://toko.layanan.id/admin`. Satu pemilik mendapatkan satu website. Subdomain dapat segera diakses; inbox baru bisa menerima pesan setelah ada domain email aktif. Admin tetap menggunakan subdomain resmi. Gunakan host resmi juga untuk partner API dan kirim `X-API-Key`.
2. Dashboard → Domain → pilih website, email, atau keduanya. Gunakan **domain utama kosong** tanpa MX dan tanpa layanan sebelumnya. Pindah nameserver memutus record lama; jangan gunakan domain bisnis aktif. Simpan salinan DNS lama. Jika DNSSEC aktif, kelola pelepasan DS lama di registrar sebelum pindah dan pasang DS baru hanya setelah konfigurasi stabil.
3. Tambah TXT `_tmail` di DNS lama dengan nilai persis `tmail=<kode di dashboard>`. Periksa `nslookup -type=TXT _tmail.contoh.id`. Klik periksa. Setelah zona dibuat, ganti nameserver di registrar dengan pasangan yang ditampilkan. Jangan sekadar menambah record NS di DNS lama. Tunggu delegasi aktif dan periksa ulang. Jika zona sudah ada, operator harus memeriksa TXT, akun, riwayat dan ID zona; jangan mengadopsi zona lama secara otomatis.
4. Untuk web, cek CNAME apex proxied, sertifikat dan halaman publik. Untuk email, cek Email Routing → Catch-all → Send to Worker `tmail-inbound`, MX Cloudflare, lalu kirim dari luar ke alias baru. Verifikasi subjek dan detail pada inbox website yang tepat, PIN, penolakan alias partner dari halaman publik, serta penolakan API key di website lain. Website saja tidak menambahkan alamat email. Tanpa domain email, halaman menampilkan kondisi kosong.
5. Uji konsol dengan menangguhkan website percobaan, cek inbox ditolak, lalu aktifkan kembali. Uji perubahan paket sebelum menggunakannya untuk pelanggan. Penurunan paket tidak otomatis menghapus domain yang sudah ada.
6. Saat pelepasan domain, hentikan penerimaan dan koordinasikan pemindahan DNS di registrar. Hapus melalui dashboard untuk memutus aturan dan CNAME yang dibuat aplikasi. Operator perlu meninjau sisa MX/TXT, zona Cloudflare, sertifikat origin, serta data lama sebelum mengizinkan pemakaian ulang. Penghapusan domain bukan penghapusan pesan. Jangan menghapus zona yang masih menerima delegasi. Jika gagal di tengah proses, periksa `last_error` dan identitas zona sebelum mencoba lagi.
