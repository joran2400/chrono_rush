# CHRONO RUSH

Jeu mobile (iOS + Android) de survie au chrono : tu démarres avec 60 s, des
mini-jeux s'enchaînent, chaque réussite rajoute du temps, chaque échec en
retire et relance le même mini-jeu. Le chrono ne s'arrête jamais. Le score est
le temps total survécu.

Stack : TypeScript strict, Phaser 3, Vite, Capacitor 9, Vitest, Playwright.

## Installation

Prérequis : Node 22+, npm. Pour Android : JDK 21 et le SDK Android (Android
Studio). Pour iOS : un Mac avec Xcode 16+.

La CLI Capacitor 9 exige Node 24 : il est installé **localement** comme
dépendance de dev (`node@24`), donc les scripts npm (`cap:sync`, `android`, …)
fonctionnent même si ta machine a Node 22. Pour lancer la CLI à la main :
`npm exec -- cap <commande>`.

```bash
npm install
npx playwright install chromium   # une seule fois, pour les tests e2e
```

## Lancement

```bash
npm run dev          # http://localhost:5199 (ouvre en mode mobile dans les devtools)
npm test             # tests unitaires (logique + contrat de chaque mini-jeu)
npm run test:e2e     # test de fumée Playwright en 390x844, captures dans test-results/
npm run lint         # ESLint + Prettier
npm run typecheck    # tsc --noEmit
npm run simulate     # simulateur d'équilibrage, rapport dans reports/
npm run build        # build de production dans dist/
```

## Build mobile

```bash
npm run assets       # régénère icônes + splash (sources vectorielles dans tools/generate-assets.ts)
npm run cap:sync     # build web + copie dans android/ et ios/
npm run android:apk  # APK de debug : android/app/build/outputs/apk/debug/app-debug.apk
npm run android:aab  # AAB de release signé (voir PUBLISHING.md pour la clé)
npm run android      # ouvre Android Studio
npm run ios          # ouvre Xcode (sur Mac uniquement)
```

Installer l'APK sur un téléphone branché en USB (débogage USB activé) :
`adb install -r android/app/build/outputs/apk/debug/app-debug.apk`.

