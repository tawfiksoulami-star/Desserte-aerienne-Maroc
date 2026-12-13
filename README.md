# Desserte aérienne Maroc — OAG × ONMT (PWA)

Application web installable (PWA), en français, pour analyser une liaison aérienne directe et les contributions ONMT (dont CPP) de 2022 à 2026.

## Architecture

- **100 % statique, 100 % local** : HTML/CSS/JavaScript sans serveur applicatif. Les fichiers sont lus dans le navigateur (SheetJS), stockés dans IndexedDB sur l’appareil, jamais envoyés. La politique CSP interdit toute requête vers un autre domaine.
- `lib/core.js` : logique métier pure (détection des en-têtes et colonnes, périodes, normalisation, doublons, rapprochement OAG/ONMT, calcul CPP sans double comptage, tableaux, export). Testée par `tests/test.js`.
- `lib/store.js` : stockage local (IndexedDB).
- `app.js` : interface (recherche avec autocomplétion, inversion, regroupement des deux sens, deux tableaux, filtres, détail des sources, import, compte rendu, anomalies, export Excel).
- `sw.js` + `manifest.webmanifest` : installation et fonctionnement hors ligne (seule l’application est mise en cache, jamais les données).
- `vendor/xlsx.full.min.js` : SheetJS 0.20.3 (licence Apache 2.0, paquet npm `@e965/xlsx`, republication de la version officielle).

## Confidentialité des données

Ce dépôt et le site publié ne contiennent **que le code**. Les fichiers OAG et ONMT ne sont jamais versionnés (voir `.gitignore`) ni envoyés : ils sont importés dans l'application et restent dans le navigateur de l'appareil.

- **Année** = année aéronautique (saison été S + saison hiver W suivante) : aucune conversion en année civile.
- **Correspondance** : `referentiels/correspondance_proposee_A_VALIDER.xlsx` relie des noms d'aéroports et de compagnies aux codes IATA publics ; elle est à valider.

## Données attendues

- **OAG** (.xlsx/.csv) : format long (une ligne par compagnie/route/période) ou large (une colonne par mois). Les colonnes sont détectées automatiquement et ajustables dans l’onglet Données.
- **Registre ONMT** : un tableau par contribution (modèle téléchargeable dans l’onglet Données). Il est établi à partir des conventions/CPP, avec la référence du document et de la page pour chaque montant.
- Optionnel : référentiels aéroports et compagnies (codes, noms, villes, alias).

## Règles appliquées

- Valeur manquante = « Non disponible », jamais zéro. Aucune donnée inventée.
- CPP : le total du document est conservé ; les composantes ne sont déduites que si le document précise que le total inclut les CPP ; jamais d’addition d’un CPP déjà inclus ; incohérences signalées.
- Montant couvrant plusieurs routes : affiché et signalé, jamais réparti ; exclu des sous-totaux de la route.
- Pas de mélange de devises ni de natures (prévu, contractualisé, engagé, versé) dans les sous-totaux.
- Saisons IATA non converties en années civiles. Réalisé prioritaire sur programmé pour une même période (signalé). Données annuelles écartées si des mensuelles existent pour la même compagnie/route/année (signalé).
- Tableau 2 : « Absence de soutien confirmée » uniquement si un document l’établit ; sinon « Aucun soutien identifié dans les fichiers fournis ».
- Chaque chiffre renvoie au fichier, à la feuille et à la ligne (et à la page du document ONMT via le registre).

## Lancer en local

```bash
cd desserte
npx http-server -p 8080 -c-1      # ou : python3 -m http.server 8080
# ouvrir http://localhost:8080
node tests/test.js                # tests de la logique (données fictives)
```

## Installer sur téléphone

L’installation d’une PWA exige une adresse **HTTPS**. Le code ne contient aucune donnée : l’héberger ne publie aucun montant.

1. Héberger le dossier sur un hébergement statique HTTPS (par ex. GitHub Pages, Netlify, ou un serveur interne de l’ONMT/du ministère).
2. **iPhone (Safari)** : ouvrir l’adresse › bouton Partager › « Sur l’écran d’accueil ».
3. **Android (Chrome)** : ouvrir l’adresse › menu ⋮ › « Installer l’application ».
4. Dans l’application : onglet Données › importer les fichiers. Ils restent sur le téléphone.

Pour les données confidentielles : ne jamais déposer les fichiers OAG/ONMT dans le dépôt ou sur l’hébergement ; les importer uniquement depuis l’application.
