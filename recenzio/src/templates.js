'use strict';
const { stripDiacritics } = require('./util');

// Texty jsou záměrně neutrální: každý zákazník dostane stejnou zprávu bez ohledu na dojem zaměstnance.
function render({ channel, kind, business, staffName, rateUrl, stopUrl }) {
  const who = staffName ? `u ${staffName}` : 'u nás';
  let subject = null, text;
  if (channel === 'sms') {
    text = kind === 'reminder'
      ? `${business.name}: Jen krátká připomínka, jak jste byli spokojeni ${who}? Zabere to 10 s: ${rateUrl} Odhlásit: ${stopUrl}`
      : `${business.name}: Děkujeme za návštěvu! Jak jste byli spokojeni ${who}? Ohodnoťte nás (10 s): ${rateUrl} Odhlásit: ${stopUrl}`;
    if (business.strip_diacritics) text = stripDiacritics(text);
  } else if (channel === 'whatsapp') {
    text = `Dobrý den, děkujeme za návštěvu ${business.name}. Jak jste byli spokojeni ${who}? Ohodnoťte nás prosím (10 s): ${rateUrl}\n\nPokud už zprávy nechcete: ${stopUrl}`;
    if (kind === 'reminder') text = 'Připomínka: ' + text;
  } else {
    subject = `Jak jste byli spokojeni ${who}? – ${business.name}`;
    text = `Dobrý den,\n\nděkujeme za návštěvu ${business.name}. Budeme rádi za vaše hodnocení ${who} – zabere jen 10 sekund:\n${rateUrl}\n\nVaše zpětná vazba nám pomáhá se zlepšovat a pomáhá i dalším zákazníkům s rozhodováním.\n\nTuto zprávu jsme vám poslali jednorázově po vaší návštěvě. Další zprávy nechcete? Odhlásit: ${stopUrl}`;
  }
  return { subject, text };
}
module.exports = { render };
