'use strict';
const crypto = require('crypto');

const token = (bytes = 6) => crypto.randomBytes(bytes).toString('base64url');
const longKey = () => crypto.randomBytes(24).toString('base64url');

function normalizeContact(raw) {
  const v = String(raw || '').trim();
  if (!v) return null;
  if (v.includes('@')) {
    const e = v.toLowerCase();
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e) ? { type: 'email', value: e } : null;
  }
  let p = v.replace(/[\s\-().\/]/g, '');
  if (p.startsWith('00')) p = '+' + p.slice(2);
  if (/^\d{9}$/.test(p)) p = '+420' + p;          // české číslo bez předvolby
  if (/^420\d{9}$/.test(p)) p = '+' + p;
  return /^\+\d{8,15}$/.test(p) ? { type: 'phone', value: p } : null;
}

function hashContact(value) {
  return crypto.createHash('sha256').update((process.env.HASH_SALT || 'dev-salt') + '|' + value).digest('hex');
}

const stripDiacritics = (s) => s.replace(/ł/g, 'l').replace(/Ł/g, 'L').replace(/ß/g, 'ss').normalize('NFD').replace(/[̀-ͯ]/g, '');

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Zkontroluje, co majitel vložil jako „cíl recenze“ (firma nebo člověk).
// Přijímá: Place ID (ChIJ…), odkaz g.page/r/…/review, search.google.com/local/writereview?placeid=…, google.com/search?…lrd=…
// Odkaz na Mapy (google.com/maps/…) NENÍ odkaz na recenzi, vysvětlíme, kde ho získat.
const GOOGLE_HELP = 'V Google Business Profile zvolte „Získat více recenzí“ a zkopírujte odkaz (začíná g.page/r/…), nebo vložte Place ID (začíná ChIJ).';
function parseGoogleTarget(raw) {
  const v = String(raw || '').trim();
  if (!v) return { value: null };
  if (/^ChIJ[\w-]{10,}$/.test(v)) return { value: v, kind: 'place_id' };
  let u;
  try { u = new URL(v); } catch { return { error: 'Nerozumím tomu, co jste vložili. ' + GOOGLE_HELP }; }
  if (u.protocol !== 'https:') return { error: 'Odkaz musí začínat https://. ' + GOOGLE_HELP };
  const h = u.hostname.replace(/^www\./, '');
  if (h === 'g.page' && /^\/r\/[^/]+\/review\/?$/.test(u.pathname)) return { value: u.href, kind: 'review_link' };
  if (h === 'search.google.com' && u.pathname.startsWith('/local/writereview') && u.searchParams.get('placeid')) return { value: u.href, kind: 'review_link' };
  if (h.startsWith('google.') && u.pathname === '/search' && u.searchParams.get('lrd')) return { value: u.href, kind: 'review_link' };
  if ((h.startsWith('google.') && u.pathname.startsWith('/maps')) || h === 'maps.app.goo.gl' || h === 'goo.gl')
    return { error: 'To je odkaz na Mapy, ne na recenzi. ' + GOOGLE_HELP };
  return { error: 'To nevypadá jako odkaz na Google recenzi. ' + GOOGLE_HELP };
}
// Place ID (potřebuje čtení z Google API) z uložené hodnoty, nebo null
function placeIdOf(value) {
  if (!value) return null;
  if (/^ChIJ[\w-]{10,}$/.test(value)) return value;
  try { const id = new URL(value).searchParams.get('placeid'); return id && /^ChIJ[\w-]{10,}$/.test(id) ? id : null; } catch { return null; }
}

module.exports = { parseGoogleTarget, placeIdOf, GOOGLE_HELP, token, longKey, normalizeContact, hashContact, stripDiacritics, esc };
