'use strict';
const { DatabaseSync } = require('node:sqlite');
const path = require('path');
const fs = require('fs');

const file = process.env.DB_FILE || path.join(__dirname, '..', 'data', 'plausio.db');
if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
const db = new DatabaseSync(file);
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

db.exec(`
CREATE TABLE IF NOT EXISTS businesses (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  place_id TEXT,                         -- Google Place ID nebo celý odkaz na recenzi
  channel TEXT NOT NULL DEFAULT 'sms',   -- sms | email  (volí majitel)
  fallback INTEGER NOT NULL DEFAULT 1,   -- když kontakt neodpovídá kanálu, zkusit jiný
  delay_minutes INTEGER NOT NULL DEFAULT 10,
  reminder_days INTEGER NOT NULL DEFAULT 3,   -- 0 = bez připomínky
  retention_days INTEGER NOT NULL DEFAULT 90, -- po kolika dnech smazat kontaktní údaje
  sms_sender TEXT,
  strip_diacritics INTEGER NOT NULL DEFAULT 1, -- SMS bez diakritiky = levnější (1 segment = 160 znaků)
  owner_email TEXT,
  plan TEXT NOT NULL DEFAULT 'start',
  admin_key TEXT NOT NULL UNIQUE,
  staff_key TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS staff (
  id INTEGER PRIMARY KEY,
  business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS requests (
  id INTEGER PRIMARY KEY,
  business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  staff_id INTEGER REFERENCES staff(id),
  contact_name TEXT,
  contact_type TEXT,
  contact_value TEXT,          -- po uplynutí retence NULL
  contact_hash TEXT,           -- po uplynutí retence NULL
  channel TEXT NOT NULL,
  token TEXT NOT NULL UNIQUE,
  mood INTEGER,                -- interní dojem zaměstnance 1-5 (NEOVLIVŇUJE, komu se zpráva pošle)
  consent_basis TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'scheduled', -- scheduled|sent|failed|cancelled|erased
  send_at INTEGER NOT NULL,
  sent_at INTEGER,
  reminder_at INTEGER,
  reminder_sent_at INTEGER,
  opened_at INTEGER,
  rating INTEGER,
  rated_at INTEGER,
  google_clicked_at INTEGER,
  feedback TEXT,
  feedback_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_req_due ON requests(status, send_at);
CREATE INDEX IF NOT EXISTS idx_req_biz ON requests(business_id, created_at);
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY,
  request_id INTEGER NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,          -- initial | reminder
  channel TEXT NOT NULL,
  status TEXT NOT NULL,        -- sent | failed
  provider_id TEXT,
  error TEXT,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS optouts (
  business_id INTEGER NOT NULL,
  contact_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (business_id, contact_hash)
);
`);

db.exec(`
CREATE TABLE IF NOT EXISTS card_orders (   -- objednávky NFC kartiček (volitelné, placené zvlášť)
  id INTEGER PRIMARY KEY,
  business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  qty INTEGER NOT NULL, price INTEGER NOT NULL,
  name TEXT NOT NULL, email TEXT NOT NULL, phone TEXT,
  street TEXT NOT NULL, city TEXT NOT NULL, zip TEXT NOT NULL, note TEXT,
  status TEXT NOT NULL DEFAULT 'new',      -- new | paid | shipped | cancelled
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS leads (
  id INTEGER PRIMARY KEY,
  name TEXT, business TEXT, contact TEXT NOT NULL, note TEXT,
  created_at INTEGER NOT NULL
);
`);

