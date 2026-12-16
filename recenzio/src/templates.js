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

// Texty jsou záměrně neutrální: každý zákazník dostane stejnou zprávu bez ohledu na dojem zaměstnance.
function render({ channel, kind, business, staffName, rateUrl, stopUrl, consentDate, lang }) {
  const L = i18n.LANGS.includes(lang) ? lang : (business.lang || 'cs'), t = i18n.M[L] || i18n.M.cs;
  const who = staffName ? t.at(staffName) : t.us;
  const low = (x) => (L === 'cs' || L === 'sk' ? x.charAt(0).toLowerCase() + x.slice(1) : x);
  let subject = null, text;
  if (channel === 'sms') {
    text = kind === 'reminder'
      ? `${business.name}: ${t.rem} ${low(t.q(who))} ${t.ten}: ${rateUrl} ${t.ad}, ${t.unsub}: ${stopUrl}`
      : `${business.name}: ${business.custom_line || t.thanks} ${t.q(who)} ${t.ten}: ${rateUrl} ${t.ad}, ${t.unsub}: ${stopUrl}`;
    if (business.strip_diacritics) text = stripDiacritics(text);
  } else {
    subject = `${t.ad}: ${t.q(who)} – ${business.name}`;
    const line = business.custom_line ? business.custom_line.replace(/[.!?]+$/, '') + '.' : t.thanksMail + '.';
    text = `${t.ad} ${t.from} ${business.name}\n\n${t.hello}\n\n${line} ${t.body(who, rateUrl)}\n\n${t.foot(consentDate, stopUrl)}`;
  }
  return { subject, text };
}
module.exports = { render, consentText, cleanLine };
