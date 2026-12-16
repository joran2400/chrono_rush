import {
  bossLevel,
  difficultyFor,
  difficultyLevel,
  drainMultiplier,
  gainFor,
  isBossTier,
  penaltyFor,
  skipCost,
} from './balance';
import { Chrono } from './Chrono';
import type { BalanceConfig } from './config';
import { Rng } from './rng';
import { Selector, type SelectorEntry, type SelectorSnapshot } from './Selector';

/** Everything a scene needs to launch one mini-game attempt. */
export interface RoundInfo {
  gameId: string;
  category: string;
  tier: number;
  difficulty: number;
  isBoss: boolean;
  /** Boss: 1-based index of this game in the boss (always 1: a boss is one game). */
  bossStep: number;
  /** Games to win to clear the boss (1). */
  bossSteps: number;
  /** Visible difficulty level (1..cfg.difficulty.levels). */
  level: number;
  /** Level the game is actually played at (level + boss bonus for bosses). */
  playLevel: number;
  /** Long mini-game: its win grants `gain.longBonus` extra seconds. */
  long: boolean;
  /** Seed for the mini-game Rng (a retry gets a new layout). */
  seed: number;
  /** 1 for the first try, 2+ for retries after a failure. */
  attempt: number;
  /** Sequential index of the round in the run. */
  index: number;
}

export type SessionPhase = 'playing' | 'timeUp' | 'over';
export type ContinueKind = 'ad' | 'purchase';

/**
 * Character powers, applied by the session (the UI never touches the chrono).
 * Defaults (NO_PERKS) leave the economy unchanged.
 */
export interface Perks {
  /** Extra seconds at the start of the run. */
  startBonus: number;
  /** Multiplies every time gain. */
  gainMultiplier: number;
  /** Multiplies every failure penalty. */
  penaltyMultiplier: number;
  /** Free skips granted at the start. */
  freeSkips: number;
  /** Failures forgiven (no penalty) per run. */
  shields: number;
  /** Automatic free revivals when the time runs out. */
  revives: number;
  /** Seconds granted by a revival. */
  reviveSeconds: number;
}

export const NO_PERKS: Perks = {
  startBonus: 0,
  gainMultiplier: 1,
  penaltyMultiplier: 1,
  freeSkips: 0,
  shields: 0,
  revives: 0,
  reviveSeconds: 0,
};

export type SessionEvent =
  | { type: 'round'; round: RoundInfo }
  | { type: 'perk'; perk: 'shield' | 'revive'; seconds: number }
  | { type: 'time'; delta: number; reason: 'success' | 'fail' | 'skip' | 'continue' }
  | { type: 'timeUp' }
  | { type: 'over'; stats: RunStats };

export interface RunStats {
  /** Score: real seconds survived. */
  survived: number;
  successes: number;
  fails: number;
  skipsUsed: number;
  continuesUsed: number;
  revivesUsed: number;
  /** A run is "pure" when no paid/ad continuation was used. */
  pure: boolean;
  tier: number;
  seed: number;
}

export interface SkipStatus {
  allowed: boolean;
  cost: number;
  remaining: number;
  /** True when the next skip is a free one (reward: ad, cosmetic...). */
  free: boolean;
  reason?: 'noSkipsLeft' | 'notEnoughTime' | 'notPlaying';
}

/** Append-only log kept for future server-side score validation. */
export interface LogEntry {
  t: number;
  kind: 'start' | 'success' | 'fail' | 'skip' | 'continue' | 'timeUp' | 'end';
  gameId?: string;
  tier?: number;
  perfect?: boolean;
}

/**
 * A run in progress, saved when the game is paused (or sent to background) so
 * it can be picked up again even after the app was closed. JSON-safe.
 */
export interface SessionSnapshot {
  v: 1;
  seed: number;
  perks: Perks;
  tier: number;
  roundIndex: number;
  successes: number;
  fails: number;
  skipsUsed: number;
  continuesUsed: number;
  freeSkips: number;
  shieldsLeft: number;
  revivesLeft: number;
  revivesUsed: number;
  remaining: number;
  survived: number;
  current: RoundInfo;
  rng: number;
  selectorRng: number;
  selector: SelectorSnapshot;
  log: LogEntry[];
}

