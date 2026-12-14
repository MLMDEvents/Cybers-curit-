# Rapport de tests — 14 décembre 2026

Toutes les mesures ci-dessous ont été **réellement observées** dans l’environnement de développement (machine Linux, 4 cœurs Xeon 2,1 GHz, Node 22.23), en **réseau local** (même machine). Elles ne valident pas l’hébergement final ni le réseau mobile de la salle.

## 1. Tests automatisés — `npm test` : 30 sur 30 réussis

**Contenus et calculs** (`tests/content.test.ts`)
- Lot de démonstration valide ; ordre des dix mails ; « aIto » du mail 04 contient bien un **I majuscule** (code caractère vérifié) ; mail 03 en « alto » ; adresses 08 et 09 identiques (`louis@atelier-orme.example`).
- Refus d’un lot de **neuf mails**, de **trois faux**, d’identifiants en double, de deux tours RIB différents ; code public de moins de six caractères refusé.
- Scores : vert, vert, vert, rouge, vert, vert, vert, vert, rouge, vert → **10/10** ; tout vert → **8/10** ; tout rouge → **2/10** ; retardataire → « **6 bonnes réponses sur 8 votes, 2 sans réponse** » ; aucun vote → corrigé seul.
- Sondages : 0 et 4 réponses → masqué ; 5 réponses → affiché, « Je préfère ne pas répondre » inclus dans le total (40 %).
- RIB : 20/50 puis 45/60 → **40 %**, **75 %**, **+35 points** ; un tour vide → comparaison indisponible.

**Temps réel avec vrai serveur, vraies connexions WebSocket et base SQLite** (`tests/live.test.ts`)
- Régie inaccessible sans authentification ; mauvais mot de passe refusé ; commande sans en-tête anti-CSRF refusée.
- La projection et un faux client « régie » n’ont aucun droit de commande ni de vote ; clé de projection erronée refusée.
- **Deux séances en parallèle** : aucune réponse mélangée ; un vote envoyé dans le tour de l’autre séance est refusé ; un jeton d’une séance est refusé dans une autre.
- **Deux téléphones + régie + projection** : un changement de vue (arrivée au **mail 06**) parvient à tous ; aucun corrigé, indice, note ou repère de régie dans les messages envoyés au téléphone ou à la projection ; la projection n’affiche que le nombre de réponses.
- **Double appui** (même requête répétée), **deux onglets** du même téléphone, **vert → rouge**, **rechargement en plein vote**, choix inexistant, **envoi après clôture** (« écran verrouillé » qui se réveille) : **un seul vote compté**, le choix tardif est refusé (« Vote clos ») et **n’est jamais reporté** à la question suivante.
- **Coupure réseau** brutale puis reconnexion : instantané à jour reçu avant toute action.
- Quiz complet à quatre participants : aucun corrigé avant la révélation ; « En attente du prochain mail » puis « En attente de la correction » après le dixième ; copies personnelles 10/10, 8/10, 2/10, 6 sur 8 ; chaque participant ne reçoit que sa propre copie ; nouvel arrivant → corrigé seul ; zoom de paire 03/04.
- Sondages d’habitudes 0 / 4 / 5 réponses sur la projection ; après clôture définitive, plus aucun vote individuel en base (agrégats seuls) ; réouverture refusée ; export CSV masqué sous 5 et sans donnée individuelle.
- RIB : aucun mot interdit (« deepfake », « faux RIB », « voix modifiée ») ; premier tour sans répartition ; second tour non prérempli ; premier tour figé ; comparatif correct ; réouverture du premier tour refusée.
- Confirmations exigées (sauter un vote, terminer) ; fermeture → téléphones « Séance terminée », jetons supprimés ; contenus figés après ouverture ; duplication = nouveau code et aucun vote ; suppression exige la saisie du code ; QR SVG/PNG générés localement ; **adresse locale refusée comme QR de production**.

Également : `npm run typecheck` sans erreur ; aucun texte de corrigé dans les fichiers JavaScript téléchargés par le public (recherche de « aIto », « Corrigé », « compromise »… dans `dist/client` : aucun résultat).

## 2. Essai de charge — `npm run loadtest -- 100`

Serveur lancé dans un processus séparé, en mode production, base temporaire. 100 navigateurs simulés suivent le quiz complet : tous votent en même temps sur chaque mail, un sur cinq change d’avis, un sur dix envoie deux fois.

| Mesure (100 participants) | Observé |
|---|---|
| Entrée de 100 navigateurs (jeton + connexion + instantané) | 145 ms au total |
| Commande régie → nouveau mail reçu par les 100 téléphones | médiane 18,5 ms · max 21,4 ms |
| Accusé de vote (1 300 votes) | médiane 13,0 ms · p95 28,8 ms · max 35,0 ms |
| Votes perdus / refusés | 0 / 0 |
| Votes comptés par mail | 100 sur chacun des 10 mails |
| Révélation : 100 copies personnelles | 27 ms, 0 score incorrect |
| Mémoire du serveur | 78 Mo → 104 Mo |

Essai complémentaire à **300** participants : 0 vote perdu, 300 votes comptés par mail, accusé médian 32,7 ms (p95 75,7 ms), diffusion max 51,9 ms, mémoire 154 Mo. Détails bruts : `docs/mesures/`.

## 3. Vérification visuelle — `scripts/ui-check.mjs`

Parcours automatisé dans Chrome (sans interaction humaine) : régie 1600 × 1000, téléphones **320 px** et **390 px** (écran tactile, densité ×2), projection **1920 × 1080**, puis téléphone en **paysage**. 34 captures dans `docs/captures/`. Aucune erreur JavaScript (seul message : le 401 attendu avant connexion à la régie). Constat : à 320 px, l’adresse et le dernier paragraphe ne sont pas masqués, les boutons vert et rouge s’empilent (vert au-dessus, même ordre) ; à 390 px ils sont côte à côte, vert à gauche.

## 4. Tests NON exécutés

- **Vrais téléphones** (iOS Safari, Android Chrome), vrai verrouillage d’écran, vraie 4G/5G, Wi-Fi du lieu : non testés. Les « téléphones » des tests sont des navigateurs simulés.
- **Lecteurs d’écran** (VoiceOver, TalkBack) et zoom système à 200 % : non testés manuellement ; le code prévoit titres focalisés, zones `aria-live`, libellés en toutes lettres, focus visible.
- **Image Docker** : le `Dockerfile` n’a pas pu être construit ici (pas de démon Docker disponible).
- **Déploiement réel en HTTPS** et essai à 100 participants **à travers Internet** : non réalisés (aucun hébergement choisi).
- **Lecture d’un média local** sur la projection : comportement « fichier absent → écran neutre » prévu dans le code, non testé avec une vraie vidéo.
- Téléchargement de la fiche « Mon premier geste » en image : non vérifié sur téléphone réel.
- Projection sur un vrai vidéoprojecteur en bureau étendu.

## 5. Limites restantes

- Une seule instance de serveur ; pas de bascule en cas de panne de l’hébergeur.
- Un vote par navigateur n’est pas une identité vérifiée (navigation privée = nouveau participant).
- Édition des contenus en JSON validé (pas de formulaire champ par champ).
- Le minuteur de vote est un repère pour la régie : aucune clôture automatique (choix volontaire, conforme au cahier des charges).
- La simulation reprend les codes visuels d’une messagerie mobile (structure, avatar, libellés) sans logo ni marque Google.
- Les capacités annoncées ne valent que pour les conditions mesurées ci-dessus. Refaire `npm run loadtest -- 100` puis une répétition réelle sur l’hébergement retenu.
