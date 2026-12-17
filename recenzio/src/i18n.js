'use strict';
// Jazyky, země a texty zpráv. Právní texty a souhlasy pro jednotlivé země jsou NÁVRHY připravené bez právníka
// (status 'draft'). Před ostrým prodejem v dané zemi je musí zkontrolovat místní právník.
const LANGS = ['cs', 'sk', 'en', 'de', 'pl'];

// strict: zákaz ústního souhlasu (jen QR nebo podepsaný papír). legal: stav právní kontroly.
const COUNTRIES = {
  CZ: { lang: 'cs', cur: 'CZK', strict: false, legal: 'draft', law: 'zákon č. 480/2004 Sb., zákon č. 110/2019 Sb. a GDPR', authority: 'Úřad pro ochranu osobních údajů (uoou.cz)' },
  SK: { lang: 'sk', cur: 'EUR', strict: false, legal: 'draft', law: 'zákon č. 452/2021 Z. z. o elektronických komunikáciách, zákon č. 18/2018 Z. z. a GDPR', authority: 'Úrad na ochranu osobných údajov SR (dataprotection.gov.sk)' },
  PL: { lang: 'pl', cur: 'PLN', strict: false, legal: 'draft', law: 'Prawo komunikacji elektronicznej, ustawa o świadczeniu usług drogą elektroniczną i RODO', authority: 'Urząd Ochrony Danych Osobowych (uodo.gov.pl)' },
  DE: { lang: 'de', cur: 'EUR', strict: true, legal: 'draft', law: '§ 7 UWG, TDDDG und DSGVO', authority: 'zuständige Landesdatenschutzbehörde' },
  AT: { lang: 'de', cur: 'EUR', strict: true, legal: 'draft', law: '§ 174 TKG 2021, DSG und DSGVO', authority: 'Datenschutzbehörde (dsb.gv.at)' },
  IE: { lang: 'en', cur: 'EUR', strict: false, legal: 'draft', law: 'ePrivacy Regulations 2011 and GDPR', authority: 'Data Protection Commission (dataprotection.ie)' },
  OTHER: { lang: 'en', cur: 'EUR', strict: true, legal: 'draft', law: 'GDPR and national e-privacy rules', authority: 'your national data protection authority' },
};
const country = (c) => COUNTRIES[c] || COUNTRIES.CZ;
const langOf = (c) => country(c).lang;

// Ceny tarifů podle měny (CZK je výchozí; EUR a PLN jsou orientační ceny pro zahraniční trh).
const PRICES = {
  CZK: { start: 1290, standard: 2190, pro: 3290 },
  EUR: { start: 49, standard: 85, pro: 129 },
  PLN: { start: 219, standard: 369, pro: 569 },
};
const priceFor = (cur, plan) => (PRICES[cur] || PRICES.CZK)[plan] ?? null;

const msgCount = {
  cs: (r) => (r ? 'nejvýše jednu zprávu a jednu připomínku' : 'jednu zprávu'),
  sk: (r) => (r ? 'najviac jednu správu a jednu pripomienku' : 'jednu správu'),
  en: (r) => (r ? 'at most one message and one reminder' : 'one message'),
  de: (r) => (r ? 'höchstens eine Nachricht und eine Erinnerung' : 'eine Nachricht'),
  pl: (r) => (r ? 'co najwyżej jedną wiadomość i jedno przypomnienie' : 'jedną wiadomość'),
};

// Text souhlasu klienta. Při jakékoli změně vznikne nová verze (core.consentText).
const consent = {
  cs: (b, m) => `Souhlasím, že mi ${b.name} pošle na uvedený kontakt (SMS nebo e-mail) ${m} s prosbou o hodnocení svých služeb. Jde o obchodní sdělení. ` +
    `Kontakt použije jen k tomuto účelu a nejpozději za ${b.retention_days} dní ho smaže. Souhlas mohu kdykoli odvolat odkazem v každé zprávě. ` +
    `Správcem osobních údajů je ${b.name}; zprávu technicky odesílá služba Plausio jako zpracovatel.`,
  sk: (b, m) => `Súhlasím, že mi ${b.name} pošle na uvedený kontakt (SMS alebo e-mail) ${m} s prosbou o hodnotenie svojich služieb. Ide o obchodné oznámenie. ` +
    `Kontakt použije len na tento účel a najneskôr za ${b.retention_days} dní ho vymaže. Súhlas môžem kedykoľvek odvolať odkazom v každej správe. ` +
    `Prevádzkovateľom osobných údajov je ${b.name}; správu technicky odosiela služba Plausio ako sprostredkovateľ.`,
  en: (b, m) => `I agree that ${b.name} may send me ${m} at the contact I provided (SMS or e-mail) asking me to rate its services. This is a commercial message. ` +
    `The contact will be used only for this purpose and deleted within ${b.retention_days} days at the latest. I can withdraw my consent at any time using the link in every message. ` +
    `The data controller is ${b.name}; the message is sent technically by the Plausio service as a processor.`,
  de: (b, m) => `Ich willige ein, dass mir ${b.name} an den angegebenen Kontakt (SMS oder E-Mail) ${m} mit der Bitte um Bewertung seiner Leistungen sendet. Es handelt sich um Werbung. ` +
    `Der Kontakt wird nur für diesen Zweck verwendet und spätestens nach ${b.retention_days} Tagen gelöscht. Ich kann meine Einwilligung jederzeit über den Link in jeder Nachricht widerrufen. ` +
    `Verantwortlicher im Sinne der DSGVO ist ${b.name}; die Nachricht wird technisch vom Dienst Plausio als Auftragsverarbeiter versendet.`,
  pl: (b, m) => `Wyrażam zgodę, aby ${b.name} wysłał(a) mi na podany kontakt (SMS lub e-mail) ${m} z prośbą o ocenę swoich usług. Jest to wiadomość handlowa. ` +
    `Kontakt zostanie użyty wyłącznie w tym celu i usunięty najpóźniej po ${b.retention_days} dniach. Zgodę mogę w każdej chwili wycofać za pomocą linku w każdej wiadomości. ` +
    `Administratorem danych osobowych jest ${b.name}; wiadomość wysyła technicznie usługa Plausio jako podmiot przetwarzający.`,
};