// --- migrace: nové sloupce a tabulky (bezpečné i pro existující databáze) ---
const { token } = require('./util');
function addColumn(table, col, def) {
  if (db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === col)) return false;
  db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`); return true;
}
addColumn('businesses', 'public_key', 'TEXT');                          // veřejný klíč pro QR plakát (není tajný)
addColumn('businesses', 'stripe_customer', 'TEXT');                       // Stripe: zákazník (platby)
addColumn('businesses', 'stripe_sub', 'TEXT');                            // Stripe: aktivní předplatné
addColumn('businesses', 'utm_source', 'TEXT');                            // odkud firma přišla (reklama, doporučení…)
addColumn('businesses', 'utm_campaign', 'TEXT');
addColumn('businesses', 'consent_paper', 'INTEGER NOT NULL DEFAULT 1');       // smí zaměstnanec zadat kontakt klienta, který podepsal papírový souhlas?
addColumn('businesses', 'consent_staff_entry', 'INTEGER NOT NULL DEFAULT 1'); // smí zaměstnanec potvrdit souhlas ústně?
addColumn('businesses', 'trial_ends_at', 'INTEGER');                    // konec zkušební doby (jen plan='trial')
addColumn('businesses', 'country', "TEXT NOT NULL DEFAULT 'CZ'");       // země firmy: určuje jazyk, měnu a právní profil
addColumn('businesses', 'lang', "TEXT NOT NULL DEFAULT 'cs'");         // jazyk zpráv a stránek pro klienty
addColumn('businesses', 'link_mode', "TEXT NOT NULL DEFAULT 'google'");   // kam vede odkaz ve zprávě: google = rovnou na Google formulář, rate = přes naši stránku s hvězdičkami
addColumn('businesses', 'weekly_report', 'INTEGER NOT NULL DEFAULT 1');   // týdenní report e-mailem (Standard a Pro)
addColumn('businesses', 'last_report_at', 'INTEGER');
addColumn('businesses', 'custom_line', 'TEXT');                        // vlastní věta firmy ve zprávě (místo „Děkujeme za návštěvu!“)
addColumn('businesses', 'widget_enabled', 'INTEGER NOT NULL DEFAULT 0'); // widget s hodnocením na webu firmy (výchozí vypnuto)
addColumn('staff', 'place_id', 'TEXT');                                 // vlastní Google profil / odkaz na recenzi člověka (volitelně)
addColumn('businesses', 'review_target', "TEXT NOT NULL DEFAULT 'business'"); // business | person | choice
if (addColumn('businesses', 'use_staff', 'INTEGER NOT NULL DEFAULT 0')) // hodnocení po jednotlivých lidech (výchozí: jen firma)
  db.exec("UPDATE businesses SET use_staff=1 WHERE review_target!='business' OR (SELECT COUNT(*) FROM staff WHERE staff.business_id=businesses.id AND active=1)>1");
addColumn('requests', 'google_target', 'TEXT');                         // kam klient na Google klikl: business | person
addColumn('requests', 'consent_method', 'TEXT');                        // client_self | paper | staff_verbal
addColumn('requests', 'consent_text_id', 'INTEGER');
addColumn('requests', 'lang', 'TEXT');                                  // jazyk, ve kterém klient souhlas dal a ve kterém dostane zprávu
addColumn('requests', 'consent_at', 'INTEGER');
addColumn('requests', 'consent_ip_hash', 'TEXT');                       // jen u souhlasu zadaného klientem (osolený hash)
for (const b of db.prepare('SELECT id FROM businesses WHERE public_key IS NULL').all()) db.prepare('UPDATE businesses SET public_key=? WHERE id=?').run(token(8), b.id);
db.exec(`
CREATE UNIQUE INDEX IF NOT EXISTS idx_biz_public ON businesses(public_key);
CREATE TABLE IF NOT EXISTS quick_scans (    -- anonymní počítadlo skenů „rychlého QR“ (žádné osobní údaje)
  id INTEGER PRIMARY KEY,
  business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  staff_id INTEGER,
  target TEXT,
  at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_qs_biz ON quick_scans(business_id, at);
CREATE TABLE IF NOT EXISTS consent_texts (   -- neměnné verze textu, ke kterému klient souhlas dal
  id INTEGER PRIMARY KEY,
  business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  text TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE (business_id, version)
);
`);
addColumn('consent_texts', 'lang', "TEXT NOT NULL DEFAULT 'cs'");
addColumn('leads', 'phone', 'TEXT');
addColumn('leads', 'email', 'TEXT');
addColumn('requests', 'handled_at', 'INTEGER');                         // vyřízeno majitelem (nízké hodnocení / zpětná vazba)
addColumn('requests', 'handled_note', 'TEXT');
addColumn('businesses', 'custom_message', 'TEXT');                       // vlastní znění celé první zprávy (místo výchozího textu)
addColumn('businesses', 'alert_email', 'TEXT');                         // kam posílat upozornění na nízké hodnocení (jinak e-mail majitele)
db.exec(`CREATE TABLE IF NOT EXISTS partners (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT, ico TEXT, code TEXT NOT NULL UNIQUE, access_key TEXT NOT NULL UNIQUE,
  rate_pct INTEGER NOT NULL DEFAULT 20, active INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL)`);
db.exec(`CREATE TABLE IF NOT EXISTS partner_invites (
  id INTEGER PRIMARY KEY, partner_id INTEGER NOT NULL, label TEXT NOT NULL, code TEXT NOT NULL UNIQUE, business_id INTEGER, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS partner_payouts (
  id INTEGER PRIMARY KEY, partner_id INTEGER NOT NULL, amount REAL NOT NULL, currency TEXT NOT NULL, note TEXT, paid_at INTEGER NOT NULL)`);
addColumn('partners', 'iban', 'TEXT');
addColumn('partners', 'status', "TEXT NOT NULL DEFAULT 'approved'");   // pending = žádost čeká na schválení, approved, rejected
addColumn('partners', 'phone', 'TEXT');
addColumn('partners', 'note', 'TEXT');
addColumn('partners', 'terms_at', 'INTEGER');
addColumn('businesses', 'partner_id', 'INTEGER');                      // partner, který firmu přivedl (provize)
addColumn('businesses', 'paid_since', 'INTEGER');                      // od kdy firma platí (konec provizního období partnera = +12 měsíců)
addColumn('businesses', 'sms_limit_mark', 'TEXT');                       // měsíc, ve kterém už majitel dostal upozornění na vyčerpání SMS
addColumn('quick_scans', 'src', 'TEXT');                                // zdroj skenu: NULL = QR, 'nfc' = kartička

module.exports = db;
