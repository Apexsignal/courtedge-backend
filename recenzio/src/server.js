'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const db = require('./db');
const core = require('./core');
const i18n = require('./i18n');
const billing = require('./billing');
const { esc, hashContact, parseGoogleTarget, placeIdOf } = require('./util');
const qrcode = require('../vendor/qrcode.js');

const PUB = path.join(__dirname, '..', 'public');
const now = () => Date.now();
const DAY_MS = 24 * 3600 * 1000;

// --- pomocné ---
const send = (res, code, body, type = 'application/json; charset=utf-8', headers = {}) => {
  res.writeHead(code, { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', ...headers });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
};
const json = (res, code, obj) => send(res, code, obj);
// widget (/w/…) se vkládá do cizích webů, ostatní stránky nesmí jít vložit do rámu (clickjacking)
const page = (res, file) => send(res, 200, fs.readFileSync(path.join(PUB, file)), 'text/html; charset=utf-8',
  file === 'widget.html' ? { 'Cache-Control': 'no-store' } : { 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY', 'Content-Security-Policy': "frame-ancestors 'none'" });
const SITE = () => (process.env.BASE_URL || 'https://plausio.cz').replace(/\/$/, '');
async function readBody(req) {
  let size = 0; const chunks = [];
  for await (const c of req) { size += c.length; if (size > 50_000) throw new Error('payload'); chunks.push(c); }
  const raw = Buffer.concat(chunks).toString();
  if ((req.headers['content-type'] || '').includes('application/json')) {
    if (!raw) return {};
    let o; try { o = JSON.parse(raw); } catch { throw new Error('badjson'); }
    return o && typeof o === 'object' && !Array.isArray(o) ? o : {};
  }
  return Object.fromEntries(new URLSearchParams(raw));
}
// jednoduchý limit požadavků na IP (okno 1 min)
const hits = new Map();
function limited(req, max, bucket = 'x', windowMs = 60000) {
  const ip = ipOf(req);
  const win = Math.floor(now() / windowMs);
  const k = bucket + '|' + ip + '|' + win;
  const n = (hits.get(k) || 0) + 1; hits.set(k, n);
  if (hits.size > 5000) for (const key of hits.keys()) if (!key.endsWith('|' + win)) hits.delete(key);
  return n > max;
}
// Za reverzní proxy (TRUST_PROXY=1) bereme POSLEDNÍ adresu z X-Forwarded-For, tu přidala důvěryhodná proxy. První hodnotu si klient může podvrhnout.
function ipOf(req) {
  if (process.env.TRUST_PROXY === '1') { const xs = String(req.headers['x-forwarded-for'] || '').split(',').map((x) => x.trim()).filter(Boolean); if (xs.length) return xs[xs.length - 1]; }
  return req.socket.remoteAddress || '';
}
const staffOf = (b) => !b.use_staff ? [] : db.prepare('SELECT id, name FROM staff WHERE business_id=? AND active=1 ORDER BY name').all(b.id);
const bizBy = (col, key) => db.prepare(`SELECT * FROM businesses WHERE ${col}=?`).get(key);

const sinceOf = (u) => Math.min(365, Math.max(1, Number(u.searchParams.get('days')) || 30));

const BAD_BOT = /semrush|ahrefs|mj12bot|dotbot|petalbot|bytespider|gptbot|ccbot|claudebot|anthropic-ai|google-extended|amazonbot|dataforseo|scrapy|httrack|python-requests|python-urllib|aiohttp|go-http-client|libwww|wget|webcopier|webzip|teleport|offline explorer|sitesucker|megaindex|blexbot|zoominfobot|barkrowler|serpstatbot|seokicks|imagesift|yandexbot/i;
async function handler(req, res) {
  const u = new URL(req.url, 'http://x');
  const p = u.pathname;
  if (p === '/healthz') { try { db.prepare('SELECT 1').get(); return send(res, 200, 'ok', 'text/plain'); } catch { return send(res, 503, 'db', 'text/plain'); } }
  // ochrana před škodlivými a scrapovacími boty (Google, Bing a Seznam zůstávají povolené)
  const ua = String(req.headers['user-agent'] || '');
  if (BAD_BOT.test(ua) && p !== '/robots.txt') return send(res, 403, 'Přístup odmítnut', 'text/plain');
  if (limited(req, Number(process.env.BOT_RATE) || 600, 'all')) return send(res, 429, 'Příliš mnoho požadavků, zkuste to za chvíli.', 'text/plain', { 'Retry-After': '60' });
  const m = req.method;
  if (!['GET', 'HEAD', 'POST', 'DELETE'].includes(m)) return send(res, 405, 'Metoda není povolena', 'text/plain');
  let a;
  try {
    if (p === '/health') return json(res, 200, { ok: true });
    if (p === '/obory') return send(res, 200, require('./obory').listPage(), 'text/html; charset=utf-8');
    if ((a = p.match(/^\/obor\/([a-z-]+)$/))) { const h = require('./obory').page(a[1]); return h ? send(res, 200, h, 'text/html; charset=utf-8') : send(res, 404, 'Nenalezeno', 'text/plain'); }
    if (p === '/kontrola') return page(res, 'kontrola.html');
    if (p === '/partneri') return page(res, 'partneri.html');
    if (p.startsWith('/pt/') && m === 'GET') return page(res, 'partner.html');
    if (p === '/api/partner/signup' && m === 'POST') {
      if (limited(req, 5, 'psignup', 3600_000)) return json(res, 429, { error: 'Příliš mnoho žádostí z této adresy. Zkuste to později.' });
      const b = await readBody(req); if (b.website) return json(res, 201, { ok: true });
      const email = String(b.email || '').trim().toLowerCase();
      if (!b.agree) return json(res, 422, { error: 'Potvrďte prosím pravidla partnerského programu.' });
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return json(res, 422, { error: 'E-mail nevypadá správně.' });
      if (db.prepare('SELECT 1 FROM partners WHERE lower(email)=?').get(email)) return json(res, 200, { ok: true, message: 'Na tento e-mail už žádost nebo partner existuje. Pokud jste schválený partner, použijte „Ztratil jsem odkaz“.' });
      const r = core.createPartner({ name: b.name, email, ico: b.ico, phone: b.phone, note: b.note, terms: true, status: 'pending' }); if (r.error) return json(res, 422, { error: r.error });
      if (process.env.SUPPORT_EMAIL) require('./providers').send({ channel: 'email', to: process.env.SUPPORT_EMAIL, subject: 'Nová žádost o partnerství: ' + r.partner.name, text: `Jméno: ${r.partner.name}\nIČO: ${r.partner.ico || ''}\nE-mail: ${email}\nTelefon: ${r.partner.phone || ''}\nPoznámka: ${r.partner.note || ''}\n\nSchválit nebo zamítnout můžete na provozní stránce.`, business: {}, vars: {} }).catch(() => {});
      return json(res, 201, { ok: true, message: 'Děkujeme, žádost jsme přijali. Posoudíme ji a ozveme se vám (e-mailem nebo telefonem).' });
    }
    if (p === '/api/partner/recover' && m === 'POST') {
      if (limited(req, 3, 'precover', 3600_000)) return json(res, 429, { error: 'Příliš mnoho žádostí. Zkuste to později.' });
      const b = await readBody(req); const pt = db.prepare("SELECT * FROM partners WHERE lower(email)=? AND active=1 AND status='approved'").get(String(b.email || '').trim().toLowerCase());
      if (pt) { const mail = core.partnerEmail(pt); require('./providers').send({ channel: 'email', to: pt.email, subject: mail.subject, text: mail.text, business: {}, vars: {} }).catch(() => {}); }
      return json(res, 200, { ok: true, message: 'Pokud k tomuto e-mailu máme partnera, poslali jsme na něj přístup.' });
    }
    if ((a = p.match(/^\/api\/partner\/([\w-]+)\/(invite|settings)$/)) && m === 'POST') {
      if (limited(req, 60, 'partner')) return json(res, 429, { error: 'Zkuste to prosím za chvíli.' });
      const pt = db.prepare("SELECT * FROM partners WHERE access_key=? AND active=1 AND status='approved'").get(a[1]); if (!pt) return json(res, 404, { error: 'Nenalezeno' });
      const b = await readBody(req);
      if (a[2] === 'invite') { const r = core.createInvite(pt, b.label); return r.error ? json(res, 422, { error: r.error }) : json(res, 201, r); }
      db.prepare('UPDATE partners SET iban=?, name=? WHERE id=?').run(String(b.iban || '').replace(/\s/g, '').slice(0, 34) || null, String(b.name || pt.name).trim().slice(0, 80) || pt.name, pt.id);
      return json(res, 200, { ok: true });
    }
    if ((a = p.match(/^\/api\/partner\/([\w-]+)$/)) && m === 'GET') {
      if (limited(req, 60, 'partner')) return json(res, 429, { error: 'Zkuste to prosím za chvíli.' });
      const pt = db.prepare("SELECT * FROM partners WHERE access_key=? AND active=1 AND status='approved'").get(a[1]);
      return pt ? json(res, 200, { ...core.partnerStats(pt), link: `${core.BASE_URL()}/registrace?ref=${pt.code}` }) : json(res, 404, { error: 'Nenalezeno' });
    }
    if (p === '/api/check/info') return json(res, 200, { live: core.googleConfigured() });
    if (p === '/api/check' && m === 'POST') {
      if (limited(req, 10, 'check')) return json(res, 429, { error: 'Zkuste to prosím za chvíli.' });
      if (!core.googleConfigured()) return json(res, 503, { error: 'Načítání z Googlu zatím není zapnuté. Zadejte čísla ručně.' });
      const b = await readBody(req);
      const pid = placeIdOf(String(b.place_id || '').trim());
      if (!pid) return json(res, 422, { error: 'Zadejte Place ID ve tvaru ChIJ…' });
      const g = await core.googleData({ place_id: pid });
      if (!g) return json(res, 404, { error: 'Firmu se nepodařilo najít.' });
      return json(res, 200, { rating: g.rating, count: g.count });
    }
    if (p === '/' || p === '/roi' || p === '/app' || p === '/registrace') return page(res, { '/': 'index.html', '/app': 'app.html', '/roi': 'roi.html', '/registrace': 'signup.html' }[p]);
    if (p === '/soukromi') return page(res, 'privacy.html');
    if (p === '/podminky') return page(res, 'terms.html');
    if (p === '/vop') return page(res, 'vop.html');
    if (p === '/zpracovani') return page(res, 'zpracovani.html');
    if (p === '/souhlas') return page(res, 'souhlas.html');
    if (p === '/config.js') return send(res, 200, `window.PLAUSIO_CFG=${JSON.stringify({ gtag: /^(G|AW)-[A-Z0-9]+$/i.test(process.env.GTAG_ID || '') ? process.env.GTAG_ID : null, adsLabel: /^[\w-]+$/.test(process.env.GADS_SIGNUP_LABEL || '') ? process.env.GADS_SIGNUP_LABEL : null })};`, 'application/javascript; charset=utf-8', { 'Cache-Control': 'no-cache' });
    if (p === '/api/recover' && m === 'POST') { // „ztratil jsem odkaz“: pošleme odkazy na e-mail majitele (odpověď je vždy stejná)
      if (limited(req, 3, 'recover', 3600_000)) return json(res, 429, { error: 'Příliš mnoho žádostí. Zkuste to později.' });
      const b = await readBody(req); if (b.website) return json(res, 200, { ok: true });
      try { await core.recoverLinks(b.email); } catch (e) { console.error('recover', e.message); }
      return json(res, 200, { ok: true, message: 'Pokud k tomuto e-mailu máme firmu, poslali jsme na něj odkazy.' });
    }
    if ((a = p.match(/^\/api\/resolve\/([\w-]+)$/)) && m === 'GET') { // vstup do appky: rozpozná odkaz zaměstnance / majitele
      if (limited(req, 20, 'resolve')) return json(res, 429, { error: 'Zkuste to prosím za chvíli.' });
      if (bizBy('admin_key', a[1])) return json(res, 200, { path: '/a/' + a[1] });
      if (bizBy('staff_key', a[1])) return json(res, 200, { path: '/s/' + a[1] });
      return json(res, 404, { error: 'Odkaz nebyl nalezen. Zkontrolujte, že jste ho zkopírovali celý.' });
    }
    // ---------- registrace (zkušební doba 7 dní) ----------
    if (p === '/api/signup' && m === 'POST') {
      if (limited(req, 5, 'signup', 3600_000)) return json(res, 429, { error: 'Příliš mnoho registrací z této adresy. Zkuste to později.' });
      const b = await readBody(req);
      if (b.website) return json(res, 201, { ok: true }); // honeypot
      if (!b.agree) return json(res, 422, { error: 'Potvrďte prosím, že jednáte za firmu a že zprávy budete posílat jen se souhlasem klientů.' });
      const r = core.signup({ name: b.name, email: b.email, staff: b.staff, place_id: b.place_id, review_target: b.review_target, use_staff: b.use_staff === true || b.use_staff === 'true', ref: b.ref, inv: b.i, utm_source: b.utm_source, utm_campaign: b.utm_campaign, country: b.country, lang: b.lang });
      if (r.error) return json(res, 422, { error: r.error });
      const biz = r.business || r.existing;
      const mail = core.welcomeEmail(biz);
      require('./providers').send({ channel: 'email', to: biz.owner_email, subject: mail.subject, text: mail.text, business: biz, vars: {} }).catch((e) => console.error('welcome mail', e.message));
      const out = { ok: true, message: 'Poslali jsme vám e-mail s odkazy do aplikace.' };
      // v neostrém režimu (dry-run) ukážeme odkazy rovnou, aby šla registrace vyzkoušet bez e-mailu
      if ((process.env.PROVIDER_MODE || 'dry-run') !== 'live') out.devLinks = { admin: `${core.BASE_URL()}/a/${biz.admin_key}`, staff: `${core.BASE_URL()}/s/${biz.staff_key}`, poster: `${core.BASE_URL()}/p/${biz.public_key}` };
      return json(res, 201, out);
    }

    // ---------- widget pro web firmy ----------
    if ((a = p.match(/^\/(i18n(?:-[a-z]+)?)\.js$/))) return send(res, 200, fs.readFileSync(path.join(PUB, a[1] + '.js')), 'application/javascript; charset=utf-8', { 'Cache-Control': 'public, max-age=300' });
    if (p === '/consent-banner.js') return send(res, 200, fs.readFileSync(path.join(PUB, 'consent-banner.js')), 'application/javascript; charset=utf-8', { 'Cache-Control': 'public, max-age=300' });
    if (p === '/robots.txt') return send(res, 200, `User-agent: GPTBot\nUser-agent: ClaudeBot\nUser-agent: anthropic-ai\nUser-agent: Google-Extended\nUser-agent: CCBot\nUser-agent: Bytespider\nUser-agent: Amazonbot\nUser-agent: AhrefsBot\nUser-agent: SemrushBot\nUser-agent: MJ12bot\nUser-agent: PetalBot\nDisallow: /\n\nUser-agent: *\nAllow: /\nDisallow: /a/\nDisallow: /s/\nDisallow: /p/\nDisallow: /c/\nDisallow: /k/\nDisallow: /r/\nDisallow: /o/\nDisallow: /q/\nDisallow: /op/\nDisallow: /api/\nSitemap: ${SITE()}/sitemap.xml\n`, 'text/plain; charset=utf-8', { 'Cache-Control': 'public, max-age=3600' });
    // ---------- provozní přehled pro provozovatele (jen s tajným klíčem z OPERATOR_KEY) ----------
    if ((a = p.match(/^\/op\/([\w-]+)$/)) || (a = p.match(/^\/api\/op\/([\w-]+)\/(?:overview|partner|payout|decision)$/))) {
      const key = process.env.OPERATOR_KEY || '';
      const ok = key.length >= 16 && a[1].length === key.length && require('node:crypto').timingSafeEqual(Buffer.from(a[1]), Buffer.from(key));
      if (!ok) { if (limited(req, 10, 'op')) return send(res, 429, 'Příliš mnoho pokusů.', 'text/plain', { 'Retry-After': '60' }); return send(res, 404, 'Nenalezeno', 'text/plain'); }
      if (p.startsWith('/op/')) return page(res, 'op.html');
      if (p.endsWith('/decision') && m === 'POST') {
        const b = await readBody(req); const pt = db.prepare('SELECT * FROM partners WHERE id=?').get(Number(b.id));
        if (!pt || !['approve', 'reject'].includes(b.decision)) return json(res, 422, { error: 'Neplatná žádost.' });
        db.prepare('UPDATE partners SET status=?, active=? WHERE id=?').run(b.decision === 'approve' ? 'approved' : 'rejected', b.decision === 'approve' ? 1 : 0, pt.id);
        if (b.decision === 'approve' && pt.email) { const mail = core.partnerEmail(pt); require('./providers').send({ channel: 'email', to: pt.email, subject: mail.subject, text: mail.text, business: {}, vars: {} }).catch(() => {}); }
        return json(res, 200, { ok: true, status: b.decision === 'approve' ? 'approved' : 'rejected', page: `${core.BASE_URL()}/pt/${pt.access_key}` });
      }
      if (p.endsWith('/payout') && m === 'POST') {
        const b = await readBody(req); const amt = Number(b.amount); const cur = String(b.currency || 'CZK').toUpperCase();
        if (!db.prepare('SELECT 1 FROM partners WHERE id=?').get(Number(b.partner_id)) || !(amt > 0) || !['CZK', 'EUR', 'PLN'].includes(cur)) return json(res, 422, { error: 'Neplatný partner, částka nebo měna.' });
        db.prepare('INSERT INTO partner_payouts (partner_id, amount, currency, note, paid_at) VALUES (?,?,?,?,?)').run(Number(b.partner_id), amt, cur, String(b.note || '').slice(0, 200) || null, Date.now());
        return json(res, 201, { ok: true });
      }
      if (p.endsWith('/partner') && m === 'POST') {
        const r = core.createPartner(await readBody(req)); if (r.error) return json(res, 422, { error: r.error });
        return json(res, 201, { ok: true, code: r.partner.code, link: `${core.BASE_URL()}/registrace?ref=${r.partner.code}`, page: `${core.BASE_URL()}/pt/${r.partner.access_key}` });
      }
      const t = now();
      return json(res, 200, {
        totals: { businesses: db.prepare('SELECT COUNT(*) c FROM businesses').get().c, paying: db.prepare("SELECT COUNT(*) c FROM businesses WHERE plan IN ('start','standard','pro')").get().c, leads: db.prepare('SELECT COUNT(*) c FROM leads').get().c },
        businesses: db.prepare(`SELECT b.id, b.name, b.plan, b.owner_email, b.created_at, b.trial_ends_at, b.utm_source,
          (SELECT COUNT(*) FROM requests r WHERE r.business_id=b.id AND r.created_at>?) req30, (SELECT COUNT(*) FROM requests r WHERE r.business_id=b.id AND r.rating IS NOT NULL) rated
          FROM businesses b ORDER BY b.id DESC LIMIT 200`).all(t - 30 * DAY_MS),
        partners: db.prepare('SELECT p.id, p.name, p.email, p.ico, p.phone, p.note, p.status, p.created_at, p.code, p.rate_pct, p.access_key, (SELECT COUNT(*) FROM businesses b WHERE b.partner_id=p.id) signups, (SELECT COUNT(*) FROM businesses b WHERE b.partner_id=p.id AND b.plan IN (\'start\',\'standard\',\'pro\')) paying, p.iban FROM partners p ORDER BY p.id DESC').all().map((x) => ({ ...x, balance: core.partnerStats({ id: x.id, rate_pct: x.rate_pct }).balance })),
        leads: db.prepare('SELECT id, name, business, phone, email, contact, note, created_at FROM leads ORDER BY id DESC LIMIT 100').all(),
      });
    }
    if (p === '/sitemap.xml') return send(res, 200, `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${['/', '/registrace', '/kontrola', '/partneri', '/obory', ...require('./obory').list().map((o) => '/obor/' + o.slug), '/roi', '/vop', '/zpracovani', '/souhlas', '/soukromi', '/podminky'].map((x) => `<url><loc>${SITE()}${x === '/' ? '/' : x}</loc></url>`).join('\n')}\n</urlset>\n`, 'application/xml; charset=utf-8', { 'Cache-Control': 'public, max-age=3600' });
    if (p === '/widget.js') return send(res, 200, fs.readFileSync(path.join(PUB, 'widget.js')), 'application/javascript; charset=utf-8', { 'Cache-Control': 'public, max-age=300', 'Access-Control-Allow-Origin': '*' });
    if ((a = p.match(/^\/w\/([\w-]+)$/))) return bizBy('public_key', a[1]) ? page(res, 'widget.html') : send(res, 404, 'Nenalezeno', 'text/plain');
    if ((a = p.match(/^\/api\/widget\/([\w-]+)$/)) && m === 'GET') {
      if (limited(req, 240, 'widget')) return json(res, 429, { error: 'Příliš mnoho požadavků.' });
      const b = bizBy('public_key', a[1]); if (!b) return json(res, 404, { error: 'Neplatný klíč' });
      const d = await core.widgetData(b, Number(u.searchParams.get('staff')) || null);
      res.setHeader('Access-Control-Allow-Origin', '*'); res.setHeader('Cache-Control', 'public, max-age=60');
      return json(res, 200, d);
    }

    if (p === '/api/lead' && m === 'POST') { // poptávka ukázky z landing stránky
      if (limited(req, 5, 'lead')) return json(res, 429, { error: 'Zkuste to prosím za chvíli.' });
      const b = await readBody(req);
      const phone = String(b.phone || '').trim().slice(0, 30), email = String(b.email || '').trim().slice(0, 120);
      const contact = (phone || email || String(b.contact || '').trim()).slice(0, 120); // staré pole „contact“ zůstává kvůli zpětné kompatibilitě
      if (b.website) return json(res, 201, { ok: true }); // honeypot proti botům
      if (!contact || !b.consent) return json(res, 422, { error: 'Vyplňte telefon nebo e-mail a potvrďte souhlas se zpracováním.' });
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return json(res, 422, { error: 'E-mail nevypadá správně.' });
      db.prepare('INSERT INTO leads (name, business, contact, phone, email, note, created_at) VALUES (?,?,?,?,?,?,?)')
        .run(String(b.name || '').slice(0, 80), String(b.business || '').slice(0, 120), contact, phone || null, email || null, String(b.note || '').slice(0, 500), now());
      return json(res, 201, { ok: true });
    }
    if (/^\/video\/plausio-demo\.mp4$/.test(p)) { // video s podporou Range (Safari/iOS)
      const f = path.join(PUB, 'video', path.basename(p)); if (!fs.existsSync(f)) return send(res, 404, 'Nenalezeno', 'text/plain');
      const size = fs.statSync(f).size, h = { 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes', 'Cache-Control': 'public, max-age=86400' };
      const rg = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
      if (rg) {
        let s0 = rg[1] === '' ? size - Number(rg[2]) : Number(rg[1]), e0 = rg[1] === '' || rg[2] === '' ? size - 1 : Number(rg[2]);
        if (!(s0 >= 0 && s0 <= e0 && e0 < size)) { res.writeHead(416, { 'Content-Range': `bytes */${size}` }); return res.end(); }
        res.writeHead(206, { ...h, 'Content-Range': `bytes ${s0}-${e0}/${size}`, 'Content-Length': e0 - s0 + 1 }); return fs.createReadStream(f, { start: s0, end: e0 }).pipe(res);
      }
      res.writeHead(200, { ...h, 'Content-Length': size }); return fs.createReadStream(f).pipe(res);
    }
    if ((a = p.match(/^\/img\/(p\d+\.jpg|app-\w+\.jpg|demo-poster\.jpg|pribeh-poster\.jpg|[\w-]+\.svg)$/))) { const f = path.join(PUB, 'img', a[1]); return fs.existsSync(f) ? send(res, 200, fs.readFileSync(f), a[1].endsWith('.svg') ? 'image/svg+xml' : 'image/jpeg', { 'Cache-Control': 'public, max-age=86400' }) : send(res, 404, 'Nenalezeno', 'text/plain'); }
    if (p === '/style.css') return send(res, 200, fs.readFileSync(path.join(PUB, 'style.css')), 'text/css; charset=utf-8', { 'Cache-Control': 'public, max-age=300' });

    // ---------- zaměstnanec ----------
    if ((a = p.match(/^\/s\/([\w-]+)$/))) return bizBy('staff_key', a[1]) ? page(res, 'staff.html') : send(res, 404, 'Nenalezeno', 'text/plain');
    if ((a = p.match(/^\/api\/staff\/([\w-]+)\/info$/)) && m === 'GET') {
      const b = bizBy('staff_key', a[1]); if (!b) return json(res, 404, { error: 'Neplatný odkaz' });
      const st = db.prepare('SELECT id, name FROM staff WHERE business_id=? AND active=1 ORDER BY name').all(b.id);
      const today = db.prepare('SELECT COUNT(*) c FROM requests WHERE business_id=? AND created_at>?').get(b.id, new Date().setHours(0, 0, 0, 0)).c;
      return json(res, 200, { business: b.name, useStaff: !!b.use_staff, staff: b.use_staff ? st : [], delayMinutes: b.delay_minutes, today, usage: core.stats(b.id, 1).usage,
        publicKey: b.public_key, consentStaffEntry: !!b.consent_staff_entry, consentPaper: !!b.consent_paper, lang: b.lang, strict: i18n.country(b.country).strict, consentText: core.consentText(b).text, retentionDays: b.retention_days });
    }
    if ((a = p.match(/^\/api\/staff\/([\w-]+)\/requests$/)) && m === 'POST') {
      if (limited(req, 60, 'staff-create')) return json(res, 429, { error: 'Příliš mnoho požadavků, zkuste to za chvíli.' });
      const b = bizBy('staff_key', a[1]); if (!b) return json(res, 404, { error: 'Neplatný odkaz' });
      const body = await readBody(req);
      const r = core.createRequest(b, { staffId: Number(body.staff_id) || null, contactName: body.name, contact: body.contact, mood: body.mood, method: body.method === 'paper' ? 'paper' : 'staff_verbal', consent: body.consent === true || body.consent === 'true' || body.consent === 'on' });
      return json(res, r.error ? 422 : 201, r);
    }
    if ((a = p.match(/^\/api\/staff\/([\w-]+)\/refusal$/)) && m === 'POST') { // klient u pokladny odmítl
      if (limited(req, 60, 'refusal')) return json(res, 429, { error: 'Příliš mnoho požadavků.' });
      const b = bizBy('staff_key', a[1]); if (!b) return json(res, 404, { error: 'Neplatný odkaz' });
      return json(res, 200, { ok: core.recordRefusal(b, (await readBody(req)).contact) });
    }

    // ---------- souhlas zadaný klientem (QR / odkaz) ----------
    if ((a = p.match(/^\/k\/([\w-]+)$/))) return bizBy('public_key', a[1]) ? page(res, 'consent.html') : send(res, 404, 'Nenalezeno', 'text/plain');
    if ((a = p.match(/^\/p\/([\w-]+)$/))) return bizBy('public_key', a[1]) ? page(res, 'poster.html') : send(res, 404, 'Nenalezeno', 'text/plain');
    if ((a = p.match(/^\/c\/([\w-]+)$/))) return bizBy('public_key', a[1]) ? page(res, 'karty.html') : send(res, 404, 'Nenalezeno', 'text/plain'); // karty s QR: celá firma nebo jeden zaměstnanec (?s=<id>)
    if ((a = p.match(/^\/api\/consent\/([\w-]+)\/info$/)) && m === 'GET') {
      const b = bizBy('public_key', a[1]); if (!b) return json(res, 404, { error: 'Odkaz není platný.' });
      const sel = Number(u.searchParams.get('s')) || null;
      return json(res, 200, { business: b.name, useStaff: !!b.use_staff, staff: staffOf(b), selected: sel, lang: b.lang, langs: i18n.LANGS, consentText: core.consentText(b, u.searchParams.get('lang')).text, delayMinutes: b.delay_minutes, retentionDays: b.retention_days });
    }
    if ((a = p.match(/^\/api\/consent\/([\w-]+)$/)) && m === 'POST') {
      if (limited(req, 6, 'consent')) return json(res, 429, { error: 'Zkuste to prosím za chvíli.' });
      const b = bizBy('public_key', a[1]); if (!b) return json(res, 404, { error: 'Odkaz není platný.' });
      const body = await readBody(req);
      if (body.website) return json(res, 201, { ok: true }); // honeypot
      const r = core.createRequest(b, { staffId: Number(body.staff_id) || null, contactName: body.name, contact: body.contact, method: 'client_self', lang: body.lang,
        ipHash: hashContact('ip|' + ipOf(req)), consent: body.consent === true || body.consent === 'true' || body.consent === 'on' });
      if (r.error) return json(res, 422, { error: r.error });
      return json(res, 201, { ok: true, delayMinutes: b.delay_minutes, rateUrl: core.messagePath(b, { token: r.token, staff_id: Number(body.staff_id) || null }) });
    }
    if ((a = p.match(/^\/qr\/([\w-]+)\.svg$/))) { // QR kód odkazu pro klienta; ?s=<id zaměstnance> předvybere zaměstnance
      const b = bizBy('public_key', a[1]); if (!b) return send(res, 404, 'Nenalezeno', 'text/plain');
      const sel = Number(u.searchParams.get('s')) || null;
      const q = qrcode(0, 'M'); q.addData(`${core.BASE_URL()}/${u.searchParams.get('quick') ? 'q' : 'k'}/${b.public_key}${sel ? '?s=' + sel : ''}`); q.make();
      return send(res, 200, q.createSvgTag({ cellSize: 8, margin: 2, scalable: true }), 'image/svg+xml', { 'Cache-Control': 'public, max-age=3600' });
    }

    // ---------- rychlé hodnocení: QR rovnou na Google, bez kontaktu a bez souhlasu ----------
    if ((a = p.match(/^\/q\/([\w-]+)$/))) {
      const b = bizBy('public_key', a[1]); if (!b) return send(res, 404, 'Nenalezeno', 'text/plain');
      const stf = Number(u.searchParams.get('s')) ? db.prepare('SELECT * FROM staff WHERE id=? AND business_id=? AND active=1').get(Number(u.searchParams.get('s')), b.id) : null;
      const targets = core.reviewTargets(b, stf);
      const esc = (x) => String(x).replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
      const want = u.searchParams.get('t');
      if (!targets.length) return send(res, 404, 'Odkaz na Google zatím není nastaven.', 'text/plain');
      let t = targets.find((x) => x.id === want);
      if (!t && targets.length > 1) { // firma nechala klienta vybrat: firma nebo člověk
        const base = `/q/${b.public_key}?s=${stf.id}`;
        return send(res, 200, `<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>Ohodnotit</title><script>window.PLAUSIO_LANG_HINT='${b.lang || 'cs'}'</script><script src="/i18n.js"></script><script src="/i18n-client.js"></script><body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#0b1f3a;font-family:system-ui,sans-serif"><div style="background:#fff;border-radius:22px;padding:28px;max-width:420px;width:calc(100% - 32px);text-align:center"><h2 style="margin:0 0 16px;color:#0b1f3a">Koho chcete ohodnotit?</h2>${targets.map((x, i) => `<a href="${base}&t=${x.id}" style="display:block;margin:10px 0;padding:14px;border-radius:12px;text-decoration:none;font-weight:600;${i ? 'border:1px solid #cbd5e1;color:#0b1f3a' : 'background:#2563eb;color:#fff'}">⭐ ${esc(x.label)}</a>`).join('')}</div></body>`, 'text/html; charset=utf-8');
      }
      t = t || targets[0];
      db.prepare('INSERT INTO quick_scans (business_id, staff_id, target, at, src) VALUES (?,?,?,?,?)').run(b.id, stf?.id ?? null, t.id, now(), null);
      return send(res, 302, '', 'text/plain', { Location: core.targetUrl(b, stf, t.id) });
    }

    // ---------- zákazník ----------
    if ((a = p.match(/^\/r\/([\w-]+)$/))) return send(res, 302, '', 'text/plain', { Location: '/g/' + a[1] }); // starší zprávy: hodnotí se jen na Googlu
    if ((a = p.match(/^\/api\/r\/([\w-]+)$/)) && m === 'GET') {
      const r = db.prepare('SELECT r.*, b.name business FROM requests r JOIN businesses b ON b.id=r.business_id WHERE r.token=?').get(a[1]);
      if (!r || r.status === 'erased') return json(res, 404, { error: 'Odkaz už není platný.' });
      if (!r.opened_at) db.prepare('UPDATE requests SET opened_at=? WHERE id=?').run(now(), r.id);
      const biz = db.prepare('SELECT * FROM businesses WHERE id=?').get(r.business_id);
      const stf = r.staff_id ? db.prepare('SELECT * FROM staff WHERE id=?').get(r.staff_id) : null;
      const targets = core.reviewTargets(biz, stf);
      return json(res, 200, { business: r.business, staff: stf?.name || null, consentAt: r.consent_at, rating: r.rating, targets, hasGoogle: targets.length > 0, feedbackSent: !!r.feedback, lang: r.lang || biz.lang || 'cs' });
    }
    if (/^\/api\/r\/[\w-]+\/(rate|feedback)$/.test(p) && m === 'POST') return json(res, 410, { error: 'Hodnotit se dá jen na Googlu.' });
    if ((a = p.match(/^\/g\/([\w-]+)$/))) { // sledovaný přesměrovávač na Google
      const r = db.prepare('SELECT * FROM requests WHERE token=?').get(a[1]);
      const biz = r && db.prepare('SELECT * FROM businesses WHERE id=?').get(r.business_id);
      const stf = r?.staff_id ? db.prepare('SELECT * FROM staff WHERE id=?').get(r.staff_id) : null;
      const targets = biz ? core.reviewTargets(biz, stf) : [];
      const want = u.searchParams.get('t');
      const esc = (x) => String(x).replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
      if (r && !r.opened_at && m === 'GET') db.prepare('UPDATE requests SET opened_at=? WHERE id=?').run(now(), r.id);
      if (!want && targets.length > 1) { // firma nechala klienta vybrat firmu nebo člověka: jen dvě tlačítka, žádné hvězdičky
        return send(res, 200, `<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>Plausio</title><script>window.PLAUSIO_LANG_HINT='${r.lang || biz.lang || 'cs'}'</script><script src="/i18n.js"></script><script src="/i18n-client.js"></script><body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#0b1f3a;font-family:system-ui,sans-serif"><div style="background:#fff;border-radius:22px;padding:28px;max-width:420px;width:calc(100% - 32px);text-align:center"><h2 style="margin:0 0 16px;color:#0b1f3a">Koho chcete ohodnotit?</h2>${targets.map((x, i) => `<a href="/g/${a[1]}?t=${x.id}" style="display:block;margin:10px 0;padding:14px;border-radius:12px;text-decoration:none;font-weight:600;${i ? 'border:1px solid #cbd5e1;color:#0b1f3a' : 'background:#2563eb;color:#fff'}">⭐ ${esc(x.label)}</a>`).join('')}</div></body>`, 'text/html; charset=utf-8');
      }
      const t = targets.find((x) => x.id === want) || targets[0];   // jen cíle, které firma povolila
      const url = t && core.targetUrl(biz, stf, t.id); if (!url) return send(res, 404, 'Odkaz na Google není nastaven.', 'text/plain');
      if (m === 'GET') db.prepare('UPDATE requests SET opened_at=COALESCE(opened_at,?), google_clicked_at=COALESCE(google_clicked_at,?), google_target=? WHERE id=?').run(now(), now(), t.id, r.id); // HEAD (náhled odkazu) se nepočítá
      return send(res, 302, '', 'text/plain', { Location: url });
    }

    // ---------- odhlášení ----------
    if ((a = p.match(/^\/o\/([\w-]+)$/))) {
      const ro = db.prepare('SELECT r.lang, b.lang bl FROM requests r JOIN businesses b ON b.id=r.business_id WHERE r.token=?').get(a[1]); const L = (ro && (ro.lang || ro.bl)) || 'cs';
      if (m === 'POST') { core.optOutByToken(a[1]); return send(res, 200, `<meta name=viewport content="width=device-width"><body style="font-family:sans-serif;max-width:480px;margin:3rem auto;padding:0 1rem"><script>window.PLAUSIO_LANG_HINT='${L}'</script><script src="/i18n.js"></script><script src="/i18n-client.js"></script><h2>Hotovo ✔</h2><p>Už vám nebudeme posílat žádné zprávy s prosbou o hodnocení.</p>`, 'text/html; charset=utf-8'); }
      return send(res, 200, `<meta name=viewport content="width=device-width"><body style="font-family:sans-serif;max-width:480px;margin:3rem auto;padding:0 1rem"><script>window.PLAUSIO_LANG_HINT='${L}'</script><script src="/i18n.js"></script><script src="/i18n-client.js"></script><h2>Odhlášení ze zpráv</h2><p>Potvrďte, že už nechcete dostávat zprávy s prosbou o hodnocení.</p><form method=post><button style="padding:.8rem 1.4rem;font-size:1rem">Odhlásit</button></form>`, 'text/html; charset=utf-8');
    }
    // Stripe webhook: tělo potřebujeme v původní podobě kvůli podpisu
    if (p === '/webhooks/stripe' && m === 'POST') {
      if (!billing.webhookReady()) return json(res, 503, { error: 'Platby nejsou nastaveny.' });
      const chunks = []; let size = 0; for await (const c of req) { size += c.length; if (size > 200_000) return json(res, 413, { error: 'payload' }); chunks.push(c); }
      const raw = Buffer.concat(chunks).toString();
      if (!billing.verify(raw, req.headers['stripe-signature'], process.env.STRIPE_WEBHOOK_SECRET)) return json(res, 400, { error: 'Neplatný podpis.' });
      let evt; try { evt = JSON.parse(raw); } catch { return json(res, 400, { error: 'Neplatné tělo.' }); }
      billing.handleEvent(evt); return json(res, 200, { received: true });
    }
    // příchozí SMS „STOP“ (Twilio webhook)
    if (p === '/webhooks/inbound' && m === 'POST') {
      // volitelná ochrana: nastavíte-li INBOUND_SECRET, musí webhook u poskytovatele končit na ?s=<hodnota> (jinak by kdokoli mohl odhlašovat cizí čísla)
      if (process.env.INBOUND_SECRET && u.searchParams.get('s') !== process.env.INBOUND_SECRET) return send(res, 403, 'Forbidden', 'text/plain');
      const b = await readBody(req);
      if (/^\s*(stop|konec|odhlasit|odhlásit|unsubscribe)\b/i.test(b.Body || '')) core.optOutByContact(String(b.From || ''));
      return send(res, 200, '<Response/>', 'text/xml');
    }

    // ---------- majitel / administrace ----------
    if ((a = p.match(/^\/a\/([\w-]+)$/))) return bizBy('admin_key', a[1]) ? page(res, 'admin.html') : send(res, 404, 'Nenalezeno', 'text/plain');
    if ((a = p.match(/^\/api\/admin\/([\w-]+)\/(\w+)(?:\/(\d+))?$/))) {
      const b = bizBy('admin_key', a[1]); if (!b) return json(res, 404, { error: 'Neplatný odkaz' });
      const [, , what, id] = a;
      if (what === 'dashboard' && m === 'GET') {
        const recent = db.prepare(`SELECT r.id, r.contact_name, r.contact_value, r.channel, r.status, r.send_at, r.sent_at, r.opened_at, r.rated_at, r.rating, r.google_clicked_at, r.feedback, r.mood, r.created_at, r.consent_method, s.name staff
          FROM requests r LEFT JOIN staff s ON s.id=r.staff_id WHERE r.business_id=? ORDER BY r.created_at DESC LIMIT 50`).all(b.id);
        const { admin_key, staff_key, public_key, stripe_customer, stripe_sub, ...safe } = b;
        return json(res, 200, { sampleSms: require('./templates').render({ channel: 'sms', kind: 'first', business: { ...b, custom_message: null }, staffName: null, rateUrl: `${core.BASE_URL()}/g/abc123`, stopUrl: `${core.BASE_URL()}/o/abc123`, lang: b.lang }).text, support: process.env.SUPPORT_EMAIL || null, business: { ...safe, googleUrl: core.googleUrl(b), legal: i18n.country(b.country), currency: i18n.country(b.country).cur, prices: i18n.PRICES[i18n.country(b.country).cur] }, links: { staff: `${core.BASE_URL()}/s/${b.staff_key}`, consent: `${core.BASE_URL()}/k/${b.public_key}`, poster: `${core.BASE_URL()}/p/${b.public_key}` }, consentText: core.consentText(b), widget: { embed: `<script async src="${core.BASE_URL()}/widget.js" data-key="${b.public_key}"></script>`, previewUrl: `${core.BASE_URL()}/w/${b.public_key}`, googleConfigured: core.googleConfigured(), hasPlaceId: !!placeIdOf(b.place_id), minOwn: core.WIDGET_MIN_OWN }, stats: core.stats(b.id, sinceOf(u)), recent, staff: db.prepare('SELECT * FROM staff WHERE business_id=? ORDER BY active DESC, name').all(b.id), plans: core.PLANS, billing: { enabled: billing.enabled(), hasCustomer: !!b.stripe_customer, active: !!b.stripe_sub }, quick: { scans: db.prepare('SELECT COUNT(*) c FROM quick_scans WHERE business_id=? AND at>?').get(b.id, now() - 30 * 864e5).c, url: `${core.BASE_URL()}/q/${b.public_key}`, hasGoogle: !!core.googleUrl(b) },
          setup: { google: !!core.googleUrl(b), staff: !b.use_staff || db.prepare('SELECT COUNT(*) c FROM staff WHERE business_id=? AND active=1').get(b.id).c > 0, first: db.prepare('SELECT COUNT(*) c FROM requests WHERE business_id=?').get(b.id).c > 0 } });
      }
      if (what === 'handle' && m === 'POST') {
        const h = await readBody(req);
        return core.markHandled(b.id, Number(h.id), h.note) ? json(res, 200, { ok: true }) : json(res, 404, { error: 'Nenalezeno.' });
      }
      if (what === 'settings' && m === 'POST') {
        const s = await readBody(req);
        const ch = ['sms', 'email'].includes(s.channel) ? s.channel : b.channel;
        const gt = s.place_id === undefined ? { value: b.place_id } : parseGoogleTarget(s.place_id);
        if (gt.error) return json(res, 422, { error: gt.error });
        const rt = ['business', 'person', 'choice'].includes(s.review_target) ? s.review_target : b.review_target;
        if (!core.PLANS[b.plan].channels.includes(ch)) return json(res, 422, { error: `Kanál ${ch} tarif ${core.PLANS[b.plan].label} nezahrnuje.` });
        // neuvedené pole ponechá dosavadní hodnotu (částečná aktualizace nesmí nic tiše vypnout)
        let customLine = b.custom_line;
        if (s.custom_line !== undefined) { const cl = require('./templates').cleanLine(s.custom_line); if (cl.error) return json(res, 422, { error: cl.error }); customLine = cl.value; }
        let customMessage = b.custom_message;
        if (s.custom_message !== undefined) { const cm = require('./templates').cleanMessage(s.custom_message); if (cm.error) return json(res, 422, { error: cm.error }); customMessage = cm.value; }
        const flag = (v, cur) => v === undefined ? cur : (v === true || v === 'true' || v === 'on' || v === 1 || v === '1') ? 1 : 0;
        const clamp = (v, lo, hi, d) => Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Math.round(Number(v)))) : d;
        db.prepare(`UPDATE businesses SET name=?, place_id=?, channel=?, fallback=?, delay_minutes=?, reminder_days=?, retention_days=?, sms_sender=?, custom_line=?, weekly_report=?, strip_diacritics=?, owner_email=?, consent_staff_entry=?, consent_paper=?, widget_enabled=?, review_target=?, use_staff=? WHERE id=?`)
          .run(String(s.name || b.name).slice(0, 80), gt.value, ch, flag(s.fallback, b.fallback), clamp(s.delay_minutes, 0, 4320, b.delay_minutes), clamp(s.reminder_days, 0, 14, b.reminder_days),
            clamp(s.retention_days, 7, 365, b.retention_days), s.sms_sender === undefined ? b.sms_sender : ((s.sms_sender || '').slice(0, 11) || null), customLine, flag(s.weekly_report, b.weekly_report), flag(s.strip_diacritics, b.strip_diacritics), s.owner_email === undefined ? b.owner_email : ((s.owner_email || '').trim() || null), flag(s.consent_staff_entry, b.consent_staff_entry), flag(s.consent_paper, b.consent_paper), flag(s.widget_enabled, b.widget_enabled), rt, flag(s.use_staff, b.use_staff), b.id);
        db.prepare('UPDATE businesses SET custom_message=? WHERE id=?').run(customMessage, b.id);
        if (i18n.COUNTRIES[s.country]) db.prepare('UPDATE businesses SET country=? WHERE id=?').run(s.country, b.id);
        if (i18n.LANGS.includes(s.lang)) db.prepare('UPDATE businesses SET lang=? WHERE id=?').run(s.lang, b.id);
        if (s.alert_email !== undefined) { const ae = String(s.alert_email || '').trim().slice(0, 120); if (ae && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ae)) return json(res, 422, { error: 'E-mail pro upozornění nemá správný tvar.' }); db.prepare('UPDATE businesses SET alert_email=? WHERE id=?').run(ae || null, b.id); }
        return json(res, 200, { ok: true });
      }
      if (what === 'checkout' && m === 'POST') { // výběr tarifu → platební brána
        if (!billing.enabled()) return json(res, 503, { error: 'Platby zatím nejsou zapnuty. Napište nám a tarif aktivujeme ručně.' });
        if (b.stripe_sub) return json(res, 409, { error: 'Máte aktivní předplatné. Změnu tarifu nám prosím napište.' });
        try { return json(res, 200, { url: await billing.createCheckout(b, String((await readBody(req)).plan)) }); } catch (e) { return json(res, 422, { error: e.message }); }
      }
      if (what === 'billing-portal' && m === 'POST') {
        if (!billing.enabled()) return json(res, 503, { error: 'Platby zatím nejsou zapnuty.' });
        try { return json(res, 200, { url: await billing.createPortal(b) }); } catch (e) { return json(res, 422, { error: e.message }); }
      }
      if (what === 'staff' && !id && m === 'POST') {
        const s = await readBody(req); const name = String(s.name || '').trim().slice(0, 60);
        if (!name) return json(res, 422, { error: 'Zadejte jméno.' });
        const gt = parseGoogleTarget(s.place_id); if (gt.error) return json(res, 422, { error: gt.error });
        const lim = core.staffLimitError(b); if (lim) return json(res, 422, { error: lim });
        db.prepare('INSERT INTO staff (business_id, name, place_id) VALUES (?,?,?)').run(b.id, name, gt.value); return json(res, 201, { ok: true });
      }
      if (what === 'staff' && id && m === 'POST') { // úprava jména / Google odkazu člověka
        const s = await readBody(req); const cur = db.prepare('SELECT * FROM staff WHERE id=? AND business_id=?').get(Number(id), b.id); if (!cur) return json(res, 404, { error: 'Nenalezeno' });
        const gt = s.place_id === undefined ? { value: cur.place_id } : parseGoogleTarget(s.place_id); if (gt.error) return json(res, 422, { error: gt.error });
        db.prepare('UPDATE staff SET name=?, place_id=? WHERE id=?').run(String(s.name || cur.name).trim().slice(0, 60), gt.value, cur.id); return json(res, 200, { ok: true });
      }
      if (what === 'staff' && id && m === 'DELETE') {
        const cur = db.prepare('SELECT * FROM staff WHERE id=? AND business_id=?').get(Number(id), b.id);
        if (cur && !cur.active && cur.name !== b.name) { const lim = core.staffLimitError(b); if (lim) return json(res, 422, { error: lim }); }
        db.prepare('UPDATE staff SET active=1-active WHERE id=? AND business_id=?').run(Number(id), b.id); return json(res, 200, { ok: true }); }
      if (what === 'consent' && id && m === 'GET') { const pr = core.consentProof(b.id, Number(id)); return pr ? json(res, 200, pr) : json(res, 404, { error: 'Nenalezeno' }); }
      if (what === 'requests' && id && m === 'DELETE') return json(res, core.eraseRequest(b.id, Number(id)) ? 200 : 404, { ok: true });
      if (what === 'export' && m === 'GET') {
        const rows = db.prepare(`SELECT r.created_at, s.name staff, r.channel, r.status, r.rating, r.google_clicked_at, r.mood, r.consent_method, r.consent_at, r.google_target, t.version cv FROM requests r LEFT JOIN staff s ON s.id=r.staff_id LEFT JOIN consent_texts t ON t.id=r.consent_text_id WHERE r.business_id=? ORDER BY r.created_at`).all(b.id);
        const iso = (t) => t ? new Date(t).toISOString() : '';
        const csv = ['vytvoreno,zamestnanec,kanal,stav,hodnoceni,klik_na_google,dojem_zamestnance,zpusob_souhlasu,doklad_souhlasu,souhlas_cas,verze_textu_souhlasu,klik_cil', ...rows.map((r) => [iso(r.created_at), `"${(r.staff || '').replace(/"/g, '""')}"`, r.channel, r.status, r.rating ?? '', iso(r.google_clicked_at), r.mood ?? '', r.consent_method || '', ({ client_self: 'klient sam potvrdil', paper: 'podepsany papir ve firme', staff_verbal: 'zamestnanec potvrdil ustni souhlas (nejslabsi doklad)' })[r.consent_method] || '', iso(r.consent_at), r.cv ?? '', r.google_target || ''].join(','))].join('\n');
        return send(res, 200, '﻿' + csv, 'text/csv; charset=utf-8', { 'Content-Disposition': 'attachment; filename="plausio-export.csv"' });
      }
    }
    return send(res, 404, 'Nenalezeno', 'text/plain');
  } catch (err) {
    console.error(err);
    if (err.message === 'badjson') return json(res, 400, { error: 'Neplatná data požadavku.' });
    return json(res, err.message === 'payload' ? 413 : 500, { error: 'Chyba serveru' });
  }
}

function start(port = Number(process.env.PORT) || 3000) {
  const server = http.createServer(handler);
  const tickMs = Number(process.env.TICK_MS) || 15000;
  let lastRetention = 0, lastWeekly = 0;
  const tick = async () => {
    try {
      await core.processDue();
      if (now() - lastWeekly > 3600 * 1000) { lastWeekly = now(); const n = await core.sendWeeklyReports(); if (n) console.log(`[report] odesláno ${n} týdenních přehledů`); }
      if (now() - lastRetention > 6 * 3600 * 1000) { lastRetention = now(); const n = core.runRetention(); if (n) console.log(`[GDPR] anonymizováno ${n} žádostí`); }
    } catch (e) { console.error('tick', e); }
  };
  const timer = setInterval(tick, tickMs); timer.unref();
  return new Promise((resolve) => server.listen(port, () => { console.log(`Plausio běží na http://localhost:${server.address().port}`); resolve({ server, tick, close: () => { clearInterval(timer); server.close(); } }); }));
}

function assertProductionConfig() {
  if ((process.env.PROVIDER_MODE || 'dry-run') !== 'live') return;
  const bad = [];
  if (!process.env.HASH_SALT || process.env.HASH_SALT === 'zmente-me' || process.env.HASH_SALT.length < 16) bad.push('HASH_SALT (min. 16 náhodných znaků)');
  if (!/^https:\/\//.test(process.env.BASE_URL || '')) bad.push('BASE_URL (musí začínat https://)');
  if (bad.length) { console.error('Neplatná konfigurace pro PROVIDER_MODE=live: ' + bad.join(', ')); process.exit(1); }
}
if (require.main === module) {
  assertProductionConfig();
  start().then((app) => {
    const stop = () => { app.close(); setTimeout(() => process.exit(0), 200).unref(); };
    process.on('SIGTERM', stop); process.on('SIGINT', stop);
  });
}
module.exports = { start };
