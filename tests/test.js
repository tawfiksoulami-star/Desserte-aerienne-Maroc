// Tests de la logique métier avec des données FICTIVES (codes XX*/QQQ),
// uniquement pour vérifier les règles. Aucune donnée réelle.
// Lancer : node tests/test.js
'use strict';
const assert = require('assert');
const C = require('../lib/core.js');

let n = 0;
function t(name, fn) { fn(); n++; console.log('ok -', name); }

// ---------- CPP / double comptage
t('total source + composantes cohérentes : pas d’addition', () => {
  const r = C.computeContribution({ amount_total: 100, amount_hors_cpp: 70, amount_cpp: 30, cpp_inclus: 'oui' });
  assert.strictEqual(r.total.v, 100); assert.strictEqual(r.total.st, 'source'); assert.strictEqual(r.warnings.length, 0);
});
t('total + composantes incohérentes : total conservé, alerte', () => {
  const r = C.computeContribution({ amount_total: 100, amount_hors_cpp: 100, amount_cpp: 30, cpp_inclus: 'inconnu' });
  assert.strictEqual(r.total.v, 100); assert.ok(r.warnings.length === 1);
});
t('total CPP inclus + CPP : hors CPP déduit', () => {
  const r = C.computeContribution({ amount_total: 100, amount_hors_cpp: null, amount_cpp: 25, cpp_inclus: 'oui' });
  assert.strictEqual(r.hors.v, 75); assert.strictEqual(r.hors.st, 'calculé'); assert.strictEqual(r.total.v, 100);
});
t('total sans précision sur les CPP + CPP : rien déduit ni ajouté', () => {
  const r = C.computeContribution({ amount_total: 100, amount_hors_cpp: null, amount_cpp: 25, cpp_inclus: 'inconnu' });
  assert.strictEqual(r.total.v, 100); assert.strictEqual(r.hors.v, null); assert.strictEqual(r.hors.st, 'non distinguable');
});
t('montant hors CPP (cpp_inclus=non) + CPP : total calculé', () => {
  const r = C.computeContribution({ amount_total: 80, amount_hors_cpp: null, amount_cpp: 20, cpp_inclus: 'non' });
  assert.strictEqual(r.hors.v, 80); assert.strictEqual(r.total.v, 100); assert.strictEqual(r.total.st, 'calculé');
});
t('hors CPP seul : total non disponible (pas zéro)', () => {
  const r = C.computeContribution({ amount_total: null, amount_hors_cpp: 50, amount_cpp: null, cpp_inclus: 'inconnu' });
  assert.strictEqual(r.total.v, null); assert.strictEqual(r.cpp.v, null);
});
t('seul un montant global : composantes non distinguables', () => {
  const r = C.computeContribution({ amount_total: 50, cpp_inclus: 'inconnu' });
  assert.strictEqual(r.total.v, 50); assert.strictEqual(r.cpp.st, 'non distinguable');
});

// ---------- périodes
t('périodes', () => {
  assert.strictEqual(C.parsePeriod('S24').type, 'saison');
  assert.deepStrictEqual(C.parsePeriod('S22/W22').seasons, ['S22', 'W22']); assert.strictEqual(C.parsePeriod('Summer 2022').label, 'S22');
  assert.strictEqual(C.parsePeriod('W25').year, 2025);
  assert.deepStrictEqual([C.parsePeriod('Mar 2024').month, C.parsePeriod('Mar 2024').year], [3, 2024]);
  assert.strictEqual(C.parsePeriod('2024-07').month, 7);
  assert.strictEqual(C.parsePeriod(202512).month, 12);
  assert.strictEqual(C.parsePeriod(2023).type, 'annee');
  assert.strictEqual(C.parsePeriod('janv. 2026').month, 1);
  assert.strictEqual(C.parsePeriod('n’importe quoi'), null);
});
t('nombres : vide = null, jamais 0', () => {
  assert.strictEqual(C.num(''), null); assert.strictEqual(C.num('n/a'), null);
  assert.strictEqual(C.num('1 234,5'), 1234.5); assert.strictEqual(C.num('1.234.567'), 1234567); assert.strictEqual(C.num('1,234,567.5'), 1234567.5);
  assert.strictEqual(C.num(0), 0);
});
t('routes multiples', () => {
  assert.deepStrictEqual(C.parseRoutes('XXA-XXR; XXB/XXR'), [['XXA', 'XXR'], ['XXB', 'XXR']]);
  assert.deepStrictEqual(C.parseRoutes('VIEAGA'), [['VIE', 'AGA']]);
});

