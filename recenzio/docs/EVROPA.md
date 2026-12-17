# Plausio v Evropě: stav a co zbývá

## Co je hotové v aplikaci
- **Jazyky:** čeština, slovenština, angličtina, němčina, polština. Platí pro stránky pro klienty (souhlas, hodnocení, plakát, odhlášení), aplikaci pro zaměstnance, registraci, administraci, zprávy klientům a právní stránky (`/soukromi`, `/podminky`). Návštěvník si jazyk přepne vpravo dole. Pokud si jazyk nevybere, stránka použije jazyk firmy.
- **Země firmy:** Česko, Slovensko, Polsko, Německo, Rakousko, Irsko a „jiná země EU“ (angličtina). Země určuje jazyk zpráv, měnu (CZK, EUR, PLN) a pravidla souhlasu.
- **Souhlas klienta:** text souhlasu je v každém jazyce zvlášť a má vlastní verzi. U každé žádosti se ukládá jazyk, ve kterém klient souhlasil. Zpráva mu odejde ve stejném jazyce.
- **Přísnější země (Německo, Rakousko, jiné země EU):** ústní souhlas je vypnutý. Zbývá QR kód nebo podepsaný papír.
- **Měny:** Start / Standard / Pro: 1 290 / 2 190 / 3 290 Kč, 49 / 85 / 129 €, 219 / 369 / 569 zł (orientační ceny pro zahraničí). Platební brána účtuje v měně podle země firmy.

## Co NENÍ hotové a musí se udělat před prodejem v dané zemi
Všechny texty mimo češtinu a právní profil každé země jsou **návrh připravený bez právníka**. Aplikace to firmě ukazuje v nastavení i při registraci.
1. **Právník v každé zemi** zkontroluje: text souhlasu, text zpráv včetně označení obchodního sdělení, zásady ochrany údajů, obchodní podmínky a smlouvu o zpracování údajů.
2. **Německo a Rakousko:** zvážit **double opt-in** u e-mailu (klient potvrdí odkazem). Dnes jen jedno zaškrtnutí.
3. **Rodilý mluvčí** zkontroluje překlady (sk, en, de, pl).
4. **Úvodní web** (`/`) je zatím jen česky.
5. **Zprávy majiteli** (uvítací e-mail, týdenní report, upozornění na nižší dojem) jsou zatím jen česky.
6. **Widget na web firmy** je zatím jen česky.
7. **Sender ID, registrace odesílatele SMS a pravidla operátorů** se liší podle země.
8. **Platby a daně:** DPH a doklady v EUR a PLN (OSS).
9. **Označení „Obchodní sdělení“** v jednotlivých jazycích ověřit podle místních zákonů.

## Právní profily (orientačně, neověřeno)
| Země | Jazyk | Měna | Hlavní předpisy | Ústní souhlas |
|---|---|---|---|---|
| CZ | cs | CZK | zákon č. 480/2004 Sb., GDPR | povolen (nejslabší doklad) |
| SK | sk | EUR | zákon č. 452/2021 Z. z., GDPR | povolen |
| PL | pl | PLN | Prawo komunikacji elektronicznej, RODO | povolen |
| DE | de | EUR | § 7 UWG, TDDDG, DSGVO | vypnut |
| AT | de | EUR | § 174 TKG 2021, DSG, DSGVO | vypnut |
| IE | en | EUR | ePrivacy Regulations 2011, GDPR | povolen |
| OTHER | en | EUR | GDPR a místní pravidla | vypnut |

Na webu ani v prospektu proto nepíšeme „funguje v celé Evropě“, ale „připraveno pro Evropu, právně ověřujeme po zemích“.

## Stav k poslední úpravě
- Hotovo: 5 jazyků, země firmy, měny, souhlas podle jazyka, zákaz ústního souhlasu v DE/AT/ostatní, podklady pro právníka (`PODKLADY-PRO-PRAVNIKA.md`).
- Úvodní stránka je přeložená do sk, en, de, pl (ceny v EUR/PLN, kalkulačka návratnosti se v jiných jazycích skrývá, video zůstává české). Uvítací e-mail majiteli je v jazyce firmy.
- Stále jen česky: týdenní report a další e-maily majitelům, stránky podle oborů, partnerské stránky, kalkulačka, souhlas.html, widget.
