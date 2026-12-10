'use strict';
// Použití: node scripts/create-business.js "Zubní ordinace Novák" ChIJxxxx sms standard "MUDr. Novák,Sestra Jana,Sestra Eva" majitel@firma.cz
const core = require('../src/core');
const [name, placeId, channel = 'sms', plan = 'start', staff = '', ownerEmail] = process.argv.slice(2);
if (!name) { console.error('Použití: node scripts/create-business.js "Název" <placeId|url> [sms|whatsapp|email] [start|standard|pro] "Jméno1,Jméno2" [owner@email]'); process.exit(1); }
const b = core.createBusiness({ name, place_id: placeId || null, channel, plan, owner_email: ownerEmail || null, staff: staff.split(',').map((s) => s.trim()).filter(Boolean) });
const base = core.BASE_URL();
console.log(`\nFirma vytvořena: ${b.name}\n  Zaměstnanci: ${base}/s/${b.staff_key}\n  Majitel:     ${base}/a/${b.admin_key}\n  Plakát (QR): ${base}/p/${b.public_key}\n  Klient:      ${base}/k/${b.public_key}\n`);
