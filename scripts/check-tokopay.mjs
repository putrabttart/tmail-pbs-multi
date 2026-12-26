import { configured, MerchantAccessError, verifyMerchant } from '../lib/server/tokopay.mjs';

if (!configured()) {
  console.error('Merchant ID atau Secret Key belum diatur.');
  process.exitCode=1;
} else {
  try {
    await verifyMerchant();
    console.log('Tokopay menerima kredensial merchant.');
  } catch (error) {
    console.error(error instanceof MerchantAccessError
      ? 'Tokopay menolak akses. Periksa pasangan Merchant ID dan Secret Key serta pembatasan akses API.'
      : 'Verifikasi merchant belum berhasil. Periksa koneksi dan ketersediaan API Tokopay.');
    process.exitCode=1;
  }
}