/**
 * The run state machine. It owns the chrono, the economy, the skips and the
 * selection. The score can only change through this class: the UI reads it,
 * never writes it.
 */
export class GameSession {
  readonly chrono: Chrono;
  readonly log: LogEntry[] = [];
  phase: SessionPhase = 'playing';

  private readonly rng: Rng;
  private readonly selectorRng: Rng;
  private readonly selector: Selector;
  private readonly listeners: Array<(e: SessionEvent) => void> = [];
  private current!: RoundInfo;
  private tierValue = 0;
  private roundIndex = 0;
  private successes = 0;
  private fails = 0;
  private skipsUsed = 0;
  private continuesUsed = 0;
  private freeSkips = 0;
  private started = false;
  private shieldsLeft = 0;
  private revivesLeft = 0;
  private revivesUsed = 0;
  readonly perks: Perks;

  constructor(
    readonly cfg: BalanceConfig,
    games: readonly SelectorEntry[],
    readonly seed: number,
    perks: Partial<Perks> = {},
    /** Mini-games played at the end of previous runs, for variety. */
    recentGames: readonly string[] = [],
  ) {
    this.perks = { ...NO_PERKS, ...perks };
    this.rng = new Rng(seed);
    this.selectorRng = this.rng.fork();
    this.selector = new Selector(games, this.selectorRng, cfg.selector, recentGames);
    this.chrono = new Chrono(
      Math.min(cfg.maxTime, cfg.startTime + this.perks.startBonus),
      cfg.maxTime,
    );
    this.freeSkips = this.perks.freeSkips;
    this.shieldsLeft = this.perks.shields;
    this.revivesLeft = this.perks.revives;
  }

  get shields(): number {
    return this.shieldsLeft;
  }

  get revives(): number {
    return this.revivesLeft;
  }

  on(listener: (e: SessionEvent) => void): () => void {
    this.listeners.push(listener);
    return () => {
      const i = this.listeners.indexOf(listener);
      if (i >= 0) this.listeners.splice(i, 1);
    };
  }

  /** Mini-games played in this run, in order. */
  get playedGames(): readonly string[] {
    return this.selector.played;
  }

  get tier(): number {
    return this.tierValue;
  }

  get round(): RoundInfo {
    return this.current;
  }

  get speed(): number {
    return drainMultiplier(this.cfg, this.chrono.survived);
  }

  get stats(): RunStats {
    return {
      survived: this.chrono.survived,
      successes: this.successes,
      fails: this.fails,
      skipsUsed: this.skipsUsed,
      continuesUsed: this.continuesUsed,
      revivesUsed: this.revivesUsed,
      pure: this.continuesUsed === 0,
      tier: this.tierValue,
      seed: this.seed,
    };
  }

  /** State of a run in progress (null once it is over or before it started). */
  snapshot(): SessionSnapshot | null {
    if (!this.started || this.phase !== 'playing') return null;
    return {
      v: 1,
      seed: this.seed,
      perks: { ...this.perks },
      tier: this.tierValue,
      roundIndex: this.roundIndex,
      successes: this.successes,
      fails: this.fails,
      skipsUsed: this.skipsUsed,
      continuesUsed: this.continuesUsed,
      freeSkips: this.freeSkips,
      shieldsLeft: this.shieldsLeft,
      revivesLeft: this.revivesLeft,
      revivesUsed: this.revivesUsed,
      remaining: this.chrono.remaining,
      survived: this.chrono.survived,
      current: { ...this.current },
      rng: this.rng.getState(),
      selectorRng: this.selectorRng.getState(),
      selector: this.selector.snapshot(),
      log: this.log.map((e) => ({ ...e })),
    };
  }

