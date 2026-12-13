/*
 * Desserte aérienne Maroc — logique métier (aucune dépendance au DOM).
 * Lecture des feuilles, détection des colonnes, normalisation,
 * rapprochement OAG / ONMT et construction des deux tableaux.
 *
 * Principes :
 *  - aucune donnée n'est inventée : une valeur absente reste null
 *    et s'affiche « Non disponible » ;
 *  - chaque valeur garde sa provenance (fichier, feuille, ligne) ;
 *  - une contribution couvrant plusieurs routes n'est jamais répartie ;
 *  - les CPP ne sont jamais ajoutés à un total qui les inclut déjà ;
 *  - chaque montant porte sa devise ; les devises ne sont jamais additionnées ;
 *  - les saisons IATA ne sont pas converties en années civiles : l'« année »
 *    est l'année aéronautique (saison été S + saison hiver W qui suit),
 *    comme dans les exports OAG et le fichier des contrats.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Core = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const YEARS = [2022, 2023, 2024, 2025, 2026];
  const ND = 'Non disponible';

  // ---------------------------------------------------------------- texte
  function norm(s) {
    return String(s == null ? '' : s)
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  }
  function isBlank(v) { return v == null || (typeof v === 'string' && v.trim() === ''); }
  function code(v) { return isBlank(v) ? null : String(v).trim().toUpperCase(); }
  function strOrNull(v) { return isBlank(v) ? null : String(v).trim(); }
  const isIata = c => typeof c === 'string' && /^[A-Z]{3}$/.test(c);

  /** Nombre lu dans une cellule. null si vide ou illisible (jamais 0 par défaut). */
  function num(v) {
    if (typeof v === 'number') return isFinite(v) ? v : null;
    if (isBlank(v)) return null;
    let s = String(v).trim().replace(/[\s\u00a0\u202f]/g, '');
    if (/^(n\/?a|nd|non disponible|-|—)$/i.test(s)) return null;
    s = s.replace(/[€$£]|MAD|EUR|USD|GBP|CAD|DHS|DH/gi, '');
    if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
    else if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, '');
    else s = s.replace(',', '.');
    const n = Number(s);
    return isFinite(n) && s !== '' ? n : null;
  }

  // -------------------------------------------------------- définitions
  const FIELDS = {
    oag: {
      carrier_code: { label: 'Code compagnie', syn: ['carrier code', 'airline code', 'code compagnie', 'code cie', 'iata carrier', 'marketing carrier code', 'operating carrier code', 'specific carrier code', 'carrier iata', 'al code'] },
      carrier_name: { label: 'Nom compagnie', syn: ['carrier name', 'airline', 'airline name', 'carrier', 'compagnie', 'nom compagnie', 'operating carrier name', 'specific carrier name'] },
      origin: { label: 'Code aéroport départ (IATA)', syn: ['dep airport code', 'departure airport code', 'dep iata airport code', 'origin airport code', 'origin', 'orig', 'dep code', 'code depart', 'code origine'] },
      origin_name: { label: 'Nom aéroport départ', syn: ['dep airport name', 'departure airport name', 'origin airport name', 'dep airport', 'nom aeroport depart'] },
      origin_city: { label: 'Ville départ', syn: ['dep city name', 'dep city', 'departure city', 'origin city', 'ville depart'] },
      origin_country: { label: 'Pays départ', syn: ['dep iata country name', 'dep country name', 'dep country', 'departure country', 'pays depart'] },
      dest: { label: 'Code aéroport arrivée (IATA)', syn: ['arr airport code', 'arrival airport code', 'arr iata airport code', 'destination airport code', 'dest', 'arr code', 'code arrivee', 'code destination'] },
      dest_name: { label: 'Nom aéroport arrivée', syn: ['arr airport name', 'arrival airport name', 'destination airport name', 'arr airport', 'nom aeroport arrivee'] },
      dest_city: { label: 'Ville arrivée', syn: ['arr city name', 'arr city', 'arrival city', 'destination city', 'ville arrivee'] },
      dest_country: { label: 'Pays arrivée', syn: ['arr iata country name', 'arr country name', 'arr country', 'arrival country', 'pays arrivee'] },
      period: { label: 'Période (année, mois, date ou saison)', syn: ['time series', 'period', 'periode', 'month', 'mois', 'date', 'flight date', 'season', 'saison', 'yyyymm', 'year', 'annee'] },
      flights: { label: 'Nombre de vols', syn: ['frequency', 'frequencies', 'flights', 'flight count', 'nb vols', 'nombre de vols', 'vols', 'number of flights', 'departures', 'freq', 'movements'] },
      seats: { label: 'Sièges', syn: ['seats total', 'seats', 'seat', 'total seats', 'sieges', 'nombre de sieges', 'capacity', 'capacite', 'seat capacity'] },
      data_kind: { label: 'Réalisé / programmé', syn: ['data type', 'actual scheduled', 'realise programme', 'statut vol'] },
      measure: { label: 'Mesure (format large)', syn: ['measure', 'metric', 'mesure', 'indicateur', 'kpi'] }
    },
    onmt: {
      carrier_code: { label: 'Code compagnie', syn: ['code compagnie', 'carrier code', 'code iata compagnie', 'code cie'] },
      carrier_name: { label: 'Compagnie', syn: ['compagnie', 'compagnie aerienne', 'carrier', 'airline', 'transporteur', 'partenaire'] },
      origin: { label: 'Code aéroport origine (IATA)', syn: ['code origine', 'code aeroport origine', 'code depart', 'origin code'] },
      dest: { label: 'Code aéroport destination (IATA)', syn: ['code destination', 'code aeroport destination', 'code arrivee', 'destination code'] },
      routes: { label: 'Route(s) (ex. CDGRAK, ou CDG-RAK; ORY-RAK)', syn: ['route', 'routes', 'ligne', 'lignes', 'liaison', 'liaisons', 'routes couvertes'] },
      perimetre: { label: 'Périmètre (route / plusieurs routes / global)', syn: ['perimetre', 'portee', 'scope'] },
      season: { label: 'Saison IATA', syn: ['season', 'saison'] },
      year: { label: 'Année', syn: ['annee', 'year', 'exercice'] },
      aid_type: { label: 'Type d’aide (code du fichier)', syn: ['ad am', 'type aide', 'type de soutien', 'type d aide'] },
      seats_contract: { label: 'Sièges contractuels', syn: ['sieges contractuels', 'sieges contrat', 'contracted seats'] },
      unit_contribution: { label: 'Contribution unitaire par siège (devise du contrat)', syn: ['contribution', 'contribution par siege', 'contribution unitaire'] },
      amount_hors_cpp: { label: 'Montant ONMT hors CPP (devise du contrat)', syn: ['global budget attribue', 'montant hors cpp', 'contribution hors cpp', 'onmt hors cpp', 'hors cpp', 'budget attribue'] },
      amount_cpp: { label: 'Montant CPP (devise du contrat)', syn: ['montant cpp', 'contribution cpp'] },
      amount_total: { label: 'Montant total (devise du contrat)', syn: ['montant total', 'total', 'montant', 'contribution onmt', 'montant onmt', 'amount'] },
      cpp_inclus: { label: 'Le montant total inclut-il les CPP ? (oui/non/inconnu)', syn: ['cpp inclus', 'inclut cpp', 'total inclut cpp'] },
      currency: { label: 'Devise du contrat', syn: ['devise', 'currency', 'monnaie'] },
      amount_eur: { label: 'Montant hors CPP converti en € (colonne du fichier)', syn: ['budget', 'budget eur', 'montant eur'] },
      amount_eur_cpp_total: { label: 'Montant en € y compris CPP (colonne du fichier)', syn: ['budget y compris cpp', 'budget eur y compris cpp', 'montant y compris cpp'] },
      contract_no: { label: 'Numéro de contrat', syn: ['numero contrat', 'n contrat', 'numero de contrat', 'reference contrat'] },
      date_start: { label: 'Début du contrat', syn: ['debut contrat', 'date debut', 'debut'] },
      date_end: { label: 'Fin du contrat', syn: ['fin contrat', 'date fin', 'fin'] },
      nature: { label: 'Nature (prévu, contractualisé, engagé, versé)', syn: ['nature', 'nature du montant', 'statut montant', 'stade', 'type montant'] },
      statut: { label: 'Statut (soutien / absence confirmée)', syn: ['statut', 'statut soutien', 'soutien'] },
      doc_ref: { label: 'Référence document (fichier, page)', syn: ['source', 'reference', 'ref', 'document', 'piece', 'page', 'reference source'] },
      comment: { label: 'Commentaire', syn: ['commentaire', 'remarque', 'observation', 'note', 'notes'] }
    },
    aeroports: {
      code: { label: 'Code IATA', syn: ['iata', 'code iata', 'code', 'airport code'] },
      name: { label: 'Nom (tel qu’écrit dans OAG)', syn: ['nom', 'name', 'airport name', 'aeroport', 'nom oag'] },
      city: { label: 'Ville', syn: ['ville', 'city', 'city name'] },
      country: { label: 'Pays', syn: ['pays', 'country'] }
    },
    compagnies: {
      code: { label: 'Code IATA', syn: ['iata', 'code iata', 'code', 'carrier code'] },
      name: { label: 'Nom', syn: ['nom', 'name', 'compagnie', 'carrier name'] },
      aliases: { label: 'Autres noms (séparés par ;)', syn: ['alias', 'aliases', 'autres noms', 'variantes', 'noms oag'] }
    }
  };

  const SHEET_TYPES = {
    oag: 'Données OAG',
    onmt: 'Contrats / registre ONMT',
    aeroports: 'Correspondance aéroports',
    compagnies: 'Correspondance compagnies',
    ignorer: 'Ignorer'
  };

  const CURRENCIES = { '€': 'EUR', EUR: 'EUR', EURO: 'EUR', EUROS: 'EUR', MAD: 'MAD', DH: 'MAD', DHS: 'MAD', DIRHAM: 'MAD', DIRHAMS: 'MAD', '$': 'USD', USD: 'USD', 'US$': 'USD', '£': 'GBP', GBP: 'GBP', CAD: 'CAD', 'CA$': 'CAD', CHF: 'CHF' };
  function normCurrency(v) {
    const s = String(v == null ? '' : v).trim().toUpperCase();
    if (!s) return null;
    return CURRENCIES[s] || s;
  }

  // ------------------------------------------------- détection d'en-têtes
  function scoreHeader(cell, syns) {
    const h = norm(cell);
    if (!h) return 0;
    let best = 0;
    for (const s of syns) {
      if (h === s) best = Math.max(best, 3);
      else if (h.startsWith(s + ' ') || h.endsWith(' ' + s)) best = Math.max(best, 2);
      else if (s.length > 5 && h.includes(s)) best = Math.max(best, 1);
    }
    return best;
  }

  function detectHeaderRow(rows) {
    let best = { row: 0, score: -1 };
    const allSyn = [];
    for (const t of Object.values(FIELDS)) for (const f of Object.values(t)) allSyn.push(...f.syn);
    for (let r = 0; r < Math.min(rows.length, 40); r++) {
      const row = rows[r] || [];
      let s = 0;
      for (const c of row) if (typeof c === 'string' && scoreHeader(c, allSyn) > 0) s++;
      const filled = row.filter(c => !isBlank(c)).length;
      if (filled >= 2 && s > best.score) best = { row: r, score: s };
    }
    return best.row;
  }

  function guessMapping(type, headers) {
    const fields = FIELDS[type] || {};
    const mapping = {};
    const used = new Set();
    for (const level of [3, 2, 1]) {
      for (const [key, def] of Object.entries(fields)) {
        if (mapping[key] != null) continue;
        for (let i = 0; i < headers.length; i++) {
          if (used.has(i)) continue;
          if (scoreHeader(headers[i], def.syn) === level) { mapping[key] = i; used.add(i); break; }
        }
      }
    }
    return mapping;
  }

  /** Ligne (40 premières) dont les en-têtes remplissent le plus de champs du type donné. */
  function findHeaderRow(rows, type) {
    let best = null;
    for (let r = 0; r < Math.min(rows.length, 40); r++) {
      const hs = (rows[r] || []).map(x => (x == null ? '' : String(x)));
      const count = Object.keys(guessMapping(type, hs)).length;
      if (!best || count > best.count) best = { row: r, count };
    }
    return best && best.count ? best : null;
  }

  function guessSheetType(headers, sheetName) {
    const n = norm(sheetName);
    const hs = headers.map(norm);
    if (hs.some(h => /\bcpp\b|contrib|budget|montant/.test(h)) || /onmt|cpp|contrat|partenariat|soutien/.test(n)) {
      // Registre exploitable seulement s'il a, ligne par ligne, une route, une compagnie et un montant.
      // Les tableaux croisés (« Somme de… »), récapitulatifs et listes de contrats sans route sont ignorés par défaut.
      if (hs.some(h => /^(somme de|etiquettes de)/.test(h))) return 'ignorer';
      const m = guessMapping('onmt', headers);
      const hasRoute = m.routes != null || (m.origin != null && m.dest != null);
      const hasCarrier = m.carrier_code != null || m.carrier_name != null;
      const hasAmount = ['amount_hors_cpp', 'amount_total', 'amount_eur', 'amount_eur_cpp_total', 'unit_contribution'].some(k => m[k] != null);
      return hasRoute && hasCarrier && hasAmount ? 'onmt' : 'ignorer';
    }
    const m = guessMapping('oag', headers);
    if (((m.origin != null || m.origin_name != null) && (m.dest != null || m.dest_name != null)) || detectWidePeriods(headers).length >= 2) return 'oag';
    if (/aeroport|airport/.test(n)) return 'aeroports';
    if (/compagnie|carrier|airline/.test(n)) return 'compagnies';
    return 'ignorer';
  }

  /** Lignes de texte avant l'en-tête (métadonnées des exports OAG : période, filtres…). */
  function sheetMetadata(rows, headerRow) {
    const out = [];
    for (let r = 0; r < headerRow; r++) {
      const vals = (rows[r] || []).filter(c => !isBlank(c));
      if (vals.length === 1 && typeof vals[0] === 'string') out.push(vals[0].trim());
    }
    return out;
  }

  // ---------------------------------------------------------- périodes
  const MONTHS = {
    jan: 1, janv: 1, janvier: 1, january: 1, feb: 2, fev: 2, fevr: 2, fevrier: 2, february: 2,
    mar: 3, mars: 3, march: 3, apr: 4, avr: 4, avril: 4, april: 4, may: 5, mai: 5,
    jun: 6, juin: 6, june: 6, jul: 7, juil: 7, juillet: 7, july: 7, aug: 8, aou: 8, aout: 8, august: 8,
    sep: 9, sept: 9, septembre: 9, september: 9, oct: 10, octobre: 10, october: 10,
    nov: 11, novembre: 11, november: 11, dec: 12, decembre: 12, december: 12
  };
  const MONTH_FR = ['', 'janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
  function y2(n) { n = Number(n); return n < 100 ? 2000 + n : n; }

  /**
   * Interprète une période. Retourne
   * { type: 'annee'|'mois'|'date'|'saison', year, month?, seasons?: ['S24','W24'], label } ou null.
   * Saison : year = année aéronautique (W24 = hiver 2024/25 → 2024).
   */
  function parsePeriod(v) {
    if (v == null || v === '') return null;
    if (v instanceof Date && !isNaN(v)) return { type: 'date', year: v.getFullYear(), month: v.getMonth() + 1, label: v.toISOString().slice(0, 10) };
    if (typeof v === 'number') {
      if (v >= 1990 && v <= 2100 && Number.isInteger(v)) return { type: 'annee', year: v, label: String(v) };
      if (v >= 199001 && v <= 210012 && Number.isInteger(v) && v % 100 >= 1 && v % 100 <= 12) {
        const y = Math.floor(v / 100), m = v % 100;
        return { type: 'mois', year: y, month: m, label: `${MONTH_FR[m]} ${y}` };
      }
      return null;
    }
    const raw = String(v).trim();
    const s = norm(raw);
    let m;
    if (/^[SW]\d{2}(\/[SW]\d{2})*$/i.test(raw.replace(/\s/g, ''))) {
      const seasons = raw.toUpperCase().replace(/\s/g, '').split('/');
      return { type: 'saison', year: y2(seasons[0].slice(1)), seasons, label: seasons.join('/') };
    }
    if ((m = s.match(/^(?:iata )?(s|w)\s?(\d{2}|\d{4})$/)) || (m = s.match(/^(summer|ete|winter|hiver)\s?(\d{2}|\d{4})$/))) {
      const kind = /^(s|summer|ete)$/.test(m[1]) ? 'S' : 'W';
      const y = y2(m[2]);
      const sc = kind + String(y).slice(2);
      return { type: 'saison', year: y, seasons: [sc], label: sc };
    }
    if ((m = s.match(/^(\d{4})$/))) { const y = +m[1]; if (y >= 1990 && y <= 2100) return { type: 'annee', year: y, label: String(y) }; }
    if ((m = s.match(/^(\d{4})\s?(\d{1,2})$/)) && +m[2] >= 1 && +m[2] <= 12) return { type: 'mois', year: +m[1], month: +m[2], label: `${MONTH_FR[+m[2]]} ${m[1]}` };
    if ((m = s.match(/^(\d{1,2})\s(\d{4})$/)) && +m[1] >= 1 && +m[1] <= 12) return { type: 'mois', year: +m[2], month: +m[1], label: `${MONTH_FR[+m[1]]} ${m[2]}` };
    if ((m = s.match(/^([a-z]+)\s(\d{2}|\d{4})$/)) && MONTHS[m[1]]) { const y = y2(m[2]), mo = MONTHS[m[1]]; return { type: 'mois', year: y, month: mo, label: `${MONTH_FR[mo]} ${y}` }; }
    if ((m = s.match(/^(\d{4})\s([a-z]+)$/)) && MONTHS[m[2]]) { const mo = MONTHS[m[2]]; return { type: 'mois', year: +m[1], month: mo, label: `${MONTH_FR[mo]} ${m[1]}` }; }
    if ((m = raw.match(/^(\d{4})-(\d{2})-(\d{2})/))) return { type: 'date', year: +m[1], month: +m[2], label: `${m[1]}-${m[2]}-${m[3]}` };
    if ((m = raw.match(/^(\d{1,2})[/.](\d{1,2})[/.](\d{4})$/))) return { type: 'date', year: +m[3], month: +m[2], label: `${m[3]}-${String(m[2]).padStart(2, '0')}-${String(m[1]).padStart(2, '0')}` };
    return null;
  }

  function detectWidePeriods(headers) {
    const out = [];
    const parsed = headers.map(h => (isBlank(h) ? null : parsePeriod(typeof h === 'number' ? h : String(h))));
    const n = parsed.filter(Boolean).length;
    parsed.forEach((p, i) => { if (p) out.push({ col: i, period: p }); });
    return n >= 2 ? out : [];
  }

  // ------------------------------------------------------- normalisations
  function normKind(v) {
    const s = norm(v);
    if (!s) return 'non précisé';
    if (/actual|realis|flown|opere|effectu|historic/.test(s)) return 'réalisé';
    if (/sched|program|prevu|plann|future|filed/.test(s)) return 'programmé';
    return 'non précisé';
  }
  function normNature(v) {
    const s = norm(v);
    if (!s) return null;
    if (/verse|paye|paid|decaiss|regle|liquide/.test(s)) return 'versé';
    if (/engag|commit/.test(s)) return 'engagé';
    if (/contrat|convention|contractu|signe|avenant/.test(s)) return 'contractualisé';
    if (/prevu|previs|plan|estim/.test(s)) return 'prévu';
    return String(v).trim();
  }
  function normYesNo(v) {
    const s = norm(v);
    if (!s) return 'inconnu';
    if (/^(oui|yes|o|y|1|true|inclus|incluse)$/.test(s) || /dont|inclu/.test(s)) return 'oui';
    if (/^(non|no|n|0|false|exclu|hors)$/.test(s)) return 'non';
    return 'inconnu';
  }
  function normStatut(v) {
    const s = norm(v);
    if (/absence|aucun|pas de soutien|non soutenu|refus|sans soutien/.test(s)) return 'absence_confirmee';
    return 'soutien';
  }
  /** "CDG-RAK; ORY/RAK", "VIEAGA" -> [['CDG','RAK'],...] (sens conservé) */
  function parseRoutes(v) {
    if (isBlank(v)) return [];
    const str = String(v).trim().toUpperCase();
    if (/^[A-Z]{6}$/.test(str)) return [[str.slice(0, 3), str.slice(3)]];
    const out = [];
    const re = /\b([A-Z]{3})\s*(?:-|–|—|\/|>|<>|↔|⇄|→)\s*([A-Z]{3})\b/g;
    let m;
    while ((m = re.exec(str))) out.push([m[1], m[2]]);
    return out;
  }
  /** Codes du fichier de contrats (définitions données par l'utilisateur ; ADV assimilé à AD). */
  function aidLabel(v) {
    if (!v) return null;
    const k = v.toUpperCase();
    if (k === 'AD') return 'AD – Attribution directe';
    if (k === 'AM') return 'AM – Appel à manifestation';
    if (k === 'ADV') return 'ADV – assimilé à Attribution directe';
    return v;
  }
  function undirectedKey(a, b) { return a < b ? a + '|' + b : b + '|' + a; }

  // ------------------------------------------------------------- import
  function colLetter(i) { let s = ''; i++; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; }
  function rowObj(headers, row) {
    const o = {};
    headers.forEach((h, i) => { if (!isBlank(row[i])) o[h || colLetter(i)] = row[i] instanceof Date ? row[i].toISOString().slice(0, 10) : row[i]; });
    return o;
  }
  const dateStr = v => (v instanceof Date ? v.toISOString().slice(0, 10) : strOrNull(v));

  function buildSheet(file, sheet) {
    const { name: sheetName, rows, headerRow, type, mapping, wide, measure } = sheet;
    const ro = sheet.rowOffset || 0, co = sheet.colOffset || 0;
    const headers = (rows[headerRow] || []).map(h => (h == null ? '' : String(h)));
    const meta = sheetMetadata(rows, headerRow);
    const report = { file, sheet: sheetName, type, read: 0, kept: 0, ignored: [], periods: new Set(), notes: [], meta };
    const records = [];
    const get = (row, key) => (mapping[key] == null ? null : row[mapping[key]]);
    const L = r => r + 1 + ro;
    const srcOf = (r, col) => ({ file, sheet: sheetName, row: L(r), col: col == null ? null : colLetter(col + co) });

    let defaultKind = 'non précisé';
    if (type === 'oag' && meta.some(x => /schedules/i.test(x))) defaultKind = 'programmé';
    if (type === 'oag' && mapping.data_kind == null) report.notes.push(defaultKind === 'programmé'
      ? 'Export OAG « Schedules » : horaires publiés (vols programmés), pas de données réalisées.'
      : 'Aucune colonne réalisé/programmé : nature des données OAG non précisée.');

    for (let r = headerRow + 1; r < rows.length; r++) {
      const row = rows[r] || [];
      if (row.every(isBlank)) continue;
      const nonBlank = row.filter(c => !isBlank(c));
      if (nonBlank.length === 1 && typeof nonBlank[0] === 'string' && /copyright|usage:|records/i.test(nonBlank[0])) continue;
      report.read++;
      if (row.some(c => typeof c === 'string' && /^\s*(total|sous-total|grand total)\s*$/i.test(c))) { report.ignored.push({ row: L(r), reason: 'Ligne de total (non comptée pour éviter un double comptage)' }); continue; }
      if (type === 'oag') {
        const oc = code(get(row, 'origin')), dc = code(get(row, 'dest'));
        const on = strOrNull(get(row, 'origin_name')), dn = strOrNull(get(row, 'dest_name'));
        const cc = code(get(row, 'carrier_code'));
        const cn = strOrNull(get(row, 'carrier_name'));
        if (!(oc || on) || !(dc || dn)) { report.ignored.push({ row: L(r), reason: 'Aéroport de départ ou d’arrivée manquant' }); continue; }
        if ((oc && !isIata(oc) && !on) || (dc && !isIata(dc) && !dn)) { report.ignored.push({ row: L(r), reason: `Code aéroport non IATA (${oc} / ${dc})` }); continue; }
        if (!cc && !cn) { report.ignored.push({ row: L(r), reason: 'Compagnie manquante' }); continue; }
        const dk = mapping.data_kind != null ? normKind(get(row, 'data_kind')) : defaultKind;
        const base = {
          kind: 'oag', carrier_code: cc, carrier_name: cn,
          o: { code: isIata(oc) ? oc : null, name: on, city: strOrNull(get(row, 'origin_city')), country: strOrNull(get(row, 'origin_country')) },
          d: { code: isIata(dc) ? dc : null, name: dn, city: strOrNull(get(row, 'dest_city')), country: strOrNull(get(row, 'dest_country')) },
          data_kind: dk, raw: rowObj(headers, row)
        };
        if (wide && wide.length && mapping.period == null) {
          let meas = measure || 'flights';
          if (mapping.measure != null) {
            const mv = norm(row[mapping.measure]);
            if (/seat|siege|capac/.test(mv)) meas = 'seats';
            else if (/freq|flight|vol|depart|movement/.test(mv)) meas = 'flights';
            else { report.ignored.push({ row: L(r), reason: `Mesure non reconnue « ${row[mapping.measure]} »` }); continue; }
          }
          let any = false;
          for (const w of wide) {
            const val = num(row[w.col]);
            if (val == null) continue;
            any = true;
            report.periods.add(w.period.label);
            records.push(Object.assign({}, base, { period: w.period, flights: meas === 'flights' ? val : null, seats: meas === 'seats' ? val : null, src: srcOf(r, w.col) }));
          }
          if (any) report.kept++; else report.ignored.push({ row: L(r), reason: 'Aucune valeur numérique dans les colonnes de période' });
        } else {
          const p = parsePeriod(get(row, 'period'));
          if (!p) { report.ignored.push({ row: L(r), reason: `Période illisible ou absente (« ${get(row, 'period') ?? ''} »)` }); continue; }
          const f = num(get(row, 'flights')), s = num(get(row, 'seats'));
          if ((f != null && f < 0) || (s != null && s < 0)) report.notes.push(`Ligne ${L(r)} : valeur négative`);
          report.periods.add(p.label);
          report.kept++;
          records.push(Object.assign(base, { period: p, flights: f, seats: s, src: srcOf(r, null) }));
        }
      } else if (type === 'onmt') {
        const cc = code(get(row, 'carrier_code'));
        const cn = strOrNull(get(row, 'carrier_name'));
        if (!cc && !cn) { report.ignored.push({ row: L(r), reason: 'Compagnie manquante' }); continue; }
        const sp = mapping.season != null ? parsePeriod(get(row, 'season')) : null;
        const yp = mapping.year != null ? parsePeriod(get(row, 'year')) : null;
        let p;
        if (sp && sp.type === 'saison') {
          p = Object.assign({}, sp);
          if (yp && yp.year !== sp.year) report.notes.push(`Ligne ${L(r)} : année ${yp.year} différente de l’année de la saison ${sp.label} ; l’année du fichier est retenue.`);
          if (yp) p.year = yp.year;
          else report.notes.push(`Ligne ${L(r)} : année absente, déduite de la saison ${sp.label}.`);
        } else p = yp || sp;
        if (!p) { report.ignored.push({ row: L(r), reason: `Période illisible (« ${get(row, 'season') ?? ''} / ${get(row, 'year') ?? ''} »)` }); continue; }
        const routes = [];
        const o = code(get(row, 'origin')), d = code(get(row, 'dest'));
        if (isIata(o) && isIata(d)) routes.push([o, d]);
        const routeRaw = get(row, 'routes');
        const parsedRoutes = parseRoutes(routeRaw);
        if (routes.length) {
          // les colonnes de codes origine/destination priment ; la colonne « route » sert de contrôle
          if (parsedRoutes.length === 1 && (parsedRoutes[0][0] !== o || parsedRoutes[0][1] !== d)) report.notes.push(`Ligne ${L(r)} : codes origine/destination (${o}-${d}) différents de la colonne route (${routeRaw}) ; les codes sont retenus.`);
        } else for (const rt of parsedRoutes) if (!routes.some(x => x[0] === rt[0] && x[1] === rt[1])) routes.push(rt);
        const routeCols = mapping.origin != null || mapping.routes != null;
        if (!routes.length && mapping.origin != null && mapping.perimetre == null) { report.ignored.push({ row: L(r), reason: 'Route absente ou illisible' }); continue; }
        if (!routes.length && routeCols && !isBlank(routeRaw)) report.notes.push(`Ligne ${L(r)} : route illisible (« ${routeRaw} ») ; traitée comme contribution sans route.`);
        let perimetre = norm(get(row, 'perimetre'));
        if (/global|compagnie|ensemble|tout/.test(perimetre)) perimetre = routes.length ? 'multi-routes' : 'global';
        else if (/plusieurs|multi|group/.test(perimetre)) perimetre = 'multi-routes';
        else perimetre = routes.length === 0 ? 'global' : routes.length === 1 ? 'route' : 'multi-routes';
        const amountHeader = mapping.amount_hors_cpp != null ? headers[mapping.amount_hors_cpp] : mapping.amount_total != null ? headers[mapping.amount_total] : null;
        const nat = normNature(get(row, 'nature'));
        const rec = {
          kind: 'onmt', carrier_code: cc, carrier_name: cn, routes, perimetre,
          period: p, year: p.year, aid_type: aidLabel(strOrNull(get(row, 'aid_type'))),
          seats_contract: num(get(row, 'seats_contract')), unit_contribution: num(get(row, 'unit_contribution')),
          amount_hors_cpp: num(get(row, 'amount_hors_cpp')), amount_cpp: num(get(row, 'amount_cpp')), amount_total: num(get(row, 'amount_total')),
          amount_eur: num(get(row, 'amount_eur')), amount_eur_cpp_total: num(get(row, 'amount_eur_cpp_total')),
          has_eur_cpp_column: mapping.amount_eur_cpp_total != null,
          cpp_inclus: normYesNo(get(row, 'cpp_inclus')),
          currency: normCurrency(get(row, 'currency')),
          nature: nat || (amountHeader && norm(amountHeader) === 'global budget attribue' ? 'contractualisé' : amountHeader ? `« ${amountHeader.trim()} » (nature non précisée)` : 'non précisée'),
          statut: normStatut(get(row, 'statut')),
          contract_no: strOrNull(get(row, 'contract_no')), date_start: dateStr(get(row, 'date_start')), date_end: dateStr(get(row, 'date_end')),
          doc_ref: strOrNull(get(row, 'doc_ref')), comment: strOrNull(get(row, 'comment')),
          src: srcOf(r, null), raw: rowObj(headers, row)
        };
        if (rec.statut === 'soutien' && [rec.amount_total, rec.amount_hors_cpp, rec.amount_cpp, rec.amount_eur].every(x => x == null)) report.notes.push(`Ligne ${L(r)} : soutien sans aucun montant`);
        if (rec.statut === 'soutien' && !rec.currency && (rec.amount_total != null || rec.amount_hors_cpp != null || rec.amount_cpp != null)) report.notes.push(`Ligne ${L(r)} : devise absente`);
        if (rec.seats_contract != null && rec.unit_contribution != null && rec.amount_hors_cpp != null) {
          const calc = rec.seats_contract * rec.unit_contribution;
          if (Math.abs(calc - rec.amount_hors_cpp) > Math.max(1, Math.abs(calc) * 1e-6)) report.notes.push(`Ligne ${L(r)} : sièges × contribution unitaire (${fmtNum(calc)}) ≠ montant (${fmtNum(rec.amount_hors_cpp)})`);
        }
        report.periods.add(p.label);
        report.kept++;
        records.push(rec);
      } else if (type === 'aeroports') {
        const c = code(get(row, 'code'));
        if (!isIata(c)) { report.ignored.push({ row: L(r), reason: 'Code IATA invalide' }); continue; }
        report.kept++;
        records.push({ kind: 'airport', code: c, name: strOrNull(get(row, 'name')), city: strOrNull(get(row, 'city')), country: strOrNull(get(row, 'country')), src: srcOf(r, null) });
      } else if (type === 'compagnies') {
        const c = code(get(row, 'code'));
        if (!c) { report.ignored.push({ row: L(r), reason: 'Code compagnie manquant' }); continue; }
        const al = String(get(row, 'aliases') || '').split(/[;|]/).map(s => s.trim()).filter(Boolean);
        report.kept++;
        records.push({ kind: 'carrier', code: c, name: strOrNull(get(row, 'name')), aliases: al, src: srcOf(r, null) });
      }
    }
    // valeurs isolées hors des colonnes nommées (cellules parasites)
    if (type === 'onmt') {
      const stray = [];
      for (let r = headerRow + 1; r < rows.length; r++) (rows[r] || []).forEach((c, i) => { if (!isBlank(c) && isBlank(headers[i])) stray.push(`${colLetter(i + co)}${L(r)}=${c}`); });
      if (stray.length) report.notes.push(`Valeurs hors colonnes nommées, ignorées : ${stray.slice(0, 10).join(', ')}${stray.length > 10 ? ' …' : ''}`);
    }
    report.periods = Array.from(report.periods);
    return { records, report };
  }

  // ------------------------------------------------------- base de travail
  function buildDatabase(files, options) {
    const opts = Object.assign({ cppEmptyMeansZero: true }, options || {});
    const db = { oag: [], onmt: [], airports: new Map(), carriers: new Map(), reports: [], anomalies: [], options: opts };
    const refCarriers = [], refAirports = [];
    for (const f of files) {
      for (const sh of f.sheets) {
        if (!sh.type || sh.type === 'ignorer') continue;
        const { records, report } = buildSheet(f.name, sh);
        db.reports.push(report);
        for (const rec of records) {
          if (rec.kind === 'oag') db.oag.push(rec);
          else if (rec.kind === 'onmt') db.onmt.push(rec);
          else if (rec.kind === 'airport') refAirports.push(rec);
          else if (rec.kind === 'carrier') refCarriers.push(rec);
        }
      }
    }
    const anomaly = (category, message, src) => db.anomalies.push({ category, message, src: src || null });

    // ---------------- compagnies
    const nameToCode = new Map();
    const carrier = c => { let e = db.carriers.get(c); if (!e) { e = { code: c, names: new Map(), ref: null }; db.carriers.set(c, e); } return e; };
    const addName = (c, n, w) => { if (!n) return; const e = carrier(c); e.names.set(n, (e.names.get(n) || 0) + (w || 1)); };
    for (const c of refCarriers) {
      carrier(c.code).ref = c.name || null;
      for (const n of [c.name, ...c.aliases]) if (n) {
        const k = norm(n);
        if (nameToCode.has(k) && nameToCode.get(k) !== c.code) anomaly('Harmonisation', `Le nom « ${n} » est associé à plusieurs codes dans la correspondance (${nameToCode.get(k)}, ${c.code}).`, c.src);
        else nameToCode.set(k, c.code);
      }
    }
    for (const r of db.onmt) if (r.carrier_code && r.carrier_name) {
      const k = norm(r.carrier_name);
      if (!nameToCode.has(k)) nameToCode.set(k, r.carrier_code);
      addName(r.carrier_code, r.carrier_name, 1e6); // nom du contrat (maison mère) prioritaire pour l'affichage
    }
    for (const r of db.oag) if (r.carrier_code && r.carrier_name) { if (!nameToCode.has(norm(r.carrier_name))) nameToCode.set(norm(r.carrier_name), r.carrier_code); addName(r.carrier_code, r.carrier_name); }
    const unmatchedOag = new Map();
    for (const r of db.oag) {
      if (r.carrier_code) { r.carrier_match = 'code'; continue; }
      const c = nameToCode.get(norm(r.carrier_name));
      if (c) { r.carrier_code = c; r.carrier_match = 'nom'; addName(c, r.carrier_name); }
      else { r.carrier_code = 'NOM:' + r.carrier_name; r.carrier_match = 'sans code'; addName(r.carrier_code, r.carrier_name); unmatchedOag.set(r.carrier_name, (unmatchedOag.get(r.carrier_name) || 0) + 1); }
    }
    for (const r of db.onmt) {
      if (r.carrier_code) { r.carrier_match = 'code'; continue; }
      const c = nameToCode.get(norm(r.carrier_name));
      if (c) { r.carrier_code = c; r.carrier_match = 'nom'; }
      else { r.carrier_code = 'NOM:' + r.carrier_name; r.carrier_match = 'non rapprochée'; addName(r.carrier_code, r.carrier_name); anomaly('Rapprochement', `Compagnie ONMT « ${r.carrier_name} » sans code et sans correspondance de nom.`, r.src); }
    }
    for (const e of db.carriers.values()) {
      e.display = e.ref || mostFrequent(e.names) || e.code.replace(/^NOM:/, '');
      const distinct = Array.from(new Set(Array.from(e.names.keys()).map(norm)));
      if (distinct.length > 1 && !e.code.startsWith('NOM:')) anomaly('Harmonisation', `Le code compagnie ${e.code} apparaît sous plusieurs noms : ${Array.from(e.names.keys()).join(' / ')}. Nom affiché : ${e.display}.`);
    }

    // ---------------- aéroports
    const apNameToCode = new Map();
    for (const a of refAirports) if (a.name) apNameToCode.set(norm(a.name), a.code);
    const airport = key => { let e = db.airports.get(key); if (!e) { e = { key, code: isIata(key) ? key : null, names: new Map(), cities: new Map(), countries: new Map(), ref: null }; db.airports.set(key, e); } return e; };
    const bump = (m, v) => { if (v) m.set(v, (m.get(v) || 0) + 1); };
    for (const a of refAirports) airport(a.code).ref = a;
    const resolveAp = ap => {
      if (ap.code) return ap.code;
      const c = ap.name ? apNameToCode.get(norm(ap.name)) : null;
      if (c) return c;
      return 'N:' + ap.name + (ap.country ? ' | ' + ap.country : '');
    };
    for (const r of db.oag) {
      r.origin = resolveAp(r.o); r.dest = resolveAp(r.d);
      for (const [k, ap] of [[r.origin, r.o], [r.dest, r.d]]) { const e = airport(k); bump(e.names, ap.name); bump(e.cities, ap.city); bump(e.countries, ap.country); }
    }
    for (const r of db.onmt) for (const [a, b] of r.routes) { airport(a); airport(b); }
    for (const e of db.airports.values()) {
      e.name = (e.ref && e.ref.name) || mostFrequent(e.names) || null;
      e.city = (e.ref && e.ref.city) || mostFrequent(e.cities) || null;
      e.country = (e.ref && e.ref.country) || mostFrequent(e.countries) || null;
      e.inOag = e.names.size > 0;
    }
    // codes « X + pays » (XFR, XGB…) des contrats, absents d'OAG : interprétés comme un marché d'origine (plusieurs aéroports)
    const ISO = { DE: 'Germany', GB: 'United Kingdom', BE: 'Belgium', NL: 'Netherlands', FR: 'France', ES: 'Spain', IT: 'Italy', CH: 'Switzerland', PT: 'Portugal', AT: 'Austria', IE: 'Ireland Republic of', PL: 'Poland', SE: 'Sweden', DK: 'Denmark', NO: 'Norway', US: 'USA', CA: 'Canada' };
    const markets = new Set();
    for (const r of db.onmt) {
      const mk = r.routes.filter(([a]) => /^X[A-Z]{2}$/.test(a) && ISO[a.slice(1)] && !(db.airports.get(a) || {}).inOag);
      if (mk.length && mk.length === r.routes.length) { r.perimetre = 'marché'; r.market = ISO[mk[0][0].slice(1)]; markets.add(mk[0][0]); }
    }
    if (markets.size) anomaly('Périmètre', `Codes d’origine ${Array.from(markets).sort().join(', ')} : contrats passés avec une filiale par marché (FR France, GB Grande-Bretagne, BE Belgique/Benelux, NL Pays-Bas ; DE non confirmé). Le montant couvre toutes les routes du marché vers la destination : il est affiché à part et n’est pas réparti.`);

    const byCity = new Map();
    for (const e of db.airports.values()) if (e.city && e.inOag) { const k = norm(e.city) + '|' + norm(e.country); const a = byCity.get(k) || []; a.push(e); byCity.set(k, a); }
    db.multiAirportCities = Array.from(byCity.values()).filter(a => a.length > 1).map(a => ({ city: a[0].city, airports: a.map(x => x.name || x.key) }));

    if (unmatchedOag.size) anomaly('Rapprochement', `${unmatchedOag.size} compagnie(s) OAG sans code ni correspondance de nom avec les contrats (ex. ${Array.from(unmatchedOag.keys()).slice(0, 10).join(', ')}${unmatchedOag.size > 10 ? '…' : ''}). Elles apparaissent sous leur nom OAG ; un soutien enregistré sous un autre nom ne peut pas leur être rattaché sans table de correspondance.`);
    const linked = db.oag.filter(r => isIata(r.origin) && isIata(r.dest)).length;
    if (db.oag.length && db.oag.every(r => !r.o.code && !r.d.code)) anomaly('Rapprochement', `Les fichiers OAG ne contiennent pas de codes IATA d’aéroport (seulement des noms). ${linked ? linked + ' enregistrement(s) sur ' + db.oag.length + ' rattaché(s) par la table de correspondance des aéroports.' : 'Sans table de correspondance des aéroports ou réexport avec codes, les contrats ONMT (définis par codes IATA) ne peuvent pas être rapprochés des vols OAG.'}`);

    // ---------------- doublons OAG
    const seen = new Map();
    db.oag = db.oag.filter(r => {
      const k = JSON.stringify([r.raw, r.period.label, r.flights, r.seats, r.src.col]);
      if (seen.has(k)) { anomaly('Doublon', `Ligne OAG identique à ${fmtSrc(seen.get(k))} : comptée une seule fois.`, r.src); return false; }
      seen.set(k, r.src); return true;
    });
    const okey = r => [r.carrier_code, r.origin, r.dest, r.period.label, r.data_kind].join('|');
    const crossFile = new Map();
    for (const r of db.oag) {
      const k = okey(r);
      const m = crossFile.get(k) || new Map();
      const prev = m.get(r.src.file) || { flights: null, seats: null };
      prev.flights = addN(prev.flights, r.flights); prev.seats = addN(prev.seats, r.seats);
      m.set(r.src.file, prev); crossFile.set(k, m);
    }
    const dropFile = new Map();
    for (const [k, perFile] of crossFile) {
      if (perFile.size < 2) continue;
      const vals = Array.from(perFile.entries());
      const [cc, o, d, per] = k.split('|');
      const same = new Set(vals.map(([, v]) => v.flights + '/' + v.seats)).size === 1;
      if (same) { anomaly('Doublon', `${cc} ${o}→${d} ${per} : mêmes valeurs dans ${vals.map(([f]) => f).join(' et ')} ; seule la première source est retenue.`); dropFile.set(k, vals[0][0]); }
      else anomaly('Divergence', `${cc} ${o}→${d} ${per} : valeurs différentes selon les fichiers (${vals.map(([f, v]) => `${f} : ${fmtNum(v.flights)} vols / ${fmtNum(v.seats)} sièges`).join(' ; ')}). Les fichiers sont additionnés : vérifier qu’ils ne se recouvrent pas.`);
    }
    if (dropFile.size) db.oag = db.oag.filter(r => { const keep = dropFile.get(okey(r)); return !keep || r.src.file === keep; });
    const kindIdx = new Map();
    for (const r of db.oag) { const k = [r.carrier_code, r.origin, r.dest, r.period.label].join('|'); const s = kindIdx.get(k) || new Set(); s.add(r.data_kind); kindIdx.set(k, s); }
    const droppedSched = new Map();
    db.oag = db.oag.filter(r => {
      const k = [r.carrier_code, r.origin, r.dest, r.period.label].join('|');
      if (r.data_kind === 'programmé' && kindIdx.get(k).has('réalisé')) { droppedSched.set(k, (droppedSched.get(k) || 0) + 1); return false; }
      return true;
    });
    for (const [k, n] of droppedSched) { const [cc, o, d, per] = k.split('|'); anomaly('Réalisé / programmé', `${cc} ${o}→${d} ${per} : données réalisées et programmées présentes ; seules les réalisées sont comptées (${n} ligne(s) programmée(s) écartée(s)).`); }
    const granIdx = new Map();
    for (const r of db.oag) { if (r.period.type === 'saison') continue; const k = [r.carrier_code, r.origin, r.dest, r.period.year].join('|'); const s = granIdx.get(k) || new Set(); s.add(r.period.type === 'annee' ? 'annee' : 'mois'); granIdx.set(k, s); }
    const droppedAnnual = new Set();
    db.oag = db.oag.filter(r => {
      if (r.period.type !== 'annee') return true;
      const k = [r.carrier_code, r.origin, r.dest, r.period.year].join('|');
      if (granIdx.get(k).has('mois')) { droppedAnnual.add(k); return false; }
      return true;
    });
    for (const k of droppedAnnual) { const [cc, o, d, y] = k.split('|'); anomaly('Granularité', `${cc} ${o}→${d} ${y} : données annuelles et mensuelles présentes ; seules les mensuelles sont comptées.`); }

    // ---------------- ONMT : contrôles
    const onmtSeen = new Map();
    for (const r of db.onmt) {
      const k = JSON.stringify(r.raw);
      if (onmtSeen.has(k)) { r.duplicate_of = onmtSeen.get(k); anomaly('Doublon', `Ligne ONMT identique à ${fmtSrc(onmtSeen.get(k))} : affichée une seule fois.`, r.src); }
      else onmtSeen.set(k, r.src);
      r.calc = computeContribution(r, opts);
      for (const w of r.calc.warnings) anomaly('Contrôle CPP', w, r.src);
    }
    db.onmt = db.onmt.filter(r => !r.duplicate_of);
    const grp = new Map();
    for (const r of db.onmt) {
      if (r.statut !== 'soutien') continue;
      const k = [r.carrier_code, r.routes.map(x => x.join('-')).sort().join(','), r.period.label, r.aid_type || '', r.nature].join('|');
      const a = grp.get(k) || []; a.push(r); grp.set(k, a);
    }
    for (const a of grp.values()) if (a.length > 1) {
      anomaly('Lignes multiples', `${a[0].carrier_name || a[0].carrier_code} ${a[0].routes.map(x => x.join('→')).join(', ')} ${a[0].period.label}${a[0].aid_type ? ' (' + a[0].aid_type + ')' : ''} : ${a.length} lignes distinctes (${a.map(r => fmtNum(r.seats_contract) + ' sièges, ' + fmtNum(r.calc.hors.v) + ' ' + (r.currency || '') + ' – ligne ' + r.src.row).join(' ; ')}). Affichées séparément, sans fusion.`, a[0].src);
    }
    for (const r of db.onmt.filter(x => x.statut === 'absence_confirmee')) {
      const clash = db.onmt.find(x => x.statut === 'soutien' && x.carrier_code === r.carrier_code && x.year === r.year &&
        (r.routes.length === 0 || x.routes.some(([a, b]) => r.routes.some(([c, d]) => a === c && b === d))));
      if (clash) anomaly('Divergence', `${r.carrier_name || r.carrier_code} ${r.period.label} : « absence de soutien » (${fmtSrc(r.src)}) contredite par un soutien (${fmtSrc(clash.src)}).`, r.src);
    }
    if (linked) {
      const oagIdx = new Set(db.oag.map(o => [o.carrier_code, o.origin, o.dest, o.period.year].join('|')));
      const miss = new Map();
      for (const r of db.onmt) {
        if (!YEARS.includes(r.year) || r.statut !== 'soutien') continue;
        for (const [a, b] of r.routes) if (!oagIdx.has([r.carrier_code, a, b, r.year].join('|'))) { const k = r.carrier_name || r.carrier_code; const arr = miss.get(k) || []; arr.push(`${a}→${b} ${r.period.label} (l. ${r.src.row})`); miss.set(k, arr); }
      }
      for (const [k, arr] of miss) anomaly('Rapprochement', `${k} : ${arr.length} ligne(s) de contrat sans vol OAG de cette compagnie sur la route et l’année : ${arr.slice(0, 12).join(' ; ')}${arr.length > 12 ? ' …' : ''}`);
    }
    const outOfScope = db.onmt.filter(r => !YEARS.includes(r.year)).length;
    if (outOfScope) anomaly('Périmètre', `${outOfScope} ligne(s) ONMT hors de la période 2022–2026 : conservées mais non affichées dans les analyses.`);

    db.coverage = computeCoverage(db.oag, db.reports);
    db.onmtYears = Array.from(new Set(db.onmt.map(r => r.year))).filter(y => YEARS.includes(y)).sort();
    return db;
  }

  function addN(a, b) { return b == null ? a : (a == null ? b : a + b); }
  function mostFrequent(m) { let b = null, n = -1; for (const [k, v] of m) if (v > n) { b = k; n = v; } return b; }
  function fmtSrc(s) { return s ? `${s.file} › ${s.sheet} › ligne ${s.row}${s.col ? ' col. ' + s.col : ''}` : ''; }
  function fmtNum(n) { return n == null ? ND : Number(n).toLocaleString('fr-FR', { maximumFractionDigits: 2 }); }

  function computeCoverage(oag, reports) {
    const cov = {};
    for (const y of YEARS) cov[y] = { months: new Set(), seasons: new Set(), annual: false, kinds: new Set() };
    for (const r of oag) {
      const p = r.period; const c = cov[p.year]; if (!c) continue;
      c.kinds.add(r.data_kind);
      if (p.type === 'mois' || p.type === 'date') c.months.add(p.month);
      else if (p.type === 'annee') c.annual = true;
      else if (p.type === 'saison') p.seasons.forEach(s => c.seasons.add(s));
    }
    const periodsMeta = (reports || []).filter(r => r.type === 'oag').map(r => ({ file: r.file, period: (r.meta.find(m => /^period:/i.test(m)) || '').replace(/^period:\s*/i, '') })).filter(x => x.period);
    const out = {};
    for (const y of YEARS) {
      const c = cov[y];
      const months = Array.from(c.months).sort((a, b) => a - b);
      const parts = []; let partial = false;
      if (c.annual) parts.push('donnée annuelle');
      if (months.length) { parts.push(months.length === 12 ? '12 mois' : `${months.length} mois (${months.map(m => MONTH_FR[m]).join(', ')})`); if (months.length < 12) partial = true; }
      if (c.seasons.size) {
        const ss = Array.from(c.seasons).sort((a, b) => (a[0] === 'S' ? 0 : 1) - (b[0] === 'S' ? 0 : 1));
        parts.push('saisons IATA ' + ss.join(' + '));
        if (!ss.some(s => s[0] === 'S') || !ss.some(s => s[0] === 'W')) partial = true;
      }
      const meta = periodsMeta.filter(m => (m.period.split(/ to /i)[0] || '').includes(String(y)));
      if (meta.length) parts.push('période de l’export : ' + Array.from(new Set(meta.map(m => m.period))).join(' ; '));
      if (!parts.length) partial = true;
      out[y] = { text: parts.length ? parts.join(' · ') : 'Aucune donnée OAG', partial, kinds: Array.from(c.kinds), months, seasons: Array.from(c.seasons) };
    }
    return out;
  }

  // --------------------------------------------------- contributions / CPP
  /**
   * Composantes d'une contribution, chacune avec sa devise et son statut :
   * 'source', 'calculé', 'converti (taux du fichier)', 'non distinguable', 'non renseigné', 'non disponible', 'supposé nul (réglage)'.
   */
  /** Coût au siège CPP inclus = total CPP inclus ÷ sièges contractuels (même devise que le total). */
  function costPerSeat(r) {
    const t = r.total || {};
    if (t.v == null) return { v: null, cur: t.cur || null, st: t.st || 'non disponible' };
    if (!r.seats_contract) return { v: null, cur: t.cur || null, st: 'non disponible' };
    return { v: t.v / r.seats_contract, cur: t.cur || null, st: 'calculé' };
  }

  function computeContribution(r, opts) {
    opts = opts || {};
    const cur = r.currency || null;
    const H = r.amount_hors_cpp, C = r.amount_cpp, T = r.amount_total, inc = r.cpp_inclus;
    const res = {
      hors: { v: null, cur, st: 'non disponible' }, cpp: { v: null, cur, st: 'non disponible' }, total: { v: null, cur, st: 'non disponible' },
      horsEur: { v: r.amount_eur == null ? null : r.amount_eur, cur: 'EUR', st: r.amount_eur == null ? 'non disponible' : (cur === 'EUR' ? 'source' : 'converti (taux du fichier)') },
      warnings: [], explain: []
    };
    const tol = x => Math.max(1, Math.abs(x) * 1e-6);
    if (H != null) res.hors = { v: H, cur, st: 'source' };
    if (C != null) res.cpp = { v: C, cur, st: 'source' };

    if (r.has_eur_cpp_column) {
      // Colonne € vide mais contrat en € : le montant du contrat est déjà en euros (pas une conversion)
      if (r.amount_eur == null && cur === 'EUR' && H != null) { res.horsEur = { v: H, cur: 'EUR', st: 'source' }; res.explain.push('Colonne « Budget € » vide : contrat en €, le montant du contrat est repris.'); }
      const E = res.horsEur.v, ET = r.amount_eur_cpp_total;
      if (ET != null) {
        res.total = { v: ET, cur: 'EUR', st: 'source' };
        if (E != null) {
          const d = ET - E;
          res.cpp = { v: Math.abs(d) < tol(ET) ? 0 : d, cur: 'EUR', st: 'calculé' };
          res.explain.push('CPP = montant € y compris CPP − montant € hors CPP (colonnes du fichier). Le total CPP inclus est repris tel quel, sans réaddition.');
          if (d < -tol(ET)) res.warnings.push(`Montant y compris CPP (${fmtNum(ET)} €) inférieur au montant hors CPP (${fmtNum(E)} €).`);
        } else res.cpp = { v: null, cur: 'EUR', st: 'non distinguable' };
      } else if (opts.cppEmptyMeansZero && E != null) {
        res.cpp = { v: 0, cur: 'EUR', st: 'nul (cellule vide)' };
        res.total = { v: E, cur: 'EUR', st: 'calculé' };
        res.explain.push('Colonne « y compris CPP » vide : pas de campagne publi-promotionnelle (CPP = 0, règle validée par l’utilisateur). Total CPP inclus = montant hors CPP.');
      } else {
        res.cpp = { v: null, cur: 'EUR', st: 'non renseigné' };
        res.total = { v: null, cur: 'EUR', st: 'non disponible' };
        res.explain.push('Colonne « y compris CPP » vide pour cette ligne : CPP non renseigné, total CPP inclus non disponible.');
      }
      if (cur && cur !== 'EUR' && E != null) res.explain.push(`Montant du contrat en ${cur} ; l’équivalent € provient de la colonne du fichier (taux du fichier).`);
      if (r.unit_contribution === 0) res.explain.push('Contribution unitaire nulle dans le fichier.');
      return res;
    }

    if (T != null) {
      if (inc === 'non') {
        if (H == null) { res.hors = { v: T, cur, st: 'source' }; res.explain.push('Le montant indiqué exclut les CPP : il est repris comme montant hors CPP.'); }
        else if (Math.abs(H - T) > tol(T)) res.warnings.push(`Montant indiqué hors CPP (${fmtNum(T)}) différent du montant hors CPP (${fmtNum(H)}).`);
        if (C != null) { res.total = { v: res.hors.v + C, cur, st: 'calculé' }; res.explain.push('Total = hors CPP + CPP (le document indique que les CPP ne sont pas inclus).'); }
        else res.explain.push('CPP non indiqués : total CPP inclus non disponible.');
      } else {
        res.total = { v: T, cur, st: 'source' };
        if (H != null && C != null) {
          if (Math.abs(H + C - T) > tol(T)) res.warnings.push(`Incohérence : hors CPP (${fmtNum(H)}) + CPP (${fmtNum(C)}) = ${fmtNum(H + C)} ≠ total (${fmtNum(T)}). Le total du document est conservé ; rien n’est additionné.`);
          else res.explain.push('Total du document = hors CPP + CPP (vérifié). Les CPP ne sont pas ajoutés une seconde fois.');
        } else if (C != null && inc === 'oui') { res.hors = { v: T - C, cur, st: 'calculé' }; res.explain.push('Hors CPP = total (CPP inclus selon le document) − CPP.'); }
        else if (H != null && inc === 'oui') { res.cpp = { v: T - H, cur, st: 'calculé' }; res.explain.push('CPP = total (CPP inclus selon le document) − hors CPP.'); }
        else if (inc === 'inconnu' && (C != null || H != null)) {
          res.warnings.push('Les documents ne précisent pas si le total inclut les CPP : aucune composante n’est déduite et rien n’est additionné.');
          if (C == null) res.cpp.st = 'non distinguable';
          if (H == null) res.hors.st = 'non distinguable';
        } else if (C == null && H == null) {
          res.hors.st = 'non distinguable'; res.cpp.st = 'non distinguable';
          res.explain.push(inc === 'oui' ? 'Total CPP inclus ; les documents ne distinguent pas les composantes.' : 'Seul un montant global est disponible ; composantes non distinguables.');
        }
      }
    } else if (H != null && C != null) { res.total = { v: H + C, cur, st: 'calculé' }; res.explain.push('Total = hors CPP + CPP (aucun total dans le document).'); }
    else if (H != null) res.explain.push('Montant hors CPP seul : total CPP inclus non disponible.');
    else if (C != null) res.explain.push('Montant CPP seul : total non disponible.');
    if ([H, C, T].some(x => x != null && x < 0)) res.warnings.push('Montant négatif.');
    return res;
  }

  // ------------------------------------------------------------- analyse
  function airportLabel(db, key) {
    if (String(key).startsWith('G:')) {
      const m = expandAirportKey(db, key).map(k => (db.airports.get(k) || {}).code || '?');
      return `${String(key).slice(2).split(' | ')[0]} — tous les aéroports (${m.join(', ')})`;
    }
    const a = db.airports.get(key);
    if (!a) return String(key).replace(/^N:/, '');
    const parts = [];
    if (a.code) parts.push(a.code);
    if (a.name) parts.push(a.name);
    const loc = [a.city && a.city !== a.name ? a.city : null, a.country].filter(Boolean).join(', ');
    if (loc) parts.push(loc);
    return parts.join(' · ') || String(key).replace(/^N:/, '');
  }

  function searchAirports(db, q, limit = 12) {
    const nq = norm(q);
    const list = Array.from(db.airports.values()).filter(a => a.inOag || a.code);
    const scored = [];
    for (const a of list) {
      const c = (a.code || '').toLowerCase();
      const n = norm(a.name), ci = norm(a.city), co = norm(a.country);
      let s = 0;
      if (!nq) s = 1;
      else if (c && c === nq) s = 100;
      else if (c && c.startsWith(nq)) s = 80;
      else if (n.startsWith(nq) || ci.startsWith(nq)) s = 60;
      else if (n.includes(nq) || ci.includes(nq)) s = 40;
      else if (co.startsWith(nq)) s = 10;
      if (s) scored.push([s + (a.inOag ? 1 : 0), a]);
    }
    scored.sort((x, y) => y[0] - x[0] || String(x[1].name || x[1].key).localeCompare(String(y[1].name || y[1].key), 'fr'));
    // Villes desservies par plusieurs aéroports (New York : JFK, Newark…) : entrée « tous les aéroports » en tête.
    const groups = [];
    if (nq) {
      const byCity = new Map();
      for (const a of list) {
        if (!a.city || !a.inOag) continue;
        const ci = norm(a.city);
        if (!(ci.startsWith(nq) || (nq.length > 3 && ci.includes(nq)) || (a.code || '').toLowerCase() === nq)) continue;
        const k = 'G:' + a.city + ' | ' + (a.country || '');
        if (!byCity.has(k)) byCity.set(k, { key: k, group: true, city: a.city, country: a.country, members: [] });
        byCity.get(k).members.push(a.key);
      }
      for (const g of byCity.values()) if (g.members.length > 1) {
        g.name = `Tous les aéroports de ${g.city} (${g.members.map(k => (db.airports.get(k) || {}).code || '?').join(', ')})`;
        groups.push(g);
      }
    }
    return groups.concat(scored.slice(0, limit).map(x => x[1])).slice(0, limit);
  }

  /** Aéroports couverts par une clé : un aéroport, ou tous ceux d'une ville (« G:ville | pays »). */
  function expandAirportKey(db, key) {
    if (!String(key).startsWith('G:')) return [key];
    const [city, country] = String(key).slice(2).split(' | ');
    return Array.from(db.airports.values()).filter(a => a.inOag && a.city === city && (a.country || '') === (country || '')).map(a => a.key);
  }

  const seasonsOf = p => (p.type === 'saison' ? p.seasons.map(s => s[0]) : null);

  function analyzeRoute(db, opts) {
    const O = opts.origin, D = opts.dest;
    const OS = new Set(expandAirportKey(db, O)), DS = new Set(expandAirportKey(db, D));
    const both = !!opts.bothDirections;
    const lab = k => (db.airports.get(k) && db.airports.get(k).code) || String(k).replace(/^[NG]:/, '').replace(/ \| .*$/, '');
    const routeLabel = both ? `${lab(O)} ⇄ ${lab(D)}` : `${lab(O)} → ${lab(D)}`;
    const dirOk = (a, b) => (OS.has(a) && DS.has(b)) || (both && DS.has(a) && OS.has(b));
    const countryOfAny = set => { for (const k of set) { const c = (db.airports.get(k) || {}).country; if (c) return c; } return undefined; };

    const oagRecs = db.oag.filter(r => dirOk(r.origin, r.dest) && YEARS.includes(r.period.year));
    const aggregate = recs => {
      const a = { flights: null, seats: null, kinds: new Set(), periods: new Set(), dirs: new Set(), sources: recs };
      for (const r of recs) { a.flights = addN(a.flights, r.flights); a.seats = addN(a.seats, r.seats); a.kinds.add(r.data_kind); a.periods.add(r.period.label); a.dirs.add(lab(r.origin) + '→' + lab(r.dest)); }
      return a;
    };
    const oagNote = a => {
      if (!a.sources.length) return 'Absente des données OAG';
      const n = [Array.from(a.periods).join(' + ')];
      const k = Array.from(a.kinds); n.push(k.length === 1 ? (k[0] === 'programmé' ? 'horaires programmés' : k[0]) : k.join(' / '));
      if (a.dirs.size > 1) n.push((both ? 'cumul de ' : 'aéroports cumulés : ') + Array.from(a.dirs).join(', '));
      return n.join(' · ');
    };
    const oagFor = (cc, year, seasons, dirs) => aggregate(oagRecs.filter(r => r.carrier_code === cc && r.period.year === year &&
      (!seasons || !r.period.seasons || r.period.seasons.some(s => seasons.includes(s[0]))) &&
      (!dirs || dirs.some(([a, b]) => r.origin === a && r.dest === b))));

    const onmtRoute = db.onmt.filter(r => YEARS.includes(r.year) && r.routes.some(([a, b]) => dirOk(a, b)));
    const onmtCarrierLevel = db.onmt.filter(r => YEARS.includes(r.year) && r.perimetre === 'global' && r.routes.length === 0);
    const countryOf = k => (db.airports.get(k) || {}).country;
    const onmtMarket = db.onmt.filter(r => YEARS.includes(r.year) && r.perimetre === 'marché' &&
      r.routes.some(([, b]) => (DS.has(b) && countryOfAny(OS) === r.market) || (both && OS.has(b) && countryOfAny(DS) === r.market)));
    const oagHasCodes = db.oag.some(o => isIata(o.origin));

    // Pistes quand aucun contrat ne porte sur la route demandée : sens inverse, autres aéroports de la même ville.
    const routeHints = () => {
      if (onmtRoute.some(r => r.statut === 'soutien')) return [];
      const out = [];
      const sup = db.onmt.filter(r => YEARS.includes(r.year) && r.statut === 'soutien');
      if (!both) {
        const inv = sup.filter(r => r.routes.some(([a, b]) => DS.has(a) && OS.has(b)));
        if (inv.length) out.push(`${inv.length} ligne(s) de contrat portent sur le sens inverse (${lab(D)} → ${lab(O)}) : inversez la route ou cochez « regrouper les deux sens ».`);
      }
      const cityOf = k => (db.airports.get(k) || {}).city;
      for (const [S, other, side] of [[OS, DS, 'origine'], [DS, OS, 'destination']]) {
        const cities = new Set(Array.from(S).map(cityOf).filter(Boolean));
        if (!cities.size) continue;
        const near = sup.filter(r => r.routes.some(([a, b]) => {
          const [x, y] = side === 'origine' ? [a, b] : [b, a];
          return !S.has(x) && cities.has(cityOf(x)) && other.has(y);
        }));
        if (near.length) {
          const codes = new Set(); near.forEach(r => r.routes.forEach(([a, b]) => { const x = side === 'origine' ? a : b; if (!S.has(x) && cities.has(cityOf(x))) codes.add(lab(x)); }));
          out.push(`${near.length} ligne(s) de contrat portent sur un autre aéroport de la même ville en ${side} (${Array.from(codes).join(', ')}) : choisissez « Tous les aéroports » de la ville.`);
        }
      }
      if (!out.length) {
        const touch = sup.filter(r => r.routes.some(([a, b]) => OS.has(a) || OS.has(b) || DS.has(a) || DS.has(b))).length;
        out.push(`Contrats chargés : ${sup.length} ligne(s) de soutien 2022-2026, dont ${touch} touchant ${lab(O)} ou ${lab(D)}, mais aucune sur cette liaison.`);
      }
      return out;
    };

    const supported = [];
    const coveredKeys = new Set();
    for (const r of onmtRoute.filter(x => x.statut === 'soutien')) {
      const ss = seasonsOf(r.period) || ['S', 'W'];
      ss.forEach(s => coveredKeys.add([r.year, r.carrier_code, s].join('|')));
      const dirs = r.routes.filter(([a, b]) => dirOk(a, b));
      const agg = oagFor(r.carrier_code, r.year, seasonsOf(r.period), dirs);
      const c = r.calc;
      const notes = [...c.explain];
      if (r.perimetre === 'multi-routes') notes.unshift(`Montant global pour ${r.routes.length} routes (${r.routes.map(x => x.join('-')).join(', ')}) : non réparti entre les routes.`);
      if (!agg.sources.length) notes.push(oagHasCodes ? 'Contrat sans vol de cette compagnie sur cette route dans les horaires OAG de cette saison (« Absent d’OAG »).' : 'Vols OAG non rapprochables : les exports OAG ne contiennent pas de codes IATA.');
      if (r.carrier_match && r.carrier_match !== 'code') notes.push(`Compagnie rapprochée par ${r.carrier_match}.`);
      supported.push({
        year: r.year, period: r.period.label, route: routeLabel, route_doc: r.routes.map(x => x.join('→')).join(', '), perimetre: r.perimetre,
        carrier_code: r.carrier_code, carrier: carrierName(db, r.carrier_code, r.carrier_name), aid_type: r.aid_type,
        seats_contract: r.seats_contract, unit_contribution: r.unit_contribution,
        flights: agg.flights, seats: agg.seats, oagNote: oagNote(agg), oagAbsent: !agg.sources.length && oagHasCodes && (db.coverage[r.year] || {}).text !== 'Aucune donnée OAG',
        hors: c.hors, horsEur: c.horsEur, cpp: c.cpp, total: c.total,
        currency: r.currency || ND, nature: r.nature, contract_no: r.contract_no, date_start: r.date_start, date_end: r.date_end,
        notes, warnings: c.warnings,
        sources: { onmt: [r], oag: agg.sources },
        sourceText: [r.doc_ref, r.contract_no ? 'contrat ' + r.contract_no : null, fmtSrc(r.src)].filter(Boolean).join(' — ') + (agg.sources.length ? ` ; OAG : ${summarizeSrc(agg.sources)}` : '')
      });
    }

    const others = [];
    const groups = new Map();
    for (const r of oagRecs) {
      const sKeys = r.period.seasons ? r.period.seasons.map(s => s[0]) : ['*'];
      for (const s of sKeys) { const k = [r.period.year, r.carrier_code, s].join('|'); const a = groups.get(k) || []; a.push(r); groups.set(k, a); }
    }
    for (const [k, recs] of groups) {
      const parts = k.split('|'); const year = +parts[0]; const s = parts[parts.length - 1]; const cc = parts.slice(1, -1).join('|');
      if (s === '*' ? (coveredKeys.has([year, cc, 'S'].join('|')) && coveredKeys.has([year, cc, 'W'].join('|'))) : coveredKeys.has(k)) continue;
      const agg = aggregate(recs);
      const absence = onmtRoute.find(r => r.statut === 'absence_confirmee' && r.carrier_code === cc && r.year === year) ||
        db.onmt.find(r => r.statut === 'absence_confirmee' && r.carrier_code === cc && r.year === year && r.routes.length === 0);
      const elsewhere = db.onmt.filter(r => r.statut === 'soutien' && r.carrier_code === cc && r.year === year && !onmtRoute.includes(r));
      const sameRouteOtherSeason = onmtRoute.filter(r => r.statut === 'soutien' && r.carrier_code === cc && r.year === year);
      let status, statusCode; const notes = [];
      if (absence) { status = 'Absence de soutien confirmée'; statusCode = 'absence'; notes.push(`Établie par : ${absence.doc_ref || fmtSrc(absence.src)}.`); }
      else {
        status = 'Aucun soutien identifié dans les fichiers fournis'; statusCode = 'inconnu';
        if (sameRouteOtherSeason.length) notes.push(`Soutien identifié sur cette route pour une autre saison la même année (${Array.from(new Set(sameRouteOtherSeason.map(r => r.period.label))).join(', ')}).`);
        if (elsewhere.length) {
          const routesTxt = Array.from(new Set(elsewhere.map(r => r.routes.map(x => x.join('→')).join(', ') || 'niveau compagnie')));
          notes.push(`Soutien ONMT identifié la même année sur ${routesTxt.length} autre(s) route(s) : ${routesTxt.slice(0, 6).join(' ; ')}${routesTxt.length > 6 ? ' …' : ''}.`);
        }
        const mk = onmtMarket.filter(r => r.statut === 'soutien' && r.carrier_code === cc && r.year === year);
        if (mk.length) notes.push(`Contrat au niveau du marché ${mk[0].market} (${Array.from(new Set(mk.map(r => r.routes.map(x => x.join('→')).join(', ')))).join(' ; ')}) pouvant couvrir cette route : voir « Contrats au niveau d’un marché », montant non réparti.`);
        if (String(cc).startsWith('NOM:')) notes.push('Compagnie sans code : un soutien enregistré sous un autre nom ne peut pas être rattaché.');
        if (!oagHasCodes && db.onmt.length) notes.push('Rapprochement impossible avec les contrats tant que les aéroports OAG ne sont pas reliés aux codes IATA.');
        if (!db.onmtYears.includes(year)) notes.push(`Aucun document ONMT importé ne couvre ${year}.`);
      }
      others.push({
        year, period: s === '*' ? Array.from(agg.periods).join(' + ') : (s + String(year).slice(2)), route: routeLabel, carrier_code: cc,
        carrier: carrierName(db, cc), flights: agg.flights, seats: agg.seats, oagNote: oagNote(agg),
        status, statusCode, notes, sources: { onmt: absence ? [absence] : [], oag: agg.sources },
        sourceText: summarizeSrc(agg.sources) + (absence ? ' ; ' + (absence.doc_ref || fmtSrc(absence.src)) : '')
      });
    }

    const sortFn = (a, b) => a.year - b.year || String(a.period).localeCompare(String(b.period)) || String(a.carrier).localeCompare(String(b.carrier), 'fr');
    supported.sort(sortFn); others.sort(sortFn);

    const tmap = new Map();
    const addT = (y, comp, amt) => { if (!amt || amt.v == null || !amt.cur) return; const k = [y, comp, amt.cur].join('|'); const t = tmap.get(k) || { year: y, component: comp, currency: amt.cur, total: 0, n: 0 }; t.total += amt.v; t.n++; tmap.set(k, t); };
    const incomplete = new Map();
    for (const s of supported) {
      if (s.perimetre !== 'route') continue;
      addT(s.year, 'hors CPP', s.hors);
      addT(s.year, 'total CPP inclus', s.total);
      if (s.total.v == null) incomplete.set(s.year, (incomplete.get(s.year) || 0) + 1);
    }
    const totals = Array.from(tmap.values()).sort((a, b) => a.year - b.year || a.component.localeCompare(b.component) || a.currency.localeCompare(b.currency));
    for (const y of incomplete.keys()) totals.push({ year: y, component: 'total CPP inclus', currency: '', total: null, n: 0, note: `${incomplete.get(y)} ligne(s) sans total CPP inclus (non comptées)` });

    return {
      origin: O, dest: D, both, routeLabel, supported, others, totals, hints: routeHints(),
      coverage: db.coverage, carrierLevel: onmtCarrierLevel, marketLevel: onmtMarket, onmtYears: db.onmtYears, oagHasCodes,
      originLabel: airportLabel(db, O), destLabel: airportLabel(db, D)
    };
  }

  function carrierName(db, cc, fallback) {
    const e = db.carriers.get(cc);
    const name = (e && e.display) || fallback || String(cc).replace(/^NOM:/, '');
    return cc && !String(cc).startsWith('NOM:') && name !== cc ? `${name} (${cc})` : name;
  }

  function summarizeSrc(recs) {
    const by = new Map();
    for (const r of recs) { const k = r.src.file + ' › ' + r.src.sheet; const arr = by.get(k) || []; arr.push(r.src.row); by.set(k, arr); }
    return Array.from(by.entries()).map(([k, rows]) => `${k} › ligne${rows.length > 1 ? 's' : ''} ${compactRows(rows)}`).join(' ; ');
  }
  function compactRows(rows) {
    const u = Array.from(new Set(rows)).sort((a, b) => a - b);
    const out = []; let s = u[0], p = u[0];
    for (let i = 1; i <= u.length; i++) { if (u[i] === p + 1) { p = u[i]; continue; } out.push(s === p ? String(s) : `${s}–${p}`); s = p = u[i]; }
    return out.length > 6 ? out.slice(0, 6).join(', ') + ` … (${u.length} lignes)` : out.join(', ');
  }

  // ------------------------------------------------------------- export
  function amountCell(a) {
    if (!a || a.v == null) return a && a.st === 'non distinguable' ? 'Non distinguable' : a && a.st === 'non renseigné' ? 'Non renseigné' : ND;
    return a.v;
  }
  function exportRows(result) {
    const t1 = result.supported.map(s => ({
      'Année (aéronautique)': s.year, 'Saison': s.period, 'Route analysée': s.route, 'Route du contrat': s.route_doc, 'Périmètre du montant': s.perimetre,
      'Compagnie': s.carrier, 'Type d’aide (fichier)': s.aid_type || '', 'Sièges contractuels': s.seats_contract == null ? ND : s.seats_contract,
      'Vols (OAG)': s.flights == null ? ND : s.flights, 'Sièges (OAG)': s.seats == null ? ND : s.seats, 'Précision OAG': s.oagNote,
      'Contribution unitaire / siège': s.unit_contribution == null ? ND : s.unit_contribution,
      'Contribution ONMT hors CPP': amountCell(s.hors), 'Devise hors CPP': s.hors.cur || '', 'Statut hors CPP': s.hors.st,
      'Hors CPP en € (fichier)': amountCell(s.horsEur), 'Statut hors CPP €': s.horsEur.st,
      'Contribution CPP': amountCell(s.cpp), 'Devise CPP': s.cpp.cur || '', 'Statut CPP': s.cpp.st,
      'Coût au siège CPP inclus': (c => c.v == null ? 'Non disponible' : Math.round(c.v * 100) / 100)(costPerSeat(s)), 'Devise coût au siège': costPerSeat(s).cur || '',
      'Contribution ONMT totale (CPP inclus)': amountCell(s.total), 'Devise total': s.total.cur || '', 'Statut total': s.total.st,
      'Devise du contrat': s.currency, 'Nature du montant': s.nature, 'N° contrat': s.contract_no || '', 'Début': s.date_start || '', 'Fin': s.date_end || '',
      'Explications': [...s.notes, ...s.warnings].join(' '), 'Sources': s.sourceText
    }));
    const t2 = result.others.map(o => ({
      'Année (aéronautique)': o.year, 'Saison / période OAG': o.period, 'Route': o.route, 'Compagnie': o.carrier,
      'Vols (OAG)': o.flights == null ? ND : o.flights, 'Sièges (OAG)': o.seats == null ? ND : o.seats,
      'Précision OAG': o.oagNote, 'Statut du soutien ONMT': o.status, 'Remarques': o.notes.join(' '), 'Sources': o.sourceText
    }));
    return { t1, t2 };
  }

  return {
    YEARS, ND, FIELDS, SHEET_TYPES, norm, num, parsePeriod, parseRoutes, detectHeaderRow, detectWidePeriods, sheetMetadata,
    guessMapping, findHeaderRow, expandAirportKey, costPerSeat, guessSheetType, buildSheet, buildDatabase, computeContribution, analyzeRoute,
    searchAirports, airportLabel, exportRows, fmtSrc, fmtNum, colLetter, undirectedKey, isIata
  };
});
