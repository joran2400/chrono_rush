import type { SessionSnapshot } from '../core/GameSession';
import type { GameResult } from '../core/stats';
import type { StorageService } from './StorageService';

const KEY = 'run.v1';

/** A run in progress, with the bits of UI state the end-of-run stats need. */
export interface SavedRun {
  session: SessionSnapshot;
  hero: string;
  games: GameResult[];
  skips: number;
  /** Date.now() of the save (informative). */
  at: number;
}

/**
 * Keeps the current run on disk so a paused game (or one the phone closed in
 * the background) can be picked up exactly where it was, hours or days later.
 */
export class RunSaveService {
  constructor(private readonly storage: StorageService) {}

  async save(run: SavedRun): Promise<void> {
    await this.storage.set(KEY, run);
  }

  async load(): Promise<SavedRun | null> {
    const r = await this.storage.get<SavedRun>(KEY);
    return r && r.session && typeof r.hero === 'string' ? r : null;
  }

  async clear(): Promise<void> {
    await this.storage.remove(KEY);
  }
}
