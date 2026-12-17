'use strict';
const { stripDiacritics } = require('./util');
const i18n = require('./i18n');

// Text souhlasu, který klient vidí a odsouhlasí. Při jakékoli změně vznikne nová verze (core.consentText).
function consentText(b, lang) { return i18n.consentText(b, lang || b.lang || 'cs'); }

// Vlastní věta firmy: jedna krátká věta bez odkazů, e-mailů a řádkování. Povinné části zprávy zůstávají pevné.
function cleanLine(v) {
  const t = String(v || '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100);
  if (/https?:|www\.|@|\.(cz|com|sk|eu|net|org)\b|\d{9}/i.test(t)) return { error: 'Vlastní věta nesmí obsahovat odkaz, e-mail ani telefon.' };
  return { value: t || null };
}

// Vlastní znění první zprávy: bez odkazů/kontaktů a bez nabídky odměny (Google zakazuje odměňovat za recenze). Odkaz, označení obchodního sdělení a odhlášení doplníme vždy sami.
function cleanMessage(v) {
  const t = String(v || '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300);
  if (/https?:|www\.|@|\.(cz|com|sk|eu|net|org)\b|\d{9}/i.test(t)) return { error: 'Vlastní text nesmí obsahovat odkaz, e-mail ani telefon. Odkaz na Google doplníme sami.' };
  if (/slev[auyě]|odměn|dárek|dárk|bonus|voucher|kupón|výměnou|za recenzi.*zdarma|discount|reward|gift|free\b|prize|rabatt|belohnung|geschenk|gratis|nagrod|rabat|zniżk|prezent/i.test(t)) return { error: 'Za recenzi nesmíte nabízet slevu ani odměnu, Google to zakazuje.' };
  return { value: t || null };
}

// Texty jsou záměrně neutrální: každý zákazník dostane stejnou zprávu bez ohledu na dojem zaměstnance.
function render({ channel, kind, business, staffName, rateUrl, stopUrl, consentDate, lang }) {
  const L = i18n.LANGS.includes(lang) ? lang : (business.lang || 'cs'), t = i18n.M[L] || i18n.M.cs;
  const who = staffName ? t.at(staffName) : t.us;
  const low = (x) => (L === 'cs' || L === 'sk' ? x.charAt(0).toLowerCase() + x.slice(1) : x);
  let subject = null, text;
  const own = kind !== 'reminder' && business.custom_message ? business.custom_message : null;
  if (channel === 'sms') {
    text = own ? `${business.name}: ${own} ${rateUrl} ${t.ad}, ${t.unsub}: ${stopUrl}` : kind === 'reminder'
      ? `${business.name}: ${t.rem} ${low(t.q(who))} ${t.ten}: ${rateUrl} ${t.ad}, ${t.unsub}: ${stopUrl}`
      : `${business.name}: ${business.custom_line || t.thanks} ${t.q(who)} ${t.ten}: ${rateUrl} ${t.ad}, ${t.unsub}: ${stopUrl}`;
    if (business.strip_diacritics) text = stripDiacritics(text);
  } else {
    subject = own ? `${t.ad}: ${business.name}` : `${t.ad}: ${t.q(who)} – ${business.name}`;
    const line = business.custom_line ? business.custom_line.replace(/[.!?]+$/, '') + '.' : t.thanksMail + '.';
    text = own ? `${t.ad} ${t.from} ${business.name}\n\n${t.hello}\n\n${own}\n${rateUrl}\n\n${t.foot(consentDate, stopUrl)}` : `${t.ad} ${t.from} ${business.name}\n\n${t.hello}\n\n${line} ${t.body(who, rateUrl)}\n\n${t.foot(consentDate, stopUrl)}`;
  }
  return { subject, text };
}
module.exports = { render, consentText, cleanLine, cleanMessage };