// ---------- scénario complet fictif
const oagRows = [
  ['Rapport OAG fictif'],
  [],
  ['Carrier Code', 'Carrier Name', 'Dep Airport Code', 'Dep Airport Name', 'Dep City Name', 'Arr Airport Code', 'Arr Airport Name', 'Arr City Name', 'Time series', 'Frequency', 'Seats', 'Data Type'],
  ['Q1', 'Cie Alpha', 'XXA', 'Aéroport A1', 'Ville A', 'XXR', 'Aéroport R', 'Ville R', 'Jan 2024', 10, 1800, 'Actual'],
  ['Q1', 'Cie Alpha', 'XXA', 'Aéroport A1', 'Ville A', 'XXR', 'Aéroport R', 'Ville R', 'Feb 2024', 12, 2160, 'Actual'],
  ['Q1', 'Cie Alpha', 'XXA', 'Aéroport A1', 'Ville A', 'XXR', 'Aéroport R', 'Ville R', 'Feb 2024', 12, 2160, 'Actual'], // doublon exact
  ['Q1', 'Cie Alpha', 'XXA', 'Aéroport A1', 'Ville A', 'XXR', 'Aéroport R', 'Ville R', 'Feb 2024', 15, 2700, 'Scheduled'], // écarté : réalisé présent
  ['Q1', 'Cie ALPHA SA', 'XXR', 'Aéroport R', 'Ville R', 'XXA', 'Aéroport A1', 'Ville A', 'Jan 2024', 10, 1800, 'Actual'],
  ['Q2', 'Cie Beta', 'XXA', 'Aéroport A1', 'Ville A', 'XXR', 'Aéroport R', 'Ville R', 'Jan 2024', 4, '', 'Actual'], // sièges manquants
  ['Q3', 'Cie Gamma', 'XXA', 'Aéroport A1', 'Ville A', 'XXR', 'Aéroport R', 'Ville R', 'Jan 2024', 8, 1400, 'Actual'],
  ['Q3', 'Cie Gamma', 'XXB', 'Aéroport A2', 'Ville A', 'XXR', 'Aéroport R', 'Ville R', 'Jan 2024', 8, 1400, 'Actual'], // même ville, autre aéroport
  ['Q1', 'Cie Alpha', 'XXA', 'Aéroport A1', 'Ville A', 'XXR', 'Aéroport R', 'Ville R', 'Jan 2026', 9, 1600, 'Scheduled'],
  ['Q4', 'Cie Delta', 'XXA', 'Aéroport A1', 'Ville A', 'XXR', 'Aéroport R', 'Ville R', 'S25', 50, 9000, ''],
];
const onmtRows = [
  ['Compagnie', 'Code compagnie', 'Routes', 'Année', 'Montant hors CPP', 'Montant CPP', 'Montant total', 'CPP inclus', 'Devise', 'Nature', 'Statut', 'Source'],
  ['Cie Alpha', 'Q1', 'XXA-XXR', 2024, 700, 300, 1000, 'oui', 'MAD', 'Versé', 'Soutien', 'Doc fictif p.3'],
  ['Cie Alpha', 'Q1', 'XXA-XXR', 2024, 700, 300, 1000, 'oui', 'MAD', 'Versé', 'Soutien', 'Doc fictif p.3'], // doublon
  ['Cie Gamma', 'Q3', 'XXA-XXR; XXB-XXR', 2024, '', '', 5000, '', 'EUR', 'Convention signée', 'Soutien', 'Doc fictif p.7'],
  ['Cie Beta', 'Q2', 'XXA-XXR', 2024, '', '', '', '', '', '', 'Absence de soutien', 'Doc fictif p.9'],
  ['Cie Epsilon', '', 'XXA-XXR', 2025, '', 200, '', '', 'MAD', 'Prévu', 'Soutien', 'Doc fictif p.11'],
  ['Cie Alpha', 'Q1', '', 2026, '', '', 999, 'oui', 'MAD', 'prévu', 'Soutien', 'Doc fictif p.12'], // niveau compagnie
];
function sheet(name, rows, type) {
  const headerRow = C.detectHeaderRow(rows);
  const headers = rows[headerRow];
  const t = type || C.guessSheetType(headers, name);
  return { name, rows, headerRow, type: t, mapping: C.guessMapping(t, headers), wide: [] };
}
const sOag = sheet('OAG', oagRows);
const sOnmt = sheet('ONMT', onmtRows);
t('détection des feuilles et en-têtes', () => {
  assert.strictEqual(sOag.headerRow, 2); assert.strictEqual(sOag.type, 'oag'); assert.strictEqual(sOnmt.type, 'onmt');
  for (const k of ['carrier_code', 'carrier_name', 'origin', 'dest', 'period', 'flights', 'seats', 'data_kind', 'origin_city']) assert.ok(sOag.mapping[k] != null, k);
  for (const k of ['carrier_code', 'carrier_name', 'routes', 'year', 'amount_hors_cpp', 'amount_cpp', 'amount_total', 'cpp_inclus', 'currency', 'nature', 'statut', 'doc_ref']) assert.ok(sOnmt.mapping[k] != null, k);
});

