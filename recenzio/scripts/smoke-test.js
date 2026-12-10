'use strict';
process.env.DB_FILE = ':memory:';
process.env.PROVIDER_MODE = 'dry-run';
process.env.BASE_URL = 'http://test.local';
process.env.TICK_MS = '3600000';
const assert = require('assert');
const log = console.log; console.log = () => {};           // ztišíme dry-run výpisy
const core = require('../src/core');
const db = require('../src/db');
const { outbox } = require('../src/providers');
const { start } = require('../src/server');

(async () => {
  const app = await start(0);
  const port = app.server.address().port, U = (p) => `http://localhost:${port}${p}`;
  const post = (p, body) => fetch(U(p), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  let n = 0;
  const step = (m) => { n++; log(`✔ ${m}`); };

  const b = core.createBusiness({ name: 'Zubní ordinace Novák', place_id: 'ChIJtest123', channel: 'sms', plan: 'standard', owner_email: 'majitel@example.cz', staff: ['MUDr. Novák', 'Jana'] });
  db.prepare('UPDATE businesses SET delay_minutes=0, reminder_days=3 WHERE id=?').run(b.id);
  const staffId = db.prepare('SELECT id FROM staff WHERE business_id=? AND name=?').get(b.id, 'Jana').id;
  const mk = (extra) => post(`/api/staff/${b.staff_key}/requests`, { staff_id: staffId, consent: true, ...extra });

  // vstup zaměstnance
  assert.equal((await post(`/api/staff/${b.staff_key}/requests`, { contact: '777123456', staff_id: staffId })).status, 422); step('bez souhlasu klienta se nic nevytvoří');
  assert.equal((await mk({ contact: 'abc' })).status, 422); step('neplatný kontakt odmítnut');
  const r1 = await mk({ contact: '777 123 456', name: 'Petr', mood: 5 }); assert.equal(r1.status, 201);
  assert.equal((await r1.json()).channel, 'sms'); step('telefon → SMS (kanál dle nastavení majitele)');
  assert.equal((await mk({ contact: '+420777123456' })).status, 422); step('duplicitní kontakt do 30 dnů odmítnut');
  const r2 = await mk({ contact: 'anna@example.cz', mood: 1 }); assert.equal((await r2.json()).channel, 'email'); step('e-mail při SMS kanálu → záložní kanál e-mail');
  assert.ok(outbox.some((m) => m.to === 'majitel@example.cz'), 'majitel upozorněn na nízký dojem'); step('nízký dojem zaměstnance → upozornění majiteli');

  // odeslání
  await core.processDue();
  const sms = outbox.find((m) => m.channel === 'sms' && m.to === '+420777123456');
  assert.ok(sms && /\/r\/[\w-]+/.test(sms.text) && /\/o\/[\w-]+/.test(sms.text)); assert.ok(!/[ěščřžýáíéúůťďň]/i.test(sms.text), 'bez diakritiky'); step('SMS odešla (odkaz na hodnocení + odhlášení, bez diakritiky)');
  assert.equal(outbox.filter((m) => m.channel === 'email' && m.to === 'anna@example.cz').length, 1); step('e-mail odešel');

  // zákazník
  const tok = db.prepare("SELECT token FROM requests WHERE contact_value='+420777123456'").get().token;
  assert.equal((await fetch(U('/api/r/' + tok))).status, 200);
  await post(`/api/r/${tok}/rate`, { rating: 5 });
  const g = await fetch(U('/g/' + tok), { redirect: 'manual' });
  assert.equal(g.status, 302); assert.ok(g.headers.get('location').includes('placeid=ChIJtest123')); step('5 hvězd → přesměrování na Google review (a klik se zaznamená)');
  const tok2 = db.prepare("SELECT token FROM requests WHERE contact_value='anna@example.cz'").get().token;
  await post(`/api/r/${tok2}/rate`, { rating: 2 });
  assert.equal((await fetch(U('/g/' + tok2), { redirect: 'manual' })).status, 302); step('2 hvězdy dostanou stejný odkaz na Google (bez review gatingu)');
  assert.equal((await post(`/api/r/${tok2}/feedback`, { text: 'Dlouho jsem čekal' })).status, 200); step('soukromá zpětná vazba navíc → majiteli');

  // připomínka
  const r3 = await mk({ contact: '608111222' }); await r3.json(); await core.processDue();
  db.prepare("UPDATE requests SET reminder_at=1 WHERE contact_value='+420608111222'").run();
  const before = outbox.length; await core.processDue(); await core.processDue();
  assert.equal(outbox.length - before, 1); step('připomínka odejde právě jednou');

  // odhlášení
  const tok3 = db.prepare("SELECT token FROM requests WHERE contact_value='+420608111222'").get().token;
  assert.equal((await fetch(U('/o/' + tok3), { method: 'POST' })).status, 200);
  assert.equal((await mk({ contact: '608 111 222' })).status, 422); step('odhlášený kontakt už nelze znovu oslovit');
  await fetch(U('/webhooks/inbound'), { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'From=%2B420777123456&Body=STOP' });
  assert.ok(db.prepare('SELECT 1 FROM optouts WHERE business_id=?').all(b.id).length >= 2); step('odpověď „STOP“ na SMS = odhlášení');

  // souhlas klienta
  assert.ok(outbox.filter((m) => m.channel === 'sms').every((m) => /Obchodní sdělení|Obchodni sdeleni/i.test(m.text)), 'SMS označena jako obchodní sdělení');
  assert.ok(outbox.filter((m) => m.channel === 'email' && m.to === 'anna@example.cz').every((m) => /^Obchodní sdělení/.test(m.subject) && /vašeho souhlasu/.test(m.text))); step('zprávy jsou označeny jako obchodní sdělení a odkazují na souhlas');
  const pub = b.public_key;
  const info = await (await fetch(U(`/api/consent/${pub}/info?s=${staffId}`))).json();
  assert.equal(info.selected, staffId); assert.ok(info.consentText.includes('Zubní ordinace Novák') && info.consentText.includes('Souhlas mohu kdykoli odvolat')); step('stránka pro klienta ukáže text souhlasu a předvybere zaměstnance');
  const cpost = (body) => post(`/api/consent/${pub}`, body);
  assert.equal((await cpost({ contact: '603555111' })).status, 422); step('klient bez zaškrtnutého souhlasu: nic se nevytvoří');
  assert.equal((await cpost({ contact: '603555111', consent: true, website: 'bot' })).status, 201);
  assert.equal(db.prepare("SELECT COUNT(*) c FROM requests WHERE contact_value='+420603555111'").get().c, 0); step('honeypot: bot se tváří, že uspěl, ale nic se nevytvoří');
  assert.equal((await cpost({ contact: '603 555 111', name: 'Klára', staff_id: staffId, consent: true })).status, 201);
  const cr = db.prepare("SELECT * FROM requests WHERE contact_value='+420603555111'").get();
  const ctext = db.prepare('SELECT * FROM consent_texts WHERE id=?').get(cr.consent_text_id);
  assert.equal(cr.consent_method, 'client_self'); assert.ok(cr.consent_at && cr.consent_ip_hash && ctext.text === info.consentText && cr.mood === null); step('souhlas klienta se uloží: způsob, čas, hash IP, přesná verze textu');
  // verze textu
  assert.equal((await post(`/api/admin/${b.admin_key}/settings`, { name: b.name, channel: 'sms', retention_days: 30, consent_staff_entry: true, delay_minutes: 0, reminder_days: 3 })).status, 200);
  await cpost({ contact: '603555222', consent: true });
  const cr2 = db.prepare("SELECT consent_text_id FROM requests WHERE contact_value='+420603555222'").get();
  assert.notEqual(cr2.consent_text_id, cr.consent_text_id); assert.equal(db.prepare('SELECT COUNT(*) c FROM consent_texts WHERE business_id=?').get(b.id).c, 2); step('změna nastavení vytvoří novou verzi textu, starý souhlas drží starou verzi');
  const proof = await (await fetch(U(`/api/admin/${b.admin_key}/consent/${cr.id}`))).json();
  assert.equal(proof.method, 'client_self'); assert.equal(proof.textVersion, 1); assert.ok(proof.text.includes('Souhlasím')); step('doklad o souhlasu: způsob, čas, verze a text');
  // částečná aktualizace nastavení nesmí nic tiše vypnout
  assert.equal((await post(`/api/admin/${b.admin_key}/settings`, { delay_minutes: 0 })).status, 200);
  const keep = db.prepare('SELECT consent_staff_entry c, fallback f, strip_diacritics d, owner_email o FROM businesses WHERE id=?').get(b.id);
  assert.deepEqual([keep.c, keep.f, keep.d, keep.o], [1, 1, 1, 'majitel@example.cz']); step('neuvedená pole v nastavení zachovají dosavadní hodnotu');
  // ústní souhlas lze vypnout
  db.prepare('UPDATE businesses SET consent_staff_entry=0 WHERE id=?').run(b.id);
  const noVerbal = await mk({ contact: '604000111' }); assert.equal(noVerbal.status, 422); assert.ok((await noVerbal.json()).needsClient);
  assert.equal((await cpost({ contact: '604000111', consent: true })).status, 201); step('majitel vypne ústní souhlas: zaměstnanec nemůže, klient přes QR ano');
  db.prepare('UPDATE businesses SET consent_staff_entry=1 WHERE id=?').run(b.id);
  // odmítnutí u pokladny
  assert.equal((await post(`/api/staff/${b.staff_key}/refusal`, { contact: '605 222 333' })).status, 200);
  assert.equal((await mk({ contact: '605222333' })).status, 422); assert.equal((await cpost({ contact: '605222333', consent: true })).status, 422); step('„klient nechce zprávy“: kontakt je zablokován pro zaměstnance i QR');
  // QR a plakát
  const svg = await fetch(U(`/qr/${pub}.svg?s=${staffId}`)); const svgT = await svg.text();
  assert.equal(svg.headers.get('content-type'), 'image/svg+xml'); assert.ok(svgT.includes('<svg') && svgT.length > 1000); step('QR kód se generuje (SVG)');
  const csv = await (await fetch(U(`/api/admin/${b.admin_key}/export`))).text(); assert.ok(csv.includes('zpusob_souhlasu') && csv.includes('client_self') && csv.includes('staff_verbal')); step('export obsahuje způsob a čas souhlasu');
  for (const pg of [`/k/${pub}`, `/p/${pub}`]) assert.equal((await fetch(U(pg))).status, 200, pg);
  assert.equal((await fetch(U('/k/neexistuje'))).status, 404); step('stránka souhlasu a plakát se načtou, neplatný odkaz = 404');

  // administrace
  const dash = await (await fetch(U(`/api/admin/${b.admin_key}/dashboard?days=30`))).json();
  assert.equal(dash.stats.google, 2); assert.equal(dash.stats.rated, 2); assert.ok(dash.stats.callBack.length >= 1); step('dashboard: konverze, hodnocení, koho zavolat');
  assert.equal((await post(`/api/admin/${b.admin_key}/settings`, { name: b.name, channel: 'whatsapp', delay_minutes: 30 })).status, 200); step('majitel přepne kanál na WhatsApp (tarif Standard ho zahrnuje)');
  db.prepare("UPDATE businesses SET plan='start' WHERE id=?").run(b.id);
  assert.equal((await post(`/api/admin/${b.admin_key}/settings`, { name: b.name, channel: 'whatsapp' })).status, 422); step('tarif Start WhatsApp nezahrnuje');
  const rid = db.prepare("SELECT id FROM requests WHERE contact_value='anna@example.cz'").get().id;
  assert.equal((await fetch(U(`/api/admin/${b.admin_key}/requests/${rid}`), { method: 'DELETE' })).status, 200);
  assert.equal(db.prepare('SELECT contact_value v, feedback f FROM requests WHERE id=?').get(rid).v, null); step('právo na výmaz smaže osobní údaje');
  assert.equal((await fetch(U('/api/admin/spatnyklic/dashboard'))).status, 404); step('špatný klíč = 404');

  // retence
  db.prepare("UPDATE requests SET created_at=created_at-?").run(100 * 86400000);
  assert.ok(core.runRetention() >= 1);
  assert.equal(db.prepare("SELECT COUNT(*) c FROM requests WHERE contact_value IS NOT NULL").get().c, 0); step('retence 90 dní: kontakty anonymizovány, statistiky zůstaly');
  assert.equal(core.stats(b.id, 365).rated, 2);

  // limit tarifu
  db.prepare('DELETE FROM requests WHERE business_id=?').run(b.id);
  for (let i = 0; i < 100; i++) core.createRequest(b, { staffId, contact: `+42077${String(1000000 + i)}`, consent: true });
  const over = await mk({ contact: '+420700000001' }); const overJ = await over.json(); assert.equal(over.status, 422); assert.ok(overJ.limit, JSON.stringify(overJ)); step('měsíční limit tarifu (100 kontaktů u Start) se vynucuje');

  const lead = await post('/api/lead', { name: 'Test', contact: '777000111', consent: true }); assert.equal(lead.status, 201);
  assert.equal((await post('/api/lead', { contact: '777000111' })).status, 422); assert.equal(db.prepare('SELECT COUNT(*) c FROM leads').get().c, 1); step('poptávka z landing stránky (souhlas povinný)');
  assert.equal((await (await fetch(U('/api/resolve/' + b.admin_key))).json()).path, '/a/' + b.admin_key);
  assert.equal((await (await fetch(U('/api/resolve/' + b.staff_key))).json()).path, '/s/' + b.staff_key);
  assert.equal((await fetch(U('/api/resolve/nesmyslnyklic1234567890'))).status, 404); step('vstup do appky rozpozná odkaz majitele i zaměstnance');
  for (const pg of ['/', '/app', '/roi', `/s/${b.staff_key}`, `/a/${b.admin_key}`, '/r/' + tok, '/style.css']) assert.equal((await fetch(U(pg))).status, 200, pg); step('všechny stránky se načtou');
  app.close(); log(`\n${n} kontrol OK`); process.exit(0);
})().catch((e) => { console.log = log; console.error('SELHALO:', e); process.exit(1); });
