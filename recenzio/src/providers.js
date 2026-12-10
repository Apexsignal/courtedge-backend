'use strict';
// Odesílání zpráv. PROVIDER_MODE=dry-run (výchozí) nic neodesílá, jen vrací falešné ID.
// live: SMS + WhatsApp přes Twilio REST API, e-mail přes Resend REST API.
// POZOR: live větve zatím nebyly ověřeny proti skutečným účtům (bez klíčů) – otestovat v sandboxu.

const mode = () => (process.env.PROVIDER_MODE || 'dry-run');
const outbox = []; // pro testy
async function post(url, opts) {
  const r = await fetch(url, opts);
  const body = await r.text();
  if (!r.ok) throw new Error(`${r.status} ${body.slice(0, 300)}`);
  try { return JSON.parse(body); } catch { return {}; }
}

async function send({ channel, to, text, subject, business, vars }) {
  if (mode() !== 'live') {
    const id = 'dry-' + Math.random().toString(36).slice(2, 10);
    outbox.push({ channel, to, text, subject, id });
    console.log(`[dry-run ${channel}] -> ${to}\n${subject ? 'Předmět: ' + subject + '\n' : ''}${text}\n`);
    return { id };
  }
  const e = process.env;
  if (channel === 'sms' || channel === 'whatsapp') {
    const auth = 'Basic ' + Buffer.from(`${e.TWILIO_ACCOUNT_SID}:${e.TWILIO_AUTH_TOKEN}`).toString('base64');
    const form = new URLSearchParams();
    if (channel === 'sms') {
      form.set('To', to);
      form.set('From', business.sms_sender || e.TWILIO_SMS_FROM);
      form.set('Body', text);
    } else {
      form.set('To', 'whatsapp:' + to);
      form.set('From', 'whatsapp:' + e.TWILIO_WHATSAPP_FROM);
      if (e.TWILIO_WA_CONTENT_SID) {
        form.set('ContentSid', e.TWILIO_WA_CONTENT_SID);
        form.set('ContentVariables', JSON.stringify({ 1: business.name, 2: vars.staffName || '', 3: vars.rateUrl }));
      } else form.set('Body', text);
    }
    const r = await post(`https://api.twilio.com/2010-04-01/Accounts/${e.TWILIO_ACCOUNT_SID}/Messages.json`, {
      method: 'POST', headers: { Authorization: auth, 'Content-Type': 'application/x-www-form-urlencoded' }, body: form,
    });
    return { id: r.sid };
  }
  if (channel === 'email') {
    const r = await post('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + e.RESEND_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: e.MAIL_FROM, to: [to], subject, text }),
    });
    return { id: r.id };
  }
  throw new Error('Neznámý kanál: ' + channel);
}
module.exports = { send, outbox };