  /**
   * Rebuilds a saved run, paused, on its current round (replayed from the
   * start). Null if the save is unusable (old format, unknown game).
   */
  static restore(
    cfg: BalanceConfig,
    games: readonly SelectorEntry[],
    snap: SessionSnapshot | null | undefined,
  ): GameSession | null {
    if (!snap || snap.v !== 1 || !snap.current) return null;
    if (!games.some((g) => g.id === snap.current.gameId)) return null;
    if (!(snap.remaining > 0)) return null;
    const s = new GameSession(cfg, games, snap.seed, snap.perks);
    s.started = true;
    s.tierValue = snap.tier;
    s.roundIndex = snap.roundIndex;
    s.successes = snap.successes;
    s.fails = snap.fails;
    s.skipsUsed = snap.skipsUsed;
    s.continuesUsed = snap.continuesUsed;
    s.freeSkips = snap.freeSkips;
    s.shieldsLeft = snap.shieldsLeft;
    s.revivesLeft = snap.revivesLeft;
    s.revivesUsed = snap.revivesUsed;
    s.chrono.remaining = snap.remaining;
    s.chrono.survived = snap.survived;
    s.current = { ...snap.current };
    s.rng.setState(snap.rng);
    s.selectorRng.setState(snap.selectorRng);
    s.selector.restore(snap.selector);
    s.log.push(...(snap.log ?? []));
    s.chrono.paused = true;
    return s;
  }

  start(): RoundInfo {
    if (this.started) throw new Error('Session already started');
    this.started = true;
    this.record('start');
    return this.newRound(this.selector.next());
  }

  /** Advances the chrono. Call every frame with the real dt (seconds). */
  tick(dt: number): void {
    if (this.phase !== 'playing') return;
    if (this.chrono.tick(dt, this.speed) && !this.tryRevive()) this.toTimeUp();
  }

  pause(): void {
    this.chrono.paused = true;
  }

  resume(): void {
    this.chrono.paused = false;
  }

  get paused(): boolean {
    return this.chrono.paused;
  }

  /** The current mini-game was won: add time, next tier, next game. */
  reportSuccess(perfect = false): RoundInfo | null {
    if (this.phase !== 'playing') return null;
    const gain =
      gainFor(this.cfg, this.tierValue, perfect, this.current.long) * this.perks.gainMultiplier;
    this.record('success', perfect);
    this.successes++;
    // Every gain (bosses included) is capped at maxTime.
    const added = this.chrono.add(gain);
    this.emit({ type: 'time', delta: added, reason: 'success' });
    this.tierValue++;
    return this.newRound(this.selector.next());
  }

  /** The current mini-game was lost: penalty, same game & level again. */
  reportFail(): RoundInfo | null {
    if (this.phase !== 'playing') return null;
    this.record('fail');
    this.fails++;
    if (this.shieldsLeft > 0) {
      this.shieldsLeft--;
      this.emit({ type: 'perk', perk: 'shield', seconds: 0 });
      return this.retry();
    }
    const penalty = penaltyFor(this.cfg, this.tierValue) * this.perks.penaltyMultiplier;
    const dead = this.chrono.subtract(penalty);
    this.emit({ type: 'time', delta: -penalty, reason: 'fail' });
    if (dead) {
      if (this.tryRevive()) return this.current;
      this.toTimeUp();
      return null;
    }
    return this.retry();
  }

  skipStatus(): SkipStatus {
    if (this.freeSkips > 0) {
      const ok = this.phase === 'playing';
      return {
        allowed: ok,
        cost: 0,
        remaining: this.freeSkips,
        free: true,
        reason: ok ? undefined : 'notPlaying',
      };
    }
    const cost = skipCost(this.cfg, this.tierValue, this.skipsUsed);
    const remaining = Math.max(0, this.cfg.skip.maxPerRun - this.skipsUsed);
    const base = { cost, remaining, free: false };
    if (this.phase !== 'playing') return { ...base, allowed: false, reason: 'notPlaying' };
    if (remaining <= 0) return { ...base, allowed: false, reason: 'noSkipsLeft' };
    // Strictly greater: a skip can never kill the player.
    if (this.chrono.remaining <= cost) return { ...base, allowed: false, reason: 'notEnoughTime' };
    return { ...base, allowed: true };
  }

