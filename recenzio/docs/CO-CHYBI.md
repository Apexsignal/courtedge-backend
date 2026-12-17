# Co chybí před spuštěním (stav 17. 12. 2026)

Označení: [vy] = musí udělat zakladatel, [já] = připraví Claude.

## A. Bez toho nejde prodávat
1. Skutečné SMS a e-maily (teď PROVIDER_MODE=dry-run). [vy] vybrat a zaplatit SMS bránu a e-mailového poskytovatele, [já] zapojit klíče a otestovat. Nastavit SPF, DKIM, DMARC pro info@plausio.cz.
2. Placený Render s trvalým diskem (~170 Kč měsíčně), jinak se databáze maže při probuzení a nasazení.
3. Ostrý Stripe a ověření, že nejsem plátce DPH. [vy]
4. Zálohování databáze (zatím žádné). [já]

## B. Právo
5. Právník zkontroluje obchodní podmínky, zpracování dat (DPA), soukromí, podmínky. Doplnit region hostingu a poskytovatele SMS a e-mailů do seznamu subdodavatelů. [vy]
6. Ověřit, zda stačí tři způsoby souhlasu (QR, papír, ústní potvrzení obsluhy). Ústní je nejrizikovější.
7. Zvážit pojištění odpovědnosti. [vy]

## C. Produkt
8. Cizí jazyky (sk, en, de, pl) zkontroluje rodilý mluvčí. Do té doby prodávat jen česky. [vy]
9. Skutečný test od začátku do konce s reálnou firmou (SMS na vlastní telefon).
10. Projít okrajové případy na ostré bráně: odpověď na SMS, STOP, chybné číslo, duplicita, překročení limitu tarifu. [já]
11. Podpora: kdo odpovídá na info@plausio.cz a do kdy. [vy]

## D. Prodej a investoři
12. Seznam 100 firem z Google Maps, vytištěné letáky a QR plakáty. [vy], tabulku [já]
13. Prospekt: doplnit telefon a zkušenosti zakladatele. [vy]
14. Případové studie po prvních číslech.
15. E-mail pro angely (CBAA, Keiretsu Forum Prague, DEPO Ventures) a seznam kontaktů. [já] text, [vy] odeslání

## E. Rozhodnutí
- Kolik peněz potřebuji a co nabídnu (podíl).
- OSVČ nebo s.r.o. (investoři obvykle chtějí s.r.o.).
- Cena (nově Start 1 290 / Standard 2 190 / Pro 3 290 Kč, limit SMS 150 / 450 / 900): ověřit na prvních zákaznících; případně zakladatelská cena pro prvních 10.

## Pořadí
A1–A4, potom C9–C10, B5, pak D12 (první návštěvy), potom investoři.

Související: docs/PLAN-10-ZAKAZNIKU.md (plán a rozpočet), docs/PODKLADY-PRO-PRAVNIKA.md.
