'use client';

import { useEffect } from 'react';
import { Brand } from '../Workspace';
import styles from './Landing.module.css';
import { durations, price, rupiah } from '@/lib/billing';

const benefits = [
  ['globe2', 'Website milik Anda', 'Pilih nama subdomain saat mendaftar. Gunakan alamat website itu untuk membuka inbox atau bagikan kepada tim.'],
  ['envelope-plus', 'Alias untuk setiap kebutuhan', 'Buat alamat berbeda untuk uji coba aplikasi atau pendaftaran layanan tanpa membagikan email pribadi Anda.'],
  ['inbox', 'Pesan mudah ditemukan', 'Buka inbox sesuai alias, baca pesan, dan salin kode verifikasi langsung dari browser.'],
];

function InboxPreview({domain}) {
  return <div className={styles.preview} aria-label="Contoh kotak masuk TMail">
    <div className={styles.orbit}/>
    <svg className={styles.flight} viewBox="0 0 560 450" aria-hidden="true">
      <path d="M18 288C-34 142 168 6 334 64C405 88 498 107 489 55C482 17 407 60 474 92L520 99" stroke="#55b7a3" strokeWidth="2" fill="none" strokeDasharray="6 7"/>
      <g transform="translate(480 33) rotate(12)"><path d="M0 31L70 0 50 61 29 46 17 56 17 38Z" fill="#007e6d"/><path d="M17 38L70 0 29 46 17 56Z" fill="#62d5bb"/></g>
      <path fill="#ffab48" d="M70 68l5 15 15 5-15 5-5 15-5-15-15-5 15-5zM476 365l5 15 15 5-15 5-5 15-5-15-15-5 15-5z"/>
    </svg>
    <div className={styles.window}>
      <div className={styles.bar}><span/><span/><span/><strong><i className="bi bi-lock-fill"/> ruang.{domain}</strong></div>
      <div className={styles.inbox}>
        <small>Alamat email Anda</small>
        <div className={styles.address}>demo@contoh.id <i className="bi bi-copy"/></div>
        <b>Kotak masuk</b>
        {['Verifikasi alamat email','Selamat datang di Ruang'].map((subject,i)=><div key={subject} className={styles.message}>
          <i className={`bi ${i?'bi-envelope-open':'bi-envelope-fill'}`}/>{subject}<small>{i?'09.38':'09.41'}</small>
        </div>)}
      </div>
    </div>
    <div className={styles.notice}><i className="bi bi-check-lg"/><div>Pesan baru diterima<small>Kode verifikasi <b>482 916</b></small></div></div>
  </div>;
}