const db = C.buildDatabase([{ name: 'oag_fictif.xlsx', sheets: [sOag] }, { name: 'onmt_fictif.xlsx', sheets: [sOnmt] }]);
const cats = db.anomalies.map(a => a.category + ': ' + a.message);

t('anomalies détectées', () => {
  assert.ok(cats.some(c => c.startsWith('Doublon') && c.includes('Ligne OAG identique')));
  assert.ok(cats.some(c => c.startsWith('Réalisé / programmé')));
  assert.ok(cats.some(c => c.startsWith('Harmonisation') && c.includes('Q1')));
  assert.ok(cats.some(c => c.startsWith('Doublon') && c.includes('Ligne ONMT identique')));
  assert.ok(cats.some(c => c.startsWith('Rapprochement') && c.includes('Epsilon')));
});

t('autocomplétion : nom, ville, code ; aéroports d’une même ville distincts', () => {
  const all = C.searchAirports(db, 'ville a');
  const r = all.filter(a => !a.group).map(a => a.code).sort();
  assert.deepStrictEqual(r, ['XXA', 'XXB']);
  const g = all.find(a => a.group); // ville à plusieurs aéroports : entrée « tous les aéroports »
  assert.ok(g); assert.deepStrictEqual(C.expandAirportKey(db, g.key).sort(), ['XXA', 'XXB']);
  assert.strictEqual(C.searchAirports(db, 'xxr')[0].code, 'XXR');
});

