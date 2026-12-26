export const states = {pending:'Menunggu pembayaran',paid:'Lunas',expired:'Kedaluwarsa',failed:'Gagal'};
export const paymentMethods = {static:'QRIS Statis',tokopay:'QRIS Tokopay'};
export const rupiah = value => `Rp${Number(value).toLocaleString('id-ID')}`;
export const dateWIB = value => new Date(value).toLocaleString('id-ID',{
  day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',timeZone:'Asia/Jakarta'
})+' WIB';

export function hasAccess(subscription) {
  return subscription.status!=='expired' && (!subscription.period_end || Date.parse(subscription.period_end)>Date.now());
}
