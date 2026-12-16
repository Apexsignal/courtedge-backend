# Nápady a plánované funkce (zaznamenáno, zatím neimplementováno)

## 1. Hlídání nízkých hodnocení (1–3 ★) – částečně hotovo
- Hotovo: hodnotí se jen na Googlu, v administraci je „K vyřízení“ (nízký dojem zaměstnance), e-mail pro upozornění, šablony odpovědí.
- Zbývá: skutečná hodnocení z Googlu (Places API + klíč).

- Zadání: nízká hodnocení musí někdo hlídat a odpovídat na ně (majitel nebo určená osoba). V aplikaci přijde oznámení, že bylo uděleno hodnocení.
- Dnes: týdenní report zmiňuje počet hodnocení 1–3 ★ a existuje upozornění e-mailem na nízkou spokojenost. Chybí oznámení v aplikaci a stav „vyřízeno / čeká na odpověď“.
- Omezení: Plausio vidí hvězdy jen na vlastní stránce hodnocení (režim `link_mode = rate`). Když odkaz vede rovnou na Google formulář, hvězdy neznáme. Skutečné recenze na Googlu by šly číst jen přes Places API (potřebuje klíč, vrací jen několik posledních recenzí, nechodí z něj žádné upozornění).
- Návrh: seznam „K vyřízení“ v adminu, odpovědná osoba, stav (nové / vyřízeno), poznámka, oznámení e-mailem a v aplikaci; šablony odpovědí.

## 2. Prodej přes partnery – základ hotov (viz `PARTNERI.md`)
- Doporučení: nejdřív jednoduchý referral/affiliate program (unikátní odkaz, provize za platícího zákazníka), agenturní program až později.
- Agenturní program potřebuje účet agentury s více firmami, přehled klientů a fakturaci; to zatím neexistuje.
