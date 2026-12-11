# Plausio – samostatný systém na sběr Google recenzí

Zaměstnanec otevře jednu stránku v telefonu, napíše **kontakt klienta**, vybere **u koho byl** a (volitelně) **jak byl spokojený**. Systém po nastavené době pošle klientovi **SMS, WhatsApp nebo e-mail** (kanál volí majitel) s odkazem na hodnocení. Odtud vede jedno kliknutí na **Google recenzi firmy**. Majitel vidí výsledky po zaměstnancích a po nespokojených klientech se může ozvat.

Samostatný projekt: Node.js ≥ 22.13, **žádné externí závislosti** (vestavěný `node:sqlite`). Nesouvisí se zbytkem repozitáře.

## Rychlý start

```bash
cd plausio
cp .env.example .env            # volitelné; výchozí PROVIDER_MODE=dry-run nic neodesílá
npm run create-business -- "Zubní ordinace Novák" ChIJxxxxxxxx sms standard "MUDr. Novák,Jana,Eva" majitel@firma.cz
npm start                       # http://localhost:3000
npm test                        # 67 kontrol celého toku
```
Skript vypíše dva odkazy: **/s/…** pro zaměstnance (uložit na plochu telefonu) a **/a/…** pro majitele (administrace). Odkazy jsou tajné (24 bajtů náhody), fungují jako přihlášení.

## Struktura

```
plausio/
├─ src/
│  ├─ server.js      HTTP server, routy, scheduler (tick každých 15 s)
│  ├─ core.js        logika: vytvoření žádosti, výběr kanálu, odeslání, připomínka,
│  │                 retence, výmaz, odhlášení, statistiky, tarify a limity
│  ├─ providers.js   odesílání: dry-run | Twilio (SMS, WhatsApp) | Resend (e-mail)
│  ├─ templates.js   české texty zpráv (SMS bez diakritiky = 160 znaků místo 70)
│  ├─ db.js          SQLite schéma (vč. tabulky poptávek `leads`)
│  └─ util.js        normalizace telefonu/e-mailu, hash, tokeny
├─ public/           staff.html (zaměstnanec) · rate.html (klient) · admin.html (majitel)
│                    consent.html (souhlas klienta) · poster.html (plakát s QR) · index.html (landing) · app.html (vstup do appky) · roi.html · style.css
├─ vendor/           qrcode.js (MIT, vložená knihovna na QR kódy)
├─ scripts/          create-business.js · set-plan.js · smoke-test.js
└─ docs/CENIK-A-STATISTIKY.md
```

### Datový model
`businesses` (nastavení, kanál, tarif, klíče) → `staff` → `requests` (kontakt, kanál, token, stav, hvězdy, klik na Google, zpětná vazba) → `messages` (log odeslání) · `optouts` (jen hash kontaktu).

### Tok
1. **Zaměstnanec** (`/s/<klíč>`): kontakt + u koho + dojem (1–5, nepovinný) + zaškrtnutí „klient souhlasil“. Validace, kontrola odhlášených, duplicit (30 dní) a limitu tarifu.
2. **Scheduler** po `delay_minutes` odešle zprávu přes kanál firmy. Pokud kontakt neodpovídá (e-mail při SMS), použije záložní kanál. Po `reminder_days` odejde **jedna** připomínka, pokud klient nehodnotil.
3. **Klient** (`/r/<token>`): klikne na hvězdy. **Každý** dostane stejné tlačítko na Google recenzi (`/g/<token>` zaznamená klik a přesměruje). Při ≤ 3 hvězdách je navíc pole „napsat majiteli“.
4. **Majitel** (`/a/<klíč>`): trychtýř odesláno → otevřeno → hodnoceno → Google, žebříček zaměstnanců, seznam „koho zavolat“, nastavení, export CSV, výmaz klienta.