const res = C.analyzeRoute(db, { origin: 'XXA', dest: 'XXR', bothDirections: false });
t('tableau 1 : Alpha 2024, une seule ligne, sans double comptage CPP', () => {
  const a = res.supported.filter(s => s.carrier_code === 'Q1' && s.year === 2024);
  assert.strictEqual(a.length, 1);
  assert.strictEqual(a[0].total.v, 1000); assert.strictEqual(a[0].hors.v, 700); assert.strictEqual(a[0].cpp.v, 300);
  assert.strictEqual(a[0].flights, 22); assert.strictEqual(a[0].seats, 3960); // sens A→R seul, doublon et programmé écartés
  assert.strictEqual(a[0].currency, 'MAD'); assert.strictEqual(a[0].nature, 'versé');
});
t('tableau 1 : Gamma multi-routes non réparti, devise EUR conservée', () => {
  const g = res.supported.find(s => s.carrier_code === 'Q3');
  assert.strictEqual(g.total.v, 5000); assert.strictEqual(g.perimetre, 'multi-routes');
  assert.ok(g.notes[0].includes('non réparti'));
  assert.strictEqual(g.flights, 8); // seulement XXA, pas XXB
  assert.strictEqual(g.currency, 'EUR');
});
t('tableau 1 : compagnie ONMT absente d’OAG affichée Non disponible', () => {
  const e = res.supported.find(s => s.year === 2025);
  assert.ok(e); assert.strictEqual(e.flights, null); assert.strictEqual(e.total.v, null); assert.strictEqual(e.cpp.v, 200);
});
t('totaux par devise : multi-routes exclu, devises non mélangées', () => {
  const t24 = res.totals.filter(x => x.year === 2024 && x.total != null);
  assert.deepStrictEqual(t24.map(x => [x.component, x.currency, x.total]), [['hors CPP', 'MAD', 700], ['total CPP inclus', 'MAD', 1000]]);
});
t('tableau 2 : absence confirmée vs aucun soutien identifié', () => {
  const b = res.others.find(o => o.carrier_code === 'Q2');
  assert.strictEqual(b.status, 'Absence de soutien confirmée');
  assert.strictEqual(b.seats, null); // sièges manquants, pas zéro
  const a26 = res.others.find(o => o.carrier_code === 'Q1' && o.year === 2026);
  assert.strictEqual(a26.status, 'Aucun soutien identifié dans les fichiers fournis');
  assert.ok(a26.notes.join(' ').includes('niveau compagnie'));
  const d = res.others.find(o => o.carrier_code === 'Q4');
  assert.strictEqual(d.year, 2025); assert.strictEqual(d.period, 'S25');
});
t('regroupement des deux sens', () => {
  const r2 = C.analyzeRoute(db, { origin: 'XXA', dest: 'XXR', bothDirections: true });
  const a = r2.supported.find(s => s.carrier_code === 'Q1' && s.year === 2024);
  assert.strictEqual(a.flights, 22); assert.strictEqual(a.total.v, 1000); // contrat XXA→XXR : vols de ce sens ; montant non doublé
  assert.strictEqual(r2.supported.filter(s => s.carrier_code === 'Q1' && s.year === 2024).length, 1);
});
t('sens inverse : contrat dirigé XXA→XXR non attribué au sens XXR→XXA', () => {
  const r3 = C.analyzeRoute(db, { origin: 'XXR', dest: 'XXA' });
  assert.strictEqual(r3.supported.filter(s => s.carrier_code === 'Q1' && s.year === 2024).length, 0);
  const o = r3.others.find(s => s.carrier_code === 'Q1' && s.year === 2024);
  assert.strictEqual(o.flights, 10); assert.strictEqual(o.status, 'Aucun soutien identifié dans les fichiers fournis');
});
t('couverture : 2026 partielle', () => {
  assert.strictEqual(db.coverage[2026].partial, true); assert.ok(db.coverage[2024].text.includes('2 mois'));
  assert.ok(db.coverage[2025].text.includes('S25'));
});
t('export', () => {
  const ex = C.exportRows(res);
  assert.ok(ex.t1.length >= 3 && ex.t2.length >= 3);
  assert.strictEqual(ex.t1.find(r => r['Année (aéronautique)'] === 2025)['Vols (OAG)'], 'Non disponible');
});

