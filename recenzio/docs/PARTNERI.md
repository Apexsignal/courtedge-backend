# Partnerský program (základ)

- Provize **20 %** z ceny tarifu po dobu **12 měsíců** od prvního zaplacení firmy. Partneři s IČO, fakturují nám provizi, výplata měsíčně a jen za skutečně zaplacené platby (ručně).
- **Žádost:** firma nebo freelancer vyplní formulář na `/partneri` (jméno, IČO, e-mail, telefon, poznámka). Žádost má stav „čeká“, přístup ani přiřazení firem před schválením nejde. Provozovatel na `/op/<klíč>` žádost schválí (partnerovi přijde e-mail s přístupem), zamítne, nebo žadatele zavolá či napíše. Nová žádost se hlásí na `SUPPORT_EMAIL`, pokud je nastavený.
- **Odkazy pro firmy:** partner si na své stránce vytvoří pro každou firmu vlastní odkaz (ukládá se jen název, žádné kontakty) a vidí stav: odesláno, zaregistrovala se, platí.
- **Zůstatek:** nasbíraná provize (odhad) − výplaty zapsané provozovatelem = k vyplacení. Partner si vyplní číslo účtu.
- Partnera zakládá také ručně provozovatel na stránce `/op/<OPERATOR_KEY>` (sekce Partneři). Vznikne kód, odkaz `…/registrace?ref=<kód>` a tajná stránka partnera `/pt/<klíč>`.
- Kód z odkazu se při návštěvě uloží do `sessionStorage` a při registraci se přiřadí firmě (`businesses.partner_id`). Neplatný kód se ignoruje.
- Stránka partnera ukazuje registrace, platící firmy a **odhad** měsíční provize. Reálná výplata se řídí skutečnými platbami.
- Veřejná stránka `/partneri` má podmínky v kostce a formulář (ukládá se mezi poptávky s poznámkou „Partnerský program“).
- `paid_since` se plní z události Stripe (dnes jen zkoušené s falešnou bránou). Při ruční aktivaci tarifu je potřeba nastavit ručně, jinak se bere jako „v období“.

## Zbývá před ostrým spuštěním
- Právník: smlouva/podmínky partnera, zákaz nevyžádaných sdělení, zpracování osobních údajů partnera.
- Postup měsíční výplaty (podklad z přehledu + faktura partnera), daně a DPH.
- Ochrana proti zneužití: vlastní registrace přes vlastní odkaz, zrušení a vrácení plateb (provize se nevyplácí za vrácené platby).
