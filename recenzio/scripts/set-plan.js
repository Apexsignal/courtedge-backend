'use strict';
// Ruční přechod na placený tarif (než bude hotová fakturace):
//   node scripts/set-plan.js <e-mail majitele> <start|standard|pro>
const db = require('../src/db');
const core = require('../src/core');
const [email, plan] = process.argv.slice(2);
if (!email || !core.PLANS[plan] || plan === 'trial') { console.error('Použití: node scripts/set-plan.js <e-mail majitele> <start|standard|pro>'); process.exit(1); }
const r = db.prepare('UPDATE businesses SET plan=?, trial_ends_at=NULL WHERE lower(owner_email)=?').run(plan, email.toLowerCase());
console.log(r.changes ? `Hotovo: ${email} → ${core.PLANS[plan].label}` : 'Firma s tímto e-mailem nenalezena.');
