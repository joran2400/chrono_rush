import { localDay } from '../core/characters';
import {
  applyCoins,
  applyRun,
  emptyStats,
  sanitizeStats,
  type PlayerStats,
  type RunSummary,
} from '../core/stats';
import type { StorageService } from './StorageService';

const KEY = 'stats.v1';

/** Lifetime player statistics, persisted locally. Writes are serialized. */
export class StatsService {
  private stats: PlayerStats = emptyStats();
  private loading: Promise<PlayerStats> | null = null;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly storage: StorageService,
    private readonly today: () => string = () => localDay(),
  ) {}

  load(): Promise<PlayerStats> {
    this.loading ??= this.storage.get<unknown>(KEY).then((raw) => {
      this.stats = sanitizeStats(raw);
      return this.stats;
    });
    return this.loading;
  }

  get current(): PlayerStats {
    return this.stats;
  }

  /** Records a finished run. */
  recordRun(run: RunSummary): Promise<PlayerStats> {
    return this.update((s) => applyRun(s, run, this.today()));
  }

  /** Coins earned by a run (after the daily cap). */
  addCoins(n: number): Promise<PlayerStats> {
    return this.update((s) => applyCoins(s, n));
  }

  reset(): Promise<PlayerStats> {
    return this.update(() => emptyStats());
  }

  private update(fn: (s: PlayerStats) => PlayerStats): Promise<PlayerStats> {
    const next = this.queue.then(async () => {
      await this.load();
      this.stats = fn(this.stats);
      await this.storage.set(KEY, this.stats);
      return this.stats;
    });
    this.queue = next.catch(() => undefined);
    return next;
  }
}
