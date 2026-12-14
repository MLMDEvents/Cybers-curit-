# « Et si c’était vous ? » — application de conférence MLMD Events

Application web en français pour la conférence immersive de deux heures (60 à 80 personnes, essai réalisé à 100 et 300 participants simulés). Un seul QR code, une seule page ouverte pendant toute la séance, aucune installation, aucun nom demandé.

## Les trois vues d’une même séance

| Vue | Adresse | Qui | Ce qu’elle fait |
|---|---|---|---|
| **Participant** | `/s/{code}` (ou `/` + code) | Le public, sur son téléphone | Accueil, puis une seule activité à la fois : attente « Levez les yeux vers la scène », votes, quiz des dix mails façon messagerie mobile, copie corrigée personnelle, carte « Mon premier geste ». Reconnexion automatique. |
| **Régie** | `/regie` | Une seule personne, authentifiée côté serveur | Crée, prépare, teste, ouvre, ferme, archive, duplique les séances. Console : conduite horodatée à gauche, aperçus « en direct » et « à suivre » au centre, appareils actifs, réponses, chrono et notes à droite, barre de commandes en bas avec une seule action principale. |
| **Projection** | `/ecran/{code}?k={clé}` | Le poste de salle, en bureau étendu | Lecture seule, 16:9 : QR géant, nombre de réponses (jamais de répartition pendant un vote), mail agrandi, résultats en barres, correction, comparatif RIB, frise. Écran noir ou neutre pendant les films. |

Le serveur est la seule source de vérité : état de la séance, tours de vote, versions, minutage, résultats. Les corrigés, notes et repères de régie ne quittent jamais le serveur avant le moment prévu (ils ne sont pas dans le code téléchargé par les téléphones).

## Pile technique

- **TypeScript** partout ; **React 19 + Vite** pour l’interface ; **Node 22 + Express + WebSocket (`ws`)** pour le temps réel ; **SQLite** (`better-sqlite3`, fichier sur volume persistant) avec migrations SQL.
- QR générés **localement** par le serveur (`qrcode`), en SVG et PNG. Aucun service externe, aucune police ni ressource tierce.
- Un seul service déployable + un volume de données.

## Démarrage rapide (démonstration locale)

Prérequis : Node.js 22 LTS et npm.

```bash
npm install
npm run build
npm run demo            # mode DÉMONSTRATION, base data/demo.sqlite séparée
```

- Téléphone : http://localhost:3000/s/ESVDEM (séance d’exemple déjà ouverte)
- Régie : http://localhost:3000/regie — identifiants de démonstration `regie` / `demo-regie`
- Projection : depuis la régie, bouton « QR et liens » → « Ouvrir la projection »

Pour tester avec de vrais téléphones sur le même Wi-Fi : `PUBLIC_BASE_URL=http://IP-DE-L-ORDINATEUR:3000 npm run demo` (le QR l’indiquera comme adresse locale, à ne pas utiliser en salle).

Développement avec rechargement : `npm run dev:server` et `npm run dev:client` (http://localhost:5173).

## Commandes

| Commande | Rôle |
|---|---|
| `npm install` | Installe les dépendances |
| `npm run build` | Construit l’interface (`dist/client`) et le serveur (`dist/server-build`) |
| `npm start` | Lance le serveur construit (lit les variables d’environnement) |
| `npm run demo` | Construit puis lance en mode démonstration |
| `npm test` | 30 tests automatisés (contenus, scores, sondages, RIB, temps réel multi-appareils, sécurité) |
| `npm run typecheck` | Vérification TypeScript serveur et interface |
| `npm run loadtest -- 100` | Essai de charge avec 100 participants simulés (après `npm run build`) |
| `npm run migrate` | Applique les migrations SQL sur la base configurée |
| `npm run fiches` | Régénère les fiches de secours imprimables et `config/contenus-demo.json` |
| `node scripts/ui-check.mjs URL DOSSIER` | Parcours visuel automatisé (captures 320 px, 390 px, 16:9) — nécessite Chrome |

## Contenu du dossier

```
server/            serveur Node (API, temps réel, règles de vote, sécurité)
  content/         contenus de démonstration (dix mails mot pour mot, sondages, RIB, conduite) + validation
  migrations/      schéma SQL
shared/            types et fonctions partagés (aucune donnée)
client/            interface React (téléphone, régie, projection)
tests/             tests automatisés (vitest)
scripts/           essai de charge, migrations, fiches de secours, captures
config/            contenus-demo.json (configuration de démonstration éditable)
docs/              guide de déploiement, guide de régie, rapport de tests, fiches de secours, captures
.env.example       variables d’environnement, sans secret
Dockerfile         image de production ; docker-compose.example.yml pour un VPS avec HTTPS automatique
```

Voir **docs/DEPLOIEMENT.md**, **docs/GUIDE-REGIE.md** et **docs/RAPPORT-TESTS.md**.
