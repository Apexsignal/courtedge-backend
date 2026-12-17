#!/usr/bin/env node
// Seznam firem k oslovení z Google Places API (New). Bez závislostí.
// Použití: GOOGLE_PLACES_KEY=... node scripts/prospekty.js Praha 0.06 > prospekty.csv
// Před ostrým během zkontrolujte počet dlaždic: node scripts/prospekty.js --odhad
// Oblast a obory lze změnit níže. Klíč nikdy neukládejte do repozitáře.
const KEY = process.env.GOOGLE_PLACES_KEY || '';
const AREA = process.argv[2] || 'Praha';
// celá Praha se dělí na dlaždice, protože jeden dotaz vrátí nejvýš 60 míst.
// Krok v argumentu 3 (stupně zeměpisné šířky, výchozí 0.06 ≈ 6,6 km, tj. 4x6 dlaždic); menší = víc firem, víc požadavků = vyšší cena.
const STEP = Number(process.argv[3]) || 0.06;
const LAT0 = 49.94, LAT1 = 50.18, LON0 = 14.22, LON1 = 14.71;
const TILES = [];
for (let la = LAT0; la < LAT1 - 1e-9; la += STEP)
  for (let lo = LON0; lo < LON1 - 1e-9; lo += STEP * 1.5)
    TILES.push({ low: { latitude: la, longitude: lo }, high: { latitude: Math.min(la + STEP, LAT1), longitude: Math.min(lo + STEP * 1.5, LON1) } });
let REQUESTS = 0;
const OBORY = ['kadeřnictví', 'barbershop', 'kosmetika', 'nehtové studio', 'masáže', 'zubař', 'fyzioterapie',
  'autoservis', 'pneuservis', 'veterinář', 'fitness', 'shisha bar vodní dýmky', 'tetování'];
const FIELDS = 'places.displayName,places.formattedAddress,places.rating,places.userRatingCount,places.nationalPhoneNumber,places.websiteUri,places.googleMapsUri,places.businessStatus,places.primaryTypeDisplayName,nextPageToken';

async function search(q, box) {
  const out = []; let pageToken;
  for (let i = 0; i < 3; i++) { // max 3 stránky po 20
    REQUESTS++;
    const r = await fetch('https://places.googleapis.com/v1/places:searchText', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': KEY, 'X-Goog-FieldMask': FIELDS },
      body: JSON.stringify({ textQuery: `${q} ${AREA}`, languageCode: 'cs', regionCode: 'CZ', pageSize: 20,
        locationRestriction: { rectangle: box }, ...(pageToken ? { pageToken } : {}) }) });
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
  if (process.argv[2] === '--odhad') { console.log(`${TILES.length} dlaždic x ${OBORY.length} oborů = ${TILES.length * OBORY.length} dotazů, každý až 3 stránky`); return; }
  if (!KEY) { console.error('Chybí GOOGLE_PLACES_KEY'); process.exit(1); }
  const seen = new Map();
  for (const o of OBORY) {
    for (const box of TILES) {
      try { for (const p of await search(o, box)) { const k = p.googleMapsUri; if (!seen.has(k) && p.businessStatus !== 'CLOSED_PERMANENTLY' && /Praha|Prague/i.test(p.formattedAddress || '')) seen.set(k, { ...p, obor: o }); } }
      catch (e) { console.error(`[${o}] ${e.message}`); }
    }
  }
  const rows = [...seen.values()].map(p => ({ ...p, skore: score(p) })).sort((a, b) => b.skore - a.skore);
  console.log('skore;obor;nazev;hodnoceni;recenzi;telefon;web;adresa;mapa');
  for (const p of rows) console.log([p.skore, p.obor, q(p.displayName?.text), p.rating ?? '', p.userRatingCount ?? 0,
    q(p.nationalPhoneNumber), q(p.websiteUri), q(p.formattedAddress), p.googleMapsUri].join(';'));
  console.error(`Hotovo: ${rows.length} firem, ${REQUESTS} požadavků na Google`);
})();
