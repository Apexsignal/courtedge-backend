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
  const over = await mk({ contact: '+420700000001' }); assert.equal(over.status, 422); assert.ok((await over.json()).limit); step('měsíční limit tarifu (100 kontaktů u Start) se vynucuje');

  const lead = await post('/api/lead', { name: 'Test', contact: '777000111', consent: true }); assert.equal(lead.status, 201);
  assert.equal((await post('/api/lead', { contact: '777000111' })).status, 422); assert.equal(db.prepare('SELECT COUNT(*) c FROM leads').get().c, 1); step('poptávka z landing stránky (souhlas povinný)');
  assert.equal((await (await fetch(U('/api/resolve/' + b.admin_key))).json()).path, '/a/' + b.admin_key);
  assert.equal((await (await fetch(U('/api/resolve/' + b.staff_key))).json()).path, '/s/' + b.staff_key);
  assert.equal((await fetch(U('/api/resolve/nesmyslnyklic1234567890'))).status, 404); step('vstup do appky rozpozná odkaz majitele i zaměstnance');
  for (const pg of ['/', '/app', '/roi', `/s/${b.staff_key}`, `/a/${b.admin_key}`, '/r/' + tok, '/style.css']) assert.equal((await fetch(U(pg))).status, 200, pg); step('všechny stránky se načtou');
  app.close(); log(`\n${n} kontrol OK`); process.exit(0);
})().catch((e) => { console.log = log; console.error('SELHALO:', e); process.exit(1); });
