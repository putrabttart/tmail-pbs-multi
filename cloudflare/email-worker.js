export default {
  async email(message,env) {
    if (!env.APP_WEBHOOK_URL?.startsWith('https://') || !env.WEBHOOK_SECRET) throw new Error('Webhook belum dikonfigurasi');
    if (message.rawSize>2500000) return message.setReject('Email exceeds 2.5 MB');
    const bytes = new Uint8Array(await new Response(message.raw).arrayBuffer());
    let binary='';
    for (let offset=0;offset<bytes.length;offset+=16384) binary+=String.fromCharCode(...bytes.subarray(offset,offset+16384));
    const response=await fetch(env.APP_WEBHOOK_URL,{
      method:'POST',redirect:'error',
      headers:{'Content-Type':'application/json','X-Webhook-Secret':env.WEBHOOK_SECRET},
      body:JSON.stringify({to:message.to,from:message.from,rawBase64:btoa(binary)})
    });
    if ([400,403,404].includes(response.status)) return message.setReject('Recipient unavailable');
    if (!response.ok) throw new Error(`Delivery failed: ${response.status}`);
  }
};
