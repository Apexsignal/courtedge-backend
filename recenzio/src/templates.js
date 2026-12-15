'use strict';
const { stripDiacritics } = require('./util');

// Text souhlasu, který klient vidí a odsouhlasí. Při jakékoli změně vznikne nová verze (core.consentText).
function consentText(b) {
  const msgs = b.reminder_days > 0 ? 'nejvýše jednu zprávu a jednu připomínku' : 'jednu zprávu';
  return `Souhlasím, že mi ${b.name} pošle na uvedený kontakt (SMS nebo e-mail) ${msgs} s prosbou o hodnocení svých služeb. Jde o obchodní sdělení. ` +
    `Kontakt použije jen k tomuto účelu a nejpozději za ${b.retention_days} dní ho smaže. Souhlas mohu kdykoli odvolat odkazem v každé zprávě. ` +
    `Správcem osobních údajů je ${b.name}; zprávu technicky odesílá služba Plausio jako zpracovatel.`;
}

// Vlastní věta firmy: jedna krátká věta bez odkazů, e-mailů a řádkování. Povinné části zprávy zůstávají pevné.
function cleanLine(v) {
  const t = String(v || '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100);
  if (/https?:|www\.|@|\.(cz|com|sk|eu|net|org)\b|\d{9}/i.test(t)) return { error: 'Vlastní věta nesmí obsahovat odkaz, e-mail ani telefon.' };
  return { value: t || null };
}

// Texty jsou záměrně neutrální: každý zákazník dostane stejnou zprávu bez ohledu na dojem zaměstnance.
function render({ channel, kind, business, staffName, rateUrl, stopUrl, consentDate }) {
  const who = staffName ? `u ${staffName}` : 'u nás';
  let subject = null, text;
  if (channel === 'sms') {
    text = kind === 'reminder'
      ? `${business.name}: Jen krátká připomínka, jak jste byli spokojeni ${who}? 10 s: ${rateUrl} Obchodní sdělení, odhlásit: ${stopUrl}`
      : `${business.name}: ${business.custom_line || 'Děkujeme za návštěvu!'} Jak jste byli spokojeni ${who}? 10 s: ${rateUrl} Obchodní sdělení, odhlásit: ${stopUrl}`;
    if (business.strip_diacritics) text = stripDiacritics(text);
  } else {
    subject = `Obchodní sdělení: Jak jste byli spokojeni ${who}? – ${business.name}`;
    text = `Obchodní sdělení od ${business.name}\n\nDobrý den,\n\n${business.custom_line ? business.custom_line.replace(/[.!?]+$/, '') + '.' : 'děkujeme za návštěvu.'} Budeme rádi za vaše hodnocení ${who} – zabere jen 10 sekund:\n${rateUrl}\n\nVaše zpětná vazba nám pomáhá se zlepšovat a pomáhá i dalším zákazníkům s rozhodováním.\n\nZprávu posíláme na základě vašeho souhlasu${consentDate ? ' ze dne ' + consentDate : ''}; kontakt použijeme jen k tomuto účelu. Další zprávy nechcete? Odhlásit: ${stopUrl}`;
  }
  return { subject, text };
}
module.exports = { render, consentText, cleanLine };
