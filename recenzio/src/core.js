'use strict';
const db = require('./db');
const providers = require('./providers');
const { render, consentText: renderConsent } = require('./templates');
const i18n = require('./i18n');
const { token, longKey, normalizeContact, hashContact, parseGoogleTarget, placeIdOf } = require('./util');

const BASE_URL = () => (process.env.BASE_URL || 'http://localhost:3000').replace(/\/$/, '');
const MIN = 60 * 1000, DAY = 24 * 60 * MIN;
const now = () => Date.now();

// Kolik kontaktů měsíčně zahrnuje tarif (připomínky se nepočítají zvlášť).
const PLANS = {
  trial:    { label: 'Zkušební (7 dní)', price: 0, contacts: 30, sms: 45, staff: null, channels: ['sms', 'email'], total: true },
  start:    { label: 'Start',    price: 1290, contacts: 100, sms: 150, staff: 3, channels: ['sms', 'email'] },
  standard: { label: 'Standard', price: 2190, contacts: 300, sms: 450, staff: null, channels: ['sms', 'email'] },
  pro:      { label: 'Pro',      price: 3290, contacts: 600, sms: 900, staff: null, channels: ['sms', 'email'] },
};

function createBusiness({ name, place_id = null, channel = 'sms', plan = 'start', owner_email = null, staff = [], review_target = 'business', use_staff }) {
  const r = db.prepare(`INSERT INTO businesses (name, place_id, channel, plan, owner_email, admin_key, staff_key, public_key, created_at, delay_minutes)
    VALUES (?,?,?,?,?,?,?,?,?,10)`).run(name, place_id, channel, plan, owner_email, longKey(), longKey(), token(8), now());
  const id = Number(r.lastInsertRowid);
  if (['business', 'person', 'choice'].includes(review_target)) db.prepare('UPDATE businesses SET review_target=? WHERE id=?').run(review_target, id);
  const us = use_staff === undefined ? (review_target !== 'business' || staff.length > 1) : !!use_staff;
  db.prepare('UPDATE businesses SET use_staff=? WHERE id=?').run(us ? 1 : 0, id);
  for (const s of staff) { const o = typeof s === 'string' ? { name: s } : s; db.prepare('INSERT INTO staff (business_id, name, place_id) VALUES (?,?,?)').run(id, o.name, o.place_id || null); }
  return db.prepare('SELECT * FROM businesses WHERE id=?').get(id);
}

// Aktuální verze textu souhlasu. Změní-li se text (název, retence, připomínka), vznikne nová verze;
// staré verze zůstávají, aby šlo doložit, co klient odsouhlasil.
function consentText(b, lang) {
  lang = i18n.LANGS.includes(lang) ? lang : (b.lang || 'cs');
  const text = renderConsent(b, lang);
  const last = db.prepare('SELECT * FROM consent_texts WHERE business_id=? AND lang=? ORDER BY version DESC LIMIT 1').get(b.id, lang);
  if (last && last.text === text) return last;
  const v = (db.prepare('SELECT MAX(version) m FROM consent_texts WHERE business_id=?').get(b.id).m || 0) + 1;
  const r = db.prepare('INSERT INTO consent_texts (business_id, version, text, created_at, lang) VALUES (?,?,?,?,?)').run(b.id, v, text, now(), lang);
  return { id: Number(r.lastInsertRowid), business_id: b.id, version: v, text, lang };
}

// Kam může klient napsat Google recenzi (firma / člověk), podle nastavení firmy.
// Všichni klienti dostanou stejné možnosti, nic se nefiltruje podle spokojenosti.
function reviewTargets(b, staff) {
  const biz = googleUrl(b) ? { id: 'business', label: b.name } : null;
  const person = staff && googleUrl(staff) ? { id: 'person', label: staff.name } : null;
  if (!b.use_staff) return biz ? [biz] : [];
  if (b.review_target === 'person') return person ? [person] : biz ? [biz] : [];
  if (b.review_target === 'choice') return [biz, person].filter(Boolean);
  return biz ? [biz] : [];
}
function targetUrl(b, staff, id) { return id === 'person' ? googleUrl(staff) : googleUrl(b); }

const googleUrl = (b) => !b.place_id ? null : /^https?:\/\//.test(b.place_id) ? b.place_id
  : `https://search.google.com/local/writereview?placeid=${encodeURIComponent(b.place_id)}`;

function monthStart() { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1).getTime(); }
const usedThisMonth = (bid) => db.prepare('SELECT COUNT(*) c FROM requests WHERE business_id=? AND created_at>=?').get(bid, monthStart()).c;
const usedTotal = (bid) => db.prepare('SELECT COUNT(*) c FROM requests WHERE business_id=?').get(bid).c;
// Zkušební tarif má limit na celou zkoušku, ostatní na kalendářní měsíc.
const usedFor = (bid, plan) => (plan.total ? usedTotal(bid) : usedThisMonth(bid));
// Skutečně odeslané SMS (první zprávy i připomínky); zkušební tarif počítá za celou zkoušku, ostatní za kalendářní měsíc.
const smsUsed = (bid, plan) => db.prepare(`SELECT COUNT(*) c FROM messages m JOIN requests r ON r.id=m.request_id
  WHERE r.business_id=? AND m.channel='sms' AND m.status='sent'${plan.total ? '' : ' AND m.created_at>=?'}`).get(...(plan.total ? [bid] : [bid, monthStart()])).c;
const trialEnded = (b) => b.plan === 'trial' && b.trial_ends_at && b.trial_ends_at < now();

// Zvolí kanál: preferuje nastavení firmy; pokud kontakt neodpovídá (e-mail vs telefon), použije záložní.
function pickChannel(b, contactType) {
  const plan = PLANS[b.plan] || PLANS.start;
  const wants = b.channel === 'whatsapp' ? 'sms' : b.channel;
  const fits = (ch) => (ch === 'email') === (contactType === 'email') && plan.channels.includes(ch);
  if (fits(wants)) return wants;
  if (!b.fallback) return null;
  const order = contactType === 'email' ? ['email'] : ['sms'];
  return order.find(fits) || null;
}