export default function Landing({domain,paymentsReady}) {
  // Older confirmation emails can return to the site root instead of /login.
  useEffect(() => {
    const params = new URLSearchParams(window.location.hash.slice(1));
    if (params.has('confirm') || params.has('access_token') || params.has('error_code')) {
      window.location.replace(`/login${window.location.hash}`);
    }
  }, []);

  const steps = [
    ['Daftar dan pilih subdomain', `Gunakan email aktif untuk membuat akun. Pilih nama website, misalnya ruang.${domain}, lalu konfirmasikan akun lewat email.`],
    paymentsReady?['Bayar lewat QRIS', 'Setelah verifikasi email, masuk ke dashboard. Periksa durasi dan total tagihan, lalu pindai QRIS. Paket aktif setelah pembayaran terkonfirmasi.']:['Aktifkan langganan', 'Setelah verifikasi email, hubungi pengelola TMail untuk mengaktifkan paket yang dipilih.'],
    ['Hubungkan domain email', 'Buka menu Domain dan tambahkan domain khusus untuk email. Ikuti panduan DNS sampai domain aktif, lalu buka website Anda.'],
    ['Pilih alamat sementara', 'Ketik nama alias atau gunakan nama acak yang tersedia. Pilih domain yang sudah aktif untuk melengkapi alamat email.'],
    ['Salin alamat dan terima pesan', 'Klik “Salin Alamat” dan tempel di layanan yang Anda coba. Kembali ke inbox alias yang sama untuk membaca pesan atau menyalin kode verifikasi.'],
  ];
  return <div className={styles.page}>
    <header className={styles.wrap}>
      <Brand/>
      <nav aria-label="Menu utama"><a href="#fitur">Fitur</a><a href="#harga">Harga</a><a href="#panduan">Cara pakai</a><a href="#faq">FAQ</a></nav>
      <div className={styles.actions}><a href="/login">Masuk</a><a className="tm-primary" href="#harga">Pilih paket <i className="bi bi-arrow-up-right"/></a></div>
    </header>
    <main>
      <section className={styles.hero}>
        <div className={styles.wrap}>
          <div className={styles.copy}>
            <span className={styles.tag}><i className="bi bi-envelope-paper"/> Platform email sementara</span>
            <h1>Website email sementara <em>Anda sendiri.</em></h1>
            <p>Dengan TMail, Anda bisa membuat alias email, menerima kode verifikasi, dan membaca pesan di satu tempat tanpa memakai alamat email pribadi.</p>
            <div className={styles.actions}><a className="tm-primary" href="#harga">Lihat paket <i className="bi bi-arrow-right"/></a><a className="tm-secondary" href="#panduan"><i className="bi bi-book"/> Panduan penggunaan</a></div>
          </div>
          <InboxPreview domain={domain}/>
        </div>
      </section>
      <section className={`${styles.wrap} ${styles.features}`} id="fitur">
        <h2>Kenapa menggunakan TMail?</h2>
        <div>{benefits.map(([icon,title,text])=><article key={icon}><i className={`bi bi-${icon}`}/><h3>{title}</h3><p>{text}</p></article>)}</div>
      </section>
      <section className={`${styles.wrap} ${styles.pricing}`} id="harga">
        <h2>Pilih masa aktif TMail Pro</h2>
        <p>Rp50.000 per bulan. Semua durasi mendapatkan fitur yang sama.</p>
        <div>{durations.map((months,index)=><article key={months}>
          <h3>{months} bulan</h3><strong>{rupiah(price(months))}</strong>
          <p>{['Coba satu bulan untuk proyek baru.','Kelola inbox selama satu kuartal.','Cukup dua kali bayar dalam setahun.'][index]}</p>
          <ul>{['Satu website dengan subdomain sendiri','Hingga 25 domain khusus','Inbox, alias, dan perlindungan PIN','Kunci API untuk integrasi'].map(text=><li key={text}><i className="bi bi-check-lg"/>{text}</li>)}</ul>
          <a className={months===3?'tm-primary':'tm-secondary'} href={`/register?bulan=${months}`}>Pilih {months} bulan <i className="bi bi-arrow-right"/></a>
        </article>)}</div>
        <p>{paymentsReady?'Bayar sekali lewat QRIS setelah verifikasi email. Biaya transaksi, jika ada, ditampilkan sebelum pembayaran.':'Pembayaran QRIS belum tersedia. Aktivasi dilakukan secara manual oleh pengelola TMail.'} Tidak ada debit otomatis. Domain email disediakan sendiri.</p>
      </section>
      <section className={`${styles.wrap} ${styles.guide}`} id="panduan">
        <div><h2>Cara menggunakan TMail</h2><p>Dari membuat website hingga membaca pesan pertama.</p><a href="#harga" className="tm-primary">Pilih paket <i className="bi bi-arrow-right"/></a></div>
        <ol>{steps.map(([title,text],index)=><li key={title}><span>{index+1}</span><div><h3>{title}</h3><p>{text}</p></div></li>)}</ol>
      </section>
      <section className={`${styles.wrap} ${styles.faq}`} id="faq">
        <h2>Pertanyaan umum</h2>
        <details><summary>Apa yang terjadi jika masa aktif habis?</summary><p>Inbox, penerimaan email, dan API berhenti sampai Anda memperpanjang lewat menu Langganan. Pesan yang dikirim saat layanan berhenti tidak diterima. Jika diperpanjang lebih awal, masa aktif baru ditambahkan ke sisa masa aktif Anda.</p></details>
        <details><summary>Apa itu alias email?</summary><p>Alias adalah alamat email tambahan untuk menerima pesan. Misalnya, gunakan satu alias untuk menguji pendaftaran dan alias lain untuk mencoba buletin. Setiap alamat memiliki inbox tersendiri.</p></details>
        <details><summary>Apakah saya harus punya domain sendiri?</summary><p>Website Anda mendapat subdomain {domain} saat mendaftar. Untuk menerima email, tambahkan domain email di menu Domain pada dashboard, lalu ikuti petunjuk verifikasi DNS sampai aktif.</p></details>
        <details><summary>Siapa yang bisa membaca pesan saya?</summary><p>Orang yang mengetahui alamat alias dapat membuka inbox publiknya jika alias tidak dilindungi PIN. Gunakan PIN untuk membatasi akses. Hindari email sementara untuk perbankan, pemulihan akun, atau pesan sensitif.</p></details>
      </section>
    </main>
    <footer className={styles.wrap}><Brand/><a href="#">Kembali ke atas <i className="bi bi-arrow-up"/></a></footer>
  </div>;
}
