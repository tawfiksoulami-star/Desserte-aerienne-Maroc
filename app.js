/* Desserte aérienne Maroc — interface. Tout le traitement est local. */
(function () {
  'use strict';
  const C = window.Core, S = window.Store;
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
  const ND = C.ND;

  let files = [];       // fichiers importés (lignes brutes + réglages)
  let db = null;        // base construite
  let result = null;    // dernière analyse
  const filt = { year: '', carrier: '' };
  let settings = { cppEmptyMeansZero: true };

  // ------------------------------------------------------------- utilitaires
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
  function fmt(n) { return n == null ? `<span class="nd">${ND}</span>` : Number(n).toLocaleString('fr-FR', { maximumFractionDigits: 2 }); }
  function fmtAmount(v, status) {
    if (v == null) return `<span class="nd">${status === 'non distinguable' ? 'Non distinguable' : ND}</span>`;
    const tag = status === 'calculé' ? ' <span class="tag" title="Valeur calculée à partir des composantes du document">calc.</span>' : '';
    return fmt(v) + tag;
  }
  function toast(msg, ms = 3500) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), ms); }
  function h(tag, attrs, html) { const e = document.createElement(tag); if (attrs) for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); if (html != null) e.innerHTML = html; return e; }

  // ------------------------------------------------------------- navigation
  function show(view) {
    $$('.view').forEach(v => v.classList.toggle('active', v.id === 'view-' + view));
    $$('nav.bottom a').forEach(a => a.classList.toggle('active', a.dataset.nav === view));
    window.scrollTo(0, 0);
  }
  document.addEventListener('click', e => {
    const a = e.target.closest('[data-nav]');
    if (a) { e.preventDefault(); history.replaceState(null, '', '#' + a.dataset.nav); show(a.dataset.nav); }
  });
  window.addEventListener('hashchange', () => show((location.hash || '#analyse').slice(1)));

  // ------------------------------------------------------------- import
  async function readFile(file) {
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf, { type: 'array', cellDates: true, dense: true });
    const prev = files.find(f => f.name === file.name);
    const sheets = wb.SheetNames.map(name => {
      const ws = wb.Sheets[name];
      const rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null, blankrows: true });
      const rng = XLSX.utils.decode_range(ws['!ref'] || 'A1');
      const old = prev && prev.sheets.find(s => s.name === name);
      return Object.assign(configureSheet(name, rows, old), { rowOffset: rng.s.r, colOffset: rng.s.c });
    });
    // Un seul registre de contrats par classeur : les autres feuilles au même format (extraits, détails de TCD)
    // feraient doublon. On garde « Partenariats » s'il existe, sinon la plus grande ; l'utilisateur peut changer.
    oneRegistry(sheets);
    return { name: file.name, size: file.size, importedAt: new Date().toISOString(), sheets };
  }

  /** Détecte en-tête, type, mapping ; réutilise les réglages précédents si l'en-tête est identique. */
  function configureSheet(name, rows, old) {
    const headerRow = C.detectHeaderRow(rows);
    const headers = (rows[headerRow] || []).map(x => (x == null ? '' : x instanceof Date ? x.toISOString().slice(0, 10) : String(x)));
    if (old && old.manual && JSON.stringify(old.headers) === JSON.stringify(headers)) {
      return Object.assign({}, old, { rows, headers });
    }
    const type = C.guessSheetType(headers, name);
    let mapping = type === 'ignorer' ? {} : C.guessMapping(type, headers);
    if (type !== 'ignorer') {
      const best = C.findHeaderRow(rows, type);
      if (best && best.count > Object.keys(mapping).length) {
        return configureSheet.fix(name, rows, best.row, type);
      }
    }
    let wide = [];
    if (type === 'oag' && mapping.period == null) wide = C.detectWidePeriods(rows[headerRow] || []);
    return { name, rows, headerRow, headers, type, mapping, wide, measure: 'flights' };
  }

  function oneRegistry(sheets) {
    const reg = sheets.filter(s => s.type === 'onmt' && !s.manual);
    if (reg.length < 2) return false; // déjà fait : les autres sont marquées autoIgnored
    const keep = reg.find(s => /partenariat/i.test(s.name)) || reg.reduce((a, b) => (b.rows.length > a.rows.length ? b : a));
    for (const s of reg) if (s !== keep) { s.type = 'ignorer'; s.mapping = {}; s.autoIgnored = `Même format que « ${keep.name} » (extrait probable) : ignorée pour éviter un double comptage.`; }
    return true;
  }

  configureSheet.fix = (name, rows, headerRow, type) => {
    const headers = (rows[headerRow] || []).map(x => (x == null ? '' : x instanceof Date ? x.toISOString().slice(0, 10) : String(x)));
    const mapping = C.guessMapping(type, headers);
    const wide = type === 'oag' && mapping.period == null ? C.detectWidePeriods(rows[headerRow] || []) : [];
    return { name, rows, headerRow, headers, type, mapping, wide, measure: 'flights' };
  };

  async function importFiles(list) {
    const arr = Array.from(list);
    if (!arr.length) return;
    toast(`Lecture de ${arr.length} fichier(s)…`, 60000);
    let ok = 0;
    for (const f of arr) {
      try {
        const rec = await readFile(f);
        files = files.filter(x => x.name !== rec.name).concat(rec);
        await S.putFile(rec);
        ok++;
      } catch (err) {
        console.error(err);
        toast(`Impossible de lire « ${f.name} » : ${err.message || err}`, 8000);
      }
    }
    await S.persist().catch(() => {});
    const hasRef = files.some(f => f.sheets.some(sh => sh.type === 'aeroports' && /correspondance/i.test(sh.name) && sh.rows.length > 1));
    const hasOag = files.some(f => f.sheets.some(sh => sh.type === 'oag'));
    if (hasOag && !hasRef && !importFiles._auto) { importFiles._auto = true; try { await loadRef(); } finally { importFiles._auto = false; } return; }
    rebuild();
    toast(`${ok} fichier(s) intégré(s). Vérifiez le compte rendu.`);
  }

  function rebuild() {
    db = C.buildDatabase(files, settings);
    renderFiles(); renderReport(); renderAnomalies(); renderPrivacy();
    $('#empty-hint').hidden = db.oag.length > 0 || db.onmt.length > 0;
    if (result) runAnalysis(result.origin, result.dest, result.both, true);
  }

  // ---------------------------------------------------- éditeur de feuilles
  function renderFiles() {
    const box = $('#files-list');
    if (!files.length) { box.innerHTML = '<p class="muted">Aucun fichier.</p>'; return; }
    box.innerHTML = '';
    for (const f of files) {
      const card = h('div', { class: 'file' });
      card.appendChild(h('div', { class: 'file-head' }, `<strong>${esc(f.name)}</strong><small>${(f.size / 1024).toFixed(0)} Ko · importé le ${new Date(f.importedAt).toLocaleString('fr-FR')}</small>`));
      const del = h('button', { class: 'link danger-text', type: 'button' }, 'Retirer');
      del.addEventListener('click', async () => { files = files.filter(x => x !== f); await S.deleteFile(f.name); rebuild(); });
      card.firstChild.appendChild(del);
      f.sheets.forEach(sh => card.appendChild(sheetEditor(f, sh)));
      box.appendChild(card);
    }
  }

  function sheetEditor(f, sh) {
    const d = h('details', { class: 'sheet' });
    const nb = sh.rows.length - sh.headerRow - 1;
    d.appendChild(h('summary', null, `Feuille « ${esc(sh.name)} » · <em>${esc(C.SHEET_TYPES[sh.type])}</em> · ${nb} ligne(s)`));
    if (sh.autoIgnored) d.appendChild(h('p', { class: 'small muted' }, esc(sh.autoIgnored)));
    const body = h('div', { class: 'sheet-body' });
    const typeSel = h('select');
    for (const [k, v] of Object.entries(C.SHEET_TYPES)) typeSel.appendChild(h('option', Object.assign({ value: k }, k === sh.type ? { selected: '' } : {}), esc(v)));
    const hdr = h('input', { type: 'number', min: '1', value: String(sh.headerRow + 1 + (sh.rowOffset || 0)) }); // numéro de ligne Excel
    body.appendChild(labelWrap('Type de feuille', typeSel));
    body.appendChild(labelWrap('Ligne d’en-tête', hdr));
    const mapBox = h('div', { class: 'mapping' });
    body.appendChild(mapBox);

    const draw = () => {
      mapBox.innerHTML = '';
      const t = typeSel.value;
      let hr = Math.max(0, (+hdr.value || 1) - 1 - (sh.rowOffset || 0));
      if (t === 'ignorer') { mapBox.innerHTML = '<p class="muted small">Feuille ignorée.</p>'; return; }
      const fields = C.FIELDS[t];
      const hdrOf = r => (sh.rows[r] || []).map(x => (x == null ? '' : x instanceof Date ? x.toISOString().slice(0, 10) : String(x)));
      let headers = hdrOf(hr);
      let guess = (t === sh.type && hr === sh.headerRow && Object.keys(sh.mapping || {}).length) ? sh.mapping : C.guessMapping(t, headers);
      // Ligne choisie sans en-têtes reconnus : on cherche la vraie ligne d'en-tête automatiquement.
      if (Object.keys(guess).length < 3) {
        const best = C.findHeaderRow(sh.rows, t);
        if (best && best.row !== hr && best.count > Object.keys(guess).length) {
          mapBox.appendChild(h('p', { class: 'warn-box small' }, `Aucune colonne reconnue en ligne ${hr + 1 + (sh.rowOffset || 0)} : les en-têtes ont été trouvés en ligne ${best.row + 1 + (sh.rowOffset || 0)}, utilisée à la place.`));
          hr = best.row; hdr.value = String(hr + 1 + (sh.rowOffset || 0));
          headers = hdrOf(hr); guess = C.guessMapping(t, headers);
        }
      }
      for (const [key, def] of Object.entries(fields)) {
        const sel = h('select', { 'data-key': key });
        sel.appendChild(h('option', { value: '' }, '— non disponible —'));
        headers.forEach((hd, i) => { if (hd !== '') sel.appendChild(h('option', Object.assign({ value: String(i) }, guess[key] === i ? { selected: '' } : {}), `${C.colLetter(i + (sh.colOffset || 0))} · ${esc(hd)}`)); });
        mapBox.appendChild(labelWrap(def.label, sel));
      }
      if (t === 'oag') {
        const wide = C.detectWidePeriods(sh.rows[hr] || []);
        if (wide.length) {
          const ms = h('select', { 'data-key': '__measure' });
          ms.appendChild(h('option', Object.assign({ value: 'flights' }, sh.measure === 'flights' ? { selected: '' } : {}), 'Nombre de vols'));
          ms.appendChild(h('option', Object.assign({ value: 'seats' }, sh.measure === 'seats' ? { selected: '' } : {}), 'Sièges'));
          mapBox.appendChild(h('p', { class: 'small' }, `Format large détecté : ${wide.length} colonnes de période (${esc(wide.slice(0, 4).map(w => w.period.label).join(', '))}…). Utilisé si aucune colonne « Période » n’est choisie.`));
          mapBox.appendChild(labelWrap('Les valeurs des colonnes de période sont (sauf colonne « Mesure »)', ms));
        }
      }
      const preview = h('div', { class: 'table-wrap preview' });
      const rows = sh.rows.slice(hr, hr + 4);
      preview.innerHTML = '<table>' + rows.map((r, i) => '<tr>' + (r || []).slice(0, 14).map(c => `<${i ? 'td' : 'th'}>${esc(c instanceof Date ? c.toISOString().slice(0, 10) : c)}</${i ? 'td' : 'th'}>`).join('') + '</tr>').join('') + '</table>';
      mapBox.appendChild(h('p', { class: 'small muted' }, 'Aperçu :'));
      mapBox.appendChild(preview);
    };
    typeSel.addEventListener('change', draw);
    hdr.addEventListener('change', draw);
    draw();

    const apply = h('button', { type: 'button', class: 'primary small-btn' }, 'Appliquer');
    apply.addEventListener('click', async () => {
      sh.type = typeSel.value; sh.manual = true; delete sh.autoIgnored;
      sh.headerRow = Math.max(0, (+hdr.value || 1) - 1 - (sh.rowOffset || 0));
      sh.headers = (sh.rows[sh.headerRow] || []).map(x => (x == null ? '' : x instanceof Date ? x.toISOString().slice(0, 10) : String(x)));
      sh.mapping = {};
      $$('select[data-key]', mapBox).forEach(s => {
        if (s.dataset.key === '__measure') sh.measure = s.value;
        else if (s.value !== '') sh.mapping[s.dataset.key] = +s.value;
      });
      sh.wide = sh.type === 'oag' && sh.mapping.period == null ? C.detectWidePeriods(sh.rows[sh.headerRow] || []) : [];
      await S.putFile(f);
      rebuild();
      toast('Réglages appliqués.');
    });
    body.appendChild(apply);
    d.appendChild(body);
    return d;
  }
  function labelWrap(text, el) { const l = h('label', { class: 'map-field' }); l.appendChild(h('span', null, esc(text))); l.appendChild(el); return l; }

  // ------------------------------------------------------- compte rendu
  function renderReport() {
    const box = $('#report');
    if (!db.reports.length) { box.innerHTML = '<p class="muted">Aucune feuille intégrée.</p>'; return; }
    const tot = { oag: db.oag.length, onmt: db.onmt.length, ap: db.airports.size, cc: db.carriers.size };
    let html = `<p><strong>${tot.oag.toLocaleString('fr-FR')}</strong> enregistrements OAG retenus · <strong>${tot.onmt}</strong> lignes ONMT retenues · ${tot.ap} aéroports · ${tot.cc} compagnies.</p>`;
    html += '<h4>Couverture OAG par année</h4><ul class="small">' + C.YEARS.map(y => `<li><strong>${y}</strong> : ${esc(db.coverage[y].text)}${db.coverage[y].partial && db.coverage[y].text !== 'Aucune donnée OAG' ? ' — <em>partielle</em>' : ''}${db.coverage[y].kinds.length ? ' · ' + esc(db.coverage[y].kinds.join(', ')) : ''}</li>`).join('') + '</ul>';
    html += `<p class="small">Années couvertes par le registre ONMT : ${db.onmtYears.length ? esc(db.onmtYears.join(', ')) : '<span class="nd">aucune</span>'}.</p>`;
    html += '<div class="table-wrap"><table><thead><tr><th>Fichier › feuille</th><th>Type</th><th>Lues</th><th>Retenues</th><th>Ignorées</th><th>Périodes</th></tr></thead><tbody>';
    for (const r of db.reports) {
      const ign = r.ignored.length ? `<details><summary>${r.ignored.length}</summary><ul class="small">${r.ignored.slice(0, 50).map(i => `<li>Ligne ${i.row} : ${esc(i.reason)}</li>`).join('')}${r.ignored.length > 50 ? `<li>… ${r.ignored.length - 50} autres</li>` : ''}</ul></details>` : '0';
      const per = r.periods.length > 6 ? `${esc(r.periods.slice(0, 3).join(', '))} … ${esc(r.periods.slice(-2).join(', '))} (${r.periods.length})` : esc(r.periods.join(', '));
      html += `<tr><td>${esc(r.file)} › ${esc(r.sheet)}${r.meta && r.meta.length ? `<details><summary>En-tête du fichier</summary><ul class="small">${r.meta.map(m => `<li>${esc(m)}</li>`).join('')}</ul></details>` : ''}${r.notes.length ? `<details><summary class="warn">${r.notes.length} remarque(s)</summary><ul class="small">${r.notes.slice(0, 50).map(n => `<li>${esc(n)}</li>`).join('')}</ul></details>` : ''}</td><td>${esc(C.SHEET_TYPES[r.type])}</td><td>${r.read}</td><td>${r.kept}</td><td>${ign}</td><td class="small">${per}</td></tr>`;
    }
    html += '</tbody></table></div>';
    box.innerHTML = html;
  }

  function renderAnomalies() {
    const cats = Array.from(new Set(db.anomalies.map(a => a.category))).sort();
    const sel = $('#anom-filter'); const cur = sel.value;
    sel.innerHTML = '<option value="">Toutes les catégories</option>' + cats.map(c => `<option${c === cur ? ' selected' : ''}>${esc(c)}</option>`).join('');
    const list = db.anomalies.filter(a => !sel.value || a.category === sel.value);
    $('#anom-count').textContent = db.anomalies.length || '';
    $('#anomalies').innerHTML = list.length ? '<ul class="anoms">' + list.slice(0, 500).map(a => `<li><span class="tag">${esc(a.category)}</span> ${esc(a.message)}${a.src ? ` <small class="muted">(${esc(C.fmtSrc(a.src))})</small>` : ''}</li>`).join('') + (list.length > 500 ? `<li>… ${list.length - 500} autres (voir l’export Excel)</li>` : '') + '</ul>' : '<p class="muted">Aucune.</p>';
  }
  $('#anom-filter').addEventListener('change', renderAnomalies);

  function renderPrivacy() {
    const items = [];
    items.push(`Fichiers stockés sur cet appareil : ${files.length}`);
    items.push('Envoi de données vers un serveur : aucun (traitement 100 % local)');
    items.push('Service hors ligne : ' + ('serviceWorker' in navigator ? (navigator.serviceWorker.controller ? 'actif' : 'en cours d’activation') : 'non pris en charge par ce navigateur'));
    if (navigator.storage && navigator.storage.persisted) navigator.storage.persisted().then(p => { const li = $('#privacy-status li[data-k="persist"]'); if (li) li.textContent = 'Stockage persistant : ' + (p ? 'accordé' : 'non accordé (le navigateur peut effacer les données si l’espace manque)'); });
    $('#privacy-status').innerHTML = items.map(i => `<li>${esc(i)}</li>`).join('') + '<li data-k="persist">Stockage persistant : …</li>';
  }

  // ------------------------------------------------------ autocomplétion
  function setupAC(input, list) {
    let items = [], idx = -1;
    const close = () => { list.hidden = true; idx = -1; };
    const pick = a => { input.value = C.airportLabel(db, a.key); input.dataset.code = a.key; close(); };
    const draw = () => {
      if (!db) return;
      items = C.searchAirports(db, input.value, 12);
      list.innerHTML = items.map((a, i) => `<li role="option" data-i="${i}"${i === idx ? ' aria-selected="true"' : ''}><strong>${esc(a.group ? '★' : (a.code || '—'))}</strong> ${esc(a.name || '')}${a.city ? ` <small>${esc(a.city)}${a.country ? ', ' + esc(a.country) : ''}</small>` : ''}</li>`).join('') || '<li class="muted">Aucun aéroport correspondant dans les données importées</li>';
      list.hidden = false;
    };
    input.addEventListener('input', () => { delete input.dataset.code; idx = -1; draw(); });
    input.addEventListener('focus', draw);
    input.addEventListener('keydown', e => {
      if (list.hidden) return;
      if (e.key === 'ArrowDown') { idx = Math.min(items.length - 1, idx + 1); draw(); e.preventDefault(); }
      else if (e.key === 'ArrowUp') { idx = Math.max(0, idx - 1); draw(); e.preventDefault(); }
      else if (e.key === 'Enter' && idx >= 0) { pick(items[idx]); e.preventDefault(); }
      else if (e.key === 'Escape') close();
    });
    list.addEventListener('mousedown', e => { const li = e.target.closest('li[data-i]'); if (li) { e.preventDefault(); pick(items[+li.dataset.i]); } });
    input.addEventListener('blur', () => setTimeout(close, 150));
  }
  setupAC($('#origin'), $('#origin-list'));
  setupAC($('#dest'), $('#dest-list'));

  function resolveAirport(input) {
    if (input.dataset.code) return input.dataset.code;
    const v = input.value.trim();
    if (/^[A-Za-z]{3}$/.test(v) && db.airports.has(v.toUpperCase())) return v.toUpperCase();
    const m = C.searchAirports(db, v, 2);
    if (m.length === 1) return m[0].key;
    return null;
  }

  $('#swap').addEventListener('click', () => {
    const o = $('#origin'), d = $('#dest');
    [o.value, d.value] = [d.value, o.value];
    const oc = o.dataset.code, dc = d.dataset.code;
    if (dc) o.dataset.code = dc; else delete o.dataset.code;
    if (oc) d.dataset.code = oc; else delete d.dataset.code;
    if (result) $('#route-form').requestSubmit();
  });

  $('#route-form').addEventListener('submit', e => {
    e.preventDefault();
    if (!db || (!db.oag.length && !db.onmt.length)) { toast('Importez d’abord les fichiers (onglet Données).'); return; }
    const o = resolveAirport($('#origin')), d = resolveAirport($('#dest'));
    if (!o || !d) { toast('Choisissez chaque aéroport dans la liste (plusieurs aéroports peuvent correspondre à une même ville).', 6000); return; }
    if (o === d) { toast('Origine et destination identiques.'); return; }
    runAnalysis(o, d, $('#both').checked);
  });

  // ------------------------------------------------------------ analyse
  function runAnalysis(o, d, both, keepFilters) {
    result = C.analyzeRoute(db, { origin: o, dest: d, bothDirections: both });
    // Aucun contrat sur l'aéroport choisi mais un contrat sur un autre aéroport de la même ville
    // (ex. JFK choisi, contrat sur Newark) : on élargit automatiquement à toute la ville.
    let widened = '';
    if (!result.supported.length) {
      const grp = k => { const a = db.airports.get(k); if (!a || !a.city || String(k).startsWith('G:')) return k; const g = 'G:' + a.city + ' | ' + (a.country || ''); return C.expandAirportKey(db, g).length > 1 ? g : k; };
      const o2 = grp(o), d2 = grp(d);
      if (o2 !== o || d2 !== d) {
        const r2 = C.analyzeRoute(db, { origin: o2, dest: d2, bothDirections: both });
        if (r2.supported.length) {
          widened = `Aucun contrat sur ${C.airportLabel(db, o)} → ${C.airportLabel(db, d)} ; contrat(s) trouvé(s) sur un autre aéroport de la même ville : résultats affichés pour ${r2.routeLabel}.`;
          result = r2; o = o2; d = d2;
        }
      }
    }
    result.widened = widened;
    if (!keepFilters) { filt.year = ''; filt.carrier = ''; }
    $('#results').hidden = false;
    $('#res-title').textContent = result.routeLabel;
    $('#link-warning').hidden = result.oagHasCodes || !db.oag.length;
    $('#res-sub').innerHTML = `${esc(result.originLabel)} ${both ? '⇄' : '→'} ${esc(result.destLabel)}<br>${both ? 'Les deux sens sont <strong>cumulés</strong> pour les vols et sièges.' : 'Sens <strong>unique</strong> : seuls les vols de ' + esc(String(o).replace(/^[NG]:/, '').replace(/ \| .*$/, '')) + ' vers ' + esc(String(d).replace(/^[NG]:/, '').replace(/ \| .*$/, '')) + ' sont comptés.'} Liaison directe uniquement.`;
    $('#coverage-list').innerHTML = C.YEARS.map(y => `<li><strong>${y}</strong> : ${esc(result.coverage[y].text)}${result.coverage[y].partial && result.coverage[y].text !== 'Aucune donnée OAG' ? ' — <em>année partielle</em>' : ''}</li>`).join('') +
      `<li>Registre ONMT : ${result.onmtYears.length ? 'années ' + esc(result.onmtYears.join(', ')) : 'aucune année'}</li>`;
    // filtres
    $('#year-chips').innerHTML = ['', ...C.YEARS].map(y => `<button type="button" class="chip${String(filt.year) === String(y) ? ' on' : ''}" data-year="${y}">${y || 'Toutes'}</button>`).join('');
    const carriers = Array.from(new Map([...result.supported, ...result.others].map(r => [r.carrier_code, r.carrier])).entries()).sort((a, b) => a[1].localeCompare(b[1], 'fr'));
    $('#carrier-filter').innerHTML = '<option value="">Toutes les compagnies</option>' + carriers.map(([c, n]) => `<option value="${esc(c)}"${filt.carrier === c ? ' selected' : ''}>${esc(n)}</option>`).join('');
    renderTables();
    if (!keepFilters) $('#results').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  $('#year-chips').addEventListener('click', e => { const b = e.target.closest('[data-year]'); if (!b) return; filt.year = b.dataset.year; $$('.chip', $('#year-chips')).forEach(c => c.classList.toggle('on', c === b)); renderTables(); });
  $('#carrier-filter').addEventListener('change', e => { filt.carrier = e.target.value; renderTables(); });

  const pass = r => (!filt.year || String(r.year) === filt.year) && (!filt.carrier || r.carrier_code === filt.carrier);

  function amt(a) {
    if (!a || a.v == null) {
      const lab = !a ? ND : a.st === 'non distinguable' ? 'Non distinguable' : a.st === 'non renseigné' ? 'Non renseigné' : ND;
      return `<span class="nd">${lab}</span>`;
    }
    const tag = a.st === 'calculé' ? ' <span class="tag" title="Calculé à partir des colonnes du document">calc.</span>'
      : a.st.startsWith('converti') ? ' <span class="tag" title="Conversion faite dans le fichier source">conv.</span>'
      : a.st.startsWith('nul') ? ' <span class="tag" title="Cellule CPP vide : pas de campagne publi-promotionnelle">vide = 0</span>' : '';
    return `${fmt(a.v)} ${esc(a.cur || '')}${tag}`;
  }
  const PERIM = { 'multi-routes': 'plusieurs routes', 'marché': 'marché', 'global': 'global' };

  function renderTables() {
    const s = result.supported.filter(pass), o = result.others.filter(pass);
    const yearsShown = filt.year ? [+filt.year] : C.YEARS;

    let t1 = '<thead><tr><th>Année · saison</th><th>Compagnie</th><th>Sièges contrat</th><th>Vols OAG</th><th>Sièges OAG</th><th>ONMT hors CPP</th><th>Hors CPP en €</th><th>CPP</th><th>Total CPP inclus</th><th>Nature</th><th>Sources</th></tr></thead><tbody>';
    for (const y of yearsShown) {
      const rows = s.filter(r => r.year === y);
      if (!rows.length) { t1 += `<tr class="empty"><td>${y}</td><td colspan="10" class="muted">Aucune contribution ONMT identifiée pour cette route dans les fichiers fournis${result.onmtYears.includes(y) ? '' : ' (aucun document ONMT importé pour ' + y + ')'}.</td></tr>`; continue; }
      rows.forEach(r => {
        const i = result.supported.indexOf(r);
        const flags = (PERIM[r.perimetre] ? `<span class="tag warn" title="Montant couvrant plusieurs routes, non réparti">${PERIM[r.perimetre]}</span>` : '') + (r.aid_type ? `<span class="tag" title="${esc(r.aid_type)}">${esc(r.aid_type.split(' ')[0])}</span>` : '') + (r.warnings.length ? '<span class="tag warn">à vérifier</span>' : '');
        t1 += `<tr data-t="1" data-i="${i}" tabindex="0"><td>${r.year}<br><small>${esc(r.period)}</small></td><td>${esc(r.carrier)}${result.both ? `<br><small class="muted">${esc(r.route_doc)}</small>` : ''}${flags ? '<br>' + flags : ''}</td><td class="num">${fmt(r.seats_contract)}</td>${r.oagAbsent ? '<td colspan="2" class="nd" title="La compagnie n’a aucun vol programmé sur cette route dans OAG pour cette saison">Absent d’OAG</td>' : `<td class="num">${fmt(r.flights)}</td><td class="num">${fmt(r.seats)}${r.oagNote ? `<br><small class="muted">${esc(r.oagNote)}</small>` : ''}</td>`}<td class="num">${amt(r.hors)}</td><td class="num">${amt(r.horsEur)}</td><td class="num">${amt(r.cpp)}</td><td class="num"><strong>${amt(r.total)}</strong></td><td class="small">${esc(r.nature)}</td><td><button class="link" type="button">Voir</button></td></tr>`;
      });
    }
    $('#t1').innerHTML = t1 + '</tbody>';
    const hb = $('#t1-hints'); const hs = result.hints || [];
    const hs2 = (result.widened ? [result.widened] : []).concat(hs);
    hb.hidden = !hs2.length; hb.innerHTML = hs2.map(x => esc(x)).join('<br>');
    const tots = result.totals.filter(t => !filt.year || String(t.year) === filt.year);
    $('#t1-totals').innerHTML = tots.length && !filt.carrier ? '<p class="small"><strong>Sous-totaux par année</strong> (montants « route » uniquement ; montants multi-routes ou marché exclus ; une ligne par devise, sans conversion) :</p><ul class="small">' + tots.map(t => `<li>${t.year} · ${esc(t.component)} : ${t.total == null ? '' : fmt(t.total) + ' ' + esc(t.currency)}${t.note ? ' <em>' + esc(t.note) + '</em>' : ''}</li>`).join('') + '</ul>' : '';

    let t2 = '<thead><tr><th>Année · saison</th><th>Compagnie</th><th>Vols OAG</th><th>Sièges OAG</th><th>Statut du soutien ONMT</th><th>Sources</th></tr></thead><tbody>';
    for (const y of yearsShown) {
      const rows = o.filter(r => r.year === y);
      if (!rows.length) { t2 += `<tr class="empty"><td>${y}</td><td colspan="5" class="muted">${result.coverage[y].text === 'Aucune donnée OAG' ? 'Aucune donnée OAG pour cette année.' : 'Aucune autre compagnie sur cette route dans les données OAG.'}</td></tr>`; continue; }
      rows.forEach(r => {
        const i = result.others.indexOf(r);
        t2 += `<tr data-t="2" data-i="${i}" tabindex="0"><td>${r.year}<br><small>${esc(r.period)}</small></td><td>${esc(r.carrier)}</td><td class="num">${fmt(r.flights)}</td><td class="num">${fmt(r.seats)}${r.oagNote ? `<br><small class="muted">${esc(r.oagNote)}</small>` : ''}</td><td><span class="status ${r.statusCode}">${esc(r.status)}</span>${r.notes.length ? `<br><small class="muted">${esc(r.notes.join(' '))}</small>` : ''}</td><td><button class="link" type="button">Voir</button></td></tr>`;
      });
    }
    $('#t2').innerHTML = t2 + '</tbody>';

    const present = new Set([...result.supported, ...result.others].map(x => x.carrier_code));
    const cl = [...result.marketLevel, ...result.carrierLevel].filter(r => r.statut === 'soutien' && (!filt.year || String(r.year) === filt.year) && (!filt.carrier || r.carrier_code === filt.carrier) && (r.perimetre === 'marché' || present.has(r.carrier_code)));
    $('#carrier-level-card').hidden = !cl.length;
    $('#t3').innerHTML = '<thead><tr><th>Année · saison</th><th>Compagnie</th><th>Périmètre</th><th>Sièges contrat</th><th>Montant hors CPP</th><th>Total CPP inclus</th><th>Source</th></tr></thead><tbody>' +
      cl.sort((a, b) => a.year - b.year || String(a.period.label).localeCompare(b.period.label)).map(r => `<tr><td>${r.year}<br><small>${esc(r.period.label)}</small></td><td>${esc(r.carrier_name || r.carrier_code)}</td><td>${r.perimetre === 'marché' ? 'Marché ' + esc(r.market) + ' : ' + esc(r.routes.map(x => x.join('→')).join(', ')) : 'Compagnie (sans route)'}</td><td class="num">${fmt(r.seats_contract)}</td><td class="num">${amt(r.calc.hors)}</td><td class="num">${amt(r.calc.total)}</td><td class="small">${esc([r.doc_ref, r.contract_no].filter(Boolean).join(' · '))} ${esc(C.fmtSrc(r.src))}</td></tr>`).join('') + '</tbody>';
  }

  // ---------------------------------------------------- détail des sources
  function openDetail(t, i) {
    const r = t === '1' ? result.supported[i] : result.others[i];
    let html = `<p><strong>${esc(r.carrier)}</strong> · ${esc(r.route)} · ${r.year} · ${esc(r.period)}</p>`;
    if (t === '1') {
      const row = (k, v) => `<tr><th>${k}</th><td>${v}</td></tr>`;
      html += '<table class="kv">' +
        row('Route du contrat', esc(r.route_doc) + ` <small>(${esc(r.perimetre)})</small>`) +
        (r.aid_type ? row('Type d’aide (code du fichier)', esc(r.aid_type)) : '') +
        row('Sièges contractuels', fmt(r.seats_contract)) +
        row('Contribution unitaire / siège', r.unit_contribution == null ? fmt(null) : fmt(r.unit_contribution) + ' ' + esc(r.currency)) +
        row('Hors CPP (devise du contrat)', amt(r.hors) + ` <small>(${esc(r.hors.st)})</small>`) +
        row('Hors CPP en €', amt(r.horsEur) + ` <small>(${esc(r.horsEur.st)})</small>`) +
        row('CPP', amt(r.cpp) + ` <small>(${esc(r.cpp.st)})</small>`) +
        row('Total CPP inclus', amt(r.total) + ` <small>(${esc(r.total.st)})</small>`) +
        row('Nature', esc(r.nature)) +
        (r.contract_no ? row('N° de contrat', esc(r.contract_no)) : '') +
        (r.date_start || r.date_end ? row('Période du contrat', esc((r.date_start || '?') + ' → ' + (r.date_end || '?'))) : '') +
        '</table>';
    } else {
      html += `<p>Statut : <span class="status ${r.statusCode}">${esc(r.status)}</span></p>`;
    }
    const notes = [...(r.notes || []), ...(r.warnings || [])];
    if (notes.length) html += '<h3>Explications</h3><ul>' + notes.map(n => `<li>${esc(n)}</li>`).join('') + '</ul>';
    if (r.sources.onmt.length) {
      html += '<h3>Source ONMT</h3>';
      for (const s of r.sources.onmt) {
        html += `<p class="small">${s.doc_ref ? `<strong>${esc(s.doc_ref)}</strong><br>` : ''}${esc(C.fmtSrc(s.src))}${s.carrier_match && s.carrier_match !== 'code' ? ` · compagnie rapprochée par ${esc(s.carrier_match)}` : ''}</p>`;
        html += '<table class="kv small">' + Object.entries(s.raw).map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join('') + '</table>';
      }
    }
    if (r.sources.oag.length) {
      html += `<h3>Sources OAG (${r.sources.oag.length} enregistrement(s))</h3><div class="table-wrap"><table class="small"><thead><tr><th>Période</th><th>Sens</th><th>Vols</th><th>Sièges</th><th>Type</th><th>Fichier › feuille › ligne</th></tr></thead><tbody>` +
        r.sources.oag.slice(0, 300).map(o => `<tr><td>${esc(o.period.label)}</td><td>${esc(o.origin)}→${esc(o.dest)}</td><td class="num">${fmt(o.flights)}</td><td class="num">${fmt(o.seats)}</td><td>${esc(o.data_kind)}</td><td>${esc(C.fmtSrc(o.src))}</td></tr>`).join('') +
        (r.sources.oag.length > 300 ? `<tr><td colspan="6">… ${r.sources.oag.length - 300} autres (voir l’export Excel)</td></tr>` : '') + '</tbody></table></div>';
    } else html += '<p class="muted">Aucune donnée OAG pour cette ligne.</p>';
    $('#detail-body').innerHTML = html;
    $('#detail').showModal();
  }
  ['#t1', '#t2'].forEach(sel => {
    $(sel).addEventListener('click', e => { const tr = e.target.closest('tr[data-i]'); if (tr) openDetail(tr.dataset.t, +tr.dataset.i); });
    $(sel).addEventListener('keydown', e => { if (e.key === 'Enter') { const tr = e.target.closest('tr[data-i]'); if (tr) openDetail(tr.dataset.t, +tr.dataset.i); } });
  });

  // ------------------------------------------------------------- export
  $('#export').addEventListener('click', () => {
    if (!result) return;
    const sub = Object.assign({}, result, { supported: result.supported.filter(pass), others: result.others.filter(pass) });
    const { t1, t2 } = C.exportRows(sub);
    const wb = XLSX.utils.book_new();
    const add = (rows, name, empty) => XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows.length ? rows : [{ Information: empty }]), name);
    add(t1, 'Compagnies soutenues ONMT', 'Aucune contribution identifiée');
    add(t2, 'Autres compagnies', 'Aucune autre compagnie');
    const src = [];
    sub.supported.forEach(s => s.sources.oag.forEach(o => src.push({ Tableau: 1, Année: s.year, Compagnie: s.carrier, Période: o.period.label, Sens: `${o.origin}-${o.dest}`, Vols: o.flights == null ? ND : o.flights, Sièges: o.seats == null ? ND : o.seats, Type: o.data_kind, Fichier: o.src.file, Feuille: o.src.sheet, Ligne: o.src.row, Colonne: o.src.col || '' })));
    sub.others.forEach(s => s.sources.oag.forEach(o => src.push({ Tableau: 2, Année: s.year, Compagnie: s.carrier, Période: o.period.label, Sens: `${o.origin}-${o.dest}`, Vols: o.flights == null ? ND : o.flights, Sièges: o.seats == null ? ND : o.seats, Type: o.data_kind, Fichier: o.src.file, Feuille: o.src.sheet, Ligne: o.src.row, Colonne: o.src.col || '' })));
    sub.supported.forEach(s => s.sources.onmt.forEach(o => src.push({ Tableau: 1, Année: s.year, Compagnie: s.carrier, Période: o.period.label, Sens: o.routes.map(x => x.join('-')).join(', '), Référence: o.doc_ref || '', Fichier: o.src.file, Feuille: o.src.sheet, Ligne: o.src.row })));
    add(src, 'Sources', 'Aucune');
    add([...result.marketLevel, ...result.carrierLevel].filter(r => r.statut === 'soutien').map(r => ({ Année: r.year, Saison: r.period.label, Compagnie: r.carrier_name || r.carrier_code, Périmètre: r.perimetre === 'marché' ? 'Marché ' + r.market : 'Compagnie', Routes: r.routes.map(x => x.join('-')).join(', '), 'Sièges contractuels': r.seats_contract == null ? ND : r.seats_contract, 'Hors CPP': r.calc.hors.v == null ? ND : r.calc.hors.v, Devise: r.calc.hors.cur || '', 'Total CPP inclus': r.calc.total.v == null ? ND : r.calc.total.v, 'Devise total': r.calc.total.cur || '', Fichier: r.src.file, Feuille: r.src.sheet, Ligne: r.src.row })), 'Marché ou sans route', 'Aucun');
    add(db.anomalies.map(a => ({ Catégorie: a.category, Message: a.message, Source: C.fmtSrc(a.src) })), 'Anomalies', 'Aucune');
    add([
      { Paramètre: 'Route', Valeur: result.routeLabel },
      { Paramètre: 'Origine', Valeur: result.originLabel },
      { Paramètre: 'Destination', Valeur: result.destLabel },
      { Paramètre: 'Sens', Valeur: result.both ? 'Deux sens cumulés' : 'Sens unique' },
      { Paramètre: 'Filtre année', Valeur: filt.year || 'Toutes' },
      { Paramètre: 'Filtre compagnie', Valeur: filt.carrier || 'Toutes' },
      { Paramètre: 'Date de l’export', Valeur: new Date().toLocaleString('fr-FR') },
      { Paramètre: 'Fichiers', Valeur: files.map(f => f.name).join(' ; ') },
      ...C.YEARS.map(y => ({ Paramètre: `Couverture OAG ${y}`, Valeur: result.coverage[y].text })),
      { Paramètre: 'Confidentialité', Valeur: 'Document contenant des montants ONMT : diffusion restreinte.' }
    ], 'Paramètres', '');
    XLSX.writeFile(wb, `desserte_${result.origin}-${result.dest}${result.both ? '_2sens' : ''}.xlsx`);
  });

  // ------------------------------------------------- modèle de registre
  $('#template').addEventListener('click', () => {
    const wb = XLSX.utils.book_new();
    const headers = ['Compagnie', 'Code compagnie', 'Routes', 'Périmètre', 'Année', 'Montant hors CPP', 'Montant CPP', 'Montant total', 'CPP inclus', 'Devise', 'Nature', 'Statut', 'Source', 'Commentaire'];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([headers]), 'Registre ONMT');
    const help = [
      ['Colonne', 'Contenu attendu'],
      ['Compagnie', 'Nom tel qu’il figure dans le document'],
      ['Code compagnie', 'Code IATA (2 caractères) si connu ; sinon laisser vide (rapprochement par nom, signalé)'],
      ['Routes', 'Une ou plusieurs routes en codes IATA : « CDG-RAK » ou « CDG-RAK; ORY-RAK ». Vide = niveau compagnie'],
      ['Périmètre', 'route / plusieurs routes / global (déduit des routes si vide)'],
      ['Année', 'Année (2024) ou saison IATA (S24, W24) telle qu’indiquée dans le document'],
      ['Montant hors CPP', 'Uniquement si le document le distingue'],
      ['Montant CPP', 'Uniquement si le document le distingue'],
      ['Montant total', 'Montant tel qu’indiqué dans le document'],
      ['CPP inclus', 'oui = le montant total inclut les CPP ; non = il les exclut ; vide = non précisé'],
      ['Devise', 'MAD, EUR, USD… (jamais de conversion)'],
      ['Nature', 'prévu / contractualisé / engagé / versé'],
      ['Statut', 'Soutien, ou « Absence de soutien » si un document l’établit explicitement'],
      ['Source', 'Nom du document et page (ex. « Convention X, p. 4 »)'],
      ['Commentaire', 'Libre']
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(help), 'Mode d’emploi');
    XLSX.writeFile(wb, 'modele_registre_ONMT.xlsx');
  });

  $('#cpp-zero').addEventListener('change', async e => {
    settings.cppEmptyMeansZero = e.target.checked;
    await S.setSetting('options', settings);
    rebuild();
    toast(settings.cppEmptyMeansZero ? 'CPP vide = 0 : totaux CPP inclus calculés.' : 'CPP vide = non renseigné : totaux CPP inclus non disponibles.');
  });
  async function loadRef() {
    // La table est intégrée au code (referentiels/correspondance.js) : certains réseaux filtrent le
    // téléchargement des fichiers .xlsx et renvoyaient un fichier vide.
    try {
      const ref = window.REF_CORRESPONDANCE;
      if (!ref) throw new Error('table absente');
      const wb = XLSX.utils.book_new();
      for (const [name, aoa] of Object.entries(ref)) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), name);
      const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
      await importFiles([new File([buf], 'correspondance_proposee_A_VALIDER.xlsx')]);
      toast('Correspondance OAG ↔ codes IATA chargée (à valider).');
    } catch (err) { toast('Table de correspondance introuvable : ' + (err.message || err), 6000); rebuild(); }
  }
  $('#load-ref').addEventListener('click', loadRef);

  // ------------------------------------------------------------- divers
  const fileInput = $('#file-input');
  fileInput.addEventListener('change', () => { importFiles(fileInput.files); fileInput.value = ''; });
  const drop = $('#drop');
  ['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', e => importFiles(e.dataTransfer.files));

  $('#wipe').addEventListener('click', async () => {
    if (!confirm('Effacer définitivement tous les fichiers et réglages de cet appareil ?')) return;
    await S.wipe();
    if (window.caches) { const ks = await caches.keys(); await Promise.all(ks.filter(k => k.startsWith('desserte-data')).map(k => caches.delete(k))); }
    files = []; result = null; $('#results').hidden = true; rebuild(); toast('Données effacées.');
  });

  // ------------------------------------------------------------- démarrage
  (async function init() {
    try { settings = Object.assign(settings, (await S.getSetting('options')) || {}); $('#cpp-zero').checked = !!settings.cppEmptyMeansZero; } catch (e) { /* réglages par défaut */ }
    try { files = await S.allFiles(); } catch (e) { console.error(e); files = []; toast('Stockage local indisponible (navigation privée ?) : les données ne seront pas conservées.', 8000); }
    // Réparation : feuille enregistrée sans colonnes reconnues (mauvaise ligne d'en-tête) → en-tête retrouvé automatiquement.
    // Copie vide de la correspondance (téléchargement filtré par le réseau) : on la remplace.
    const emptyRef = files.filter(f => /^correspondance_proposee/i.test(f.name) && !f.sheets.some(sh => sh.type === 'aeroports' && sh.rows.length > 1));
    if (emptyRef.length) {
      for (const f of emptyRef) { try { await S.deleteFile(f.name); } catch (e) { console.error(e); } }
      files = files.filter(f => !emptyRef.includes(f));
    }
    if (typeof C.findHeaderRow === 'function') for (const f of files) try {
      let fixed = false;
      for (let i = 0; i < f.sheets.length; i++) {
        if (f.sheets[i].manual || f.sheets[i].autoIgnored) continue;
        const re = Object.assign(configureSheet(f.sheets[i].name, f.sheets[i].rows, null), { rowOffset: f.sheets[i].rowOffset, colOffset: f.sheets[i].colOffset });
        if (re.type !== f.sheets[i].type || re.headerRow !== f.sheets[i].headerRow) { f.sheets[i] = re; fixed = true; }
      }
      if (oneRegistry(f.sheets)) fixed = true;
      for (let i = 0; i < f.sheets.length; i++) {
        const sh = f.sheets[i];
        if (sh.type === 'ignorer' || Object.keys(sh.mapping || {}).length >= 3) continue;
        const best = C.findHeaderRow(sh.rows, sh.type);
        if (best && best.count > Object.keys(sh.mapping || {}).length) {
          f.sheets[i] = Object.assign(configureSheet.fix(sh.name, sh.rows, best.row, sh.type), { rowOffset: sh.rowOffset, colOffset: sh.colOffset });
          fixed = true;
        }
      }
      if (fixed) { try { await S.putFile(f); } catch (e) { console.error(e); } }
    } catch (e) { console.error('Réparation ignorée', e); }
    rebuild();
    const hasOag = files.some(f => f.sheets.some(sh => sh.type === 'oag'));
    const hasRef = files.some(f => f.sheets.some(sh => sh.type === 'aeroports' && /correspondance/i.test(sh.name) && sh.rows.length > 1));
    if (hasOag && !hasRef) loadRef();
    show((location.hash || '#analyse').slice(1));
    if ('serviceWorker' in navigator && location.protocol !== 'file:') {
      navigator.serviceWorker.register('sw.js').then(() => renderPrivacy()).catch(err => console.warn('SW', err));
    }
  })();
})();
