# Prospekty – přehled firem k oslovení

Zdrojové soubory rozhraní "Plausio – koho oslovit" (artifact na claude.ai). Data z Google nejsou v repozitáři (podmínky Google).

1. `node scripts/prospekty.js Praha > praha.csv` (klíč v GOOGLE_PLACES_KEY, nikdy do gitu)
2. `K=<klíč> python3 enrich.py` – doplní ukázkové recenze u 250 nejlepších, vytvoří rows.json
3. `python3 build.py` – z šablony `sablona.html` vytvoří `index.html` s daty (cesty v souborech upravit)
4. Stavy a poznámky se ukládají v databázi artifactu (kolekce `firm`).
