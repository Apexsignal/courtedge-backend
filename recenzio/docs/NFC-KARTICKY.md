# NFC kartičky pro firmy (postup)

Kartičky se kupují hotové (bílé nebo s logem Google), zapisují se ručně a posílají firmě v obálce s návodem (`/navod`, vytisknout).

## Nákup
- Čip **NTAG213 nebo vyšší**, **přepisovatelný**, bez předplatné služby prodejce (některé „Rev Tap“ karty jsou navázané na prodejce a vlastní odkaz do nich nejde zapsat).
- Nejdřív 5 až 10 kusů na vyzkoušení, test na iPhonu (XS a novější) i Androidu.
- Pozor na **QR vytištěný na kartě**: obvykle vede na cizí cíl. Kupte karty bez QR, nebo QR použijte jen na plakátu z administrace.
- Logo Google: před větším rozjezdem ověřit pravidla používání značky Google.

## Zápis jedné kartičky (1 minuta)
1. Administrace firmy → Rychlé hodnocení → zkopírovat „NFC odkaz“ (`…/q/<klíč>?n=1`).
2. Aplikace **NFC Tools** → Zapsat → Přidat záznam → Odkaz/URL → vložit → Zapsat → přiložit kartičku.
3. Vyzkoušet přiložením (měl by se otevřít formulář recenze) a zkontrolovat, že se v administraci zvýšilo počítadlo.
4. Volitelně kartičku zamknout (NFC Tools → Další → Zamknout). **Nevratné.** Jelikož odkaz míří na Plausio, který lze přesměrovat, zamykat se dá bezpečně.

## Do obálky
2–3 kartičky, vytištěný `/navod`, případně plakát s QR z administrace.

## Co se počítá
Počítadlo „přiložení“ je anonymní počet otevření odkazu s `?n=1` za 30 dní. Neukládá se nic o klientovi.
