# Guide de déploiement pas à pas

> **Prérequis d’hébergement à choisir par MLMD Events.** Rien n’a été publié ni souscrit. Il vous faut **un** des hébergements ci-dessous, avec : HTTPS, connexions WebSocket longues, **un volume disque persistant**, et **une seule instance** (pas de mise à l’échelle automatique sur plusieurs machines : la base SQLite et l’état temps réel vivent dans un seul processus).

## 1. Choisir l’hébergement

| Option | Pour qui | Points d’attention |
|---|---|---|
| **A. Petit serveur privé (VPS)** chez un hébergeur européen, avec Docker et `docker-compose.example.yml` (Caddy fournit le HTTPS automatiquement) | Le plus simple à maîtriser, coût fixe faible | Vous gérez les mises à jour du système. 1 vCPU / 1 à 2 Go de RAM suffisent d’après nos mesures (≈ 105 Mo de mémoire avec 100 participants). |
| **B. Plateforme de conteneurs** acceptant un `Dockerfile` **avec volume persistant** et WebSocket | Pas de serveur à administrer | Vérifier : volume persistant monté sur `/data`, WebSocket non coupés au bout de quelques secondes, **une seule instance**, pas de mise en veille pendant la séance. |
| Hébergement « statique » ou « fonctions serverless » seules | **Ne convient pas** | Pas de WebSocket durable ni de disque persistant. |

Il faut aussi : un **nom de domaine** (ou sous-domaine) pointant vers l’hébergement, par exemple `conference.mlmd-events.fr`. Préférez une adresse courte : elle sert d’adresse de secours affichée sous le QR.

**Réseau en salle** : chaque participant utilise sa propre connexion (4G/5G ou Wi-Fi du lieu). Le trafic est faible (quelques Ko par question), mais vérifiez la couverture mobile de la salle lors du repérage.

## 2. Préparer les variables d’environnement

Copier `.env.example` en `.env` et remplir :

| Variable | Valeur |
|---|---|
| `APP_MODE` | `production` |
| `PUBLIC_BASE_URL` | `https://conference.votre-domaine.fr` (HTTPS obligatoire, sans chemin). C’est la seule chose encodée dans le QR. En production, une adresse `localhost`, IP privée ou `http://` est refusée pour le QR. |
| `REGIE_USER` / `REGIE_PASSWORD` | Identifiants de la régie (mot de passe de 12 caractères minimum, généré aléatoirement). À saisir dans les **secrets** de l’hébergeur, jamais dans le code. |
| `DATA_DIR` | `/data` (le volume persistant) |
| `RETENTION_DAYS` | Durée de conservation des résultats agrégés après fermeture d’une séance (30 par défaut). |

Le serveur **refuse de démarrer** en production si les identifiants de régie manquent.

## 3. Installer

### Option A — VPS avec Docker

```bash
# sur le serveur, dans le dossier du projet
cp .env.example .env            # puis éditer .env
# éditer docker-compose.example.yml : remplacer conference.votre-domaine.fr
docker compose -f docker-compose.example.yml up -d --build
docker compose -f docker-compose.example.yml logs -f app   # vérifier « mode PRODUCTION »
```

Ouvrir les ports 80 et 443. Caddy obtient le certificat HTTPS automatiquement dès que le DNS pointe vers le serveur.

### Option B — plateforme de conteneurs

1. Créer un service à partir du `Dockerfile` (port interne 3000).
2. Monter un volume persistant sur `/data`.
3. Renseigner les variables de l’étape 2 dans les secrets/variables du service.
4. Fixer le nombre d’instances à **1**, désactiver la mise en veille.
5. Associer le nom de domaine et activer le HTTPS proposé par la plateforme.
6. Vérifier `https://votre-domaine/healthz` → `{"ok":true,"mode":"production"}`.

### Sans Docker (serveur Linux avec Node 22)

```bash
npm ci && npm run build
APP_MODE=production PUBLIC_BASE_URL=https://... REGIE_USER=... REGIE_PASSWORD=... DATA_DIR=/var/lib/esv npm start
```
Placer un proxy HTTPS (Caddy, Nginx) devant le port 3000, en laissant passer les WebSocket sur `/ws`.

## 4. Vérifier après installation

1. `https://votre-domaine/regie` → se connecter.
2. Créer une séance, « Préparer », « Afficher le QR » : le QR doit afficher `https://votre-domaine/s/CODE`.
3. « Tester (répétition isolée) » et suivre le **guide de régie** avec deux téléphones (4G **et** Wi-Fi).

## 5. Données, sauvegarde, suppression

- Base : `DATA_DIR/production.sqlite` (la démonstration utilise `demo.sqlite`, jamais mélangée).
- Sauvegarde : copier le fichier pendant que le service est arrêté, ou `sqlite3 production.sqlite ".backup sauvegarde.sqlite"`.
- Ce qui est stocké : jetons aléatoires **hachés** par navigateur (aucun nom, mail, empreinte ou identifiant publicitaire), votes pendant la séance. À la **fermeture de la séance**, les votes individuels sont remplacés par des agrégats et les jetons sont supprimés. Les sondages sur les mots de passe sont agrégés dès la fin de leur tour.
- Suppression : purge automatique des séances fermées après `RETENTION_DAYS` (ou la durée réglée par séance), et bouton « Supprimer » en régie avec saisie du code pour confirmer.
- Médias de projection optionnels : déposer les fichiers dans `DATA_DIR/media` puis renseigner leur nom dans le champ `media` d’une étape (format `.mp4`, `.webm`, `.png`, `.jpg`). Si le fichier manque, l’écran reste neutre et le direct continue.

## 6. Mise à jour

`git pull` (ou nouvelle copie du dossier) puis reconstruire l’image. Les migrations SQL s’appliquent automatiquement au démarrage. Ne pas mettre à jour pendant une séance ouverte.

## Limites connues de cette première version

- Une seule instance : pas de haute disponibilité. Un redémarrage pendant la séance coupe les connexions quelques secondes ; les téléphones se reconnectent seuls et l’état est rechargé depuis la base.
- Un seul compte de régie (configuré par variables d’environnement).
- L’édition des contenus se fait en JSON validé dans la régie (pas d’éditeur formulaire champ par champ).
- Un vote par navigateur n’équivaut pas à une identité vérifiée : une personne avec deux navigateurs peut voter deux fois.
