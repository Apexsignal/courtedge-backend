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
- Cena po zkoušce: Start 990 Kč / měsíc.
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
3. „Vy nic neposíláte, zprávy řešíme my. Týden zdarma, pak 990 Kč měsíčně, kdykoli zrušíte.“
4. Návrh: „Nastavím vám to teď, zabere to 5 minut.“

Zásady: žádná odměna za recenzi, žádný výběr jen spokojených (porušuje pravidla Googlu), jen klienti, kteří dali souhlas.

## 7. Rozpočet (odhad, ověřit)
- Render + disk ~ 500–800 Kč / měsíc, SMS dle poskytovatele (cca 1–1,5 Kč za zprávu), tisk 100 letáků ~ 500–1000 Kč.
- Cíl po 10 zákaznících: ~ 10 000 Kč / měsíc tržby, break-even už po ~3 zákaznících.
