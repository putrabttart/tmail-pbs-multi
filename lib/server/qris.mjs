import QRCode from 'qrcode';

// EMV merchant-presented QR: lengths are characters, CRC covers UTF-8 bytes including 6304.
export function crc16(text) {
  let crc=0xffff;
  for (const byte of Buffer.from(text,'utf8')) {
    crc^=byte<<8;
    for (let bit=0;bit<8;bit++) crc=((crc<<1)^((crc&0x8000)?0x1021:0))&0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4,'0');
}

function parse(text) {
  const chars=Array.from(text);
  const tags=new Map();
  for (let i=0;i<chars.length;) {
    const header=chars.slice(i,i+4).join('');
    const id=header.slice(0,2),size=Number(header.slice(2));
    i+=4;
    if (!/^\d{4}$/.test(header) || !size || i+size>chars.length || tags.has(id)) throw new Error('format');
    tags.set(id,chars.slice(i,i+size).join(''));
    i+=size;
  }
  return tags;
}

export function staticMerchant(text) {
  if (typeof text!=='string' || text.length>1200 || /[\x00-\x1f\x7f]/.test(text) || !/^000201/.test(text) ||
      !/6304[A-F0-9]{4}$/i.test(text) || crc16(text.slice(0,-4))!==text.slice(-4).toUpperCase()) throw new Error('crc');
  const tags=parse(text);
  if (tags.get('01')!=='11' || tags.get('53')!=='360' || tags.get('58')!=='ID' || !tags.get('59')?.trim() ||
      !tags.get('60') || !/^\d{4}$/.test(tags.get('52')) || !tags.has('51') || parse(tags.get('51')).get('00')!=='ID.CO.QRIS.WWW' ||
      ![...tags.keys()].some(id=>Number(id)>=26 && Number(id)<=45) || ['55','56','57'].some(id=>tags.has(id))) throw new Error('merchant');
  return tags.get('59').trim();
}

export function paymentPayload(text,total) {
  staticMerchant(text);
  if (!Number.isSafeInteger(total) || total<1) throw new Error('amount');
  let payload='';
  for (const [id,value] of parse(text)) {
    if (id==='63' || id==='54') continue;
    const field=id==='01'?'12':value;
    payload+=id+String(Array.from(field).length).padStart(2,'0')+field;
    if (id==='53') payload+='54'+String(String(total).length).padStart(2,'0')+total;
  }
  payload+='6304';
  return payload+crc16(payload);
}

export function renderQR(text,total) {
  return QRCode.toDataURL(paymentPayload(text,total),{width:600,margin:4,errorCorrectionLevel:'M'});
}
