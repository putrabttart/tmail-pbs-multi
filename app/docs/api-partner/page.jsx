import Link from 'next/link';
import { Brand } from '@/apps/Workspace';

export const metadata = {
  title: 'Dokumentasi API Partner | Emailqu.ID',
  description: 'Dokumentasi publik API Partner Emailqu.ID.'
};

const endpoints = [
  {
    method: 'POST',
    path: '/api/v1/partner/aliases',
    summary: 'Buat alias email baru untuk API key yang sedang aktif.'
  },
  {
    method: 'GET',
    path: '/api/v1/partner/messages?alias=nama@domain.com',
    summary: 'Ambil daftar pesan untuk alias yang dimiliki API key.'
  },
  {
    method: 'GET',
    path: '/api/v1/partner/messages/:id?alias=nama@domain.com',
    summary: 'Ambil detail satu pesan untuk alias yang dimiliki API key.'
  },
  {
    method: 'GET',
    path: '/api/v1/partner/otp?alias=nama@domain.com&waitSeconds=20',
    summary: 'Polling OTP terbaru untuk alias tertentu.'
  },
  {
    method: 'GET',
    path: '/api/v1/partner/health',
    summary: 'Cek status API key, scope, dan rate limit yang tersisa.'
  }
];

const scopes = [
  {
    name: 'alias:create',
    description: 'Mengizinkan create alias baru melalui endpoint /aliases.'
  },
  {
    name: 'messages:read',
    description: 'Mengizinkan baca daftar pesan dan detail pesan.'
  },
  {
    name: 'otp:read',
    description: 'Mengizinkan polling OTP terbaru dari pesan alias.'
  }
];