  /**
   * Grants a free skip (future rewards: rewarded ad, cosmetic perk...). Free
   * skips cost no time and do not use the per-run quota.
   */
  grantFreeSkip(count = 1): void {
    this.freeSkips += count;
  }

  /** Pays time to swap the current game for another one. Tier unchanged. */
  skip(): RoundInfo | null {
    const status = this.skipStatus();
    if (!status.allowed) return null;
    this.record('skip');
    if (status.free) this.freeSkips--;
    else this.skipsUsed++;
    this.chrono.subtract(status.cost);
    this.emit({ type: 'time', delta: -status.cost, reason: 'skip' });
    return this.newRound(this.selector.next([this.current.gameId]));
  }

  canContinue(): boolean {
    return this.phase === 'timeUp' && this.continuesUsed < this.cfg.continue.maxPerRun;
  }

  get continuesLeft(): number {
    return Math.max(0, this.cfg.continue.maxPerRun - this.continuesUsed);
  }

  /**
   * Called once the ad was watched / the purchase validated. Replays the
   * current game.
   */
  continueWith(kind: ContinueKind): RoundInfo | null {
    if (!this.canContinue()) return null;
    this.continuesUsed++;
    const c = this.cfg.continue;
    const seconds = kind === 'ad' ? c.adSeconds : c.purchaseSeconds;
    this.phase = 'playing';
    this.record('continue');
    this.chrono.add(seconds);
    this.emit({ type: 'time', delta: seconds, reason: 'continue' });
    return this.retry();
  }

  /** Ends the run (from the time-up screen or by quitting). */
  end(): RunStats {
    if (this.phase !== 'over') {
      this.phase = 'over';
      this.record('end');
      this.emit({ type: 'over', stats: this.stats });
    }
    return this.stats;
  }

  /** Character revival: free seconds and the current game again. */
  private tryRevive(): boolean {
    if (this.revivesLeft <= 0) return false;
    this.revivesLeft--;
    this.revivesUsed++;
    const seconds = this.perks.reviveSeconds;
    this.chrono.add(seconds);
    this.emit({ type: 'perk', perk: 'revive', seconds });
    this.emit({ type: 'time', delta: seconds, reason: 'continue' });
    this.retry();
    return true;
  }

  private toTimeUp(): void {
    this.phase = 'timeUp';
    this.record('timeUp');
    this.emit({ type: 'timeUp' });
  }

  private retry(): RoundInfo {
    const r: RoundInfo = {
      ...this.current,
      seed: this.rng.fork().seed,
      attempt: this.current.attempt + 1,
      index: ++this.roundIndex,
    };
    this.current = r;
    this.emit({ type: 'round', round: r });
    return r;
  }

  private newRound(entry: SelectorEntry): RoundInfo {
    const tier = this.tierValue;
    const isBoss = isBossTier(this.cfg, tier);
    const r: RoundInfo = {
      gameId: entry.id,
      category: entry.category,
      tier,
      difficulty: difficultyFor(this.cfg, tier),
      isBoss,
      bossStep: 1,
      bossSteps: 1,
      level: difficultyLevel(this.cfg, tier),
      playLevel: isBoss ? bossLevel(this.cfg, tier) : difficultyLevel(this.cfg, tier),
      long: (entry.duration ?? 0) >= this.cfg.gain.longThreshold,
      seed: this.rng.fork().seed,
      attempt: 1,
      index: this.started && this.current ? ++this.roundIndex : this.roundIndex,
    };
    this.current = r;
    this.emit({ type: 'round', round: r });
    return r;
  }

  private record(kind: LogEntry['kind'], perfect?: boolean): void {
    this.log.push({
      t: Math.round(this.chrono.survived * 1000) / 1000,
      kind,
      gameId: this.current?.gameId,
      tier: this.tierValue,
      perfect,
    });
  }

  private emit(e: SessionEvent): void {
    for (const l of this.listeners.slice()) l(e);
  }
}
