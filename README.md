# CHRONO RUSH

Jeu mobile (iOS + Android) de survie au chrono : tu démarres avec 60 s, des
mini-jeux s'enchaînent, chaque réussite rajoute du temps, chaque échec en
retire et relance le même mini-jeu. Le chrono ne s'arrête jamais. Le score est
le temps total survécu.

Stack : TypeScript strict, Phaser 3, Vite, Capacitor 9, Vitest, Playwright.

## Installation

Prérequis : Node 20+ (testé avec Node 22), npm. Pour Android : JDK 21 et le SDK
Android. Pour iOS : un Mac avec Xcode 16+.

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

## Catalogue v1 (12 mini-jeux)

| id            | Nom             | Catégorie   | Mécanique                             | Ce qui monte avec la difficulté                         |
| ------------- | --------------- | ----------- | ------------------------------------- | ------------------------------------------------------- |
| `memory`      | Memory          | mémoire     | paires de cartes                      | 3 → 10 paires, aperçu plus court, moins de coups        |
| `simon`       | Simon           | mémoire     | répéter une séquence                  | longueur 3 → 7, flashs plus rapides                     |
| `odd-one-out` | Trouve l'intrus | observation | toucher l'élément différent           | grille 3×3 → 7×7, différence plus subtile, 1 → 3 intrus |
| `cups`        | Gobelets        | observation | suivre la balle                       | 3 → 5 gobelets, 3 → 10 échanges plus rapides            |
| `needle`      | Aiguille        | réflexe     | arrêter l'aiguille dans la zone       | vitesse, zone plus étroite, 1 → 3 touches               |
| `targets`     | Cibles          | réflexe     | toucher les vertes, éviter les rouges | quota, durée de vie, part de rouges                     |
| `dodge`       | Esquive         | réflexe     | glisser pour éviter les murs          | vitesse de chute, cadence, une seule ouverture          |
| `runner`      | Saut            | arcade      | sauter au-dessus des pics             | vitesse, nombre d'obstacles, pics doubles               |
| `sort`        | Tri             | réflexion   | glisser vers le bon bac               | nombre d'objets, tri par forme avec couleurs trompeuses |
| `quiz`        | Quiz            | quiz        | QCM / vrai-faux (JSON FR/EN)          | 1 → 3 questions, questions plus dures, moins de temps   |
| `math`        | Calcul mental   | quiz        | choisir le résultat                   | +, −, ×, opérations en deux temps                       |
| `stack`       | Tour            | précision   | empiler des blocs coulissants         | 4 → 8 étages, vitesse, tolérance du « parfait »         |

**Bac à sable** (menu > Bac à sable) : choisir un jeu, régler la difficulté
(0 à 1, curseur ou −/+), jouer seul sans chrono. « AUTO » le fait jouer par
son pilote de test (démo), « REJOUER » relance une nouvelle disposition.

La banque de questions du quiz est dans `src/config/quiz/questions.json` :
`answers[0]` est la bonne réponse (mélangée à l'affichage), `difficulty` de 1 à 3.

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

Tous les nombres sont dans `src/config/balance.json` :

- `gain` : gain = max(min, base × decay^palier), + `perfectBonus` si parfait ;
- `penalty` : pénalité = min(max, base + palier × perTier) ;
- `difficulty` : sigmoïde lissée de `start` à `max`, centrée sur `midTier` ;
- `boss` : tous les `every` paliers, difficulté + `difficultyBonus`, gain et pénalité multipliés ;
- `drain` : « mur » de fin de partie, le chrono s'accélère après `startAt` secondes ;
- `skip` : coût = max(base + palier × perTier, gain du palier + marge) + passes déjà utilisées × perUse ;
- `continue` : secondes rendues par une pub / un achat, nombre max par partie.

## Décisions mineures

- Port de dev **5199** (le 5173 est déjà utilisé par un autre projet sur cette machine).
- Le canvas est rendu à la résolution de l'écran (densité plafonnée à 2 pour les
  téléphones d'entrée de gamme), espace de conception 720 × 1280 minimum.
- Le coût d'une passe a un plancher « gain du palier + 1 s » : la règle
  « passer n'est jamais plus rentable que jouer » prime sur la formule de départ
  (8 s au début), puisque le gain de départ est de 12 s.
- Le chrono est plafonné (`maxTime`, 99 s) pour éviter d'accumuler une réserve énorme.
- Un échec relance le même mini-jeu au même niveau mais avec une nouvelle
  disposition (nouvelle graine), pour éviter le par-cœur.
