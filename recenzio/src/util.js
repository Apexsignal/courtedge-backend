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

const stripDiacritics = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '');

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

module.exports = { token, longKey, normalizeContact, hashContact, stripDiacritics, esc };
