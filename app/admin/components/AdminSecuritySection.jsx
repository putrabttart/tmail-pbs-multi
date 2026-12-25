"use client";

import Link from 'next/link';
import { formatCompactDate } from '../admin-utils';

export default function AdminSecuritySection({ aliasRows, domains, stats }) {
  return (
    <div className="row g-4">
      <div className="col-12"><div className="admin-panel">Email masuk melalui Cloudflare Email Routing. Sesi admin berlaku delapan jam.</div></div>
      <div className="col-12 col-lg-6">
        <div className="admin-panel h-100">
          <h5 className="mb-3">Ringkasan Penyimpanan & Kesehatan</h5>
          <ul className="list-group list-group-flush">
            <li className="list-group-item d-flex justify-content-between px-0">
              <span className="text-muted">Mode Penyimpanan</span>
              <strong>{stats?.storage?.mode || '-'}</strong>
            </li>
            <li className="list-group-item d-flex justify-content-between px-0">
              <span className="text-muted">Total Domain</span>
              <strong>{domains.length}</strong>
            </li>
            <li className="list-group-item d-flex justify-content-between px-0">
              <span className="text-muted">Total Akses Alias</span>
              <strong>{stats?.totalHits ?? aliasRows.reduce((sum, row) => sum + (row.hits || 0), 0)}</strong>
            </li>
            <li className="list-group-item d-flex justify-content-between px-0">
              <span className="text-muted">Alias Terbaru</span>
              <strong>{formatCompactDate(stats?.lastAliasCreatedAt)}</strong>
            </li>
          </ul>
        </div>
      </div>
    </div>
  );
}
