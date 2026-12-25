# Email pendaftaran TMail melalui Resend

Supabase Auth membuat dan memverifikasi tautan sekali pakai. Resend mengirim email melalui SMTP. Railway tidak memerlukan API key Resend. Cloudflare Email Routing tetap menerima pesan untuk kotak masuk sementara.

## 1. Verifikasi domain pengirim

1. Di [Resend → Domains](https://resend.com/domains), pilih **Add Domain**, masukkan `auth.selebungms.my.id`, pilih region yang tersedia, lalu aktifkan **Sending** saja. Matikan **Open Tracking** dan **Click Tracking** agar tautan konfirmasi tidak ditulis ulang.
2. Di Cloudflare, pilih zona `selebungms.my.id` → **DNS → Records → Add record**. Salin **semua** record wajib dari halaman domain Resend, termasuk prioritas MX. Gunakan nilai dari dashboard, bukan contoh dari akun lain. Jika Resend menawarkan pemasangan otomatis, periksa perubahan sebelum menyetujui dan jangan tambahkan duplikat secara manual.

   | Jenis | Contoh nama relatif di zona `selebungms.my.id` | Isi |
   | --- | --- | --- |
   | TXT (DKIM) | `resend._domainkey.auth` | Kunci publik yang diberikan Resend |
   | MX (umpan balik pengiriman) | `send.auth` | Host dan prioritas dari Resend |
   | TXT (SPF) | `send.auth` | Nilai SPF dari Resend |
   | TXT (DMARC, opsional) | `_dmarc.auth` | `v=DMARC1; p=none;` bila belum ada kebijakan yang ingin dipertahankan |

   Nama di atas memakai konfigurasi standar. Jika Resend menampilkan nama lain, ikuti dashboard. Pastikan akhiran domain tidak terduplikasi, TTL **Auto**, dan record pengiriman **DNS only** jika tersedia opsi proxy. Jangan ubah MX di `@`, wildcard `*`, nameserver, atau zona `pbsdigital.my.id`. Jangan membuat dua TXT SPF pada nama yang sama.
3. Klik **Verify DNS Records** atau **I've added the records** di Resend. Tunggu status **Verified** sebelum mengganti SMTP. Tidak perlu menambahkan subdomain ini sebagai domain pelanggan di TMail.

## 2. Hubungkan SMTP ke Supabase produksi

Di [Resend → API Keys](https://resend.com/api-keys), buat key `tmail-supabase-production` dengan izin **Sending access** khusus `auth.selebungms.my.id`. Simpan di pengelola kata sandi. Masukkan hanya ke kolom password SMTP Supabase, bukan chat, Git, atau variabel `NEXT_PUBLIC_*`.

Di [Supabase → Authentication → SMTP Settings](https://supabase.com/dashboard/project/vhwzvcnuttfplgvvidya/auth/smtp), aktifkan **Enable Custom SMTP** dan simpan:

| Kolom | Nilai |
| --- | --- |
| Sender email | `no-reply@auth.selebungms.my.id` |
| Sender name | `TMail` |
| Host | `smtp.resend.com` |
| Port | `587` (STARTTLS) |
| Minimum interval per user | `60` detik |
| Username | `resend` |
| Password | API key Resend yang baru dibuat, tanpa awalan `Bearer` |

Di **Authentication → Rate Limits**, cek batas pengiriman email setelah SMTP disimpan. Mulai dengan **30 email/jam** untuk seluruh proyek jika sesuai dengan kuota Resend. Kuota penyedia dan batas Supabase berlaku bersamaan. Konfigurasi `supabase/config.toml` untuk pengembangan lokal tidak mengubah dashboard produksi. Biarkan blok SMTP lokal dikomentari agar tes lokal tidak mengirim email sungguhan.

## 3. Atur tautan dan template

- **Authentication → Sign In / Providers → Email**: aktifkan email/password, pendaftaran pengguna baru dan **Confirm email**.
- **Authentication → URL Configuration**: Site URL `https://selebungms.my.id`, Redirect URLs `https://selebungms.my.id/login` dan `https://selebungms.my.id/`. Jangan gunakan wildcard website pelanggan. Jika ada aplikasi lain dalam proyek Supabase ini, pertahankan URL mereka yang masih diperlukan.
- **Authentication → Email Templates → Confirm signup**: subjek `Konfirmasi alamat email Anda untuk TMail`, isi **Body** dengan seluruh [HTML konfirmasi](../supabase/templates/confirmation.html), lalu simpan. Pertahankan `{{ .TokenHash }}` dan `#confirm=` persis seperti di file. Template dipasang di Supabase, bukan Resend. Bila memakai domain platform selain `selebungms.my.id`, ubah ketiga URL di HTML agar sesuai dengan host login.

## 4. Uji produksi

1. Daftar di `https://selebungms.my.id/register` dengan email eksternal milik sendiri yang belum terdaftar dan subdomain baru. Jika akun sudah ada tetapi belum dikonfirmasi, masuk dengan email dan kata sandi yang sama lalu pilih **Kirim ulang email**.
2. Cek **Resend → Emails**. `Delivered` berarti server penerima menerima pesan. Periksa juga spam dan tab promosi. Jika tidak ada entri, periksa **Supabase → Authentication → Logs** untuk batas pengiriman atau kesalahan autentikasi SMTP. Jangan membagikan token, tautan lengkap, atau API key.
3. Buka tombol **Konfirmasi email saya**, pastikan host `selebungms.my.id/login`, pilih **Konfirmasi dan masuk**, lalu **Buka dashboard**. Periksa subdomain dan status konfirmasi di **Authentication → Users**.
4. Uji kirim ulang sebelum mengonfirmasi akun uji berikutnya. Gunakan tautan terbaru. Batas 60 detik per pengguna berbeda dari kuota per jam proyek. Bila masih menerima HTTP 429, cek kode `over_email_send_rate_limit` (kuota email) atau `over_request_rate_limit` (frekuensi permintaan). Bila SMTP ditolak, periksa izin key, status verifikasi domain dan kecocokan alamat pengirim.

Referensi: [Resend untuk Supabase](https://resend.com/docs/send-with-supabase-smtp), [SMTP Resend](https://resend.com/docs/send-with-smtp), [batas Supabase Auth](https://supabase.com/docs/guides/auth/rate-limits).
