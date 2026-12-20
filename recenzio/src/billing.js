'use strict';
// Platby: Stripe Checkout (předplatné v měně podle země firmy: CZK, EUR, PLN) bez SDK, jen HTTPS API. Zapne se nastavením STRIPE_SECRET_KEY.
// Webhook (/webhooks/stripe) ověřuje podpis; tarif se mění až podle něj, ne podle návratu z platební brány.
const crypto = require('crypto');
const db = require('./db');
const core = require('./core');
const i18n = require('./i18n');
const LOCALES = { cs: 'cs', sk: 'sk', en: 'en', de: 'de', pl: 'pl' };

let fetcher = (url, opts) => fetch(url, opts);
const setFetcher = (f) => { fetcher = f; };
const enabled = () => !!process.env.STRIPE_SECRET_KEY;
const webhookReady = () => !!process.env.STRIPE_WEBHOOK_SECRET;

async function api(path, params) {
  const body = new URLSearchParams(); for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null) body.append(k, String(v));
  const r = await fetcher('https://api.stripe.com/v1/' + path, { method: 'POST', headers: { Authorization: 'Bearer ' + process.env.STRIPE_SECRET_KEY, 'Content-Type': 'application/x-www-form-urlencoded' }, body });
  const j = await r.json();
  if (!r.ok) throw new Error(j?.error?.message || 'Chyba platební brány');
  return j;
}

async function createCheckout(b, planKey) {
  const plan = core.PLANS[planKey];
  if (!plan || !plan.price) throw new Error('Neznámý tarif.');
  const base = core.BASE_URL();
  const cur = i18n.country(b.country).cur, amount = i18n.priceFor(cur, planKey);
  const p = {
    mode: 'subscription', locale: LOCALES[b.lang] || 'auto', allow_promotion_codes: 'true', client_reference_id: String(b.id),
    success_url: `${base}/a/${b.admin_key}?paid=1`, cancel_url: `${base}/a/${b.admin_key}?paid=0`,
    'line_items[0][quantity]': 1, 'line_items[0][price_data][currency]': cur.toLowerCase(), 'line_items[0][price_data][unit_amount]': amount * 100,
    'line_items[0][price_data][recurring][interval]': 'month', 'line_items[0][price_data][product_data][name]': `Plausio ${plan.label}`, 'line_items[0][price_data][product_data][tax_code]': process.env.STRIPE_TAX_CODE || 'txcd_10103001', // SaaS pro firmy; vyžaduje Stripe Managed Payments
    'metadata[business_id]': b.id, 'metadata[plan]': planKey, 'subscription_data[metadata][business_id]': b.id, 'subscription_data[metadata][plan]': planKey,
  };
  if (b.stripe_customer) p.customer = b.stripe_customer; else if (b.owner_email) p.customer_email = b.owner_email;
  const s = await api('checkout/sessions', p); return s.url;
}

async function createPortal(b) {
  if (!b.stripe_customer) throw new Error('Zatím není co spravovat.');
  const s = await api('billing_portal/sessions', { customer: b.stripe_customer, return_url: `${core.BASE_URL()}/a/${b.admin_key}` }); return s.url;
}

// Stripe-Signature: t=<čas>,v1=<hmac sha256 z "t.tělo">
function verify(raw, header, secret, nowSec = Math.floor(Date.now() / 1000), tolerance = 300) {
  const parts = Object.fromEntries(String(header || '').split(',').map((x) => x.split('=')).filter((x) => x.length === 2));
  if (!parts.t || !parts.v1 || !secret) return false;
  if (Math.abs(nowSec - Number(parts.t)) > tolerance) return false;
  const exp = crypto.createHmac('sha256', secret).update(`${parts.t}.${raw}`).digest('hex');
  const a = Buffer.from(exp), b = Buffer.from(parts.v1);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function downgrade(where, val) { db.prepare(`UPDATE businesses SET plan='trial', trial_ends_at=?, stripe_sub=NULL WHERE ${where}=?`).run(Date.now() - 1000, val); }
function handleEvent(evt) {
  const o = evt?.data?.object || {};
  if (evt.type === 'checkout.session.completed' && o.mode === 'subscription') {
    const planKey = o.metadata?.plan; const id = Number(o.client_reference_id || o.metadata?.business_id);
    if (!core.PLANS[planKey]?.price || !id) return false;
    db.prepare('UPDATE businesses SET plan=?, trial_ends_at=NULL, stripe_customer=?, stripe_sub=?, paid_since=COALESCE(paid_since, ?) WHERE id=?').run(planKey, o.customer || null, o.subscription || null, Date.now(), id);
    return true;
  }
  if (evt.type === 'customer.subscription.deleted' || (evt.type === 'customer.subscription.updated' && ['canceled', 'unpaid', 'incomplete_expired'].includes(o.status))) {
    if (o.id) downgrade('stripe_sub', o.id); return true;
  }
  return false;
}

module.exports = { enabled, webhookReady, createCheckout, createPortal, verify, handleEvent, setFetcher };
