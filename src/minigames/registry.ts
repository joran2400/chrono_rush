import type { SelectorEntry } from '../core/Selector';
import type { MiniGameDefinition } from './sdk/types';

/**
 * Central registry. Every file named `*.game.ts` under src/minigames/<category>/
 * that default-exports a MiniGameDefinition is picked up automatically:
 * adding a mini-game = adding one file.
 */
const modules = import.meta.glob<{ default: MiniGameDefinition }>(
  ['./*/*.game.ts', '!./_template/**'],
  { eager: true },
);

function load(): MiniGameDefinition[] {
  const defs: MiniGameDefinition[] = [];
  const ids = new Set<string>();
  for (const [path, mod] of Object.entries(modules)) {
    const def = mod.default;
    if (!def || typeof def.create !== 'function') {
      throw new Error(`${path}: default export must be a MiniGameDefinition (use defineMiniGame)`);
    }
    if (ids.has(def.id)) throw new Error(`Duplicate mini-game id "${def.id}" (${path})`);
    ids.add(def.id);
    defs.push(def);
  }
  return defs.sort((a, b) => a.id.localeCompare(b.id));
}

export const MiniGameRegistry = {
  all: load(),

  get(id: string): MiniGameDefinition {
    const def = this.all.find((d) => d.id === id);
    if (!def) throw new Error(`Unknown mini-game "${id}"`);
    return def;
  },

  /** Lightweight entries for the core Selector (no rendering code). */
  selectorEntries(): SelectorEntry[] {
    return this.all.map((d) => ({
      id: d.id,
      category: d.category,
      weight: d.weight,
      // Typical attempt of a medium player at a medium difficulty.
      duration: d.simulateDuration(0.5, 0.6),
    }));
  },
};

export { defineMiniGame } from './sdk/define';
