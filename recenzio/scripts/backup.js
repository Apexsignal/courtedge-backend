'use strict';
// Konzistentní záloha SQLite za běhu: node scripts/backup.js [cílový-soubor]
const path = require('path');
const db = require('../src/db');
const out = path.resolve(process.argv[2] || `backup-${new Date().toISOString().slice(0, 10)}.db`);
db.exec(`VACUUM INTO '${out.replace(/'/g, "''")}'`);
console.log('Záloha uložena:', out);
