# CHRONO RUSH — guide for Claude / contributors

Mobile game (iOS + Android): survive as long as possible while a chrono runs
down; chained mini-games add time on success, remove time on failure.

## Commands

| Command               | What it does                                                                               |
| --------------------- | ------------------------------------------------------------------------------------------ |
| `npm run dev`         | Dev server on http://localhost:5199 (port 5173 is used by another project on this machine) |
| `npm test`            | Vitest unit tests (core logic + contract of every mini-game)                               |
| `npm run test:e2e`    | Playwright smoke test, mobile viewport 390x844, screenshots in `test-results/`             |
| `npm run lint`        | ESLint + Prettier check (`npm run format` to fix)                                          |
| `npm run typecheck`   | `tsc --noEmit`                                                                             |
| `npm run simulate`    | Balance simulator (bots), writes `reports/`                                                |
| `npm run build`       | Typecheck + production build to `dist/`                                                    |
| `npm run cap:sync`    | Build + copy web assets into the native projects                                           |
| `npm run android:apk` | Debug APK (`android/app/build/outputs/apk/debug/`)                                         |
| `npm run android:aab` | Release AAB, signed if `android/keystore.properties` exists                                |
| `npm run assets`      | Regenerate icons + splash from code (`tools/generate-assets.ts`)                           |

A phase / feature is done only when `npm test`, `npm run lint`, `npm run typecheck`
and `npm run test:e2e` all pass AND the screenshots were looked at.

Capacitor 9 CLI needs Node >= 24: `node@24` is a local devDependency, so npm
scripts work on Node 22. Run the CLI by hand with `npm exec -- cap <cmd>`.
Publishing steps: `PUBLISHING.md`.

## Architecture

```
src/core/        Pure TS game logic: GameSession (state machine), Chrono, balance
                 formulas, Selector, Rng, i18n. NO Phaser, NO DOM.
src/config/      balance.json (every tunable number), characters.json (heroes, chests,
                 coins) + i18n/fr.json, en.json
src/minigames/   One folder per category, one `*.game.ts` file per mini-game.
  sdk/           Contract: MiniGame base class, Stage (renderer-agnostic scene
                 graph), params helpers, palette, shapes, HeadlessRun harness.
  registry.ts    Auto-loads every `*/*.game.ts` via import.meta.glob.
src/ui/          Phaser-side helpers: StageRenderer (Stage -> Phaser), widgets, layout.
src/scenes/      Phaser scenes (Menu, Game, GameOver, ...).
src/services/    Storage, leaderboard, monetization, analytics, audio, haptics —
                 each behind an interface with a mock/local implementation.
tools/           simulate.ts + calibrate.ts, engine in tools/sim/engine.ts (bots, targets).
tests/unit       Vitest.   tests/e2e  Playwright.
```

Flow: Menu > Heroes (pick a character, its `perks` go to the session) > Game.
`GameScene` owns a `GameSession`. Each round it creates the mini-game
(`def.create()`), calls `init(ctx, difficulty)`, then `update(dt)` every frame.
The mini-game reports through `ctx.success(perfect)` / `ctx.fail()`; the
session applies the economy and emits the next `round`.

## Rules — never break these

1. **`src/core` and `src/minigames` never import Phaser** (enforced by ESLint
   `no-restricted-imports`). Mini-games draw only through `Stage`.
2. A mini-game knows only its difficulty, its seeded `ctx.rng` and the stage.
   Never the chrono, the score, the network, `Math.random()` for gameplay
   (use `this.rng`; `Math.random` is tolerated only for pure visual particles).
3. The score lives in `GameSession` only. UI reads `session.stats`, never writes it.
4. Every balance number lives in `src/config/balance.json`. Re-run
   `npm run simulate` after touching it and check the targets.
5. Skip cost must always exceed the gain at the same tier (enforced in
   `skipCost` + tested). A skip can never kill the player.
6. Mini-game instruction text: 6 words max, FR + EN, plus a `help` sentence (18 words max).
7. Each mini-game defines >= 5 difficulty levels as parameter rows
   (`levelParams`), never duplicated code per level.
8. No external licensed asset: vector shapes in code, sounds synthesized.
9. Portrait only. Design space is 720 wide; use `stage.width/height`, never
   hard-code the height.
10. Commit at the end of each phase with a clear message.

## Adding a mini-game

See README.md § "Ajouter un mini-jeu". Short version: copy
`src/minigames/_template/template.game.ts` into
`src/minigames/<category>/<id>.game.ts`, implement `setup()`, levels, the sim
profile and the test driver. The registry, selector, sandbox and contract tests
pick it up automatically.

## Conventions

- TypeScript strict, ES modules, Prettier (single quotes, width 100).
- Time is in **seconds** everywhere (dt, durations, delays).
- Colors from `NEON` / `DISTINCT` (`src/minigames/sdk/palette.ts`).
- User-facing strings: `t('key')` with keys in both `fr.json` and `en.json`.
- Debug hooks `window.__game` / `window.__chrono` exist in dev builds only.
