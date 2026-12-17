# Plán: prvních 10 platících zákazníků Plausio

Cíl: do 8 týdnů 10 firem, které po zkušební době platí. Důvod: bez toho investoři nic nevidí, s tím máme čísla do prospektu.

## 0. Předpoklady (týden 0, bez nich neprodávat)
- [ ] Zapnout skutečné SMS a e-maily (teď `PROVIDER_MODE=dry-run`), doplnit poskytovatele do /zpracovani.
- [ ] Placený Render s trvalým diskem (jinak se po každém probuzení smaže databáze zákazníka).
- [ ] Stripe naostro, ověřit status plátce DPH.
- [ ] Právník projde VOP a DPA (stačí hodinová konzultace).
- [ ] Telefon do prospektu a na web, schránka info@plausio.cz s SPF/DKIM/DMARC.

## 1. Koho oslovit (nejlepší shoda)
Firmy, kde jedna dobrá recenze znamená další zakázky a kde zákazník odchází spokojený hned na místě:
1. Kadeřnictví, barber, kosmetika, nehty, masáže
2. Zubaři a fyzioterapeuti
3. Autoservisy a pneuservisy
4. Veterináři, fitka, studia jógy

Kritéria: 3–10 lidí, mají Google profil s méně než 50 recenzemi nebo hodnocením pod 4,6, majitel je na místě.
Seznam: 100 firem z Google Maps ve 2 městech (kolem sebe), tabulka: název, telefon, počet recenzí, hodnocení.

## 2. Nabídka (jednoduchá)
- 7 dní zdarma, 30 kontaktů, bez karty.
- Slib: „Za týden uvidíte, kolik klientů kliklo na vaši recenzi na Googlu.“ (nikdy neslibovat konkrétní počet recenzí ani hvězdy)
- Cena po zkoušce: Start 1 290 Kč / měsíc (v ceně 100 kontaktů a 150 SMS; po vyčerpání SMS se další neodesílají a majitel dostane e-mail).
- Do tří dnů osobně nastavit účet za majitele (profil, tým, QR plakát).

## 3. Kanály (od nejúčinnějšího)
| Kanál | Jak | Očekávání |
|---|---|---|
| Osobní návštěva | Letáček `docs/materialy/Plausio-letak.pdf`, ukázka na telefonu (1 min), QR plakát | 30 návštěv → 8 zkoušek → 3–4 platící |
| Telefon / e-mail | Krátký text + odkaz na demo video na plausio.cz | 40 oslovení → 6 zkoušek → 2 platící |
| Partneři (20 % po 12 měsíců) | Účetní, marketingové agentury, dodavatelé do salonů a servisů | 2–3 partneři, každý 1–2 klienti |
| Vlastní okolí | Známí s provozovnou, doporučení | 2 zákazníci |

## 4. Týdenní rytmus
- Týden 1–2: 20 návštěv/týden + 20 hovorů, cíl 6 spuštěných zkoušek.
- Týden 3–4: dotáhnout zkoušky v běhu, ptát se na zpětnou vazbu, opravit v aplikaci, co lidem vadí.
- Týden 5–6: druhé město, první partneři.
- Týden 7–8: přepočet, 10 platících, případové studie (se souhlasem).

## 5. Co měřit (denně 5 minut)
- Oslovení → domluvená ukázka → spuštěná zkouška → po 7 dnech platí.
- Za zkoušku: odeslané zprávy, kliky na Google, nové recenze (počet před a po).
- Cena získání zákazníka (čas a náklady), důvod odmítnutí, důvod odchodu.
Hranice: pokud po 40 oslovených nejsou 3 zkoušky, měnit nabídku nebo obor, ne tlačit víc.

## 6. Skript (osobně, 2 minuty)
1. „Dobrý den, pomáháme místním firmám získat víc recenzí na Googlu. Máte chvíli?“
2. Ukázat telefon: klient dá souhlas, dostane SMS s odkazem přímo na formulář recenze.
3. „Vy nic neposíláte, zprávy řešíme my. Týden zdarma, pak 1 290 Kč měsíčně, kdykoli zrušíte.“
4. Návrh: „Nastavím vám to teď, zabere to 5 minut.“

Zásady: žádná odměna za recenzi, žádný výběr jen spokojených (porušuje pravidla Googlu), jen klienti, kteří dali souhlas.

## 7. Rozpočet (odhad, kurz 23 Kč/USD; ceny SMS a Stripe ověřit u poskytovatelů)
Měsíčně provoz: Render Starter 7 USD (~160 Kč) + disk 1 GB (~6 Kč) = ~170 Kč.
SMS: ~1,3 Kč/zpráva, v průměru 1,5 zprávy na kontakt (zpráva + připomínka). Start (100 kontaktů) max. ~200 Kč, Standard ~590 Kč, Pro ~1 170 Kč. Zkouška (30 kontaktů) ~60 Kč.
Stripe: ~1,5 % + 6,50 Kč za platbu (~21 Kč u Startu).

Jednorázově před startem a do 8 týdnů: tisk letáků a plakátů ~1 000 Kč, právník (VOP/DPA) ~3 000 Kč, cestování ~2 000 Kč, zálohový kredit SMS ~1 500 Kč, rezerva ~2 000 Kč = ~10 000 Kč.
Zkoušky: 30 firem x 60 Kč = ~1 800 Kč SMS.

Po 10 zákaznících (všichni Start, plné využití): tržby 9 900 Kč, náklady ~2 300 Kč, zisk ~7 500 Kč měsíčně. Break-even provozu už u 1–2 zákazníků.
