import type { MiniGameDefinition } from './types';

/**
 * Wraps a mini-game definition: type-checks it and validates the static rules
 * of the contract (instruction <= 6 words, kebab-case id).
 */
export function defineMiniGame(def: MiniGameDefinition): MiniGameDefinition {
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(def.id)) throw new Error(`Invalid mini-game id "${def.id}"`);
  for (const lang of ['fr', 'en'] as const) {
    const words = def.instruction[lang].trim().split(/\s+/).length;
    if (words > 6) throw new Error(`${def.id}: instruction (${lang}) must be 6 words max`);
  }
  return def;
}
