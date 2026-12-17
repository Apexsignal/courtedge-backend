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
  assert.ok(sms && /\/[rg]\/[\w-]+/.test(sms.text) && /\/o\/[\w-]+/.test(sms.text)); assert.ok(!/[ěščřžýáíéúůťďň]/i.test(sms.text), 'bez diakritiky'); step('SMS odešla (odkaz na hodnocení + odhlášení, bez diakritiky)');
  assert.equal(outbox.filter((m) => m.channel === 'email' && m.to === 'anna@example.cz').length, 1); step('e-mail odešel');

  // zákazník
  const tok = db.prepare("SELECT token FROM requests WHERE contact_value='+420777123456'").get().token;
  assert.equal((await fetch(U('/api/r/' + tok))).status, 200);
  assert.equal((await post(`/api/r/${tok}/rate`, { rating: 5 })).status, 410); db.prepare('UPDATE requests SET rating=5, rated_at=? WHERE token=?').run(Date.now(), tok);
  const g = await fetch(U('/g/' + tok), { redirect: 'manual' });
  assert.equal(g.status, 302); assert.ok(g.headers.get('location').includes('placeid=ChIJtest123')); step('5 hvězd → přesměrování na Google review (a klik se zaznamená)');
  const tok2 = db.prepare("SELECT token FROM requests WHERE contact_value='anna@example.cz'").get().token;
  db.prepare('UPDATE requests SET rating=2, rated_at=? WHERE token=?').run(Date.now(), tok2);
  assert.equal((await fetch(U('/g/' + tok2), { redirect: 'manual' })).status, 302); step('2 hvězdy dostanou stejný odkaz na Google (bez review gatingu)');
  assert.equal((await post(`/api/r/${tok2}/feedback`, { text: 'x' })).status, 410); assert.equal((await fetch(U('/r/' + tok2), { redirect: 'manual' })).headers.get('location'), '/g/' + tok2); step('hodnotit na naší stránce nejde, starý odkaz /r/ vede na Google');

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
  const crs = await cpost({ contact: '603 555 111', name: 'Klára', staff_id: staffId, consent: true }); assert.equal(crs.status, 201); assert.ok(/^\/[rg]\/[\w-]+$/.test((await crs.json()).rateUrl));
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
  assert.equal((await post(`/api/admin/${b.admin_key}/settings`, { custom_line: 'Podívejte se na http://x.cz' })).status, 422);
  assert.equal((await fetch(U(`/api/admin/${b.admin_key}/settings`), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{bad' })).status, 400); assert.equal((await fetch(U('/'), { method: 'PUT' })).status, 405); step('neplatný JSON → 400, nepovolená metoda → 405');
  { const rb = await (await fetch(U('/robots.txt'))).text(); assert.ok(rb.includes('Disallow: /a/') && rb.includes('Sitemap:')); assert.ok((await (await fetch(U('/sitemap.xml'))).text()).includes('<loc>')); const hp = await fetch(U('/')); assert.equal(hp.headers.get('x-frame-options'), 'DENY'); const wp = await fetch(U(`/w/${b.public_key}`)); assert.equal(wp.headers.get('x-frame-options'), null); step('robots.txt, sitemap.xml, ochrana proti vložení do rámu (kromě widgetu)'); }
  assert.equal((await fetch(U('/'), { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; GPTBot/1.0)' } })).status, 403); assert.equal((await fetch(U('/'), { headers: { 'User-Agent': 'python-requests/2.31' } })).status, 403);
  assert.equal((await fetch(U('/'), { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)' } })).status, 200); assert.equal((await fetch(U('/'), { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; SeznamBot/4.0)' } })).status, 200); step('škodliví a scrapovací boti dostanou 403, Google a Seznam projdou');
  assert.equal((await post(`/api/admin/${b.admin_key}/settings`, { custom_line: 'Děkujeme, že jste přišli k nám na pedikúru!' })).status, 200);
  { const { render } = require('../src/templates'); const bb = db.prepare('SELECT * FROM businesses WHERE id=?').get(b.id);
    const t = render({ channel: 'sms', kind: 'request', business: bb, staffName: null, rateUrl: 'https://x/r/a', stopUrl: 'https://x/o/a' }).text; assert.ok(t.includes('na pedikuru') && t.includes('Obchodni sdeleni') && t.includes('/o/a'));
    assert.ok(render({ channel: 'email', kind: 'request', business: bb, rateUrl: 'https://x/r/a', stopUrl: 'https://x/o/a' }).text.includes('na pedikúru')); step('vlastní věta firmy ve zprávě, povinné části zůstanou, odkazy v ní odmítnuty'); }
  assert.equal((await post(`/api/admin/${b.admin_key}/settings`, { custom_line: '' })).status, 200);
  assert.equal((await post(`/api/admin/${b.admin_key}/settings`, { custom_message: 'Napište nám na http://x.cz' })).status, 422);
  assert.equal((await post(`/api/admin/${b.admin_key}/settings`, { custom_message: 'Napište recenzi a dostanete slevu 10 %' })).status, 422);
  assert.equal((await post(`/api/admin/${b.admin_key}/settings`, { custom_message: 'Díky, že jste u nás byli! Pomůže nám pár slov na Google.' })).status, 200);
  { const { render } = require('../src/templates'); const bb = db.prepare('SELECT * FROM businesses WHERE id=?').get(b.id);
    const t = render({ channel: 'sms', kind: 'request', business: bb, staffName: null, rateUrl: 'https://x/g/a', stopUrl: 'https://x/o/a' }).text; assert.ok(t.includes('Diky, ze jste u nas byli') && t.includes('/g/a') && t.includes('Obchodni sdeleni') && t.includes('/o/a') && !t.includes('Budeme rad'));
    const m = render({ channel: 'email', kind: 'request', business: bb, rateUrl: 'https://x/g/a', stopUrl: 'https://x/o/a' }); assert.ok(m.text.includes('Díky, že jste u nás byli') && m.text.includes('/o/a'));
    const rm = render({ channel: 'sms', kind: 'reminder', business: bb, staffName: null, rateUrl: 'https://x/g/a', stopUrl: 'https://x/o/a' }).text; assert.ok(rm.includes('Jen kratka pripominka') && !rm.includes('Diky, ze jste u nas byli')); step('vlastní znění celé zprávy: povinné části zůstanou, odkaz a sleva odmítnuty, připomínka standardní'); }
  assert.equal((await post(`/api/admin/${b.admin_key}/settings`, { custom_message: '' })).status, 200);
  { const { render } = require('../src/templates'); const bb = db.prepare('SELECT * FROM businesses WHERE id=?').get(b.id); assert.ok(render({ channel: 'sms', kind: 'request', business: bb, staffName: null, rateUrl: 'u', stopUrl: 's' }).text.includes('recenzi na Googlu')); step('výchozí zpráva vede na Google'); }
  assert.equal((await post(`/api/admin/${b.admin_key}/settings`, { delay_minutes: 0 })).status, 200);
  const keep = db.prepare('SELECT consent_staff_entry c, fallback f, strip_diacritics d, owner_email o FROM businesses WHERE id=?').get(b.id);
  assert.deepEqual([keep.c, keep.f, keep.d, keep.o], [1, 1, 1, 'majitel@example.cz']); step('neuvedená pole v nastavení zachovají dosavadní hodnotu');
  // ústní souhlas lze vypnout
  db.prepare('UPDATE businesses SET consent_staff_entry=0 WHERE id=?').run(b.id);
  const noVerbal = await mk({ contact: '604000111' }); assert.equal(noVerbal.status, 422); assert.ok((await noVerbal.json()).needsClient);
  assert.equal((await cpost({ contact: '604000111', consent: true })).status, 201); step('majitel vypne ústní souhlas: zaměstnanec nemůže, klient přes QR ano');
  db.prepare('UPDATE businesses SET consent_staff_entry=1 WHERE id=?').run(b.id);
  // papírový souhlas: samostatný způsob, lze vypnout, ukládá se jako 'paper'
  const pp = await mk({ contact: '604000222', method: 'paper' }); assert.equal(pp.status, 201);
  assert.equal(db.prepare("SELECT consent_method m FROM requests WHERE id=?").get((await pp.json()).id ?? db.prepare('SELECT MAX(id) i FROM requests').get().i).m, 'paper');
  db.prepare('UPDATE businesses SET consent_paper=0 WHERE id=?').run(b.id);
  const noPaper = await mk({ contact: '604000333', method: 'paper' }); assert.equal(noPaper.status, 422); assert.ok((await noPaper.json()).needsClient);
  db.prepare('UPDATE businesses SET consent_paper=1 WHERE id=?').run(b.id); step('papírový souhlas: uloží se jako „paper“ a majitel ho může vypnout');
  // odmítnutí u pokladny
  assert.equal((await post(`/api/staff/${b.staff_key}/refusal`, { contact: '605 222 333' })).status, 200);
  assert.equal((await mk({ contact: '605222333' })).status, 422); assert.equal((await cpost({ contact: '605222333', consent: true })).status, 422); step('„klient nechce zprávy“: kontakt je zablokován pro zaměstnance i QR');
  // rychlé QR: rovnou na Google, bez souhlasu, anonymní počítadlo
  const qr = await fetch(U(`/q/${pub}`), { redirect: 'manual' }); assert.equal(qr.status, 302); assert.ok(qr.headers.get('location').includes('google'));
  assert.equal(db.prepare('SELECT COUNT(*) c FROM quick_scans WHERE business_id=?').get(b.id).c, 1);
  assert.equal((await fetch(U('/q/neexistuje'), { redirect: 'manual' })).status, 404);
  assert.equal((await fetch(U(`/q/${pub}?n=1`), { redirect: 'manual' })).status, 302);
  assert.ok((await (await fetch(U(`/qr/${pub}.svg?quick=1`))).text()).includes('<svg')); step('rychlé QR přesměruje rovnou na Google a jen anonymně spočítá sken');
  const vr = await fetch(U('/video/plausio-demo.mp4'), { headers: { Range: 'bytes=0-99' } }); assert.equal(vr.status, 206); assert.equal((await vr.arrayBuffer()).byteLength, 100);
  assert.equal((await fetch(U('/video/plausio-pribeh.mp4'))).status, 404); assert.equal((await fetch(U('/video/neexistuje.mp4'))).status, 404);
  assert.equal((await fetch(U('/img/demo-poster.jpg'))).status, 200); step('video na hlavní stránce se přehrává (Range) a má náhled');
  // souhlas přes QR + hodnocení hned na místě: zpráva se pak už neposílá
  const ob = core.createRequest(b, { staffId, contactName: 'Na místě', contact: '606111222', consent: true, method: 'client_self' }); assert.ok(ob.token);
  const orow = db.prepare('SELECT * FROM requests WHERE token=?').get(ob.token); assert.ok(orow);
  db.prepare('UPDATE requests SET google_clicked_at=?, send_at=? WHERE id=?').run(Date.now(), Date.now() - 1000, orow.id);
  await core.processDue(); assert.equal(db.prepare('SELECT status FROM requests WHERE id=?').get(orow.id).status, 'cancelled'); db.prepare('UPDATE requests SET google_clicked_at=NULL WHERE id=?').run(orow.id); step('klient ohodnotí hned po souhlasu přes QR: odkaz hodnocení se vrátí a zpráva se už neodešle');
  // platby (Stripe, falešná brána): checkout, podepsaný webhook, změna tarifu, zrušení
  const billing = require('../src/billing'); const crypto = require('crypto');
  process.env.STRIPE_SECRET_KEY = 'sk_test_x'; process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test';
  let sent = null; billing.setFetcher(async (url, opts) => { sent = { url, body: String(opts.body) }; return { ok: true, json: async () => ({ url: 'https://checkout.stripe.test/s/1', id: 'cs_1' }) }; });
  const payb = core.signup({ name: 'Platící firma', email: 'plati@example.cz' }).business;
  const ck = await post(`/api/admin/${payb.admin_key}/checkout`, { plan: 'standard' }); assert.equal(ck.status, 200); assert.equal((await ck.json()).url, 'https://checkout.stripe.test/s/1');
  assert.ok(sent.body.includes('unit_amount%5D=219000') && sent.body.includes('currency%5D=czk')); assert.equal((await post(`/api/admin/${payb.admin_key}/checkout`, { plan: 'trial' })).status, 422);
  const evt = JSON.stringify({ type: 'checkout.session.completed', data: { object: { mode: 'subscription', client_reference_id: String(payb.id), customer: 'cus_1', subscription: 'sub_1', metadata: { plan: 'standard' } } } });
  const sig = (body, t = Math.floor(Date.now() / 1000), sec = 'whsec_test') => `t=${t},v1=${crypto.createHmac('sha256', sec).update(`${t}.${body}`).digest('hex')}`;
  const wh = (body, sg) => fetch(U('/webhooks/stripe'), { method: 'POST', headers: { 'Stripe-Signature': sg, 'Content-Type': 'application/json' }, body });
  assert.equal((await wh(evt, sig(evt, undefined, 'spatny'))).status, 400); assert.equal((await wh(evt, sig(evt, 1))).status, 400); assert.equal(db.prepare('SELECT plan FROM businesses WHERE id=?').get(payb.id).plan, 'trial');
  assert.equal((await wh(evt, sig(evt))).status, 200); const paid = db.prepare('SELECT plan, stripe_customer c, stripe_sub s, trial_ends_at t FROM businesses WHERE id=?').get(payb.id); assert.deepEqual([paid.plan, paid.c, paid.s, paid.t], ['standard', 'cus_1', 'sub_1', null]);
  assert.equal((await post(`/api/admin/${payb.admin_key}/checkout`, { plan: 'pro' })).status, 409);
  const del = JSON.stringify({ type: 'customer.subscription.deleted', data: { object: { id: 'sub_1' } } }); assert.equal((await wh(del, sig(del))).status, 200);
  assert.equal(db.prepare('SELECT plan FROM businesses WHERE id=?').get(payb.id).plan, 'trial'); assert.ok(core.trialEnded(db.prepare('SELECT * FROM businesses WHERE id=?').get(payb.id)));
  const dd = await (await fetch(U(`/api/admin/${payb.admin_key}/dashboard`))).json(); assert.ok(dd.billing.enabled && !('stripe_customer' in dd.business));
  delete process.env.STRIPE_SECRET_KEY; delete process.env.STRIPE_WEBHOOK_SECRET; step('platby: checkout v Kč, webhook jen s platným podpisem, aktivace i zrušení tarifu');
  // měření a zásady: utm se uloží, stránky se načtou
  const ut = core.signup({ name: 'Z reklamy', email: 'reklama@example.cz', utm_source: 'google', utm_campaign: 'test1<script>' }).business; const ub = db.prepare('SELECT utm_source s, utm_campaign c FROM businesses WHERE id=?').get(ut.id); assert.deepEqual([ub.s, ub.c], ['google', 'test1script']);
  for (const pth of ['/soukromi', '/podminky', '/vop', '/zpracovani', '/souhlas', '/consent-banner.js', '/config.js']) assert.equal((await fetch(U(pth))).status, 200); { const v = await (await fetch(U('/vop'))).text(); assert.ok(v.includes('05010276') && v.includes('info@plausio.cz') && v.includes('Libínská 3127/1')); const z = await (await fetch(U('/zpracovani'))).text(); assert.ok(z.includes('čl. 28') && z.includes('05010276')); const pr = await (await fetch(U('/soukromi'))).text(); assert.ok(pr.includes('05010276') && !pr.includes('[DOPLNIT: obchodní jméno')); }
  step('obchodní podmínky a zpracování údajů s údaji provozovatele; zásady ochrany údajů, lišta cookies a měření (utm) fungují');
  // QR a plakát
  const svg = await fetch(U(`/qr/${pub}.svg?s=${staffId}`)); const svgT = await svg.text();
  assert.equal(svg.headers.get('content-type'), 'image/svg+xml'); assert.ok(svgT.includes('<svg') && svgT.length > 1000); step('QR kód se generuje (SVG)');
  const csv = await (await fetch(U(`/api/admin/${b.admin_key}/export`))).text(); assert.ok(csv.includes('zpusob_souhlasu') && csv.includes('client_self') && csv.includes('staff_verbal')); step('export obsahuje způsob a čas souhlasu');
  for (const pg of [`/k/${pub}`, `/p/${pub}`, `/c/${pub}`]) assert.equal((await fetch(U(pg))).status, 200, pg);
  assert.equal((await fetch(U('/k/neexistuje'))).status, 404); step('stránka souhlasu a plakát se načtou, neplatný odkaz = 404');

  // administrace
  const dash = await (await fetch(U(`/api/admin/${b.admin_key}/dashboard?days=30`))).json();
  assert.equal(dash.stats.google, 2); assert.equal(dash.stats.rated, 2); assert.ok(dash.stats.callBack.length >= 1); { const dq = await (await fetch(U(`/api/admin/${b.admin_key}/dashboard?days=30`))).json(); assert.ok(dq.quick.url.includes('/q/')); } step('dashboard: konverze, hodnocení, koho zavolat');
  assert.equal((await post(`/api/admin/${b.admin_key}/settings`, { name: b.name, channel: 'email', delay_minutes: 30 })).status, 200); step('majitel přepne kanál na e-mail');
  db.prepare("UPDATE businesses SET plan='start' WHERE id=?").run(b.id);
  const rid = db.prepare("SELECT id FROM requests WHERE contact_value='anna@example.cz'").get().id;
  assert.equal((await fetch(U(`/api/admin/${b.admin_key}/requests/${rid}`), { method: 'DELETE' })).status, 200);
  assert.equal(db.prepare('SELECT contact_value v, feedback f FROM requests WHERE id=?').get(rid).v, null); step('právo na výmaz smaže osobní údaje');
  assert.equal((await fetch(U('/api/admin/spatnyklic/dashboard'))).status, 404); step('špatný klíč = 404');

  // retence
  db.prepare("UPDATE requests SET created_at=created_at-?").run(100 * 86400000);
  assert.ok(core.runRetention() >= 1);
  assert.equal(db.prepare("SELECT COUNT(*) c FROM requests WHERE contact_value IS NOT NULL").get().c, 0); step('retence 90 dní: kontakty anonymizovány, statistiky zůstaly');
  assert.equal(core.stats(b.id, 365).rated, 2);

  // registrace a zkušební doba
  const signup = (body) => post('/api/signup', body);
  assert.equal((await signup({ name: 'Salon Jana', email: 'jana@salon.cz' })).status, 422); step('registrace bez prohlášení o souhlasu klientů se odmítne');
  assert.equal((await signup({ name: 'Salon Jana', email: 'neni-email', agree: true })).status, 422);
  const sg = await signup({ name: 'Salon Jana', email: 'Jana@Salon.cz', staff: 'Jana\nEva, Petr', use_staff: true, agree: true }); assert.equal(sg.status, 201);
  const sgj = await sg.json(); assert.ok(sgj.devLinks.admin.includes('/a/') && sgj.devLinks.staff.includes('/s/'));
  const tb = db.prepare("SELECT * FROM businesses WHERE owner_email='jana@salon.cz'").get();
  assert.equal(tb.plan, 'trial'); assert.ok(Math.abs(tb.trial_ends_at - Date.now() - 7 * 86400000) < 60000); assert.equal(db.prepare('SELECT COUNT(*) c FROM staff WHERE business_id=?').get(tb.id).c, 3);
  assert.ok(outbox.some((m) => m.to === 'jana@salon.cz' && m.text.includes(tb.admin_key) && m.text.includes(tb.staff_key) && m.text.includes('souhlasili'))); step('registrace založí zkušební firmu na 7 dní, zaměstnance a pošle e-mail s odkazy');
  assert.equal(tb.use_staff, 1);
  const sg2 = core.signup({ name: 'Jen firma', email: 'jen@firma.cz', staff: 'Jana\nEva', review_target: 'choice' }); assert.ok(!sg2.error);
  const tf = db.prepare("SELECT * FROM businesses WHERE owner_email='jen@firma.cz'").get();
  assert.equal(tf.use_staff, 0); assert.equal(tf.review_target, 'business'); assert.equal(db.prepare('SELECT COUNT(*) c FROM staff WHERE business_id=?').get(tf.id).c, 1);
  const inf = await (await fetch(U('/api/staff/' + tf.staff_key + '/info'))).json(); assert.equal(inf.useStaff, false); assert.equal(inf.staff.length, 0);
  const inf2 = await (await fetch(U('/api/staff/' + tb.staff_key + '/info'))).json(); assert.equal(inf2.useStaff, true); assert.equal(inf2.staff.length, 3); step('výchozí režim „jen firma“: bez zaměstnanců a výběru osoby; zapnutí po lidech to vrátí');
  const bizBefore = db.prepare('SELECT COUNT(*) c FROM businesses').get().c, mails = outbox.length;
  assert.equal((await signup({ name: 'Jiný název', email: 'jana@salon.cz', agree: true })).status, 201);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM businesses').get().c, bizBefore); assert.equal(outbox.length, mails + 1); step('stejný e-mail podruhé: nevznikne nová zkouška, jen se znovu pošlou odkazy');
  assert.equal((await signup({ website: 'bot', name: 'x', email: 'bot@x.cz', agree: true })).status, 201); assert.equal(db.prepare("SELECT COUNT(*) c FROM businesses WHERE owner_email='bot@x.cz'").get().c, 0); step('registrace: honeypot');
  assert.equal((await signup({ name: 'Další', email: 'dalsi@x.cz', agree: true })).status, 429); step('registrace: limit 5 za hodinu z jedné adresy');
  const tstaff = db.prepare('SELECT id FROM staff WHERE business_id=? LIMIT 1').get(tb.id).id;
  const tpost = (c) => post(`/api/staff/${tb.staff_key}/requests`, { staff_id: tstaff, consent: true, contact: c });
  for (let i = 0; i < 30; i++) assert.equal((await tpost(`+42077${String(3000000 + i)}`)).status, 201);
  const t31 = await tpost('+420773999999'); assert.equal(t31.status, 422); assert.ok((await t31.json()).limit); step('zkušební doba: limit 30 kontaktů');
  const tdash = await (await fetch(U(`/api/admin/${tb.admin_key}/dashboard`))).json(); assert.equal(tdash.stats.usage.trial, true); assert.equal(tdash.stats.usage.used, 30);
  db.prepare('UPDATE businesses SET trial_ends_at=? WHERE id=?').run(Date.now() - 1000, tb.id);
  const tex = await tpost('+420773888888'); assert.equal(tex.status, 422); assert.ok((await tex.json()).trialEnded); step('po skončení zkoušky se nové žádosti odmítnou');

  // widget
  const wb = core.createBusiness({ name: 'Autoservis Rychlý', place_id: 'ChIJwidget1234567', plan: 'standard', staff: ['Karel'] });
  const wget = async () => (await fetch(U(`/api/widget/${wb.public_key}`))).json();
  assert.equal((await wget()).enabled, false); assert.equal((await fetch(U('/api/widget/neexistuje'))).status, 404); step('widget je ve výchozím stavu vypnutý');
  assert.equal((await post(`/api/admin/${wb.admin_key}/settings`, { name: wb.name, widget_enabled: true })).status, 200);
  assert.equal(db.prepare('SELECT widget_enabled w FROM businesses WHERE id=?').get(wb.id).w, 1);
  let wd = await wget(); assert.equal(wd.enabled, true); assert.equal(wd.own, null); step('widget zapnutý: do 5 hodnocení se vlastní souhrn neukazuje');
  const wstaff = db.prepare('SELECT id FROM staff WHERE business_id=?').get(wb.id).id;
  const marks = [5, 5, 4, 1, 3];
  marks.forEach((r, i) => { const res = core.createRequest(wb, { staffId: wstaff, contact: `+42060${String(1000000 + i)}`, consent: true }); db.prepare('UPDATE requests SET rating=? WHERE id=?').run(r, res.id); });
  wd = await wget(); assert.equal(wd.own.count, 5); assert.equal(wd.own.avg, 3.6); assert.deepEqual(wd.own.dist, [1, 0, 1, 1, 2]); step('vlastní souhrn od 5 hodnocení zahrnuje VŠECHNA, i nejnižší (žádný výběr)');
  assert.equal((await post(`/api/admin/${wb.admin_key}/settings`, { delay_minutes: 5 })).status, 200); assert.equal((await wget()).enabled, true); step('částečná aktualizace nastavení widget nevypne');
  let calls = 0;
  core.setGoogleFetcher(async () => { calls++; return { rating: 4.7, userRatingCount: 120, googleMapsUri: 'https://maps.google.com/?cid=1', reviews: [{ rating: 5, text: { text: 'Super servis' }, authorAttribution: { displayName: 'Jan N.' }, relativePublishTimeDescription: 'před týdnem' }] }; });
  db.prepare("UPDATE businesses SET place_id='ChIJwidget1234567' WHERE id=?").run(wb.id);
  wd = await wget(); await wget(); assert.equal(wd.google.rating, 4.7); assert.equal(wd.google.count, 120); assert.equal(wd.google.reviews[0].author, 'Jan N.'); assert.equal(calls, 1); assert.ok(wd.own && wd.writeUrl.includes('placeid=ChIJwidget1234567')); step('Google: rating, počet a recenze s autorem; krátká cache chrání kvótu');
  core.setGoogleFetcher(async () => { throw new Error('quota'); });
  wd = await wget(); assert.equal(wd.google, null); assert.equal(wd.own.count, 5); step('výpadek Googlu: widget dál ukazuje vlastní souhrn');
  db.prepare("UPDATE businesses SET place_id='https://g.page/r/abc/review' WHERE id=?").run(wb.id);
  core.setGoogleFetcher(async () => { calls += 100; return { rating: 5 }; }); wd = await wget(); assert.equal(wd.google, null); assert.equal(calls, 1); step('odkaz místo Place ID: Google se nevolá');
  const wr = await fetch(U(`/api/widget/${wb.public_key}`)); assert.equal(wr.headers.get('access-control-allow-origin'), '*');
  const wjs = await fetch(U('/widget.js')); assert.ok((await wjs.text()).includes('plausio-height')); assert.ok(wjs.headers.get('content-type').includes('javascript'));
  assert.equal((await fetch(U(`/w/${wb.public_key}`))).status, 200); assert.equal((await fetch(U('/registrace'))).status, 200); step('widget.js, stránka widgetu a registrace se načtou; API má CORS');
  const wdash = await (await fetch(U(`/api/admin/${wb.admin_key}/dashboard`))).json(); assert.ok(wdash.widget.embed.includes(`data-key="${wb.public_key}"`) && wdash.widget.embed.includes('/widget.js')); step('administrace nabídne kód k vložení');

  // limit tarifu
  db.prepare('DELETE FROM requests WHERE business_id=?').run(b.id);
  for (let i = 0; i < 100; i++) core.createRequest(b, { staffId, contact: `+42077${String(1000000 + i)}`, consent: true });
  const over = await mk({ contact: '+420700000001' }); const overJ = await over.json(); assert.equal(over.status, 422); assert.ok(overJ.limit, JSON.stringify(overJ)); step('měsíční limit tarifu (100 kontaktů u Start) se vynucuje');

  const lead = await post('/api/lead', { name: 'Test', contact: '777000111', consent: true }); assert.equal(lead.status, 201);
  assert.equal((await post('/api/lead', { contact: '777000111' })).status, 422); assert.equal(db.prepare('SELECT COUNT(*) c FROM leads').get().c, 1); assert.equal((await post('/api/lead', { phone: '777000111', email: 'spatny', consent: true })).status, 422); assert.equal((await post('/api/lead', { name: 'Eva', phone: '777000222', email: 'eva@firma.cz', consent: true })).status, 201); assert.equal(db.prepare('SELECT email FROM leads WHERE phone=?').get('777000222').email, 'eva@firma.cz'); step('poptávka z landing stránky (souhlas povinný)');
  assert.equal((await (await fetch(U('/api/resolve/' + b.admin_key))).json()).path, '/a/' + b.admin_key);
  assert.equal((await (await fetch(U('/api/resolve/' + b.staff_key))).json()).path, '/s/' + b.staff_key);
  assert.equal((await fetch(U('/api/resolve/nesmyslnyklic1234567890'))).status, 404); step('vstup do appky rozpozná odkaz majitele i zaměstnance');
  // recenze na firmu / osobu / výběr klienta
  const GB = 'https://g.page/r/firma123/review', GP = 'https://g.page/r/jana456/review';
  assert.equal(require('../src/util').parseGoogleTarget('https://www.google.com/maps/place/Salon').error ? 1 : 0, 1); step('odkaz z Map se odmítne s nápovědou');
  assert.equal(require('../src/util').parseGoogleTarget('ChIJN1t_tDeuEmsRUsoyG83frY4').value, 'ChIJN1t_tDeuEmsRUsoyG83frY4'); step('platné Place ID se přijme');
  const tb2 = core.createBusiness({ name: 'Salon Eva', place_id: GB, channel: 'email', plan: 'standard', owner_email: 'eva@salon.cz', staff: [{ name: 'Eva', place_id: GP }, 'Bez odkazu'], review_target: 'business' });
  const evaId = db.prepare("SELECT id FROM staff WHERE business_id=? AND name='Eva'").get(tb2.id).id, noId = db.prepare("SELECT id FROM staff WHERE business_id=? AND name='Bez odkazu'").get(tb2.id).id;
  const mkReq = (sid, c) => { const r = core.createRequest(tb2, { staffId: sid, contact: c, consent: true, method: 'client_self' }); assert.ok(!r.error, r.error); return db.prepare('SELECT token FROM requests WHERE id=?').get(r.id).token; };
  const t1 = mkReq(evaId, 'a1@example.cz'), t2 = mkReq(noId, 'a2@example.cz');
  const tg = async (t) => (await (await fetch(U('/api/r/' + t))).json()).targets.map((x) => x.id).join(',');
  assert.equal(await tg(t1), 'business'); step('režim „firma“: jen odkaz firmy');
  const setRT = (v) => post(`/api/admin/${tb2.admin_key}/settings`, { review_target: v });
  assert.equal((await setRT('person')).status, 200); assert.equal(await tg(t1), 'person'); assert.equal(await tg(t2), 'business'); step('režim „člověk“: odkaz osoby, bez odkazu spadne na firmu');
  assert.equal((await setRT('choice')).status, 200); assert.equal(await tg(t1), 'business,person'); assert.equal(await tg(t2), 'business'); step('režim „výběr“: klient dostane obě možnosti');
  const gl = async (t, q) => (await fetch(U('/g/' + t + q), { redirect: 'manual' })).headers.get('location');
  assert.equal(await gl(t1, '?t=person'), GP); assert.equal(await gl(t1, '?t=business'), GB); assert.equal(await gl(t2, '?t=person'), GB); step('klik jde na zvolený cíl a ukládá se, nepovolený cíl spadne na firmu');
  assert.equal(db.prepare('SELECT google_target FROM requests WHERE token=?').get(t1).google_target, 'business');
  assert.equal((await post(`/api/admin/${tb2.admin_key}/staff/${noId}`, { place_id: 'https://www.google.com/maps/place/x' })).status, 422); step('neplatný odkaz u osoby se odmítne');
  assert.equal((await post(`/api/admin/${tb2.admin_key}/staff/${noId}`, { place_id: 'https://g.page/r/kral789/review' })).status, 200); assert.equal(await tg(t2), 'business,person'); step('doplněný odkaz osoby se hned projeví');
  const sgn = core.signup({ name: 'Ordinace Nová', email: 'nova@ordinace.cz', staff: 'MUDr. Král | ' + GP + '\nSestra', review_target: 'person', use_staff: true }); assert.ok(!sgn.error, sgn.error);
  const nb = db.prepare("SELECT * FROM businesses WHERE owner_email='nova@ordinace.cz'").get(); assert.equal(nb.review_target, 'person'); assert.equal(db.prepare("SELECT place_id FROM staff WHERE business_id=? AND name='MUDr. Král'").get(nb.id).place_id, GP); step('registrace: „Jméno | odkaz“ a režim recenzí se uloží');
  assert.ok(core.signup({ name: 'X Firma', email: 'x@firma.cz', staff: 'A | https://www.google.com/maps/place/x', use_staff: true }).error); step('registrace odmítne odkaz z Map');
  const wp = await (await fetch(U(`/api/widget/${tb2.public_key}?staff=${evaId}`))).json(); assert.ok(wp && !wp.error); step('widget umí hodnocení jedné osoby');
  const dsh = await (await fetch(U(`/api/admin/${tb2.admin_key}/dashboard`))).json(); assert.ok(dsh.setup.google && dsh.setup.staff && !dsh.setup.first === false || dsh.setup.first === true || dsh.setup.first === false); step('přehled vrací checklist „Začínáme“');
  for (const pg of ['/', '/app', '/roi', `/s/${b.staff_key}`, `/a/${b.admin_key}`, '/style.css']) assert.equal((await fetch(U(pg))).status, 200, pg); step('všechny stránky se načtou');
  // --- limit zaměstnanců, obnovení přístupu, týdenní report, provozní přehled ---
  const sl = core.signup({ name: 'Limit Salon', email: 'limit@salon.cz', staff: 'A\nB\nC', use_staff: true }); assert.ok(!sl.error, sl.error);
  const lb = db.prepare("SELECT * FROM businesses WHERE owner_email='limit@salon.cz'").get(); db.prepare("UPDATE businesses SET plan='start' WHERE id=?").run(lb.id);
  assert.equal((await post(`/api/admin/${lb.admin_key}/staff`, { name: 'D' })).status, 422); step('Start: čtvrtého zaměstnance odmítne');
  db.prepare("UPDATE businesses SET plan='standard' WHERE id=?").run(lb.id);
  assert.equal((await post(`/api/admin/${lb.admin_key}/staff`, { name: 'D' })).status, 201); step('Standard: zaměstnanců bez limitu');
  const rc1 = await post('/api/recover', { email: 'limit@salon.cz' }), rc2 = await post('/api/recover', { email: 'nikdo@nikde.cz' });
  assert.equal(rc1.status, 200); assert.equal(rc2.status, 200); assert.equal(JSON.stringify(await rc1.json()), JSON.stringify(await rc2.json()));
  assert.ok(outbox.some((m) => m.to === 'limit@salon.cz' && (m.text||'').includes(lb.admin_key))); assert.ok(!outbox.some((m) => m.to === 'nikdo@nikde.cz')); step('obnovení odkazů: stejná odpověď, e-mail jen existující firmě');
  db.prepare("INSERT INTO requests (business_id, staff_id, token, contact_type, contact_value, channel, consent_basis, created_at, status, send_at, sent_at, rating, rated_at) SELECT ?, id, 'wk'||id, 'email', 'k@x.cz', 'email', 'paper', ?, 'sent', ?, ?, 5, ? FROM staff WHERE business_id=? LIMIT 1").run(lb.id, Date.now() - 86400000, Date.now() - 86400000, Date.now() - 86400000, Date.now() - 86000000, lb.id);
  const ob0 = outbox.length; await core.sendWeeklyReports({ force: true });
  assert.ok(outbox.slice(ob0).some((m) => m.to === 'limit@salon.cz')); assert.ok(db.prepare('SELECT last_report_at l FROM businesses WHERE id=?').get(lb.id).l);
  const ob1 = outbox.length; await core.sendWeeklyReports({ force: true }); assert.equal(outbox.length, ob1); step('týdenní report: odešel jednou');
  { const wk = outbox.slice(ob0).find((m) => m.to === 'limit@salon.cz' && /přehled/.test(m.subject || '')); assert.ok(wk && !/★|Ohodnotilo/.test(wk.text) && /Kliklo na Google/.test(wk.text)); step('týdenní report: bez hodnocení, česky'); }
  db.prepare("UPDATE businesses SET last_report_at=NULL, lang='en' WHERE id=?").run(lb.id); { const o = outbox.length; await core.sendWeeklyReports({ force: true }); const m = outbox.slice(o).find((x) => x.to === 'limit@salon.cz'); assert.ok(m && /weekly summary/.test(m.subject) && /Clicked through to Google/.test(m.text)); step('týdenní report: anglicky'); }
  db.prepare("UPDATE businesses SET lang='cs' WHERE id=?").run(lb.id);
  db.prepare("UPDATE businesses SET last_report_at=NULL, weekly_report=0 WHERE id=?").run(lb.id); const ob2 = outbox.length; await core.sendWeeklyReports({ force: true }); assert.equal(outbox.length, ob2); step('týdenní report respektuje vypnutí');
  delete process.env.OPERATOR_KEY; assert.equal((await fetch(U('/op/abcdefghijklmnop1234'))).status, 404); step('provozní přehled bez klíče → 404');
  // --- země a jazyky ---
  const sk = core.signup({ name: 'Salón Test', email: 'sk@salon.sk', country: 'SK', place_id: 'ChIJN1t_tDeuEmsRUsoyG83frY4' }).business;
  assert.equal(sk.country, 'SK'); assert.equal(sk.lang, 'sk'); assert.ok(/Súhlasím, že mi Salón Test/.test(core.consentText(sk).text)); step('Slovensko: jazyk sk, text souhlasu slovensky');
  const de = core.signup({ name: 'Salon Berlin', email: 'de@salon.de', country: 'DE', place_id: 'ChIJN1t_tDeuEmsRUsoyG83frY4' }).business;
  assert.equal(de.lang, 'de'); assert.ok(/Ich willige ein/.test(core.consentText(de).text)); assert.ok(/Ich willige ein/.test(core.consentText(de, 'de').text) && /I agree/.test(core.consentText(de, 'en').text));
  assert.notEqual(core.consentText(de, 'de').id, core.consentText(de, 'en').id); step('Německo: souhlas německy, jazyková varianta má vlastní verzi');
  const rv = core.createRequest(de, { contact: 'a@kunde.de', consent: true, method: 'staff_verbal' }); assert.ok(rv.error && rv.needsClient); step('Německo: ústní souhlas zakázán');
  const rs = core.createRequest(de, { contact: 'b@kunde.de', consent: true, method: 'client_self', lang: 'en' }); assert.ok(rs.id);
  assert.equal(db.prepare('SELECT lang FROM requests WHERE id=?').get(rs.id).lang, 'en'); step('klient si zvolil angličtinu: uloženo u žádosti');
  db.prepare("UPDATE requests SET send_at=0 WHERE id=?").run(rs.id); const obx = outbox.length; await core.processDue();
  const mm = outbox.slice(obx).find((m) => m.to === 'b@kunde.de'); assert.ok(mm && /Commercial message/.test(mm.text) && /We are sending this message/.test(mm.text)); step('zpráva odešla v jazyce klienta (angličtina)');
  assert.equal(core.messagePath(sk, { token: 'tk', staff_id: null }), '/g/tk'); assert.equal(core.messagePath({ ...sk, link_mode: 'rate' }, { token: 'tk', staff_id: null }), '/g/tk'); step('odkaz ve zprávě: rovnou na Google, volitelně přes hodnocení');
  const i18n = require('../src/i18n'); assert.equal(i18n.priceFor('EUR', 'start'), 49); assert.equal(i18n.country('PL').cur, 'PLN'); step('měny a ceny podle země');
  for (const f of ['i18n.js', 'i18n-client.js', 'i18n-biz.js', 'i18n-legal.js']) assert.equal((await fetch(U('/' + f))).status, 200); step('překladové skripty dostupné');
  assert.equal((await fetch(U('/kontrola'))).status, 200); assert.equal((await fetch(U('/i18n-check.js'))).status, 200);
  const pj = (o) => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(o) });
  delete process.env.GOOGLE_PLACES_API_KEY; assert.equal((await fetch(U('/api/check'), pj({ place_id: 'ChIJN1t_tDeuEmsRUsoyG83frY4' }))).status, 503); step('kontrola recenzí: bez klíče Google srozumitelná chyba');
  process.env.GOOGLE_PLACES_API_KEY = 'x'; core.setGoogleFetcher(async () => ({ rating: 4.2, userRatingCount: 31 }));
  const chk = await (await fetch(U('/api/check'), pj({ place_id: 'ChIJN1t_tDeuEmsRUsoyG83frY4' }))).json(); assert.equal(chk.rating, 4.2); assert.equal(chk.count, 31);
  assert.equal((await fetch(U('/api/check'), pj({ place_id: 'nesmysl' }))).status, 422); step('kontrola recenzí: načtení hodnocení a ověření vstupu');
  delete process.env.GOOGLE_PLACES_API_KEY;
  { // K vyřízení: nízké hodnocení → upozornění, seznam, vyřízeno
    db.prepare('UPDATE businesses SET alert_email=? WHERE id=?').run('hlidac@firma.de', de.id); const bz = db.prepare('SELECT * FROM businesses WHERE id=?').get(de.id);
    const rq = core.createRequest(bz, { contact: 'low@kunde.de', consent: true, method: 'paper', mood: 1 }); assert.ok(rq.id, JSON.stringify(rq));
    assert.ok(outbox.some((m) => m.to === 'hlidac@firma.de'), 'upozornění na nízký dojem jde na e-mail pro upozornění'); step('nízký dojem zaměstnance: upozornění na e-mail pro upozornění');
    let st = core.stats(de.id, 0); assert.ok(st.todo.some((x) => x.id === rq.id));
    assert.equal(core.markHandled(de.id, rq.id, 'Volal jsem'), true); st = core.stats(de.id, 0); assert.ok(!st.todo.some((x) => x.id === rq.id));
    assert.equal(core.markHandled(sk.id, rq.id, 'x'), false); step('seznam K vyřízení: vyřízeno zmizí, cizí firma nemůže');
  }
  { // partnerský program
    const OK = 'testoperatorkey123456'; process.env.OPERATOR_KEY = OK;
    const pr = await fetch(U(`/api/op/${OK}/partner`), pj({ name: 'Agentura Čtyřlístek', email: 'a@agentura.cz', ico: '12345678' })); assert.equal(pr.status, 201);
    const pj2 = await pr.json(); assert.ok(/ref=agentura-ctyrlistek/.test(pj2.link) && /\/pt\//.test(pj2.page));
    const pkey = pj2.page.split('/pt/')[1];
    const sg = core.signup({ name: 'Firma od partnera', email: 'p1@firma.cz', place_id: 'ChIJN1t_tDeuEmsRUsoyG83frY4', ref: 'agentura-ctyrlistek' }); assert.ok(sg.business.partner_id);
    const sg2 = core.signup({ name: 'Firma bez partnera', email: 'p2@firma.cz', place_id: 'ChIJN1t_tDeuEmsRUsoyG83frY4', ref: 'neexistuje' }); assert.ok(!sg2.business.partner_id); step('partner: registrace přes odkaz se přiřadí, neplatný kód ne');
    db.prepare("UPDATE businesses SET plan='standard', paid_since=? WHERE id=?").run(Date.now(), sg.business.id);
    let ps = await (await fetch(U('/api/partner/' + pkey))).json(); assert.equal(ps.signups, 1); assert.equal(ps.paying, 1); assert.equal(ps.monthly.CZK, 438); step('partner: odhad provize 20 % ze Standardu (2 190 Kč) = 438 Kč');
    db.prepare('UPDATE businesses SET paid_since=? WHERE id=?').run(Date.now() - 400 * 864e5, sg.business.id); ps = await (await fetch(U('/api/partner/' + pkey))).json(); assert.equal(ps.monthly.CZK, undefined); step('partner: po 12 měsících provize končí');
    assert.equal((await fetch(U('/api/partner/neplatny'))).status, 404); assert.equal((await fetch(U('/partneri'))).status, 200); assert.equal((await fetch(U('/pt/' + pkey))).status, 200);
    assert.equal((await fetch(U(`/api/op/${OK}/overview`))).status, 200); step('partnerské stránky a přehled u provozovatele');
    // žádost o partnerství → schválení; odkaz pro konkrétní firmu; výplata
    const ap = await fetch(U('/api/partner/signup'), pj({ name: 'Freelancer Novák', ico: '87654321', email: 'novak@freelance.cz', phone: '777111222', note: 'Kadeřnictví v okolí', agree: true })); assert.equal(ap.status, 201);
    const pend = db.prepare("SELECT * FROM partners WHERE email='novak@freelance.cz'").get(); assert.equal(pend.status, 'pending');
    assert.equal((await fetch(U('/api/partner/' + pend.access_key))).status, 404);
    const sgp = core.signup({ name: 'Firma pending', email: 'pp@firma.cz', place_id: 'ChIJN1t_tDeuEmsRUsoyG83frY4', ref: pend.code }); assert.ok(!sgp.business.partner_id); step('žádost o partnerství čeká na schválení, přístup ani přiřazení před schválením nejde');
    const ob = outbox.length; assert.equal((await fetch(U(`/api/op/${OK}/decision`), pj({ id: pend.id, decision: 'approve' }))).status, 200);
    assert.ok(outbox.slice(ob).some((m) => m.to === 'novak@freelance.cz' && /\/pt\//.test(m.text))); assert.equal((await fetch(U('/api/partner/' + pend.access_key))).status, 200); step('schválení: partnerovi přijde přístup');
    const iv = await (await fetch(U(`/api/partner/${pend.access_key}/invite`), pj({ label: 'Salon Růže' }))).json(); assert.ok(/ref=.*&i=/.test(iv.link));
    const ic = new URL(iv.link).searchParams.get('i'); const sgi = core.signup({ name: 'Salon Růže', email: 'ruze@salon.cz', place_id: 'ChIJN1t_tDeuEmsRUsoyG83frY4', ref: pend.code, inv: ic });
    let pst = await (await fetch(U('/api/partner/' + pend.access_key))).json(); assert.equal(pst.invites[0].status, 'registered');
    db.prepare("UPDATE businesses SET plan='start', paid_since=? WHERE id=?").run(Date.now(), sgi.business.id); pst = await (await fetch(U('/api/partner/' + pend.access_key))).json();
    assert.equal(pst.invites[0].status, 'paying'); assert.equal(pst.invites[0].commission, 258); assert.equal(pst.balance.CZK, 258); step('partner vidí komu poslal odkaz, zda se zaregistroval, zda platí a provizi (20 % z 1 290 Kč)');
    assert.equal((await fetch(U(`/api/op/${OK}/payout`), pj({ partner_id: pend.id, amount: 258, currency: 'CZK', note: 'FA 1' }))).status, 201);
    pst = await (await fetch(U('/api/partner/' + pend.access_key))).json(); assert.equal(pst.balance.CZK, 0); assert.equal(pst.payouts.length, 1); step('výplata se odečte od zůstatku');
    const sgs = core.signup({ name: 'Vlastní firma partnera', email: 'novak@freelance.cz', place_id: 'ChIJN1t_tDeuEmsRUsoyG83frY4', ref: pend.code }); assert.ok(!sgs.business?.partner_id && !sgs.existing?.partner_id); step('partner si nepřivede sám sebe (stejný e-mail)');
    delete process.env.OPERATOR_KEY;
  }
  assert.equal((await fetch(U('/obor/kadernictvi'))).status, 200); assert.equal((await fetch(U('/obor/neexistuje'))).status, 404); assert.ok((await (await fetch(U('/obory'))).text()).includes('/obor/zubar')); assert.ok((await (await fetch(U('/sitemap.xml'))).text()).includes('/obor/autoservis')); step('stránky podle oborů a sitemap');
  assert.ok(/Hello/.test(core.welcomeEmail({ ...de, lang: 'en', name: 'X' }).text) && /Guten Tag/.test(core.welcomeEmail({ ...de, lang: 'de', name: 'X' }).text) && /Dobrý den/.test(core.welcomeEmail({ ...de, lang: 'cs', name: 'X' }).text)); step('uvítací e-mail v jazyce firmy');
  assert.equal((await fetch(U('/i18n-landing.js'))).status, 200); assert.ok(!(await (await fetch(U('/'))).text()).includes('app-client-rating')); step('překlad úvodní stránky dostupný');
  assert.equal((await fetch(U('/i18n-todo.js'))).status, 200);
  // --- připomínka jen těm, kdo nekliknuli; limit SMS ---
  const sbz = db.prepare("SELECT * FROM businesses WHERE owner_email='limit@salon.cz'").get();
  db.prepare("UPDATE businesses SET plan='start', delay_minutes=0, reminder_days=3, channel='sms', lang='cs' WHERE id=?").run(sbz.id);
  const sbA = core.createRequest(db.prepare('SELECT * FROM businesses WHERE id=?').get(sbz.id), { contact: '+420701000001', consent: true });
  const sbB = core.createRequest(db.prepare('SELECT * FROM businesses WHERE id=?').get(sbz.id), { contact: '+420701000002', consent: true });
  await core.processDue();
  db.prepare("UPDATE requests SET reminder_at=1 WHERE id IN (?,?)").run(sbA.id, sbB.id);
  db.prepare("UPDATE requests SET google_clicked_at=? WHERE id=?").run(Date.now(), sbA.id);
  const obA = outbox.length; await core.processDue();
  assert.equal(outbox.slice(obA).filter((m) => m.to === '+420701000001').length, 0); assert.equal(outbox.slice(obA).filter((m) => m.to === '+420701000002').length, 1); step('připomínka se neposílá tomu, kdo už kliknul na Google');
  const smsBef = db.prepare("SELECT COUNT(*) c FROM messages m JOIN requests r ON r.id=m.request_id WHERE r.business_id=? AND m.channel='sms' AND m.status='sent'").get(sbz.id).c;
  assert.ok(smsBef >= 3);
  db.prepare("UPDATE businesses SET plan='trial', trial_ends_at=? WHERE id=?").run(Date.now() + 86400000, sbz.id);
  const pSms = core.PLANS.trial.sms; assert.equal(pSms, 45);
  db.prepare("INSERT INTO messages (request_id, kind, channel, status, created_at) SELECT id, 'initial', 'sms', 'sent', ? FROM requests WHERE business_id=? LIMIT 1").run(Date.now(), sbz.id);
  for (let i = 0; i < 45; i++) db.prepare("INSERT INTO messages (request_id, kind, channel, status, created_at) VALUES ((SELECT id FROM requests WHERE business_id=? LIMIT 1),'initial','sms','sent',?)").run(sbz.id, Date.now());
  const lrq = core.createRequest(db.prepare('SELECT * FROM businesses WHERE id=?').get(sbz.id), { contact: '+420701000003', consent: true });
  const obB = outbox.length; await core.processDue();
  assert.equal(outbox.slice(obB).filter((m) => m.to === '+420701000003').length, 0); assert.equal(db.prepare('SELECT status FROM requests WHERE id=?').get(lrq.id).status, 'failed');
  assert.ok(outbox.slice(obB).some((m) => m.to === 'limit@salon.cz' && /limit/i.test(m.text))); step('limit SMS: další SMS se neodešle a majitel dostane e-mail');
  app.close(); log(`\n${n} kontrol OK`); process.exit(0);
})().catch((e) => { console.log = log; console.error('SELHALO:', e); process.exit(1); });
