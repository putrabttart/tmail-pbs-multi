export const durations = [1,3,6];
export const states = {pending:'Menunggu pembayaran',paid:'Lunas',expired:'Kedaluwarsa',failed:'Gagal'};
export const price = months => months * 50000;
export const rupiah = value => `Rp${Number(value).toLocaleString('id-ID')}`;
export const dateWIB = value => new Date(value).toLocaleString('id-ID',{
  day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',timeZone:'Asia/Jakarta'
})+' WIB';

export function hasAccess(subscription) {
  return subscription.status!=='expired' && (!subscription.period_end || Date.parse(subscription.period_end)>Date.now());
}
