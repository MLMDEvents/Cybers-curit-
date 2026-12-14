# Guide de régie — une page

**Avant la date**
1. **Ouvrir une date** : `https://votre-domaine/regie` → « Nouvelle séance » (titre, ville, date). Compléter client, couleur d’accent, logo (sinon logo texte MLMD Events), **contact de signalement** affiché à la fin. Vérifier le bloc « Contenus » (lot validé automatiquement). Cliquer **Préparer**.
2. **Générer le QR** (après configuration de `PUBLIC_BASE_URL` en HTTPS, voir déploiement) : « Afficher le QR » → aperçu, plein écran, **Télécharger PNG / SVG**, copier le lien. Le QR n’encode que `https://votre-domaine/s/CODE`. Si un avertissement d’adresse locale apparaît, ne pas imprimer ce QR.
3. **Répéter sur deux téléphones** : « Tester (répétition isolée) » crée une séance RÉPÉTITION avec son propre code et ses propres votes. Scanner avec deux téléphones (l’un en 4G, l’autre en Wi-Fi), parcourir l’accueil, un mail, un sondage, le RIB, la fin. Verrouiller un téléphone pendant un vote puis le rallumer : il doit afficher « Reconnexion en cours… » puis la question à jour. Ensuite : « Fermer la séance » sur la répétition, puis « Supprimer » (sinon elle est purgée automatiquement un jour après sa fermeture).

**Le jour J, installation**
4. **Brancher l’écran de projection en bureau étendu** (Windows : touche ⊞ + P → « Étendre » ; Mac : Réglages → Moniteurs → décocher « recopie »). Garder la régie sur l’écran de l’ordinateur. Dans la régie : « QR et liens » → **Ouvrir la projection**, glisser la fenêtre sur l’écran de salle, double-cliquer pour le plein écran. Ne jamais projeter la console de régie.
5. Ouvrir la salle : **Ouvrir la salle** (les contenus sont alors figés pour cette date). La projection affiche le QR, l’adresse courte et le code.

**Pendant la conférence** — tout se fait avec la barre du bas ; le gros bouton jaune est toujours l’action suivante.
6. **Démarrer** → vote d’essai ACCUEIL : **Ouvrir le vote**, puis **Clôturer**, puis **Révéler** seulement si Laurent le souhaite.
7. Films et scènes : la colonne de droite affiche le **repère de lancement** (lancer les vidéos depuis le poste de salle). Téléphones en attente, projection noire. **Pause scène** / **Reprendre** à tout moment hors vote.
8. Quiz (00:36 → 00:46) : pour chaque mail, **Ouvrir le vote** → ≈ 45 s (chrono discret en régie, alerte jaune à 10 s, **Prolonger +15 s** si besoin) → **Clôturer** → **Suivant**. Aucune clôture automatique. À 00:46 : **Révéler la correction**, puis boutons « Paire 03 / 04 », « Paire 08 / 09 » ou un mail précis.
9. Mots de passe : trois votes à la suite, puis les trois écrans de résultats (masqués automatiquement sous 5 réponses), puis « Les trois gestes ».
10. RIB : premier tour (pas de résultat affiché), film, second tour (choix remis à zéro), **comparatif**.
11. Frise : « Frise : étape suivante » cinq fois. Puis carte « Mon premier geste », contact, et **Terminer** (confirmation) à 02:00.
- Sauter un vote, rouvrir un vote avant révélation, relancer un sondage ou terminer demandent une **confirmation**. Cliquer une étape passée puis « Diffuser » revient en lecture **sans rouvrir** de vote.
- Indicateurs à droite : **appareils actifs** (connexions en cours) et **réponses enregistrées** (votes validés) sont distincts.

**Après la conférence**
12. **Fermer la séance** (en haut à droite) : les téléphones affichent « Séance terminée », seuls les agrégats sont conservés.
13. **Récupérer les résultats** : liste des séances → la séance → **Exporter les résultats (CSV)** (agrégés, sans donnée individuelle, sondages masqués sous 5 réponses). Puis **Archiver**.
14. **Préparer la date suivante** : **Dupliquer pour une nouvelle date** → nouveau code, nouveau QR, aucun vote antérieur ; modifier ville, date, client, contact ; Préparer.

**Si la connexion tombe en salle** : imprimer à l’avance `docs/secours/fiche-public.html` (sans corrigé) et garder `fiche-animateur.html` (avec réponses) pour l’équipe. Louis projette les captures locales, le public lève des cartons verts ✓ et rouges ✕. Ne jamais saisir les résultats papier dans l’application.