const consentText = (b, lang) => (consent[lang] || consent.cs)(b, (msgCount[lang] || msgCount.cs)(b.reminder_days > 0));

// Zprávy klientům. who = „u Jany“ / „u nás“, ad = označení obchodního sdělení.
const M = {
  cs: { us: 'u nás', at: (s) => `u ${s}`, thanks: 'Děkujeme za návštěvu!', thanksMail: 'děkujeme za návštěvu', ad: 'Obchodní sdělení', unsub: 'odhlásit', hello: 'Dobrý den,',
    q: (w) => `Budeme rádi za vaši recenzi na Googlu ${w}.`, rem: 'Jen krátká připomínka,', ten: '10 s',
    body: (w, url) => `Napište nám prosím recenzi na Googlu ${w} – zabere jen 10 sekund:\n${url}\n\nVaše zpětná vazba nám pomáhá se zlepšovat a pomáhá i dalším zákazníkům s rozhodováním.`,
    foot: (d, stop) => `Zprávu posíláme na základě vašeho souhlasu${d ? ' ze dne ' + d : ''}; kontakt použijeme jen k tomuto účelu. Další zprávy nechcete? Odhlásit: ${stop}`, from: 'od' },
  sk: { us: 'u nás', at: (s) => `u ${s}`, thanks: 'Ďakujeme za návštevu!', thanksMail: 'ďakujeme za návštevu', ad: 'Obchodné oznámenie', unsub: 'odhlásiť', hello: 'Dobrý deň,',
    q: (w) => `Budeme radi za vašu recenziu na Google ${w}.`, rem: 'Len krátka pripomienka,', ten: '10 s',
    body: (w, url) => `Napíšte nám prosím recenziu na Google ${w} – zaberie len 10 sekúnd:\n${url}\n\nVaša spätná väzba nám pomáha zlepšovať sa a pomáha aj ďalším zákazníkom pri rozhodovaní.`,
    foot: (d, stop) => `Správu posielame na základe vášho súhlasu${d ? ' zo dňa ' + d : ''}; kontakt použijeme len na tento účel. Ďalšie správy nechcete? Odhlásiť: ${stop}`, from: 'od' },
  en: { us: 'with us', at: (s) => `with ${s}`, thanks: 'Thank you for visiting!', thanksMail: 'thank you for visiting', ad: 'Commercial message', unsub: 'unsubscribe', hello: 'Hello,',
    q: (w) => `We would love a Google review ${w}.`, rem: 'Just a quick reminder:', ten: 'Takes 10 s',
    body: (w, url) => `Please write us a Google review ${w}. It takes only 10 seconds:\n${url}\n\nYour feedback helps us improve and helps other customers decide.`,
    foot: (d, stop) => `We are sending this message based on your consent${d ? ' of ' + d : ''}; we use your contact only for this purpose. Do not want more messages? Unsubscribe: ${stop}`, from: 'from' },
  de: { us: 'bei uns', at: (s) => `bei ${s}`, thanks: 'Danke für Ihren Besuch!', thanksMail: 'vielen Dank für Ihren Besuch', ad: 'Werbung', unsub: 'abmelden', hello: 'Guten Tag,',
    q: (w) => `Über Ihre Google-Bewertung ${w} würden wir uns freuen.`, rem: 'Nur eine kurze Erinnerung:', ten: '10 Sek.',
    body: (w, url) => `Bitte schreiben Sie uns eine Google-Bewertung ${w}. Das dauert nur 10 Sekunden:\n${url}\n\nIhr Feedback hilft uns, besser zu werden, und hilft auch anderen Kunden bei der Entscheidung.`,
    foot: (d, stop) => `Wir senden diese Nachricht auf Grundlage Ihrer Einwilligung${d ? ' vom ' + d : ''}; Ihren Kontakt verwenden wir nur zu diesem Zweck. Keine weiteren Nachrichten gewünscht? Abmelden: ${stop}`, from: 'von' },
  pl: { us: 'u nas', at: (s) => `u ${s}`, thanks: 'Dziękujemy za wizytę!', thanksMail: 'dziękujemy za wizytę', ad: 'Wiadomość handlowa', unsub: 'wypisz się', hello: 'Dzień dobry,',
    q: (w) => `Będziemy wdzięczni za opinię w Google ${w}.`, rem: 'Krótkie przypomnienie:', ten: '10 s',
    body: (w, url) => `Prosimy o napisanie opinii w Google ${w}. Zajmie to tylko 10 sekund:\n${url}\n\nPaństwa opinia pomaga nam się doskonalić i pomaga także innym klientom w podjęciu decyzji.`,
    foot: (d, stop) => `Wiadomość wysyłamy na podstawie Państwa zgody${d ? ' z dnia ' + d : ''}; kontakt wykorzystamy wyłącznie w tym celu. Nie chcą Państwo kolejnych wiadomości? Wypisz się: ${stop}`, from: 'od' },
};

module.exports = { LANGS, COUNTRIES, country, langOf, PRICES, priceFor, consentText, M };