// method: 'client_self' (klient sám zadá kontakt a zaškrtne souhlas – nejsilnější doklad)
//         'paper'       (klient podepsal papírový souhlas, který firma uschovává; majitel to může vypnout)
//         'staff_verbal' (zaměstnanec potvrdí ústní souhlas; slabší doklad, majitel to může vypnout)
function createRequest(b, { staffId, contactName, contact, mood, consent, method = 'staff_verbal', ipHash = null, lang = null }) {
  lang = i18n.LANGS.includes(lang) ? lang : (b.lang || 'cs');
  if (!['client_self', 'paper', 'staff_verbal'].includes(method)) return { error: 'Neznámý způsob souhlasu.' };
  if (method === 'staff_verbal' && i18n.country(b.country).strict) return { error: 'V zemi této firmy je ústní souhlas vypnutý. Klient podepíše papír nebo zadá kontakt sám (QR kód).', needsClient: true };
  if (method === 'staff_verbal' && !b.consent_staff_entry) return { error: 'Tato firma nepovoluje ústní souhlas. Klient podepíše papír nebo zadá kontakt sám (QR kód).', needsClient: true };
  if (method === 'paper' && !b.consent_paper) return { error: 'Tato firma nepovoluje papírový souhlas. Klient zadá kontakt sám (QR kód).', needsClient: true };
  if (!consent) return { error: method === 'client_self' ? 'Pro odeslání je potřeba souhlas.' : method === 'paper' ? 'Potvrďte, že klient podepsal papírový souhlas.' : 'Je potřeba potvrdit, že klient byl informován a souhlasí se zasláním zprávy.' };
  const c = normalizeContact(contact);
  if (!c) return { error: 'Neplatný telefon nebo e-mail.' };
  const staff = staffId ? db.prepare('SELECT * FROM staff WHERE id=? AND business_id=? AND active=1').get(staffId, b.id) : null;
  if (staffId && !staff) return { error: 'Neznámý zaměstnanec.' };
  const hash = hashContact(c.value);
  if (db.prepare('SELECT 1 FROM optouts WHERE business_id=? AND contact_hash=?').get(b.id, hash))
    return { error: 'Tento kontakt si zprávy nepřeje (odhlášen). Nic se neodešle.', optedOut: true };
  const recent = db.prepare('SELECT 1 FROM requests WHERE business_id=? AND contact_hash=? AND created_at>?').get(b.id, hash, now() - 30 * DAY);
  if (recent) return { error: 'Tomuto kontaktu jsme žádost v posledních 30 dnech už poslali.' };
  if (trialEnded(b)) return { error: 'Zkušební doba skončila. Vyberte si tarif a pokračujte.', trialEnded: true };
  const plan = PLANS[b.plan] || PLANS.start;
  if (usedFor(b.id, plan) >= plan.contacts) return { error: plan.total ? `Limit zkušební doby (${plan.contacts} kontaktů) je vyčerpán. Vyberte si tarif a pokračujte.` : `Měsíční limit tarifu ${plan.label} (${plan.contacts} kontaktů) je vyčerpán.`, limit: true };
  const channel = pickChannel(b, c.type);
  if (!channel) return { error: 'Pro tento typ kontaktu nemá firma zapnutý vhodný kanál.' };
  const m = method !== 'client_self' && Number.isFinite(Number(mood)) && Number(mood) > 0 ? Math.min(5, Math.max(1, Math.round(Number(mood)))) : null;
  const t = now();
  const tok = token();
  const ct = consentText(b, lang);
  const r = db.prepare(`INSERT INTO requests (lang, business_id, staff_id, contact_name, contact_type, contact_value, contact_hash, channel,
      token, mood, consent_basis, status, send_at, reminder_at, created_at, consent_method, consent_text_id, consent_at, consent_ip_hash)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(lang, b.id, staff?.id ?? null, (contactName || '').trim().slice(0, 80) || null, c.type, c.value, hash, channel,
      tok, m, method, 'scheduled', t + b.delay_minutes * MIN,
      b.reminder_days > 0 ? t + b.delay_minutes * MIN + b.reminder_days * DAY : null, t, method, ct.id, t, ipHash);
  const id = Number(r.lastInsertRowid);
  if (m && m <= 2 && (b.alert_email || b.owner_email)) {
    const L = OMAIL[b.lang] || OMAIL.cs;
    providers.send({ channel: 'email', to: b.alert_email || b.owner_email, subject: `${L.alertS} (${b.name})`,
      text: L.alertT(staff?.name || '', contactName || L.noName, m), business: b, vars: {} }).catch(() => {});
  }
  return { id, token: tok, channel, sendAt: t + b.delay_minutes * MIN, consentVersion: ct.version };
}

// E-maily majiteli (týdenní přehled, upozornění) v jazyce firmy; cizojazyčné texty jsou návrh bez rodilého mluvčího.
const OMAIL = {
  cs: {
    limS: 'Plausio: limit SMS tohoto měsíce je vyčerpán',
    limT: (n, l, u) => `Dobrý den,\n\nfirmě ${n} došel měsíční limit SMS (${l}). Další SMS se do konce měsíce neodešlou, e-maily fungují dál. Můžete přejít na vyšší tarif nebo počkat na nový měsíc.\n\nPřehled a tarify: ${u}`,
    weekS: 'Plausio: týdenní přehled', alertS: 'Pozor: klient odcházel méně spokojený', noName: '(bez jména)',
    alertT: (st, c, m) => `Zaměstnanec ${st} zadal klienta ${c} s dojmem ${m}/5. Doporučujeme se klientovi ozvat osobně. Zpráva s odkazem na Google odejde všem klientům stejně.`,
    weekT: (b, s, u) => `Dobrý den,\n\ntýdenní přehled pro ${b.name} (posledních 7 dní):\n\n• Zadáno klientů: ${s.total}\n• Odesláno zpráv: ${s.sent}\n• Otevřelo odkaz: ${s.opened}\n• Kliklo na Google: ${s.google}\n` +
      (s.low ? `• K vyřízení: ${s.low} klient(ů) odešlo méně spokojených – doporučujeme se jim ozvat osobně.\n` : '') + (s.top ? `• Nejvíc kliknutí na Google přivedl(a): ${s.top}\n` : '') + `\nPodrobnosti: ${u}\n\nTýdenní přehled vypnete v Nastavení.\nTým Plausio` },
  sk: {
    limS: 'Plausio: limit SMS tohto mesiaca je vyčerpaný',
    limT: (n, l, u) => `Dobrý deň,\n\nfirme ${n} došiel mesačný limit SMS (${l}). Ďalšie SMS sa do konca mesiaca neodošlú, e-maily fungujú ďalej. Môžete prejsť na vyšší tarif alebo počkať na nový mesiac.\n\nPrehľad a tarify: ${u}`,
    weekS: 'Plausio: týždenný prehľad', alertS: 'Pozor: klient odchádzal menej spokojný', noName: '(bez mena)',
    alertT: (st, c, m) => `Zamestnanec ${st} zadal klienta ${c} s dojmom ${m}/5. Odporúčame sa klientovi ozvať osobne. Správa s odkazom na Google odíde všetkým klientom rovnako.`,
    weekT: (b, s, u) => `Dobrý deň,\n\ntýždenný prehľad pre ${b.name} (posledných 7 dní):\n\n• Zadaných klientov: ${s.total}\n• Odoslaných správ: ${s.sent}\n• Otvorilo odkaz: ${s.opened}\n• Kliklo na Google: ${s.google}\n` +
      (s.low ? `• Na vybavenie: ${s.low} klient(ov) odišlo menej spokojných – odporúčame sa im ozvať osobne.\n` : '') + (s.top ? `• Najviac kliknutí na Google priniesol(a): ${s.top}\n` : '') + `\nPodrobnosti: ${u}\n\nTýždenný prehľad vypnete v Nastaveniach.\nTím Plausio` },
  en: {
    limS: 'Plausio: this month\'s SMS limit has been reached',
    limT: (n, l, u) => `Hello,\n\n${n} has reached its monthly SMS limit (${l}). No more SMS will be sent until the month ends; e-mails keep working. You can switch to a higher plan or wait for the next month.\n\nOverview and plans: ${u}`,
    weekS: 'Plausio: weekly summary', alertS: 'Heads-up: a customer left less satisfied', noName: '(no name)',
    alertT: (st, c, m) => `${st} entered customer ${c} with a mood of ${m}/5. We suggest contacting them personally. The message with the Google link goes out to every customer the same way.`,
    weekT: (b, s, u) => `Hello,\n\nweekly summary for ${b.name} (last 7 days):\n\n• Customers added: ${s.total}\n• Messages sent: ${s.sent}\n• Opened the link: ${s.opened}\n• Clicked through to Google: ${s.google}\n` +
      (s.low ? `• To follow up: ${s.low} customer(s) left less satisfied – we suggest reaching out personally.\n` : '') + (s.top ? `• Most Google clicks: ${s.top}\n` : '') + `\nDetails: ${u}\n\nYou can turn the weekly summary off in Settings.\nThe Plausio team` },
  de: {
    limS: 'Plausio: Das SMS-Limit dieses Monats ist erreicht',
    limT: (n, l, u) => `Guten Tag,\n\n${n} hat das monatliche SMS-Limit (${l}) erreicht. Bis zum Monatsende werden keine weiteren SMS gesendet, E-Mails funktionieren weiter. Sie können auf einen höheren Tarif wechseln oder den nächsten Monat abwarten.\n\nÜbersicht und Tarife: ${u}`,
    weekS: 'Plausio: Wochenübersicht', alertS: 'Hinweis: Kunde ging weniger zufrieden', noName: '(ohne Namen)',
    alertT: (st, c, m) => `${st} hat den Kunden ${c} mit einer Stimmung von ${m}/5 erfasst. Wir empfehlen, den Kunden persönlich zu kontaktieren. Die Nachricht mit dem Google-Link geht an alle Kunden gleich.`,
    weekT: (b, s, u) => `Guten Tag,\n\nWochenübersicht für ${b.name} (letzte 7 Tage):\n\n• Erfasste Kunden: ${s.total}\n• Gesendete Nachrichten: ${s.sent}\n• Link geöffnet: ${s.opened}\n• Zu Google weitergeklickt: ${s.google}\n` +
      (s.low ? `• Zu bearbeiten: ${s.low} Kunde(n) gingen weniger zufrieden – wir empfehlen, sie persönlich zu kontaktieren.\n` : '') + (s.top ? `• Die meisten Google-Klicks: ${s.top}\n` : '') + `\nDetails: ${u}\n\nDie Wochenübersicht können Sie in den Einstellungen ausschalten.\nIhr Plausio-Team` },
  pl: {
    limS: 'Plausio: miesięczny limit SMS został wyczerpany',
    limT: (n, l, u) => `Dzień dobry,\n\nfirma ${n} wyczerpała miesięczny limit SMS (${l}). Do końca miesiąca kolejne SMS-y nie będą wysyłane, e-maile działają dalej. Można przejść na wyższy plan lub poczekać na nowy miesiąc.\n\nPrzegląd i plany: ${u}`,
    weekS: 'Plausio: podsumowanie tygodnia', alertS: 'Uwaga: klient wyszedł mniej zadowolony', noName: '(bez imienia)',
    alertT: (st, c, m) => `${st} dodał(a) klienta ${c} z nastrojem ${m}/5. Zalecamy osobisty kontakt z klientem. Wiadomość z linkiem do Google trafia do wszystkich klientów tak samo.`,
    weekT: (b, s, u) => `Dzień dobry,\n\npodsumowanie tygodnia dla ${b.name} (ostatnie 7 dni):\n\n• Dodani klienci: ${s.total}\n• Wysłane wiadomości: ${s.sent}\n• Otworzyli link: ${s.opened}\n• Kliknęli w Google: ${s.google}\n` +
      (s.low ? `• Do załatwienia: ${s.low} klient(ów) wyszło mniej zadowolonych – zalecamy kontakt osobisty.\n` : '') + (s.top ? `• Najwięcej kliknięć w Google: ${s.top}\n` : '') + `\nSzczegóły: ${u}\n\nPodsumowanie tygodnia wyłączysz w Ustawieniach.\nZespół Plausio` },
};
// Odkaz ve zprávě: rovnou na Google (sledovaný přesměrovávač /g/; při volbě firma/člověk jen dvě tlačítka); hodnotit se na naší stránce nedá, vše vede na Google.
function messagePath(b, req) {
  const stf = req.staff_id ? db.prepare('SELECT * FROM staff WHERE id=?').get(req.staff_id) : null;
  return `/g/${req.token}`;
}

async function deliver(req, kind) {
  const b = db.prepare('SELECT * FROM businesses WHERE id=?').get(req.business_id);
  const staff = req.staff_id ? db.prepare('SELECT name FROM staff WHERE id=?').get(req.staff_id) : null;
  if (req.channel === 'sms') {
    const plan = PLANS[b.plan] || PLANS.start;
    if (plan.sms && smsUsed(b.id, plan) >= plan.sms) {
      db.prepare('INSERT INTO messages (request_id, kind, channel, status, error, created_at) VALUES (?,?,?,?,?,?)').run(req.id, kind, req.channel, 'failed', 'sms_limit', now());
      notifySmsLimit(b, plan);
      return false;
    }
  }
  const rateUrl = `${BASE_URL()}${messagePath(b, req)}`;
  const consentDate = req.consent_at ? new Date(req.consent_at).toLocaleDateString('cs-CZ') : null;
  const { subject, text } = render({ channel: req.channel, kind, business: b, staffName: staff?.name, rateUrl, stopUrl: `${BASE_URL()}/o/${req.token}`, consentDate, lang: req.lang });
  try {
    const res = await providers.send({ channel: req.channel, to: req.contact_value, text, subject, business: b, vars: { staffName: staff?.name, rateUrl } });
    db.prepare('INSERT INTO messages (request_id, kind, channel, status, provider_id, created_at) VALUES (?,?,?,?,?,?)').run(req.id, kind, req.channel, 'sent', res.id, now());
    return true;
  } catch (err) {
    db.prepare('INSERT INTO messages (request_id, kind, channel, status, error, created_at) VALUES (?,?,?,?,?,?)').run(req.id, kind, req.channel, 'failed', String(err.message).slice(0, 300), now());
    return false;
  }
}


// Upozornění majiteli, že došel měsíční limit SMS (jednou za měsíc / jednou za zkoušku).
function notifySmsLimit(b, plan) {
  const mark = plan.total ? 'trial' : new Date().toISOString().slice(0, 7);
  if (b.sms_limit_mark === mark || !b.owner_email) return;
  db.prepare('UPDATE businesses SET sms_limit_mark=? WHERE id=?').run(mark, b.id);
  const L = OMAIL[b.lang] || OMAIL.cs;
  providers.send({ channel: 'email', to: b.owner_email, subject: `${L.limS} – ${b.name}`, text: L.limT(b.name, plan.sms, `${BASE_URL()}/a/${b.admin_key}`), business: b, vars: {} }).catch(() => {});
}

const isOptedOut = (req) => req.contact_hash && db.prepare('SELECT 1 FROM optouts WHERE business_id=? AND contact_hash=?').get(req.business_id, req.contact_hash);

async function processDue() {
  const t = now();
  const due = db.prepare("SELECT * FROM requests WHERE status='scheduled' AND send_at<=? LIMIT 50").all(t);
  for (const r of due) {
    if (isOptedOut(r)) { db.prepare("UPDATE requests SET status='cancelled' WHERE id=?").run(r.id); continue; }
    if (r.rating != null || r.google_clicked_at) { db.prepare("UPDATE requests SET status='cancelled' WHERE id=?").run(r.id); continue; } // klient už ohodnotil na místě, zprávu neposíláme
    const ok = await deliver(r, 'initial');
    db.prepare('UPDATE requests SET status=?, sent_at=? WHERE id=?').run(ok ? 'sent' : 'failed', ok ? now() : null, r.id);
  }
  const rem = db.prepare(`SELECT * FROM requests WHERE status='sent' AND rating IS NULL AND google_clicked_at IS NULL AND reminder_at IS NOT NULL
      AND reminder_sent_at IS NULL AND reminder_at<=? LIMIT 50`).all(t);
  for (const r of rem) {
    if (isOptedOut(r)) { db.prepare("UPDATE requests SET status='cancelled' WHERE id=?").run(r.id); continue; }
    await deliver(r, 'reminder');
    db.prepare('UPDATE requests SET reminder_sent_at=? WHERE id=?').run(now(), r.id); // max. jedna připomínka
  }
  return { sent: due.length, reminders: rem.length };
}

// GDPR: po uplynutí retence smažeme osobní údaje, statistiky (hvězdy, časy) zůstanou anonymně.
function runRetention() {
  let total = 0;
  for (const b of db.prepare('SELECT id, retention_days FROM businesses').all()) {
    const r = db.prepare(`UPDATE requests SET contact_name=NULL, contact_value=NULL, contact_hash=NULL, consent_ip_hash=NULL, feedback=CASE WHEN feedback IS NULL THEN NULL ELSE '[smazáno]' END
      WHERE business_id=? AND created_at<? AND (contact_value IS NOT NULL OR contact_name IS NOT NULL)`).run(b.id, now() - b.retention_days * DAY);
    total += Number(r.changes);
  }
  return total;
}

// Právo na výmaz: smaže osobní údaje konkrétní žádosti a zablokuje další zprávy.
function eraseRequest(bid, id) {
  const r = db.prepare('SELECT * FROM requests WHERE id=? AND business_id=?').get(id, bid);
  if (!r) return false;
  if (r.contact_hash) db.prepare('INSERT OR IGNORE INTO optouts (business_id, contact_hash, created_at) VALUES (?,?,?)').run(bid, r.contact_hash, now());
  db.prepare("UPDATE requests SET contact_name=NULL, contact_value=NULL, contact_hash=NULL, consent_ip_hash=NULL, feedback=NULL, status='erased' WHERE id=?").run(id);
  return true;
}

// Klient u pokladny řekne „nechci“: kontakt se uloží jen jako hash do seznamu odmítnutých a nikdy se neosloví.
function recordRefusal(b, rawContact) {
  const c = normalizeContact(rawContact);
  if (!c) return false;
  db.prepare('INSERT OR IGNORE INTO optouts (business_id, contact_hash, created_at) VALUES (?,?,?)').run(b.id, hashContact(c.value), now());
  return true;
}

// Doklad o souhlasu: kdo, kdy, jakým způsobem a k jakému přesnému textu.
function consentProof(bid, id) {
  const r = db.prepare(`SELECT r.id, r.contact_name, r.contact_value, r.channel, r.consent_method, r.consent_at, r.created_at, r.sent_at, r.status,
      s.name staff, t.version, t.text FROM requests r LEFT JOIN staff s ON s.id=r.staff_id LEFT JOIN consent_texts t ON t.id=r.consent_text_id
      WHERE r.id=? AND r.business_id=?`).get(id, bid);
  if (!r) return null;
  return { requestId: r.id, method: r.consent_method, methodLabel: r.consent_method === 'client_self' ? 'Klient sám (QR/odkaz)' : r.consent_method === 'paper' ? 'Podepsaný papírový souhlas (uložen ve firmě)' : 'Ústní souhlas potvrdil zaměstnanec',
    attestation: r.consent_method === 'staff_verbal' ? `Zaměstnanec${r.staff ? ' ' + r.staff : ''} potvrdil, že klient mu ústně souhlasil se zasláním jedné zprávy s prosbou o hodnocení.` : null,
    consentAt: r.consent_at, staff: r.staff, contact: r.contact_value, contactName: r.contact_name, textVersion: r.version, text: r.text, sentAt: r.sent_at, status: r.status };
}

function optOutByToken(tok) {
  const r = db.prepare('SELECT * FROM requests WHERE token=?').get(tok);
  if (!r) return false;
  if (r.contact_hash) db.prepare('INSERT OR IGNORE INTO optouts (business_id, contact_hash, created_at) VALUES (?,?,?)').run(r.business_id, r.contact_hash, now());
  if (r.status === 'scheduled') db.prepare("UPDATE requests SET status='cancelled' WHERE id=?").run(r.id);
  return true;
}
function optOutByContact(rawContact) {
  const c = normalizeContact(rawContact);
  if (!c) return 0;
  const h = hashContact(c.value);
  const bizs = db.prepare('SELECT DISTINCT business_id FROM requests WHERE contact_hash=?').all(h);
  for (const { business_id } of bizs) db.prepare('INSERT OR IGNORE INTO optouts (business_id, contact_hash, created_at) VALUES (?,?,?)').run(business_id, h, now());
  db.prepare("UPDATE requests SET status='cancelled' WHERE contact_hash=? AND status='scheduled'").run(h);
  return bizs.length;
}

function stats(bid, days = 30) {
  const since = now() - days * DAY;
  const sel = (where, ...p) => db.prepare(`SELECT COUNT(*) c FROM requests WHERE business_id=? AND created_at>=? ${where}`).get(bid, since, ...p).c;
  const total = sel(''), sent = sel("AND status='sent'"), opened = sel('AND opened_at IS NOT NULL'), rated = sel('AND rating IS NOT NULL'),
    google = sel('AND google_clicked_at IS NOT NULL'), fb = sel('AND feedback IS NOT NULL'), failed = sel("AND status='failed'");
  const avg = db.prepare('SELECT AVG(rating) a FROM requests WHERE business_id=? AND created_at>=? AND rating IS NOT NULL').get(bid, since).a;
  const dist = [1, 2, 3, 4, 5].map((n) => sel('AND rating=?', n));
  const byStaff = db.prepare(`SELECT s.id, s.name, COUNT(r.id) requests, SUM(r.status='sent') sent, SUM(r.rating IS NOT NULL) rated,
      ROUND(AVG(r.rating),2) avg, SUM(r.google_clicked_at IS NOT NULL) google
      FROM staff s LEFT JOIN requests r ON r.staff_id=s.id AND r.created_at>=?
      WHERE s.business_id=? GROUP BY s.id ORDER BY google DESC, requests DESC`).all(since, bid);
  const callBack = db.prepare(`SELECT r.id, r.contact_name, r.contact_value, r.rating, r.mood, r.feedback, s.name staff FROM requests r LEFT JOIN staff s ON s.id=r.staff_id
      WHERE r.business_id=? AND r.created_at>=? AND r.contact_value IS NOT NULL AND ((r.rating IS NOT NULL AND r.rating<=3) OR (r.mood IS NOT NULL AND r.mood<=2))
      ORDER BY r.created_at DESC LIMIT 20`).all(bid, since);
  const todo = db.prepare(`SELECT r.id, r.contact_name, r.contact_value, r.rating, r.mood, r.feedback, r.rated_at, r.created_at, s.name staff FROM requests r LEFT JOIN staff s ON s.id=r.staff_id
      WHERE r.business_id=? AND r.handled_at IS NULL AND ((r.rating IS NOT NULL AND r.rating<=3) OR r.feedback IS NOT NULL OR (r.mood IS NOT NULL AND r.mood<=2))
      ORDER BY COALESCE(r.rated_at, r.created_at) DESC LIMIT 50`).all(bid);
  const b = db.prepare('SELECT plan, trial_ends_at FROM businesses WHERE id=?').get(bid);
  const plan = PLANS[b.plan] || PLANS.start;
  return { todo, days, total, sent, failed, opened, rated, google, feedback: fb, avg: avg ? Math.round(avg * 100) / 100 : null, dist, byStaff, callBack,
    usage: { used: usedFor(bid, plan), limit: plan.contacts, smsUsed: smsUsed(bid, plan), smsLimit: plan.sms || null, plan: plan.label, trial: b.plan === 'trial', trialEndsAt: b.trial_ends_at || null, trialEnded: trialEnded(b) } };
}

// majitel označí nízké hodnocení / zpětnou vazbu jako vyřízené
function markHandled(bid, id, note) {
  const r = db.prepare('SELECT id FROM requests WHERE id=? AND business_id=?').get(id, bid); if (!r) return false;
  db.prepare('UPDATE requests SET handled_at=?, handled_note=? WHERE id=?').run(now(), String(note || '').slice(0, 500) || null, id); return true;
}
// ---------- partnerský program (provize z plateb přivedených firem) ----------
const COMMISSION_MONTHS = 12;
function createPartner({ name, email = null, ico = null, rate_pct = 20, terms = false, status = 'approved', phone = null, note = null }) {
  const nm = String(name || '').trim().slice(0, 80); if (!nm) return { error: 'Vyplňte jméno partnera.' };
  let code = nm.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 20) || 'partner';
  while (db.prepare('SELECT 1 FROM partners WHERE code=?').get(code)) code = code.slice(0, 16) + '-' + token(3).toLowerCase().replace(/[^a-z0-9]/g, 'x');
  const pct = Math.min(50, Math.max(0, Math.round(Number(rate_pct)) || 20));
  const id = db.prepare('INSERT INTO partners (name, email, ico, code, access_key, rate_pct, created_at, terms_at, status, phone, note) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
    .run(nm, String(email || '').slice(0, 120) || null, String(ico || '').replace(/\D/g, '').slice(0, 8) || null, code, longKey(), pct, now(), terms ? now() : null, status, String(phone || '').slice(0, 30) || null, String(note || '').slice(0, 500) || null).lastInsertRowid;
  return { partner: db.prepare('SELECT * FROM partners WHERE id=?').get(id) };
}
// Provize se počítá jako odhad: za každý započatý měsíc od prvního zaplacení firmy (max. 12) = rate % z ceny tarifu.
// Skutečný nárok vzniká jen za platby, které firma opravdu zaplatila; výplatu eviduje provozovatel (partner_payouts).
function partnerStats(pt) {
  const list = db.prepare('SELECT id, name, plan, country, created_at, paid_since FROM businesses WHERE partner_id=? ORDER BY created_at DESC').all(pt.id);
  const invites = db.prepare('SELECT id, label, code, business_id, created_at FROM partner_invites WHERE partner_id=? ORDER BY id DESC').all(pt.id);
  const monthly = {}, accrued = {}; const byId = new Map();
  const rows = list.map((x) => {
    const paying = !!PLANS[x.plan]?.price;
    const c = i18n.country(x.country).cur; const price = paying ? i18n.priceFor(c, x.plan) : 0;
    const months = x.paid_since ? Math.min(COMMISSION_MONTHS, Math.floor((now() - x.paid_since) / (30 * DAY)) + 1) : (paying ? 1 : 0);
    const inPeriod = paying && (!x.paid_since || now() - x.paid_since < COMMISSION_MONTHS * 30 * DAY);
    const commission = inPeriod && price ? Math.round(price * pt.rate_pct) / 100 : 0;
    if (commission) monthly[c] = Math.round(((monthly[c] || 0) + commission) * 100) / 100;
    if (price && months > 0) accrued[c] = Math.round(((accrued[c] || 0) + Math.round(price * pt.rate_pct) / 100 * months) * 100) / 100;
    const row = { name: x.name, plan: PLANS[x.plan]?.label || x.plan, since: x.created_at, paying, commission, currency: c };
    byId.set(x.id, row); return row;
  });
  const paidOut = {}; const payouts = db.prepare('SELECT amount, currency, note, paid_at FROM partner_payouts WHERE partner_id=? ORDER BY id DESC').all(pt.id);
  for (const o of payouts) paidOut[o.currency] = Math.round(((paidOut[o.currency] || 0) + o.amount) * 100) / 100;
  const balance = {}; for (const c of new Set([...Object.keys(accrued), ...Object.keys(paidOut)])) balance[c] = Math.round(((accrued[c] || 0) - (paidOut[c] || 0)) * 100) / 100;
  const inv = invites.map((v) => { const f = v.business_id ? byId.get(v.business_id) : null; return { id: v.id, label: v.label, code: v.code, created_at: v.created_at, status: !f ? 'sent' : f.paying ? 'paying' : 'registered', firm: f ? f.name : null, commission: f ? f.commission : 0, currency: f ? f.currency : null }; });
  return { name: pt.name, code: pt.code, rate_pct: pt.rate_pct, months: COMMISSION_MONTHS, iban: pt.iban || '', signups: list.length, paying: rows.filter((r) => r.paying).length, monthly, accrued, paidOut, balance, payouts, invites: inv, firms: rows };
}
function createInvite(pt, label) {
  const lb = String(label || '').trim().slice(0, 80); if (!lb) return { error: 'Napište, komu odkaz posíláte (název firmy nebo jméno).' };
  if (db.prepare('SELECT COUNT(*) c FROM partner_invites WHERE partner_id=?').get(pt.id).c >= 500) return { error: 'Dosáhli jste limitu odkazů.' };
  let code; do { code = token(4).toLowerCase().replace(/[^a-z0-9]/g, 'x'); } while (db.prepare('SELECT 1 FROM partner_invites WHERE code=?').get(code));
  db.prepare('INSERT INTO partner_invites (partner_id, label, code, created_at) VALUES (?,?,?,?)').run(pt.id, lb, code, now());
  return { code, link: `${BASE_URL()}/registrace?ref=${pt.code}&i=${code}` };
}
function partnerEmail(pt) {
  const base = BASE_URL();
  return { subject: 'Plausio: váš přístup do partnerského programu',
    text: `Dobrý den,\n\nvítejte v partnerském programu Plausio (provize ${pt.rate_pct} % z ceny tarifu po dobu ${COMMISSION_MONTHS} měsíců).\n\nVAŠE STRÁNKA PARTNERA (jen pro vás, neposílejte dál):\n${base}/pt/${pt.access_key}\n\nVÁŠ ODKAZ PRO FIRMY:\n${base}/registrace?ref=${pt.code}\n\nPro každou firmu si na stránce partnera můžete vytvořit vlastní odkaz a uvidíte, zda se zaregistrovala a zda platí.\n\nPravidla: žádné nevyžádané SMS ani hromadné e-maily, žádné falešné recenze, žádné sliby „zaručíme 5 hvězd“.\n\nPlausio` };
}
module.exports = { createPartner, partnerStats, createInvite, partnerEmail, markHandled, PLANS, consentText, recordRefusal, consentProof, createBusiness, createRequest, processDue, runRetention, eraseRequest, optOutByToken, optOutByContact, stats, googleUrl, messagePath, usedThisMonth, BASE_URL };

// ---------- registrace (zkušební doba) ----------
const TRIAL_DAYS = 7;
function signup({ name, email, staff = [], place_id = null, review_target = 'business', use_staff = false, utm_source = null, utm_campaign = null, country = 'CZ', lang = null, ref = null, inv = null }) {
  const n = String(name || '').trim().slice(0, 80);
  const c = normalizeContact(email);
  if (!n) return { error: 'Zadejte název firmy.' };
  if (!c || c.type !== 'email') return { error: 'Zadejte platný e-mail.' };
  const existing = db.prepare('SELECT * FROM businesses WHERE lower(owner_email)=?').get(c.value);
  if (existing) return { existing };           // jedna zkouška na e-mail; vlastníkovi se jen znovu pošlou odkazy
  const gt = parseGoogleTarget(place_id); if (gt.error) return { error: gt.error };
  const people = []; // řádek „Jméno | odkaz na Google“ (odkaz nepovinný)
  const rows = String(Array.isArray(staff) ? staff.join('\n') : staff || '').split(/\n+/).flatMap((l) => (l.includes('|') ? [l] : l.split(',')));
  for (const line of rows) {
    const [nm, link] = line.split('|').map((x) => (x || '').trim());
    if (!nm) continue;
    const pt = parseGoogleTarget(link); if (pt.error) return { error: `U zaměstnance „${nm.slice(0, 40)}“: ${pt.error}` };
    if (!people.some((p) => p.name === nm.slice(0, 60))) people.push({ name: nm.slice(0, 60), place_id: pt.value });
  }
  const us = !!use_staff;
  const rt = us && ['business', 'person', 'choice'].includes(review_target) ? review_target : 'business';
  const b = createBusiness({ name: n, place_id: gt.value, channel: 'sms', plan: 'trial', owner_email: c.value, staff: us && people.length ? people.slice(0, 15) : [n], review_target: rt, use_staff: us });
  const clean = (x) => (String(x || '').replace(/[^\w.\-]/g, '').slice(0, 60) || null);
  const cc = i18n.COUNTRIES[country] ? country : 'CZ', ll = i18n.LANGS.includes(lang) ? lang : i18n.langOf(cc);
  db.prepare('UPDATE businesses SET trial_ends_at=?, utm_source=?, utm_campaign=?, country=?, lang=? WHERE id=?').run(now() + TRIAL_DAYS * DAY, clean(utm_source), clean(utm_campaign), cc, ll, b.id);
  let pr = ref ? db.prepare("SELECT id, email FROM partners WHERE code=? AND active=1 AND status='approved'").get(String(ref).toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 40)) : null;
  if (pr && String(pr.email || '').toLowerCase() === String(c.value).toLowerCase()) pr = null; // partner si nepřivede sám sebe
  if (pr) {
    db.prepare('UPDATE businesses SET partner_id=? WHERE id=?').run(pr.id, b.id);
    const iv = inv && db.prepare('SELECT id FROM partner_invites WHERE code=? AND partner_id=? AND business_id IS NULL').get(String(inv).replace(/[^\w-]/g, '').slice(0, 20), pr.id);
    if (iv) db.prepare('UPDATE partner_invites SET business_id=? WHERE id=?').run(b.id, iv.id);
  }
  return { business: db.prepare('SELECT * FROM businesses WHERE id=?').get(b.id) };
}
// Uvítací e-mail majiteli v jazyce firmy (cizojazyčné texty jsou návrh bez rodilého mluvčího)
const WELCOME = {
  sk: { s: 'Plausio: vaše odkazy', h: 'Dobrý deň', f: (n, e, c) => `vaša firma ${n} je v Plausiu založená${e ? ` (skúšobná doba do ${e}, ${c} kontaktov zadarma)` : ''}.`, a: 'ADMINISTRÁCIA (len pre vás, neposielajte ďalej)', st: 'ODKAZ PRE ZAMESTNANCOV (uložte na plochu telefónu)', p: 'PLAGÁT S QR KÓDOM pre klientov (vytlačte)', how: 'Ako začať: 1) v administrácii doplňte odkaz na Google recenziu, 2) vytlačte plagát, 3) nechajte klientov naskenovať QR a udeliť súhlas.', rem: 'Pamätajte: správy smiete posielať len klientom, ktorí s tým súhlasili.', t: 'Tím Plausio' },
  en: { s: 'Plausio: your links', h: 'Hello', f: (n, e, c) => `your business ${n} has been set up in Plausio${e ? ` (trial until ${e}, ${c} contacts free)` : ''}.`, a: 'ADMIN (for you only, do not forward)', st: 'STAFF LINK (save it to your phone home screen)', p: 'POSTER WITH QR CODE for clients (print it)', how: 'How to start: 1) add your Google review link in the admin, 2) print the poster, 3) let clients scan the QR code and give consent.', rem: 'Remember: you may only message clients who have given consent.', t: 'The Plausio team' },
  de: { s: 'Plausio: Ihre Links', h: 'Guten Tag', f: (n, e, c) => `Ihr Unternehmen ${n} wurde in Plausio angelegt${e ? ` (Testphase bis ${e}, ${c} Kontakte kostenlos)` : ''}.`, a: 'ADMINISTRATION (nur für Sie, nicht weitergeben)', st: 'LINK FÜR MITARBEITER (auf dem Startbildschirm des Telefons speichern)', p: 'PLAKAT MIT QR-CODE für Kunden (ausdrucken)', how: 'So starten Sie: 1) Google-Bewertungslink in der Administration eintragen, 2) Plakat ausdrucken, 3) Kunden den QR-Code scannen und einwilligen lassen.', rem: 'Bitte beachten: Nachrichten dürfen Sie nur Kunden senden, die eingewilligt haben.', t: 'Ihr Plausio-Team' },
  pl: { s: 'Plausio: Twoje linki', h: 'Dzień dobry', f: (n, e, c) => `Twoja firma ${n} została utworzona w Plausio${e ? ` (okres próbny do ${e}, ${c} kontaktów gratis)` : ''}.`, a: 'ADMINISTRACJA (tylko dla Ciebie, nie przekazuj dalej)', st: 'LINK DLA PRACOWNIKÓW (zapisz na ekranie głównym telefonu)', p: 'PLAKAT Z KODEM QR dla klientów (wydrukuj)', how: 'Jak zacząć: 1) w administracji uzupełnij link do opinii Google, 2) wydrukuj plakat, 3) poproś klientów o zeskanowanie kodu QR i wyrażenie zgody.', rem: 'Pamiętaj: wiadomości wolno wysyłać tylko klientom, którzy wyrazili zgodę.', t: 'Zespół Plausio' },
};
function welcomeEmail(b) {
  const base = BASE_URL();
  const L = WELCOME[b.lang];
  if (L) {
    const ends = b.trial_ends_at ? new Date(b.trial_ends_at).toLocaleDateString(b.lang === 'en' ? 'en-GB' : b.lang) : null;
    return { subject: `${L.s} – ${b.name}`,
      text: `${L.h},\n\n${L.f(b.name, ends, PLANS.trial.contacts)}\n\n${L.a}:\n${base}/a/${b.admin_key}\n\n${L.st}:\n${base}/s/${b.staff_key}\n\n${L.p}:\n${base}/p/${b.public_key}\n\n${L.how}\n${L.rem}\n\n${L.t}` };
  }
  const ends = b.trial_ends_at ? new Date(b.trial_ends_at).toLocaleDateString('cs-CZ') : null;
  return { subject: `Plausio: vaše odkazy – ${b.name}`,
    text: `Dobrý den,\n\nvaše firma ${b.name} je v Plausiu založena${ends ? ` (zkušební doba do ${ends}, ${PLANS.trial.contacts} kontaktů zdarma)` : ''}.\n\n` +
      `ADMINISTRACE (jen pro vás, neposílejte dál):\n${base}/a/${b.admin_key}\n\n` +
      `ODKAZ PRO ZAMĚSTNANCE (uložte na plochu telefonu):\n${base}/s/${b.staff_key}\n\n` +
      `PLAKÁT S QR KÓDEM pro klienty (vytiskněte):\n${base}/p/${b.public_key}\n\n` +
      `Jak začít: 1) v administraci doplňte odkaz na Google recenzi, 2) vytiskněte plakát, 3) nechte klienty naskenovat QR a udělit souhlas.\n` +
      `Pamatujte: zprávy smíte posílat jen klientům, kteří s tím souhlasili.\n\nTým Plausio` };
}
module.exports.signup = signup;
module.exports.welcomeEmail = welcomeEmail;
module.exports.TRIAL_DAYS = TRIAL_DAYS;
module.exports.trialEnded = trialEnded;

// ---------- widget s hodnocením pro web firmy ----------
// Zdroje:
//  1) VLASTNÍ: souhrn VŠECH hodnocení sesbíraných přes Plausio (nic se nevybírá ani nefiltruje), zobrazí se od 5 hodnocení.
//  2) GOOGLE (volitelně): živé čtení přes Google Places API (New), vyžaduje GOOGLE_PLACES_API_KEY a Place ID.
//     Podmínky Google (atribuce, zákaz dlouhého ukládání) je třeba ověřit; proto jen krátká paměťová cache.
const WIDGET_MIN_OWN = 5;
let googleFetcher = async (placeId) => {
  const key = process.env.GOOGLE_PLACES_API_KEY;
  if (!key) return null;
  const r = await fetch(`${process.env.GOOGLE_PLACES_BASE || 'https://places.googleapis.com'}/v1/places/${encodeURIComponent(placeId)}?languageCode=cs`, {
    headers: { 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': 'rating,userRatingCount,reviews,googleMapsUri' } });
  if (!r.ok) throw new Error('Places ' + r.status);
  return r.json();
};
function setGoogleFetcher(fn) { googleFetcher = fn; googleCache.clear(); }
const googleConfigured = () => !!process.env.GOOGLE_PLACES_API_KEY;
const googleCache = new Map(); // placeId -> { t, data }  (60 s, jen ochrana kvóty)

async function googleData(target) { // target: firma nebo člověk (objekt s place_id)
  const pid = placeIdOf(target.place_id);
  if (!pid) return null;
  const hit = googleCache.get(pid);
  if (hit && now() - hit.t < 60_000) return hit.data;
  let data = null;
  try {
    const g = await googleFetcher(pid);
    if (g && typeof g.rating === 'number') {
      data = { rating: g.rating, count: g.userRatingCount || 0, url: g.googleMapsUri || null,
        reviews: (g.reviews || []).slice(0, 5).map((v) => ({ rating: v.rating, text: String(v.text?.text || v.originalText?.text || '').slice(0, 400),
          author: v.authorAttribution?.displayName || 'Uživatel Googlu', when: v.relativePublishTimeDescription || '' })) };
    }
  } catch { data = null; }
  googleCache.set(pid, { t: now(), data });
  return data;
}

async function widgetData(b, staffId = null) {
  if (!b.widget_enabled) return { enabled: false };
  const person = staffId ? db.prepare('SELECT * FROM staff WHERE id=? AND business_id=? AND active=1').get(staffId, b.id) : null;
  if (staffId && !person) return { enabled: false };
  const rows = person
    ? db.prepare('SELECT rating, COUNT(*) c FROM requests WHERE business_id=? AND staff_id=? AND rating IS NOT NULL GROUP BY rating').all(b.id, person.id)
    : db.prepare('SELECT rating, COUNT(*) c FROM requests WHERE business_id=? AND rating IS NOT NULL GROUP BY rating').all(b.id);
  const dist = [1, 2, 3, 4, 5].map((n) => rows.find((r) => r.rating === n)?.c || 0);
  const count = dist.reduce((a, x) => a + x, 0);
  const own = count >= WIDGET_MIN_OWN ? { count, avg: Math.round(dist.reduce((a, x, i) => a + x * (i + 1), 0) / count * 10) / 10, dist } : null;
  return { enabled: true, name: person ? person.name : b.name, own, google: await googleData(person?.place_id ? person : person ? {} : b), writeUrl: person ? (googleUrl(person) || googleUrl(b)) : googleUrl(b) };
}
Object.assign(module.exports, { googleData, reviewTargets, targetUrl, widgetData, setGoogleFetcher, googleConfigured, WIDGET_MIN_OWN });

// ---------- limit zaměstnanců podle tarifu ----------
function activeStaffCount(b) { return db.prepare('SELECT COUNT(*) c FROM staff WHERE business_id=? AND active=1 AND name<>?').get(b.id, b.name).c; }
function staffLimitError(b, adding = 1) {
  const lim = PLANS[b.plan]?.staff; if (!lim) return null;
  return activeStaffCount(b) + adding > lim ? `Tarif ${PLANS[b.plan].label} umožňuje až ${lim} zaměstnance. Pro další přejděte na vyšší tarif.` : null;
}

// ---------- obnovení přístupu: pošleme odkazy na e-mail majitele ----------
async function recoverLinks(email) {
  const e = String(email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e)) return 0;
  const list = db.prepare('SELECT * FROM businesses WHERE lower(owner_email)=?').all(e);
  if (!list.length) return 0;
  const base = BASE_URL();
  const text = 'Dobrý den,\n\nna žádost o obnovení přístupu posíláme vaše odkazy do Plausia. Pokud jste o ně nežádali, tento e-mail ignorujte.\n\n' +
    list.map((b) => `${b.name}\nADMINISTRACE (jen pro vás, neposílejte dál):\n${base}/a/${b.admin_key}\nODKAZ PRO ZAMĚSTNANCE:\n${base}/s/${b.staff_key}\n`).join('\n') + '\nTým Plausio';
  await providers.send({ channel: 'email', to: e, subject: 'Plausio: obnovení přístupu', text, business: list[0], vars: {} });
  return list.length;
}

// ---------- týdenní report e-mailem (Standard a Pro) ----------
function pragueNow(t = now()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Prague', weekday: 'short', hour: 'numeric', hourCycle: 'h23' }).formatToParts(new Date(t)).map((x) => [x.type, x.value]));
  return { weekday: p.weekday, hour: Number(p.hour) };
}
function weeklyStats(b, since) {
  const rows = db.prepare('SELECT status, opened_at, google_clicked_at, staff_id, mood, handled_at FROM requests WHERE business_id=? AND created_at>=?').all(b.id, since);
  const byStaff = {};
  for (const r of rows) if (r.staff_id && r.google_clicked_at) byStaff[r.staff_id] = (byStaff[r.staff_id] || 0) + 1;
  const topId = Object.entries(byStaff).sort((x, y) => y[1] - x[1])[0];
  const top = topId ? db.prepare('SELECT name FROM staff WHERE id=?').get(Number(topId[0]))?.name : null;
  return { total: rows.length, sent: rows.filter((r) => r.status === 'sent').length, opened: rows.filter((r) => r.opened_at).length,
    google: rows.filter((r) => r.google_clicked_at).length, low: rows.filter((r) => r.mood != null && r.mood <= 2 && !r.handled_at).length, top };
}
async function sendWeeklyReports({ force = false } = {}) {
  const t = now();
  if (!force) { const pn = pragueNow(t); if (pn.weekday !== 'Mon' || pn.hour < 8) return 0; }
  let n = 0;
  const list = db.prepare("SELECT * FROM businesses WHERE plan IN ('standard','pro') AND owner_email IS NOT NULL AND weekly_report=1 AND (last_report_at IS NULL OR last_report_at<?)").all(t - 6 * DAY);
  for (const b of list) {
    const s = weeklyStats(b, t - 7 * DAY);
    db.prepare('UPDATE businesses SET last_report_at=? WHERE id=?').run(t, b.id);
    if (!s.total) continue;
    const L = OMAIL[b.lang] || OMAIL.cs;
    const text = L.weekT(b, s, `${BASE_URL()}/a/${b.admin_key}`);
    try { await providers.send({ channel: 'email', to: b.owner_email, subject: `${L.weekS} – ${b.name}`, text, business: b, vars: {} }); n++; } catch (e) { console.error('weekly', e.message); }
  }
  return n;
}
Object.assign(module.exports, { activeStaffCount, staffLimitError, recoverLinks, sendWeeklyReports });
