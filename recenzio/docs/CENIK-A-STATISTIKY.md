# Ceník, kalkulace a statistiky

> Pozor na rozdíl: **[zdroj]** = ověřené číslo s odkazem. **[předpoklad]** = můj odhad k ověření v pilotu.

## 1. Proč to firmy potřebují (statistiky se zdroji)
| Číslo | Význam | Zdroj |
|---|---|---|
| **97 %** | spotřebitelů čte online recenze místních firem (2026) | [BrightLocal Local Consumer Review Survey](https://www.brightlocal.com/research/local-consumer-review-survey/) |
| **47 %** | lidí nevyužije firmu s méně než 20 recenzemi | totéž |
| **71 %** | lidí používá Google pro recenze (pokles z 83 %, lidé používají průměrně 6 platforem) | totéž |
| **5–9 %** | růst tržeb při zvýšení hodnocení o 1 hvězdu u nezávislých restaurací (u řetězců ne) | [Harvard Business School, Luca – Yelp](https://www.library.hbs.edu/working-knowledge/the-yelp-factor-are-consumer-reviews-good-for-business) |
| vysoce | počet, hodnocení a čerstvost recenzí patří mezi nejsilnější faktory pořadí v mapách (názor odborníků) | [Whitespark Local Search Ranking Factors](https://whitespark.ca/local-search-ranking-factors/) |

**Co z toho nevyplývá:** Harvardská studie je z USA, z roku 2011, o restauracích a Yelpu. Pro české kadeřnictví na Googlu nic nezaručuje. Whitespark je průzkum názorů odborníků, ne zveřejněné váhy Googlu. Pro prodej používat jako „řád velikosti“ a **vlastní čísla získat z pilotu** (5–10 firem, měřit počet nových recenzí a dotazů před a po).

Tvrzení „každý to potřebuje“ je vhodné zúžit: potřebuje to každá firma, kterou lidé hledají v mapách podle okolí a kde se zákazník rozhoduje na základě důvěry (služby, zdraví, řemesla, gastro).

## 2. Náklady na zprávu
| Kanál | Cena | Poznámka |
|---|---|---|
| SMS (CZ brána) | **0,65 Kč** bez DPH od vyššího objemu ([Klikniavolej.cz](https://www.lupa.cz/tiskove-zpravy/klikniavolej-cz-nabizi-sms-branu-pro-vas-web/)), jiný starší zdroj uvádí 1,15 Kč | Platný ceník si vyžádat od 2–3 bran. Počítám konzervativně **1,0 Kč**. Bez diakritiky se vejde do 1 SMS (160 znaků), s diakritikou jen 70. |
| E-mail | haléře **[předpoklad]** | Nejlevnější, ale nejnižší míra přečtení. |
| Provoz | cca 500–1 500 Kč/měs. celkem **[předpoklad]** | Hosting, doména, e-mail, účetnictví. Platební poplatky navíc. |

Na jeden kontakt připadá v průměru ~1,5 zprávy (první + připomínka těm, kdo nereagovali) **[předpoklad]**.

## 3. Navržené tarify (Kč/měsíc bez DPH)

> Ceny zvýšeny (původně 490 / 990 / 1 990 Kč) na základě srovnání s konkurencí v USA, viz `KONKURENCE.md`. Jde o výchozí hypotézu k ověření v pilotu.
| | **Start** | **Standard** | **Pro** |
|---|---|---|---|
| Cena | **990 Kč** | **1 790 Kč** | **2 490 Kč** |
| Kontaktů/měsíc (vč. připomínek) | 100 | 300 | 600 |
| Kanály | SMS, e-mail | SMS, e-mail | vše |
| Zaměstnanci | do 3 | neomezeně | neomezeně |
| Dashboard a export | ✔ | ✔ | ✔ |
| Upozornění nespokojený klient | ✔ | ✔ | ✔ |
| Pobočky | 1 | 1 | do 3 |
| Týdenní report e-mailem | – | ✔ | ✔ |
| Podpora | e-mail | e-mail | prioritní |

**Doplňky:**
- Nad limit: **3 Kč za kontakt** (nákladově ~1,5 Kč).
- Více poboček v jednom účtu zatím nenabízíme (plánováno, cena se určí podle zájmu).
- Jednorázové zavedení: **1 490 Kč** (nastavení Google profilu a odkazu, QR cedulka, 30minutové školení zaměstnanců). Dá se prodat jako „bez rizika: první měsíc zdarma, zavedení platíte“.
- Integrace s rezervačním systémem (fáze 2): **+290 Kč/měs.** a jednorázové nastavení.
- Roční platba: **2 měsíce zdarma** (10 × měsíční cena: Start 6 900 Kč, Standard 13 900 Kč, Pro 24 900 Kč).

### Marže při plném využití tarifu [výpočet z předpokladů výše]
Nejhorší případ: všechno SMS za 1,0 Kč a 1,5 zprávy na kontakt.
| Tarif | Cena | Náklad zpráv | Hrubý zisk | Marže |
|---|---|---|---|---|
| Start | 990 | 100 × 1,5 × 1,0 = 150 | 840 | **85 %** |
| Standard | 1 790 | 300 × 1,5 × 1,0 = 450 | 1 340 | **75 %** |
| Pro | 2 490 | 600 × 1,5 × 1,0 = 900 | 1 590 | **64 %** |

Při e-mailech marže roste. Firmy obvykle limit nevyčerpají.

### Scénář: 20 platících firem [předpoklad]
8× Start + 10× Standard + 2× Pro = **24 400 Kč/měs.** (MRR). Náklady na zprávy při ~60 % využití cca 4 500 Kč, provoz ~1 000 Kč → hrubý zisk zhruba **18 900 Kč/měs.** před daněmi a platebními poplatky. Provoz (~1 000–1 500 Kč) pokryjí **přibližně 2 firmy na Standardu** (každá při 60% využití nese cca 1 100 Kč po odečtení zpráv). Dřívější odhad „5 firem“ byl příliš opatrný a počítal se starými cenami. Plný výdělek přichází od desítek firem. Nepočítá se prodejní práce, což je u malých firem hlavní nákladová položka.

### Cena pro zákazníka v kontextu
Jeden získaný zákazník (u kadeřnictví 500–1 500 Kč, u zubaře i tisíce korun) pokryje měsíční poplatek. Kalkulačka je na stránce `/roi`.

## 4. Co měřit v pilotu (potřebujeme vlastní čísla)
Trychtýř, který dashboard už počítá: **zadáno → odesláno → otevřeno → ohodnoceno → klik na Google**. Plus mimo systém: počet nových Google recenzí a průměr před a po, a dotazy na „volat / trasa“ z Google profilu.
Cíle pro posouzení úspěchu pilotu: firmy získají desítky recenzí za první 2 měsíce, zaměstnanci zadávají kontakty ≥ 70 % návštěv (pokud ne, problém není v systému, ale v zavedení, a řešením je QR kód a integrace s rezervacemi).

## 5. Rizika
- **Konkurence a kopírovatelnost** (NiceJob, Podium, Birdeye v zahraničí): vyhrává rychlost, česká lokalizace, jednoduchost a prodej.
- **Pravidla Google**: žádné review gating, žádné odměny za recenze, žádné falešné recenze (viz README).
- **GDPR u zdravotnictví**: vyžaduje právní posouzení před nasazením.
- **Zavedení**: největší riziko je, že zaměstnanci to nebudou zadávat. Proto vstup za 10 s, žebříček zaměstnanců a (fáze 2) automatika z rezervací.

## Aktualizace cen a limitů (prosinec 2026)
- Ceny: Start 1 290 Kč, Standard 2 190 Kč, Pro 3 290 Kč (49 / 85 / 129 €, 219 / 369 / 569 zł). Důvod: při ceně SMS ~1,6 Kč (Twilio) + provizi partnera 20 % nevycházela marže u Startu a Pro.
- Limit SMS za měsíc: 150 / 450 / 900 (zkouška 45 za celou zkoušku). Po vyčerpání se další SMS neodešlou, e-maily fungují dál a majitel dostane upozornění e-mailem (jednou za měsíc).
- Připomínka se neposílá klientům, kteří už kliknuli na Google.
- Starší tabulky níže jsou z původních cen.

## Doplňková služba: Správa recenzí (prosinec 2026)
- Od **1 490 Kč měsíčně** bez DPH, k jakémukoli tarifu (cena podle počtu recenzí; orientačně 1 490 do 20 recenzí, 2 490 do 50).
- Ručně s pomocí AI: návrh odpovědi připraví Claude, člověk zkontroluje a odešle. Přístup přes roli správce v Google Business Profile (vlastníkem zůstává firma).
- Domluva s klientem: řešíme interně (hrubý zaměstnanec, nabídka slevy příště) a vždy předem odsouhlasíme postup u špatného hodnocení.
- Pravidla: odpovědi pravdivé, žádné falešné recenze, žádné odměny za hvězdičky.
- TODO: doplnit do VOP (odpovědnost, odpovídání jménem firmy), ke kontrole právníkem.