export default function PartnerApiDocsPage() {
  return (
    <div className="partner-docs-shell tm-inbox">
      <style>{`
        .partner-docs-shell {
          min-height: 100vh;
          background: var(--wash);
          color: var(--ink);
        }
        .partner-docs-hero {
          background: var(--mint);
          padding: 2.75rem 0;
        }
        .partner-docs-badge {
          display: inline-flex;
          align-items: center;
          gap: 0.45rem;
          padding: 0.45rem 0.8rem;
          border-radius: 999px;
          background: white;
          border: 1px solid var(--line);
          color: var(--accent);
          font-size: 0.8rem;
          font-weight: 700;
          letter-spacing: 0.03em;
        }
        .partner-docs-title {
          font-size: clamp(2rem, 4vw, 3.25rem);
          font-weight: 800;
          line-height: 1.02;
          letter-spacing: -0.04em;
          margin: 1rem 0 1rem;
        }
        .partner-docs-lead {
          max-width: 720px;
          color: var(--quiet);
          font-size: 1.02rem;
          line-height: 1.7;
          margin: 0;
        }
        .partner-docs-grid {
          padding: 1.75rem 0 2rem;
        }
        .partner-docs-section {
          background: #fff;
          border: 1px solid var(--line);
          border-radius: 14px;
          padding: 1.5rem;
          margin-bottom: 1.25rem;
        }
        .partner-docs-section h2,
        .partner-docs-section h3 {
          letter-spacing: -0.02em;
        }
        .partner-docs-code {
          background: #0b1220;
          color: #e2e8f0;
          border-radius: 18px;
          padding: 1rem 1.1rem;
          overflow-x: auto;
          font-size: 0.88rem;
          line-height: 1.7;
          margin: 0;
        }
        .partner-docs-table {
          border: 1px solid rgba(15,23,42,0.08);
          border-radius: 18px;
          overflow: hidden;
        }
        .partner-docs-table .table {
          margin-bottom: 0;
        }
        .partner-docs-table .table th {
          background: #f8fafc;
          color: #475569;
          font-size: 0.78rem;
          text-transform: uppercase;
          letter-spacing: 0.08em;
        }
        .partner-docs-table .table td,
        .partner-docs-table .table th {
          vertical-align: top;
          padding: 0.95rem 1rem;
        }
        .partner-docs-kicker {
          color: #64748b;
          font-size: 0.8rem;
          text-transform: uppercase;
          letter-spacing: 0.12em;
          font-weight: 800;
          margin-bottom: 0.5rem;
        }
        .partner-docs-callout {
          border-radius: 18px;
          padding: 1rem 1rem;
          background: white;
          border: 1px solid var(--line);
        }
        .partner-docs-list li + li {
          margin-top: 0.55rem;
        }
        .partner-docs-index a {
          color: var(--accent);
          text-decoration: none;
        }
        .partner-docs-index a:hover {
          text-decoration: underline;
        }
        @media (max-width: 767.98px) {
          .partner-docs-section {
            padding: 1.1rem;
          }
        }
      `}</style>

      <header className="tm-bar">
        <Brand />
        <Link href="/admin" className="tm-secondary"><i className="bi bi-grid" aria-hidden="true" /> Dashboard</Link>
      </header>
      <main>
      <section className="partner-docs-hero">
        <div className="container-xl">
          <div className="row align-items-center g-4">
            <div className="col-12 col-lg-8">
              <p className="partner-docs-badge mb-3">
                <i className="bi bi-key" />
                Emailqu.ID API Partner · v1
              </p>
              <h1 className="partner-docs-title">Dokumentasi API Partner</h1>
              <p className="partner-docs-lead">
                Halaman ini menjelaskan cara memakai Partner API untuk membuat alias email sementara,
                membaca pesan milik alias tersebut, dan mengambil OTP. Halaman ini publik dan tidak
                memerlukan login admin.
              </p>
            </div>
            <div className="col-12 col-lg-4">
              <nav className="partner-docs-callout partner-docs-index" aria-label="Daftar isi">
                <h2 className="h6 fw-bold mb-2">Di halaman ini</h2>
                <ul className="mb-0 ps-3 small">
                  <li><a href="#autentikasi">Autentikasi</a></li>
                  <li><a href="#hak-akses">Hak akses</a></li>
                  <li><a href="#endpoint">Daftar endpoint</a></li>
                  <li><a href="#alur">Alur integrasi</a></li>
                  <li><a href="#contoh">Contoh kode</a></li>
                </ul>
              </nav>
            </div>
          </div>
        </div>
      </section>

      <section className="partner-docs-grid">
        <div className="container-xl">
          <div className="row g-4">
            <div className="col-12 col-lg-8">
              <div className="partner-docs-section" id="autentikasi">
                <div className="partner-docs-kicker">1. Autentikasi</div>
                <h2 className="h4 mb-3">Header API Key</h2>
                <p className="mb-3">
                  Semua request ke endpoint partner harus menyertakan API key pada header berikut:
                </p>
                <pre className="partner-docs-code mb-3"><code>{`x-api-key: tpk_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx`}</code></pre>
                <ul className="partner-docs-list mb-0">
                  <li>API key hanya ditampilkan sekali saat dibuat atau di-rotate.</li>
                  <li>Jika key kadaluarsa atau dicabut, semua request akan ditolak.</li>
                  <li>Beberapa key bisa dibatasi berdasarkan domain, IP, scope, dan rate limit.</li>
                  <li>Jika field <code>domain</code> tidak dikirim saat create alias, server akan memilih domain aktif yang diizinkan oleh API key.</li>
                  <li>Untuk integrasi API key, gunakan endpoint <code>/api/v1/partner/*</code>, bukan endpoint publik lama <code>/api/aliases</code>.</li>
                </ul>
              </div>

              <div className="partner-docs-section" id="hak-akses">
                <div className="partner-docs-kicker">2. Scope</div>
                <h2 className="h4 mb-3">Hak akses yang tersedia</h2>
                <div className="row g-3">
                  {scopes.map((scope) => (
                    <div className="col-12 col-md-4" key={scope.name}>
                      <div className="h-100 p-3 rounded-4 border bg-light">
                        <div className="fw-bold mb-1"><code>{scope.name}</code></div>
                        <p className="small text-secondary mb-0">{scope.description}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="partner-docs-section" id="endpoint">
                <div className="partner-docs-kicker">3. Endpoint</div>
                <h2 className="h4 mb-3">Daftar endpoint partner</h2>
                <div className="partner-docs-table">
                  <div className="table-responsive" role="region" tabIndex={0} aria-label="Daftar endpoint API Partner">
                    <table className="table table-hover align-middle">
                      <thead>
                        <tr>
                          <th style={{ width: '120px' }}>Method</th>
                          <th>Path</th>
                          <th>Fungsi</th>
                        </tr>
                      </thead>
                      <tbody>
                        {endpoints.map((item) => (
                          <tr key={`${item.method}-${item.path}`}>
                            <td><span className="badge text-bg-dark">{item.method}</span></td>
                            <td><code>{item.path}</code></td>
                            <td>{item.summary}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>

              <div className="partner-docs-section" id="alur">
                <div className="partner-docs-kicker">4. Alur Pakai</div>
                <h2 className="h4 mb-3">Flow integrasi yang disarankan</h2>
                <ol className="mb-0 partner-docs-list ps-3">
                  <li>Admin membuat API key dari dashboard admin.</li>
                  <li>Partner memanggil endpoint create alias untuk membuat alamat email sementara.</li>
                  <li>Partner memanggil endpoint messages untuk membaca inbox alias tersebut.</li>
                  <li>Jika email berisi OTP, partner memanggil endpoint otp dan menunggu sampai kode ditemukan.</li>
                </ol>
              </div>

              <div className="partner-docs-section" id="contoh">
                <div className="partner-docs-kicker">5. Contoh Integrasi</div>
                <h2 className="h4 mb-3">Contoh di beberapa bahasa umum</h2>
                <div className="row g-3">
                  <div className="col-12 col-xl-6">
                    <div className="p-3 rounded-4 border bg-light h-100">
                      <div className="fw-bold mb-2">JavaScript / Node.js</div>
                      <pre className="partner-docs-code mb-0" style={{ fontSize: '0.8rem' }}><code>{`const res = await fetch('https://your-domain.com/api/v1/partner/aliases', {
  method: 'POST',
  headers: {
        'x-api-key': process.env.EMAILQU_API_KEY,
    'content-type': 'application/json'
  },
  body: JSON.stringify({
    localPart: 'demo123',
    ttlMinutes: 60,
    reference: 'order-001'
  })
});

const data = await res.json();`}</code></pre>
                    </div>
                  </div>
                  <div className="col-12 col-xl-6">
                    <div className="p-3 rounded-4 border bg-light h-100">
                      <div className="fw-bold mb-2">Python</div>
                      <pre className="partner-docs-code mb-0" style={{ fontSize: '0.8rem' }}><code>{`import requests

res = requests.post(
    'https://your-domain.com/api/v1/partner/aliases',
    headers={'x-api-key': 'tpk_xxx'},
    json={'localPart': 'demo123', 'ttlMinutes': 60}
)
data = res.json()`}</code></pre>
                    </div>
                  </div>
                  <div className="col-12 col-xl-6">
                    <div className="p-3 rounded-4 border bg-light h-100">
                      <div className="fw-bold mb-2">PHP</div>
                      <pre className="partner-docs-code mb-0" style={{ fontSize: '0.8rem' }}><code>{String.raw`$client = new \GuzzleHttp\Client();
$res = $client->post('https://your-domain.com/api/v1/partner/aliases', [
  'headers' => ['x-api-key' => 'tpk_xxx'],
  'json' => ['localPart' => 'demo123', 'ttlMinutes' => 60],
]);
$data = json_decode((string) $res->getBody(), true);`}</code></pre>
                    </div>
                  </div>
                  <div className="col-12 col-xl-6">
                    <div className="p-3 rounded-4 border bg-light h-100">
                      <div className="fw-bold mb-2">Go</div>
                      <pre className="partner-docs-code mb-0" style={{ fontSize: '0.8rem' }}><code>{`req, _ := http.NewRequest(http.MethodPost, "https://your-domain.com/api/v1/partner/aliases", strings.NewReader(body))
req.Header.Set("x-api-key", os.Getenv("EMAILQU_API_KEY"))
req.Header.Set("content-type", "application/json")

resp, _ := http.DefaultClient.Do(req)
defer resp.Body.Close()`}</code></pre>
                    </div>
                  </div>
                </div>
              </div>

              <div className="partner-docs-section">
                <div className="partner-docs-kicker">6. Benar vs Salah</div>
                <h2 className="h4 mb-3">Cara pakai yang disarankan</h2>
                <div className="row g-3">
                  <div className="col-12 col-lg-6">
                    <div className="p-3 rounded-4 border border-success bg-success-subtle h-100">
                      <div className="fw-bold text-success mb-2">Benar</div>
                      <ul className="mb-0 ps-3 small">
                        <li>Kirim hanya <code>localPart</code> saat domain tidak perlu dipaksa.</li>
                        <li>Biarkan server memilih domain aktif jika key tidak dibatasi domain.</li>
                        <li>Cek endpoint <code>/health</code> saat integrasi baru.</li>
                        <li>Gunakan alias yang sudah dikembalikan oleh server untuk request berikutnya.</li>
                      </ul>
                    </div>
                  </div>
                  <div className="col-12 col-lg-6">
                    <div className="p-3 rounded-4 border border-danger bg-danger-subtle h-100">
                      <div className="fw-bold text-danger mb-2">Salah</div>
                      <ul className="mb-0 ps-3 small">
                        <li>Mengirim <code>address</code> penuh dengan domain yang tidak aktif.</li>
                        <li>Mengubah domain sendiri tanpa memastikan domain itu aktif di Emailqu.ID.</li>
                        <li>Menganggap semua domain bebas jika API key dibatasi domain.</li>
                        <li>Menebak format OTP tanpa membaca response dari server.</li>
                      </ul>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="col-12 col-lg-4">
              <div className="partner-docs-section">
                <div className="partner-docs-kicker">Contoh 1</div>
                <h3 className="h5 mb-3">Buat alias</h3>
                 <pre className="partner-docs-code"><code>{String.raw`curl -X POST https://your-domain.com/api/v1/partner/aliases \
  -H "x-api-key: tpk_xxx" \
  -H "content-type: application/json" \
  -d '{
    "localPart": "demo123",
    "ttlMinutes": 60,
    "reference": "partner-order-001"
  }'`}</code></pre>
                <p className="small text-secondary mb-0">
                  Kalau domain tidak perlu dipaksa, jangan kirim field <code>domain</code>. Server akan memilih domain aktif yang cocok untuk API key.
                </p>
              </div>

              <div className="partner-docs-section">
                <div className="partner-docs-kicker">Contoh 2</div>
                <h3 className="h5 mb-3">Ambil OTP</h3>
                        <pre className="partner-docs-code"><code>{`GET /api/v1/partner/otp?alias=demo123@contoh.id&waitSeconds=20`}</code></pre>
                <p className="small text-secondary mb-0">
                  Parameter <code>waitSeconds</code> bersifat opsional. Jika diisi, API akan polling sampai kode ditemukan atau batas waktu habis.
                </p>
              </div>

              <div className="partner-docs-section">
                <div className="partner-docs-kicker">Catatan Penting</div>
                <ul className="mb-0 ps-3 partner-docs-list">
                  <li>Endpoint messages dan otp hanya bisa membaca alias yang dimiliki API key tersebut.</li>
                  <li>Rate limit dihitung per API key.</li>
                  <li>Gunakan scope sekecil mungkin untuk kebutuhan integrasi.</li>
                  <li>Rotasi API key lama setelah key baru aktif.</li>
                </ul>
              </div>

              <div className="partner-docs-section">
                <div className="partner-docs-kicker">Contoh Respons</div>
                <h3 className="h5 mb-3">Health check</h3>
                <pre className="partner-docs-code"><code>{`{
  "ok": true,
  "partnerApiEnabled": true,
  "rateLimit": {
    "limitPerMin": 60,
    "remaining": 58,
    "resetAt": "2026-04-21T10:30:00.000Z"
  }
}`}</code></pre>
              </div>
            </div>
          </div>
        </div>
      </section>
      </main>
      <footer className="tm-foot"><span>© {new Date().getFullYear()} Emailqu.ID</span><span>Dokumentasi API Partner</span></footer>
    </div>
  );
}