**iOS sans Mac** : le projet `ios/` est généré et synchronisé depuis Windows,
mais la compilation, la signature et l'envoi se font sur un Mac. Les étapes
exactes sont dans [PUBLISHING.md](PUBLISHING.md#5-ios-nécessite-un-mac).

La checklist complète (comptes, signature, fiches, classification, données
personnelles) est dans [PUBLISHING.md](PUBLISHING.md), le brouillon de
politique de confidentialité dans [PRIVACY.md](PRIVACY.md).

## Architecture

Principe : **la logique est séparée de l'affichage**. Tout ce qui décide
(chrono, économie, passes, sélection, règles des mini-jeux) est du TypeScript
pur, testable et simulable sous Node.

| Dossier              | Rôle                                                                                                          |
| -------------------- | ------------------------------------------------------------------------------------------------------------- |
| `src/core/`          | `GameSession` (machine à états de la partie), `Chrono`, formules d'équilibrage, `Selector`, `Rng` seedé, i18n |
| `src/config/`        | `balance.json` (tous les réglages) et textes `i18n/fr.json`, `en.json`                                        |
| `src/minigames/`     | un dossier par catégorie, **un fichier `*.game.ts` par mini-jeu**                                             |
| `src/minigames/sdk/` | le contrat : classe `MiniGame`, `Stage` (scène abstraite), aides de difficulté, palette, formes               |
| `src/ui/`            | `StageRenderer` (Stage → Phaser), boutons, mise en page adaptative                                            |
| `src/scenes/`        | scènes Phaser : menu, partie, fin, classement, bac à sable, réglages, boutique                                |
| `src/services/`      | stockage, classement, monétisation, analytics, audio, haptique (interfaces + implémentations mock/locales)    |
| `tools/`             | simulateur d'équilibrage                                                                                      |
| `tests/`             | `unit/` (Vitest) et `e2e/` (Playwright)                                                                       |

Les mini-jeux ne dessinent jamais directement avec Phaser : ils créent des
formes sur un `Stage` (rectangles, cercles, polygones, textes, tweens,
particules). En jeu, `StageRenderer` reproduit ce `Stage` avec Phaser ; en test
et en simulation le même `Stage` tourne sans écran. C'est ce qui permet de
tester chaque mini-jeu en vrai (taps simulés) sous Node.

## Catalogue (53 mini-jeux)

Tous les jeux sont durs dès le niveau 0 (la difficulté d'une partie démarre à
0,38) et deviennent très durs au niveau max. La difficulté va jusqu'à **1,25** :
les lignes `levelParams` couvrent 0 → 1, au-delà `levelParams` prolonge le
dernier écart (`MAX_DIFFICULTY` dans `sdk/params.ts`) ; les tests de contrat
jouent chaque jeu à 0 / 0,25 / 0,5 / 0,75 / 1 / 1,25.

Le **personnage choisi** joue dans les jeux d'action : `stage.avatar(x, y, r)`
crée un nœud dessiné par le renderer avec le héros du joueur (humeur via
`node.mood`), sans que le mini-jeu sache lequel (fusée des météores, runner,
dino, bagarre, archer, golf, attrape, serpent, labyrinthe...).

| id              | Nom               | Catégorie   | Mécanique                                          |
| --------------- | ----------------- | ----------- | -------------------------------------------------- |
| `memory`        | Memory            | mémoire     | paires de cartes (4 → 10 paires)                   |
| `simon`         | Simon             | mémoire     | répéter une séquence (4 → 8)                       |
| `odd-one-out`   | Trouve l'intrus   | observation | toucher l'élément différent (4×4 → 7×7)            |
| `cups`          | Gobelets          | observation | suivre la balle (6 → 13 échanges)                  |
| `color-mix`     | Mélange           | observation | doser des pots de peinture pour une teinte         |
| `shadow-match`  | Ombre             | observation | trouver la bonne silhouette (miroir, rotation)     |
| `needle`        | Aiguille          | réflexe     | arrêter l'aiguille dans la zone (2 → 4 fois)       |
| `targets`       | Cibles            | réflexe     | toucher les vertes, éviter les rouges              |
| `dodge`         | Esquive           | réflexe     | glisser pour passer dans l'ouverture               |
| `traffic`       | Carrefour         | réflexe     | arrêter/relancer des voitures sans accident        |
| `meteor-rain`   | Pluie de météores | esquive     | piloter le vaisseau entre les météores annoncés    |
| `laser-grid`    | Grille laser      | esquive     | sauter de case avant le tir des lasers             |
| `orbit-switch`  | Orbite            | esquive     | changer d'anneau pour éviter les mines             |
| `spiral-hell`   | Spirale infernale | esquive     | bullet hell : spirales, anneaux, éventails         |
| `gravity-flip`  | Gravité           | esquive     | inverser la gravité entre pics et scies            |
| `runner`        | Saut              | arcade      | sauter au-dessus des pics                          |
| `slice`         | Tranche           | arcade      | trancher les fruits d'un geste, éviter les bombes  |
| `sort`          | Tri               | réflexion   | glisser vers le bon bac (6 → 12 objets)            |
| `mini-sudoku`   | Mini Sudoku       | logique     | sudoku 4×4, case puis chiffre (ou l'inverse)       |
| `pipe-connect`  | Tuyaux            | logique     | tourner les tuyaux pour relier source et sortie    |
| `pattern-next`  | La suite          | logique     | trouver l'élément suivant d'une suite              |
| `mini-nonogram` | Picross           | logique     | remplir la grille selon les indices (4×4 → 5×5)    |
| `quiz`          | Quiz              | quiz        | QCM / vrai-faux (JSON FR/EN)                       |
| `math`          | Calcul mental     | quiz        | choisir le résultat (3 → 5 calculs)                |
| `stack`         | Tour              | précision   | empiler des blocs coulissants (4 → 14 étages)      |
| `rhythm-tap`    | Rythme            | rythme      | toucher les notes sur la ligne, accords            |
| `snake`         | Serpent           | arcade      | manger les fruits en glissant, éviter les rochers  |
| `fight`         | Bagarre           | arcade      | frapper le robot, parer ses coups annoncés         |
| `catch`         | Attrape-tout      | arcade      | attraper les fruits, éviter bombes et cailloux     |
| `untangle`      | Démêle les fils   | logique     | déplacer les points jusqu'à zéro croisement        |
| `flow`          | Flux              | logique     | relier les paires de couleurs sans se croiser      |
| `flags`         | Drapeaux & pays   | quiz        | drapeau, forme, capitales (92 drapeaux, 119 cap.)  |
| `typing`        | Tape les mots     | réflexe     | taper vite des mots, une faute = perdu (AZERTY)    |
| `moles`         | Taupes            | réflexe     | taper les taupes, un piège touché = perdu          |
| `balloons`      | Ballons           | réflexe     | éclater les ballons dans l'ordre croissant         |
| `car-escape`    | Sortie de parking | réflexion   | faire glisser les voitures pour sortir la rouge    |
| `archery`       | Tir à l'arc       | précision   | tirer à l'arc avec gravité et vent                 |
| `maze`          | Labyrinthe        | précision   | guider la bille sans toucher les murs              |
| `bridge`        | Pont              | précision   | faire pousser le pont à la bonne longueur          |
| `mini-golf`     | Mini-golf         | précision   | viser et doser le tir jusqu'au trou                |
| `connect-dots`  | Relie-tout        | logique     | relier 1 → X (8 min.) en passant par chaque case   |
| `dino-run`      | Dino Run          | arcade      | ton perso court : sauter les cactus, se baisser    |
| `dice`          | Dé                | réflexe     | lancer le dé jusqu'au 6 (jeu de chance)            |
| `blackjack`     | Blackjack         | logique     | gagner une main contre le croupier                 |
| `translate`     | Traduction        | quiz        | traduire FR ↔ EN (faux amis, expressions)          |
| `penalty`       | Tirs au but       | arcade      | glisser pour tirer, le gardien plonge              |
| `basket`        | Panier            | précision   | tirer avec une parabole, panier mobile             |
| `circuit`       | Circuit logique   | logique     | portes ET/OU/XOR/NON, allumer l'ampoule            |
| `hole-wall`     | Le mur            | esquive     | passer dans le trou du mur (couloir, saut, baisse) |
| `paint-flood`   | Inondation        | logique     | tout peindre d'une couleur en N coups              |
| `spot-change`   | Œil de lynx       | mémoire     | toucher ce qui a changé                            |
| `road-cross`    | Traversée         | esquive     | traverser la route entre les voitures              |

**Variété** : le sélecteur est un « sac mélangé » — un jeu ne revient pas avant
que 60 % du catalogue soit passé (`selector.noRepeatWindow`), et les 40 derniers
jeux des parties précédentes sont mémorisés dans le profil.

**Consignes** : chaque jeu affiche au lancement une carte (nom, consigne, phrase
d'explication `help`, « NOUVEAU ! » la première fois, intro plus longue), puis la
consigne reste dans un bandeau en haut de l'écran pendant le jeu.

Chaque jeu a un test d'équité (toujours faisable : couloir sûr garanti pour
les esquives, solution unique pour les puzzles…) en plus du test de contrat.

**Bac à sable** (menu > Bac à sable) : choisir un jeu, régler la difficulté
(0 à 1, curseur ou −/+), jouer seul sans chrono. « AUTO » le fait jouer par
son pilote de test (démo), « REJOUER » relance une nouvelle disposition.

La banque de questions du quiz est dans `src/config/quiz/questions.json` :
`answers[0]` est la bonne réponse (mélangée à l'affichage), `difficulty` de 1 à 3.
379 questions ; le quiz tire au hasard dans la tranche de difficulté du niveau.

## Ajouter un mini-jeu (moins de 10 minutes)

1. **Copier le modèle** :
   `src/minigames/_template/template.game.ts` →
   `src/minigames/<catégorie>/<mon-id>.game.ts`
   (catégories : `reflex`, `arcade`, `puzzle`, `memory`, `observation`, `quiz`,
   `precision`, `rhythm` ; créer le dossier s'il n'existe pas).
   Le nom du fichier doit finir par `.game.ts` : c'est ce qui l'enregistre automatiquement.
2. **Renseigner la définition** (en bas du fichier) : `id` unique en kebab-case,
   `name` FR/EN, `category`, `instruction` FR/EN (6 mots maximum).
3. **Définir les niveaux** dans `LEVELS` : au moins 5 lignes de paramètres
   (vitesse, nombre d'éléments, tolérance, temps...). `levelParams(LEVELS, difficulty)`
   interpole entre les lignes.
4. **Coder le jeu** dans `setup()` (construction) et `step(dt)` (logique par image) :
   - dessiner : `this.stage.rect / circle / regular / star / poly / text`,
     `drawShape(...)` ; couleurs dans `NEON` ;
   - entrées : `node.onTap(cb)` ou `this.stage.onPointerDown/Move/Up(cb)` ;
   - animation : `this.stage.tween(node, {...}, durée)`, `this.stage.delay(s, cb)`,
     `this.stage.burst(...)`, `this.stage.shake()` ;
   - aléatoire : **uniquement** `this.rng` (seedé) ;
   - fin : `this.win(parfait?)` ou `this.lose()`. `this.timeLimit` = durée max
     (temps écoulé = échec ; surcharger `onTimeout()` pour un jeu de survie).
5. **Profil de simulation** : `simulateSuccessRate(skill, d)` (utiliser
   `logisticSuccess(skill, d, dureté)`, dureté 1 = moyen, > 1 = plus dur) et
   `simulateDuration(skill, d)` en secondes.
6. **Pilote de test** : `testDriver.solve` gagne la partie via de vrais taps
   (`stage.tap(stage.find('mon-tag')[0])`, `step(dt)`) ; `fail` est optionnel
   (par défaut : laisser filer le temps).
7. **Vérifier** :
   ```bash
   npm test              # le test de contrat s'applique automatiquement au nouveau jeu
   npm run dev           # menu > Bac à sable > choisir le jeu, régler la difficulté
   npm run simulate      # vérifier que l'équilibrage reste dans les cibles
   ```

Rien d'autre à modifier : le registre, le sélecteur, le bac à sable, le
simulateur et les tests le prennent en compte automatiquement.

## Équilibrage

Tous les nombres sont dans `src/config/balance.json` (valeurs calibrées) :

| Réglage                 | Valeur                                                                      | Effet                               |
| ----------------------- | --------------------------------------------------------------------------- | ----------------------------------- |
| `startTime` / `maxTime` | 90 s / 99 s                                                                 | chrono de départ, plafond du chrono |
| `gain`                  | max(5,5, 11 × 0,995^palier) + 1,5 s si parfait, +1,5 s si jeu long          | 11 s au début, lent à décroître     |
| `penalty`               | min(9, 1,5 + 0,03 × palier)                                                 | l'échec coûte plus cher             |
| `difficulty`            | une seule rampe linéaire pour tous les jeux : 0,38 → 1,25                   | 1 niveau tous les 20 paliers (10)   |
| `boss`                  | tous les 10 paliers : un seul jeu, joué 3 niveaux au-dessus, gain ×2        | pics réguliers, annoncés en grand   |
| `drain`                 | après 11:20, le chrono s'écoule +10 %/min plus vite (max ×6)                | le mur de fin de partie             |
| `skip`                  | max(11 + 0,3 × palier, gain + 3) + 5 × passes utilisées, 3 par partie       | toujours plus cher qu'une réussite  |
| `continue`              | pub +10 s, achat +45 s (0,99 €), pièces +20 s (150 puis +150), 3 par partie |                                     |

### Simulateur (`npm run simulate`)

Cinq bots (débutant 0,12, moyen 0,42, bon 0,6, expert 0,76, quasi parfait 0,95)
jouent la vraie `GameSession` (même économie, sélecteur, passes) ; chaque
mini-jeu est résolu par son profil `simulateSuccessRate` / `simulateDuration`.
Chaque bot a des affinités aléatoires par mini-jeu et **passe** les jeux qu'il
maîtrise mal quand il peut se le permettre. Options : `--runs 5000`, `--no-skips`.

Le rapport complet (distribution, courbe de survie minute par minute, réussite
par palier et par mini-jeu, vérification des cibles) est écrit dans
`reports/balance-report.md`. Résultat actuel (2000 parties par bot, 53 mini-jeux) :

| Bot           | Moyenne           | Cible       | > 16 min |
| ------------- | ----------------- | ----------- | -------- |
| Débutant      | 1:43              | 1:30–3:30   | 0 %      |
| Moyen         | 3:34              | 3:00–5:30   | 0 %      |
| Bon           | 8:07              | 6:00–9:00   | 0 %      |
| Expert        | 11:36             | 10:00–13:00 | 0 %      |
| Quasi parfait | 13:59 (max 16:08) | 12:00–15:00 | 0,2 %    |

Interprétation du plafond : moins de 5 % des parties (tous bots) peuvent
dépasser 16 min. La courbe de difficulté et la pénalité sont des choix de design
réglés à la main ; le calibreur ne touche qu'au chrono de départ, au gain et au mur.
La survie infinie est impossible : au-delà du mur le drain dépasse ce qu'un joueur
parfait peut gagner (vérifié par un test unitaire), et un test Vitest rejoue une
simulation réduite à chaque `npm test` pour éviter les régressions.

### Calibreur (`npm run calibrate`)

Recherche automatique des réglages (gain, pénalité, difficulté, mur) qui
respectent les cibles, avec des contraintes de design (gain et pénalité qui
évoluent réellement avec le palier, mur entre la 9e et la 12e minute).
`npm run calibrate -- --write` enregistre le résultat dans `balance.json`.
À relancer après l'ajout de plusieurs mini-jeux, puis vérifier avec `npm run simulate`.

## Personnages, coffres et pièces

Avant chaque partie, le joueur choisit un **personnage** débloqué. Il est
visible pendant la partie, en haut à gauche : le chrono est sa vie (barre de
vie), il se réjouit quand tu réussis, grimace quand tu rates et transpire
quand il reste moins de 10 s.

- 32 personnages vectoriels (`src/ui/CharacterView.ts`), 6 raretés (commun,
  rare, épique, légendaire, **mythique**, **ultime**), dont des animaux tout
  mignons, Paul (caca, commun), Ruben (tractopelle, rare), Kimy (cornichon),
  Nicolas (coyote), Sonia (tortue réaliste), Charline (méduse bleue) en
  mythiques et Joran (roi lion) en ultime. Le héros se choisit dans l'onglet
  Personnages (triable par rareté) ; JOUER lance directement avec lui.
  Les résurrections durent au moins 16 s. Les pouvoirs sont des `Perks`
  appliqués par `GameSession` (le score reste dans la logique pure) : secondes
  au départ, +x % de gain, −x % de pénalité, passes gratuites, échecs pardonnés
  (bouclier) et, pour les légendaires, **résurrection gratuite**.
- **Amélioration (niveaux 1 → 5)** : un doublon tiré d'un coffre donne une
  **carte** du personnage (+ quelques pièces). Cartes + pièces font monter de
  niveau (`upgrade` dans `characters.json` : cartes 2/4/8/14, pièces
  150/350/800/1500 × facteur de rareté). Chaque niveau renforce les pouvoirs
  (+25 % sur les multiplicateurs et la résurrection, +1 s au départ).
- **Pièces** : gagnées en jouant (3 par réussite + 4 par minute), plafonnées à
  1800 par jour (les achats ne sont pas plafonnés) ; 250 au départ.
- **Coffres** : 250 / 700 / 1800 pièces, chances affichées dans la boutique ;
  ouverture animée (chute, secousses, lumière de la couleur de la rareté,
  explosion, carte qui se retourne).
- **Packs de pièces** (achats intégrés) : `coins_small`, `coins_medium`,
  `coins_large`.

Tous ces nombres sont dans `src/config/characters.json`. Ajouter un
personnage : une entrée dans `characters` (espèce parmi celles de
`CharacterView`, couleur de la palette, pouvoirs). Voir aussi la section
« Coffres » de [PUBLISHING.md](PUBLISHING.md) (règles sur les loot boxes).

## Statistiques

Écran **Stats** (menu) : héros favori, taux de victoire, meilleur palier et
meilleure survie, parties, temps de jeu, boss, parfaits, série de jours,
graphique des 10 dernières parties, réussite par catégorie et par mini-jeu.
Données dans `StatsService` (`stats.v1`), logique pure dans `src/core/stats.ts`.

## Services, monétisation, audio

Tous les services sont derrière une interface (`src/services/`), choisis dans
`src/services/index.ts` :

| Service               | v1                                                                                         | Prêt pour                                   |
| --------------------- | ------------------------------------------------------------------------------------------ | ------------------------------------------- |
| `StorageService`      | Capacitor Preferences (localStorage sur le web)                                            | —                                           |
| `LeaderboardService`  | `LocalLeaderboard` (global, du jour ; pures / assistées)                                   | Game Center, Google Play Games, backend     |
| `MonetizationService` | `MockMonetization`                                                                         | `AdMobRevenueCatMonetization` (implémentée) |
| `AnalyticsService`    | `LocalAnalytics` (mémoire + console en dev)                                                | Firebase, GameAnalytics…                    |
| `AudioService`        | WebAudio, 100 % synthétisé (bruitages + musique procédurale dont le tempo suit la tension) | —                                           |
| `HapticsService`      | `@capacitor/haptics` (respecte le réglage Vibrations)                                      | —                                           |

### Brancher les vraies pubs et achats

1. Copier `.env.example` en `.env`, mettre `VITE_MONETIZATION=live`.
2. **AdMob** : créer l'app et un bloc « récompensé » par plateforme, renseigner
   `VITE_ADMOB_REWARDED_ANDROID` / `_IOS` (par défaut : blocs de test publics de
   Google). Ajouter l'ID d'application AdMob :
   - Android : `android/app/src/main/AndroidManifest.xml`, dans `<application>` :
     `<meta-data android:name="com.google.android.gms.ads.APPLICATION_ID" android:value="ca-app-pub-xxx~yyy"/>`
   - iOS : `ios/App/App/Info.plist` : clé `GADApplicationIdentifier`, plus
     `NSUserTrackingUsageDescription` (texte de la demande ATT).
     Garder `VITE_ADMOB_TESTING=true` jusqu'à la mise en production.
3. **RevenueCat** : créer les produits consommables `chrono_continue` (et le
   non-consommable `chrono_remove_ads`, prévu) dans App Store Connect et Google
   Play, les importer dans RevenueCat, renseigner `VITE_REVENUECAT_APPLE_KEY` /
   `_GOOGLE_KEY` (clés SDK publiques).
4. `npm run cap:sync`. Le consentement RGPD (formulaire UMP de Google) et la
   demande ATT d'iOS sont gérés au démarrage.

Sur le web et sans `.env`, le mock est utilisé : pub simulée (~1 s), achat
toujours réussi. Une continuation est limitée à 2 par partie ; une partie
continuée est marquée « assistée » dans le classement.

Prévu dans l'architecture (non activé en v1) : passe gratuite en récompense
(`GameSession.grantFreeSkip()`, placement de pub `freeSkip`), suppression des
pubs (`chrono_remove_ads`), cosmétiques, passe de saison, mini-jeux premium.

## Décisions mineures

- Port de dev **5199** (le 5173 est déjà utilisé par un autre projet sur cette machine).
- Le canvas est rendu à la résolution de l'écran (densité plafonnée à 2 pour les
  téléphones d'entrée de gamme), espace de conception 720 × 1280 minimum.
- Les formules de départ du cahier des charges (gain 12 × 0,94^palier, min 2 s)
  faisaient mourir même un joueur parfait vers 4 min : une manche coûte 5 à 9 s
  (intro + transition + jeu). Le calibrage a donc relevé le plancher de gain et
  adouci la décroissance ; c'est le mur de drain (temps) qui borne la partie.
- Le coût d'une passe a un plancher « gain du palier + 1 s » : la règle
  « passer n'est jamais plus rentable que jouer » prime sur la formule de départ
  (8 s au début), puisque le gain de départ est de 12 s.
- Le chrono est plafonné (`maxTime`, 99 s) pour éviter d'accumuler une réserve énorme.
- Un échec relance le même mini-jeu au même niveau mais avec une nouvelle
  disposition (nouvelle graine), pour éviter le par-cœur.
- Projets natifs : `minSdk` 26 (Android 8), portrait verrouillé, barre de statut
  masquée (jeu plein écran), splash 0,8 s masqué dès que Phaser est prêt.
- L'AAB de release n'est signé que si `android/keystore.properties` existe
  (jamais commité) ; sans lui Gradle produit un AAB non signé.
