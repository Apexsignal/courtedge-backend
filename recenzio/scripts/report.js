'use strict';
// Přehled růstu: registrace podle zdroje/kampaně, zkoušky vs. platící. Spuštění: node scripts/report.js
const db = require('../src/db');
const rows = db.prepare(`SELECT COALESCE(utm_source,'(přímo)') zdroj, COALESCE(utm_campaign,'-') kampan, COUNT(*) registraci,
  SUM(plan!='trial') platicich FROM businesses GROUP BY 1,2 ORDER BY 3 DESC`).all();
console.table(rows);
const t = db.prepare("SELECT COUNT(*) c, SUM(plan!='trial') p FROM businesses").get();
console.log(`Celkem firem: ${t.c}, platících: ${t.p || 0}, konverze zkouška → platba: ${t.c ? Math.round(((t.p || 0) / t.c) * 100) : 0} %`);
