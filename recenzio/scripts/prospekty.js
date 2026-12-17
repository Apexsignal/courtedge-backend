#!/usr/bin/env node
// Seznam firem k oslovení z Google Places API (New). Bez závislostí.
// Použití: GOOGLE_PLACES_KEY=... node scripts/prospekty.js "Praha 5" > prospekty.csv
// Oblast a obory lze změnit níže. Klíč nikdy neukládejte do repozitáře.
const KEY = process.env.GOOGLE_PLACES_KEY || '';
const AREA = process.argv[2] || 'Praha 5';
// přibližný obdélník Prahy 5 (Smíchov, Radlice, Zbraslav…); upravit pro jiné město
const BOX = { low: { latitude: 49.98, longitude: 14.30 }, high: { latitude: 50.10, longitude: 14.45 } };
const OBORY = ['kadeřnictví', 'barbershop', 'kosmetika', 'nehtové studio', 'masáže', 'zubař', 'fyzioterapie',
  'autoservis', 'pneuservis', 'veterinář', 'fitness', 'shisha bar vodní dýmky', 'tetování'];
const FIELDS = 'places.displayName,places.formattedAddress,places.rating,places.userRatingCount,places.nationalPhoneNumber,places.websiteUri,places.googleMapsUri,places.businessStatus,places.primaryTypeDisplayName,nextPageToken';

async function search(q) {
  const out = []; let pageToken;
  for (let i = 0; i < 3; i++) { // max 3 stránky po 20
    const r = await fetch('https://places.googleapis.com/v1/places:searchText', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': KEY, 'X-Goog-FieldMask': FIELDS },
      body: JSON.stringify({ textQuery: `${q} ${AREA}`, languageCode: 'cs', regionCode: 'CZ', pageSize: 20,
        locationRestriction: { rectangle: BOX }, ...(pageToken ? { pageToken } : {}) }) });
    if (!r.ok) throw new Error(`${r.status} ${await r.text()}`);
    const j = await r.json(); out.push(...(j.places || []));
    pageToken = j.nextPageToken; if (!pageToken) break;
  }
  return out;
}
// skóre: málo recenzí = větší prostor, hodnocení pod 4,6 = větší potřeba, telefon = lze oslovit
function score(p) {
  const n = p.userRatingCount || 0, r = p.rating || 0; let s = 0;
  s += n < 10 ? 40 : n < 30 ? 30 : n < 60 ? 20 : n < 120 ? 10 : 0;
  s += r && r < 4.3 ? 25 : r < 4.6 ? 15 : r < 4.8 ? 5 : 0;
  if (p.nationalPhoneNumber) s += 10; if (p.websiteUri) s += 5;
  return s;
}
const q = s => `"${String(s ?? '').replace(/"/g, '""')}"`;
(async () => {
  if (!KEY) { console.error('Chybí GOOGLE_PLACES_KEY'); process.exit(1); }
  const seen = new Map();
  for (const o of OBORY) {
    try { for (const p of await search(o)) { const k = p.googleMapsUri; if (!seen.has(k) && p.businessStatus !== 'CLOSED_PERMANENTLY') seen.set(k, { ...p, obor: o }); } }
    catch (e) { console.error(`[${o}] ${e.message}`); }
  }
  const rows = [...seen.values()].map(p => ({ ...p, skore: score(p) })).sort((a, b) => b.skore - a.skore);
  console.log('skore;obor;nazev;hodnoceni;recenzi;telefon;web;adresa;mapa');
  for (const p of rows) console.log([p.skore, p.obor, q(p.displayName?.text), p.rating ?? '', p.userRatingCount ?? 0,
    q(p.nationalPhoneNumber), q(p.websiteUri), q(p.formattedAddress), p.googleMapsUri].join(';'));
  console.error(`Hotovo: ${rows.length} firem`);
})();