## Důležité rozhodnutí: žádný „review gating“
Původní nápad „5 hvězd → Google, 1–3 → jen soukromě“ **není bezpečný**. Pravidla Google Maps zakazují firmám selektivně vyzývat jen pozitivní recenze a odrazovat od negativních ([Search Engine Land](https://searchengineland.com/google-review-guidelines-say-discouraging-negative-or-selectively-soliciting-positive-reviews-is-not-allowed-388541)). Proto:
- **Všichni** dostanou stejnou zprávu a stejný odkaz na Google.
- Pole „dojem zaměstnance“ je **čistě interní** (upozornění majiteli a seznam „koho zavolat“), neovlivňuje, komu se zpráva pošle.
- Zákazníkům se za recenzi nic nenabízí (odměny za recenze Google také zakazuje). Odměňovat lze zaměstnance, ne klienty.

## GDPR a právní rámec (ČR/EU) – co systém dělá
| Požadavek | Řešení v systému |
|---|---|
| Právní titul | Souhlas klienta, doložitelný (viz „Souhlas klienta“ níže). |
| Minimalizace | Povinný je jen kontakt. Jméno nepovinné. Max. 1 zpráva + 1 připomínka, další oslovení nejdřív po 30 dnech. |
| Odhlášení | Odkaz v každé zprávě (`/o/<token>`) + odpověď „STOP“ (webhook `/webhooks/inbound`). Ukládá se jen **hash** kontaktu. |
| Omezení uložení | Automatické smazání kontaktů po `retention_days` (výchozí 90). Anonymní statistiky zůstanou. |
| Právo na výmaz | Tlačítko „Smazat“ u klienta v administraci. Kontakt se vymaže a zablokuje. |
| Zabezpečení | Tajné odkazy, limit požadavků na IP, žádné osobní údaje v URL kromě náhodného tokenu. |

**Co je potřeba doplnit mimo kód (nejsem právník, nechte to projít):**
- Firma je **správce**, my **zpracovatel** → zpracovatelská smlouva (DPA) a informace o zpracování pro klienty (např. cedulka u pokladny).
- Podprocesoři (SMS/WhatsApp/e-mail poskytovatel, hosting): mít v EU nebo smluvní záruky.
- **Zdravotnictví (zubaři, fyzio):** už samotná informace „je pacientem ordinace“ může spadat do zvláštní kategorie údajů. Zprávy nesmí obsahovat zákrok ani diagnózu. Pro tento obor doporučuji právní posouzení před nasazením.
- Komerční sdělení e-mailem/SMS řeší zákon č. 480/2004 Sb. (souhlas, jasné odhlášení). Souhlas při návštěvě je nejbezpečnější cesta.

## Recenze na firmu, na člověka, nebo na výběr
Nastavení „Komu klienti píší recenzi?“ (při registraci i v administraci):
- **Firmě** (výchozí): všichni jdou na Google odkaz firmy.
- **Konkrétnímu člověku** (služby jako lékař, trenér, kadeřnice s vlastním profilem): klient jde na odkaz osoby; když ji nemá, spadne na firmu.
- **Klient si vybere**: stránka hodnocení nabídne obě tlačítka („Ohodnotit firmu…“ / „Ohodnotit {jméno}…“).

Pravidla: všichni klienti dostanou **stejné možnosti** bez ohledu na počet hvězd (žádný review gating). Klik se ukládá (`requests.google_target`) a v CSV exportu je sloupec `klik_cil`.
Odkazy se validují (`parseGoogleTarget` v `src/util.js`): přijme Place ID (`ChIJ…`), `g.page/r/…/review`, `search.google.com/local/writereview?placeid=` a odmítne odkazy z Map s nápovědou, kde najít správný. Při registraci lze zadat zaměstnance jako řádky `Jméno | odkaz`. Widget umí i hodnocení jedné osoby (`data-staff="ID"`). V administraci je checklist „Začínáme“ (odkaz → zaměstnanci → první žádost) a tlačítko „vyzkoušet odkaz“.

## Registrace a zkušební doba
`/registrace`: firma zadá název, e-mail, zaměstnance (a volitelně odkaz na Google recenzi) a potvrdí, že zprávy bude posílat jen se souhlasem klientů. Vznikne **zkušební firma na 14 dní a 30 kontaktů** (SMS a e-mail) a na e-mail přijdou odkazy (administrace, zaměstnanci, plakát). Jeden e-mail = jedna zkouška (při opakování se jen znovu pošlou odkazy). Chráněno limitem 5 registrací za hodinu z jedné adresy a honeypotem. V neostrém režimu (`PROVIDER_MODE=dry-run`) se odkazy ukážou i na obrazovce, v ostrém jen e-mailem.
Po skončení zkoušky nebo vyčerpání 30 kontaktů se nové žádosti odmítnou. Přechod na placený tarif zatím ručně: `node scripts/set-plan.js majitel@firma.cz standard`. **Fakturace a platby chybí.**

## Widget s hodnocením pro web firmy
Majitel ho zapne v administraci a vloží na web jeden řádek: `<script async src="…/widget.js" data-key="KLÍČ"></script>` (volitelně `data-layout="badge"`, `data-accent="#2563eb"`, `data-theme="dark"`). Loader vloží `iframe` (žádný konflikt stylů) a sám nastaví jeho výšku.
Zdroje dat:
- **Vlastní souhrn** všech hodnocení sesbíraných přes Plausio. Ukáže se od 5 hodnocení, **bez výběru** (nejnižší hodnocení nejdou skrýt) a bez jmen.
- **Google** (volitelné): živé čtení přes Google Places API (New), pokud je nastaven `GOOGLE_PLACES_API_KEY` a firma má **Place ID** (odkaz na recenzi nestačí). Zobrazí hodnocení, počet a až 5 recenzí s autorem a atribucí „Zdroj: Google“. Data se neukládají, jen 60 s v paměti.
- Tlačítko „Napsat recenzi“ vede na Google a funguje vždy, když je nastaven odkaz.
Záměrně **chybí** strukturovaný zápis hodnocení (schema.org) pro vyhledávače.
**K ověření před ostrým provozem:** podmínky Google Maps Platform pro zobrazení recenzí z Places API (atribuce, zákaz delšího ukládání, cena volání) a formát odpovědi API proti skutečnému klíči. Kód jsem testoval jen proti simulované odpovědi.

## Souhlas klienta – jak to funguje
Žádost o hodnocení bere Úřad na ochranu osobních údajů jako **obchodní sdělení** (zákon č. 480/2004 Sb.) a hodnotící dotazníky zařadil do kontrolního plánu na rok 2026 ([epravo.cz](https://www.epravo.cz/top/clanky/hodnotici-dotazniky-jako-obchodni-sdeleni-v-kontrolnim-planu-uoou-pro-rok-2026-121138.html)). Systém proto u každé žádosti ukládá doklad o souhlasu.

| Způsob | Jak | Síla dokladu |
|---|---|---|
| **Klient sám** (`client_self`) | Klient naskenuje QR kód (plakát `/p/<klíč>`, nebo QR na telefonu zaměstnance), zadá svůj kontakt a **sám zaškrtne** nezaškrtnutý souhlas na stránce `/k/<klíč>`. | **Silný**: čas, hash IP, přesná verze textu |
| **Ústně** (`staff_verbal`) | Zaměstnanec přečte klientovi větu („Můžeme vám jednou poslat SMS s prosbou o hodnocení…“) a potvrdí v aplikaci. | Slabší: dokládá jen zaměstnanec. Majitel to může **vypnout** v nastavení. |
| **Papír** (`paper`) | Klient podepíše list souhlasu (tisk z aplikace, vlastní pro každou firmu). Zaměstnanec pak kontakt zadá a zvolí „Podepsal papírový souhlas“. | Dobrý doklad, list si firma uschová. Majitel to může vypnout. |

Dále:
- **Text souhlasu je verzovaný.** Změní-li se název, doba uložení nebo připomínka, vznikne nová verze. Každá žádost drží odkaz na verzi, kterou klient odsouhlasil (`consent_texts`).
- **Doklad o souhlasu** je v administraci u každé žádosti (odkaz „doklad“): způsob, čas, zaměstnanec, verze a znění. Export CSV obsahuje způsob, čas a verzi.
- **Označení zprávy**: SMS, WhatsApp i e-mail jsou označeny „Obchodní sdělení“, uvádějí odesílatele a odhlášení a odkazují na souhlas.
- **Klient odmítl**: tlačítko „Klient nechce zprávy“ zapíše kontakt (jen hash) do seznamu odmítnutých, aby se už neoslovil ani přes QR.
- **Zbytkové riziko QR**: nikdo neověřuje, že zadané číslo patří tomu, kdo ho zadal. Zmírnění: stránka je určená pro klienta na místě, limit odeslání z jedné IP, honeypot, 30denní blokace duplicit a odhlášení v každé zprávě. Pokud to nestačí, další krok je ověření kódem z SMS (stojí SMS navíc).
- **Zákaznická výjimka** (kontakt získaný při prodeji, obdobné služby, možnost odmítnout při sběru i v každé zprávě) je alternativní právní cesta, kterou systém **nevyužívá jako výchozí**. Je přísnější na splnění podmínek a úřad ji kontroluje.

## Co je hotové a co ne
**Hotovo a otestováno (`npm test`, dry-run):** celý tok, kanály a záloha, připomínka, odhlášení, STOP, retence, výmaz, limity tarifů, dashboard, stránky.
**Neověřeno:** skutečné odesílání (Twilio, Resend) – kód je napsaný podle jejich REST API, ale bez klíčů nespuštěný. Před ostrým provozem otestovat v sandboxu.
**Chybí (další kroky):**
1. Vyhledání **Place ID** v administraci (Google Places API). Teď ho majitel vloží ručně, nebo vloží odkaz na recenzi.
2. Fakturace/platby (Stripe, Fakturoid) a samoobslužná registrace firem. Teď se firmy zakládají skriptem.
3. WhatsApp: schválená šablona (Content SID), jinak jde zprávu poslat jen do 24 h od odpovědi klienta.
4. Integrace s rezervačními systémy (automatické spuštění bez zaměstnance), čtení Google recenzí (Business Profile API) a týdenní e-mailový report.
5. Nasazení (např. Render/Fly s trvalým diskem, nebo přechod SQLite → Postgres při růstu) a zálohy.
6. Přihlášení majitele e-mailem místo tajného odkazu, QR kód u pokladny pro vstup, kde si klient zadá kontakt sám.
