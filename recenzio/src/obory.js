// Stránky podle oborů (/obory, /obor/<slug>). Bez vymyšlených čísel a referencí: popis typické situace a jak Plausio postupuje.
const { esc } = require('./util');
const OBORY = {
  kadernictvi: { name: 'Kadeřnictví a barber shopy', who: 'kadeřnice, kadeřníky a barbery', moment: 'hned po zaplacení u pultu', sample: 'Dobrý den, děkujeme za návštěvu našeho salonu. Budeme rádi za krátké hodnocení na Googlu.', tip: 'Zákazník se často vrací ke stejnému člověku. Odkaz můžete nechat vést přímo na hodnocení konkrétního kadeřníka (volba „firma, člověk, nebo výběr“).' },
  kosmetika: { name: 'Kosmetika, nehty a řasy', who: 'kosmetičky, nehtové a řasové stylistky', moment: 'po dokončení ošetření', sample: 'Děkujeme za návštěvu našeho studia. Budeme rádi, když nám zanecháte hodnocení na Googlu.', tip: 'Studia bývají jednočlenná nebo malá. Souhlas klientky zadáte za pár vteřin a zpráva odejde s nastaveným zpožděním.' },
  autoservis: { name: 'Autoservisy a pneuservisy', who: 'servisní poradce a mechaniky', moment: 'při předání vozidla', sample: 'Děkujeme, že jste svěřili své auto našemu servisu. Pomůže nám krátké hodnocení na Googlu.', tip: 'Při předání auta zákazník řeší hlavně fakturu a klíče. Souhlas se zprávou stihnete vyřídit při předávání, zpráva přijde později.' },
  veterina: { name: 'Veterinární ordinace', who: 'veterináře a recepční', moment: 'při platbě za vyšetření', sample: 'Děkujeme za návštěvu naší ordinace a za důvěru. Budeme rádi za krátké hodnocení na Googlu.', tip: 'Zprávy neobsahují žádné údaje o zvířeti ani o léčbě, jen poděkování a odkaz.' },
  fitness: { name: 'Fitness, jóga a studia', who: 'trenéry a recepční', moment: 'po první lekci nebo po skončení permanentky', sample: 'Děkujeme, že cvičíte u nás. Budeme rádi za krátké hodnocení na Googlu.', tip: 'Dobré chvíle jsou po první lekci a po splnění cíle. O tom, kdy zprávu pošlete, rozhoduje personál.' },
  fyzioterapie: { name: 'Fyzioterapie a masáže', who: 'terapeuty a recepční', moment: 'po ukončení terapie', sample: 'Děkujeme za návštěvu naší praxe. Budeme rádi za krátké hodnocení na Googlu.', tip: 'Texty neobsahují žádné zdravotní údaje. U zdravotních služeb ale zvažte s právníkem, zda už samotná informace o návštěvě není citlivá.', health: true },
  zubar: { name: 'Zubní ordinace', who: 'recepční a sestry', moment: 'při odchodu z ordinace', sample: 'Děkujeme za návštěvu naší ordinace. Budeme rádi za krátké hodnocení na Googlu.', tip: 'Zprávy neobsahují žádné zdravotní údaje. U zdravotních služeb ale zvažte s právníkem, zda už samotná informace o návštěvě není citlivá.', health: true },
  remeslnici: { name: 'Řemeslníci a instalatéři', who: 'majitele a techniky', moment: 'po předání hotové práce', sample: 'Děkujeme za zakázku. Budeme rádi za krátké hodnocení na Googlu.', tip: 'Souhlas zadáte přímo u zákazníka, třeba na tabletu nebo v telefonu technika. Podepsaný papír jde také.' },
};
function list() { return Object.entries(OBORY).map(([slug, o]) => ({ slug, name: o.name })); }
const HEAD = (t, d) => `<!doctype html><html lang="cs"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(t)}</title><meta name="description" content="${esc(d)}"><link rel="stylesheet" href="/style.css"><link rel="icon" type="image/svg+xml" href="/img/favicon.svg"></head><body><div class="wrap">`;
const FOOT = '</div><script src="/config.js"></script><script src="/consent-banner.js"></script><script src="/i18n.js"></script><script src="/i18n-client.js"></script><script src="/i18n-rest.js"></script></body></html>';
function listPage() {
  return HEAD('Plausio podle oboru', 'Jak Plausio pomáhá sbírat Google recenze v různých oborech místních služeb.') + `<h1>Plausio podle oboru</h1><p class="muted">Vyberte obor a uvidíte, jak by sbírání recenzí vypadalo u vás.</p><div class="card"><ul>${list().map((o) => `<li><a href="/obor/${o.slug}">${esc(o.name)}</a></li>`).join('')}</ul></div><p><a class="btn" href="/registrace">Vyzkoušet na 7 dní zdarma</a> <a href="/kontrola">Kontrola recenzí →</a></p>` + FOOT;
}
function page(slug) {
  const o = OBORY[slug]; if (!o) return null;
  return HEAD(`Google recenze pro ${o.name.toLowerCase()} – Plausio`, `Jak ${o.name.toLowerCase()} sbírají Google recenze se souhlasem klienta: souhlas, zpráva s odkazem na Google, přehled.`) +
    `<h1>Google recenze: ${esc(o.name)}</h1>
<p class="muted">Pro ${esc(o.who)}, kteří chtějí víc poctivých recenzí na Googlu.</p>
<div class="card"><h2>Jak to funguje</h2><ol><li>Klient dá souhlas se zprávou (${esc(o.moment)}): na QR kódu, podpisem na papíře, nebo ústně u firem, kde to zákon země dovolí. Souhlas je doložitelný.</li><li>Po nastaveném čase mu odejde SMS nebo e-mail s odkazem rovnou na formulář Google recenze vaší firmy.</li><li>Vy v aplikaci vidíte, komu zpráva odešla, kdo odkaz otevřel a kolik lidí kliklo na Google.</li></ol></div>
<div class="card"><h2>Příklad zprávy</h2><p><i>${esc(o.sample)}</i></p><p class="muted">Ukázka znění. Celé znění si firma může upravit.</p></div>
<div class="card"><h2>Tip pro tento obor</h2><p>${esc(o.tip)}</p>${o.health ? '<p class="muted">Poznámka: toto není právní poradenství. Texty a postup si před nasazením nechte posoudit.</p>' : ''}</div>
<div class="card"><h2>Poctivě</h2><p>Odkaz na recenzi dostane každý klient stejně, nic se nefiltruje a nic se neodměňuje. Plausio nezaručuje počet ani hodnocení recenzí.</p></div>
<p><a class="btn" href="/registrace">Vyzkoušet na 7 dní zdarma</a> <a href="/kontrola">Kolik recenzí potřebuji? →</a> <a href="/obory">Další obory</a></p>` + FOOT;
}
module.exports = { list, page, listPage, OBORY };