// ---------- format « contrats ONMT » (colonnes € y compris CPP), données fictives
t('contrats : CPP déduit des colonnes €, sans double comptage', () => {
  const base = { has_eur_cpp_column: true, currency: 'EUR', amount_hors_cpp: 1000, amount_eur: 1000 };
  const a = C.computeContribution(Object.assign({}, base, { amount_eur_cpp_total: 6000 }));
  assert.strictEqual(a.cpp.v, 5000); assert.strictEqual(a.total.v, 6000); assert.strictEqual(a.total.st, 'source');
  const b = C.computeContribution(Object.assign({}, base, { amount_eur_cpp_total: null }), { cppEmptyMeansZero: false });
  assert.strictEqual(b.cpp.st, 'non renseigné'); assert.strictEqual(b.total.v, null);
  const c = C.computeContribution(Object.assign({}, base, { amount_eur_cpp_total: null }), { cppEmptyMeansZero: true });
  assert.strictEqual(c.cpp.v, 0); assert.strictEqual(c.total.v, 1000);
  const m = C.computeContribution({ has_eur_cpp_column: true, currency: 'MAD', amount_hors_cpp: 1100, amount_eur: 100, amount_eur_cpp_total: 100 });
  assert.strictEqual(m.hors.cur, 'MAD'); assert.strictEqual(m.total.cur, 'EUR'); assert.strictEqual(m.horsEur.st, 'converti (taux du fichier)');
});
t('contrats : en-têtes réels détectés, ligne Total ignorée, OAG par noms + correspondance', () => {
  const ct = [['AD/AM', 'Season ', 'Compagnie', 'Code Compagnie', 'Devise', 'Code origine', 'Code destination', 'Route', 'Sièges contractuels', 'Contribution', 'Contrib MAD', 'Contrib €', 'Contrib € y compris CPP', 'Budget €', 'Budget € y compris CPP', 'Numéro contrat', 'Global Budget attribué', 'Budget MAD', 'Année'],
    ['AM', 'S24', 'Cie Alpha', 'Q1', '€', 'XXA', 'XXR', 'XXAXXR', 100, 10, 110, 10, null, 1000, null, 'C/1', 1000, 11000, 2024],
    ['AM', 'W24', 'Cie Alpha', 'Q1', '€', 'XXA', 'XXR', 'XXAXXR', 50, 10, 110, 10, 12, 500, 600, '', 500, 5500, 2024],
    ['AM', 'S24', 'Cie Alpha', 'Q1', '€', 'XFR', 'XXR', 'XFRXXR', 70, 5, 55, 5, null, 350, null, '', 350, 3850, 2024],
    ['Total', null, null, null, null, null, null, null, 220, null, null, null, null, null, null, null, null, null, null]];
  const og = [['OAG ANALYSER'], ['Report Type: Schedules Power Table'], ['Period: Season 31Mar2024 to 29Mar2025'], [],
    ['Carrier Name', 'Dep Airport Name', 'Dep City Name', 'Dep IATA Country Name', 'Arr Airport Name', 'Arr City Name', 'Arr IATA Country Name', 'Frequency', 'Seats (Total)', 'Time series'],
    ['Cie Alpha', 'Aéroport A1', 'Ville A', 'France', 'Aéroport R', 'Ville R', 'Morocco', 5, 900, 'Summer 2024'],
    ['Cie Alpha', 'Aéroport A1', 'Ville A', 'France', 'Aéroport R', 'Ville R', 'Morocco', 3, 540, 'Winter 2024'],
    ['Cie Beta', 'Aéroport A1', 'Ville A', 'France', 'Aéroport R', 'Ville R', 'Morocco', 2, 360, 'Winter 2024'],
    [], ['Data copyright 2026. OAG Aviation Worldwide Ltd.']];
  const ref = [['Code IATA', 'Nom OAG'], ['XXA', 'Aéroport A1'], ['XXR', 'Aéroport R']];
  const sc = sheet('Contrats', ct), so = sheet('Export', og), sr = sheet('Correspondance aeroports', ref);
  assert.strictEqual(sc.type, 'onmt'); assert.strictEqual(so.type, 'oag'); assert.strictEqual(so.headerRow, 4); assert.strictEqual(sr.type, 'aeroports');
  assert.strictEqual(sc.mapping.amount_cpp, undefined);
  const d2 = C.buildDatabase([{ name: 'c.xlsx', sheets: [sc] }, { name: 'o.xlsx', sheets: [so] }, { name: 'r.xlsx', sheets: [sr] }]);
  assert.strictEqual(d2.reports[0].ignored.some(i => /total/i.test(i.reason)), true);
  const r = C.analyzeRoute(d2, { origin: 'XXA', dest: 'XXR' });
  const s24 = r.supported.find(x => x.period === 'S24'), w24 = r.supported.find(x => x.period === 'W24');
  assert.strictEqual(s24.flights, 5); assert.strictEqual(w24.flights, 3); // saison par saison, pas d'année civile
  assert.strictEqual(s24.total.v, 1000); assert.strictEqual(s24.cpp.v, 0); assert.strictEqual(w24.cpp.v, 100); assert.strictEqual(w24.total.v, 600); assert.strictEqual(s24.nature, 'contractualisé');
  assert.strictEqual(r.marketLevel.length, 1); assert.strictEqual(r.supported.length, 2); // marché XFR non attribué à la route
  assert.strictEqual(r.others.find(x => x.carrier === 'Cie Beta').status, 'Aucun soutien identifié dans les fichiers fournis');
  assert.ok(d2.coverage[2024].text.includes('31Mar2024'));
});
t('ligne d’en-tête retrouvée quand la ligne choisie n’a pas d’en-têtes', () => {
  const rows = [['Registre fictif'], [], ['AD/AM', 'Season', 'Compagnie', 'Code origine', 'Code destination', 'Global Budget attribué', 'Devise'], ['AM', 'S22', 'Cie Test', 'XXA', 'XXB', 100, 'EUR']];
  const best = C.findHeaderRow(rows, 'onmt');
  assert.strictEqual(best.row, 2); assert.ok(best.count >= 5);
  assert.strictEqual(Object.keys(C.guessMapping('onmt', rows[3].map(String))).length, 0);
});
console.log(`\n${n} tests réussis.`);
