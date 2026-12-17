# Podklady pro právníka (návrh, připravil asistent, žádná část není právní poradenství)

Cíl: aby právník nemusel zjišťovat, co služba dělá. Níže je popis fungování, tok osobních údajů a konkrétní otázky. Všechny právní texty v aplikaci (česky i v jiných jazycích) jsou **koncepty bez právní kontroly**.

## 1. Co služba dělá
Plausio je nástroj pro malé místní firmy. Zaměstnanec nebo majitel zadá kontakt klienta (telefon nebo e-mail) a klient udělí souhlas se zasláním jedné zprávy s prosbou o hodnocení. Zpráva obsahuje odkaz rovnou na formulář Google recenze firmy. Hodnocení klient píše **jen na Googlu**, u nás se nehodnotí ani nepíše zpětná vazba.

## 2. Role stran (k potvrzení)
- Firma (zákazník Plausio) rozhoduje o účelu zpracování kontaktů klientů → správce.
- Plausio zpracovává kontakty za firmu → zpracovatel (je potřeba **zpracovatelská smlouva**).
- Plausio je správcem údajů o vlastních zákaznících (majitelé firem) a o partnerech.
- Podzpracovatelé: poskytovatel SMS, poskytovatel e-mailů, hosting (Render), platební brána (Stripe). Zatím nejsou ostře nasazeni, seznam a smlouvy je třeba doplnit.

## 3. Jaké údaje se zpracovávají
- Klient: jméno (nepovinné), telefon nebo e-mail, čas a způsob souhlasu, znění souhlasu (verze a jazyk), hash IP adresy při souhlasu přes QR, odpovídající zaměstnanec, otevření odkazu, kliknutí na Google, případně nízký dojem zadaný zaměstnancem (1–5).
- Majitel firmy: e-mail, název firmy, tarif, fakturační údaje (až bude).
- Partner: jméno, IČO, e-mail, telefon, poznámka, číslo účtu, odkazy pro firmy (jen názvy firem).
- Doba uložení kontaktu klienta: výchozí 90 dní, firma může změnit v rozmezí 7–365 dní. Po uplynutí se kontaktní údaje anonymizují, statistiky zůstávají.

## 4. Tři způsoby souhlasu
1. Klient sám (QR kód): klient zadá kontakt a odklikne souhlas. Uloží se znění, čas a hash IP.
2. Podepsaný papír: zaměstnanec zadá kontakt a potvrdí, že má podpis.
3. Ústní souhlas: zaměstnanec výslovně potvrdí větu, že klient souhlas udělil. Slabší důkaz. V Německu, Rakousku a v zemích mimo naše profily je **zakázán** (jen jeho zákaz v aplikaci, k ověření).

## 5. Otázky k posouzení (po zemích CZ, SK, PL, DE, AT, IE, ostatní)
1. Je zpráva s prosbou o hodnocení „obchodní sdělení“ (zákon č. 480/2004 Sb. a odpovídající předpisy)? Stačí souhlas klienta, nebo lze použít „existující zákazník“?
2. Je ústní souhlas dostatečný a jak dokazovatelný? Jaké znění atestace zaměstnance?
3. Německo: je potřeba double opt-in (UWG §7)? Co je platný souhlas pro SMS a e-mail?
4. Zdravotnické obory (zubař, fyzioterapie, veterina): je samotná informace o návštěvě citlivým údajem? Jaká omezení pro text zprávy?
5. Zákaz „review gatingu“ v pravidlech Googlu a spotřebitelské právo (směrnice o nekalých obchodních praktikách, zákaz falešných recenzí). Je náš postup (stejný odkaz pro každého klienta, nic se nefiltruje a neodměňuje) v pořádku?
6. Zpracovatelská smlouva, doložka o podzpracovatelích, mezinárodní předávání (poskytovatelé v USA).
7. Obchodní podmínky B2B vůči firmám, zkušební doba, automatické prodloužení, odstoupení, cena v EUR/PLN a DPH (OSS).
8. Partnerský program: povaha smlouvy (zprostředkování/provize), odpovědnost za jednání partnera, zákaz nevyžádaných sdělení, zpracování údajů partnera. Návrh viz `PARTNERSKE-PODMINKY-NAVRH.md`.
9. Zásady ochrany údajů a cookies pro web (v textu zbývá pole `[DOPLNIT]` s údaji správce).
10. Dozorové úřady jednotlivých zemí uvedené v privacy stránce: jsou správné?

## 6. Texty, které je třeba zkontrolovat
- `public/privacy.html`, `public/terms.html`, `public/souhlas.html`
- `src/i18n.js` (znění souhlasu a zpráv v cs, sk, en, de, pl)
- `public/i18n-legal.js` (překlad zásad a podmínek)
- `public/partneri.html` (pravidla partnerského programu)
- Šablony e-mailů pro majitele (`src/core.js`, `src/templates.js`)

## 7. Provozní fakta pro posouzení rizika
- Zpráva se posílá nejdříve po nastaveném zpoždění (výchozí 10 minut), jedna připomínka po 3 dnech (lze vypnout), každá zpráva obsahuje odkaz pro odhlášení; odpověď STOP odhlásí kontakt.
- Klient může nechat smazat kontakt přes odkaz „odhlásit“.
- Přístup do aplikace je jen přes tajné odkazy, žádná hesla; zaměstnanec nevidí administraci.

## Provozovatel a smluvní dokumenty (prosinec)
- Provozovatel (z veřejného rejstříku ARES): David Novik, IČO 05010276, Libínská 3127/1, Smíchov, 150 00 Praha 5, fyzická osoba podnikající (živnostenský rejstřík). ARES neeviduje registraci k DPH, text uvádí „není plátcem DPH“, před ostrým provozem ověřit.
- Kontaktní e-mail `info@plausio.cz`: schránku je nutné založit u poskytovatele domény (WEDOS) a nastavit SPF/DKIM/DMARC.
- Nové stránky: `/vop` (Obchodní podmínky, B2B), `/zpracovani` (Smlouva o zpracování osobních údajů dle čl. 28 GDPR), doplněné `/soukromi` a `/podminky`. Jen česky; ostatní jazyky odkazují na české znění. Vše pracovní znění k revizi advokátem.
- K doplnění: poskytovatel SMS a e-mailů a region hostingu v seznamu dalších zpracovatelů; lhůta mazání po ukončení (nyní 90 dní), odpovědnost omezená na platby za 3 měsíce, výpovědní doba 1 měsíc.
