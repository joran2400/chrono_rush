import { describe, expect, it } from 'vitest';
import { difficultyFor, gainFor, penaltyFor, skipCost } from '../../src/core/balance';
import { defaultBalance as cfg, withBalance } from '../../src/core/config';
import { GameSession, type SessionEvent } from '../../src/core/GameSession';

const games = [
  { id: 'memory', category: 'memory' },
  { id: 'odd', category: 'observation' },
  { id: 'quiz', category: 'quiz' },
];

function newSession(config = cfg) {
  const s = new GameSession(config, games, 123);
  const events: SessionEvent[] = [];
  s.on((e) => events.push(e));
  s.start();
  return { s, events };
}

describe('GameSession', () => {
  it('starts with the configured chrono and a first round at tier 0', () => {
    const { s } = newSession();
    expect(s.chrono.remaining).toBe(cfg.startTime);
    expect(s.round.tier).toBe(0);
    expect(s.round.attempt).toBe(1);
  });

  it('the chrono keeps running whatever happens in the mini-game', () => {
    const { s } = newSession();
    s.tick(5);
    expect(s.chrono.remaining).toBeCloseTo(cfg.startTime - 5);
    expect(s.stats.survived).toBeCloseTo(5);
  });

  it('success adds time, increases the tier and changes the game', () => {
    const { s } = newSession();
    s.tick(20);
    const before = s.chrono.remaining;
    const first = s.round.gameId;
    const next = s.reportSuccess(false)!;
    expect(s.chrono.remaining).toBeCloseTo(before + gainFor(cfg, 0, false));
    expect(next.tier).toBe(1);
    expect(next.gameId).not.toBe(first);
    expect(s.stats.successes).toBe(1);
  });

  it('failure removes time and restarts the same game at the same level', () => {
    const { s } = newSession();
    s.reportSuccess();
    const round = s.round;
    const before = s.chrono.remaining;
    const retry = s.reportFail()!;
    expect(s.chrono.remaining).toBeCloseTo(before - penaltyFor(cfg, 1));
    expect(retry.gameId).toBe(round.gameId);
    expect(retry.tier).toBe(round.tier);
    expect(retry.difficulty).toBe(round.difficulty);
    expect(retry.attempt).toBe(2);
  });

  it('reaching 0 goes to timeUp; nothing is accepted until continue/end', () => {
    const { s, events } = newSession();
    s.tick(cfg.startTime + 1);
    expect(s.phase).toBe('timeUp');
    expect(events.some((e) => e.type === 'timeUp')).toBe(true);
    expect(s.reportSuccess()).toBeNull();
    expect(s.skip()).toBeNull();
    s.tick(10);
    expect(s.stats.survived).toBeCloseTo(cfg.startTime);
  });

  it('a failure can kill the player', () => {
    const { s } = newSession();
    s.tick(cfg.startTime - 1);
    expect(s.reportFail()).toBeNull();
    expect(s.phase).toBe('timeUp');
  });

  it('continue adds time, replays the same game and marks the run as not pure', () => {
    const { s } = newSession();
    const game = s.round.gameId;
    s.tick(100);
    const r = s.continueWith('ad')!;
    expect(s.phase).toBe('playing');
    expect(s.chrono.remaining).toBeCloseTo(cfg.continue.adSeconds);
    expect(r.gameId).toBe(game);
    expect(s.stats.pure).toBe(false);
  });

  it('continues are limited per run', () => {
    const { s } = newSession();
    for (let i = 0; i < cfg.continue.maxPerRun; i++) {
      s.tick(1000);
      expect(s.continueWith('purchase')).not.toBeNull();
    }
    s.tick(1000);
    expect(s.canContinue()).toBe(false);
    expect(s.continueWith('ad')).toBeNull();
    const stats = s.end();
    expect(stats.continuesUsed).toBe(cfg.continue.maxPerRun);
    expect(s.phase).toBe('over');
  });

  it('a pure run stays pure', () => {
    const { s } = newSession();
    s.tick(1000);
    expect(s.end().pure).toBe(true);
  });

  it('pause freezes the chrono (background)', () => {
    const { s } = newSession();
    s.pause();
    s.tick(30);
    expect(s.chrono.remaining).toBe(cfg.startTime);
    s.resume();
    s.tick(1);
    expect(s.chrono.remaining).toBeCloseTo(cfg.startTime - 1);
  });

  it('score cannot be changed from outside except through the session API', () => {
    const { s } = newSession();
    const stats = s.stats;
    stats.survived = 99999;
    expect(s.stats.survived).toBe(0);
  });

  it('logs every action for later validation', () => {
    const { s } = newSession();
    s.reportSuccess(true);
    s.reportFail();
    s.skip();
    expect(s.log.map((l) => l.kind)).toEqual(['start', 'success', 'fail', 'skip']);
  });
});

describe('bosses', () => {
  function toBoss() {
    const { s, events } = newSession();
    for (let i = 0; i < cfg.boss.every; i++) s.reportSuccess(false);
    return { s, events };
  }

  it('a boss is a single game played several levels above the current one', () => {
    const { s } = toBoss();
    const tier = cfg.boss.every;
    expect(s.round.isBoss).toBe(true);
    expect(s.round.bossSteps).toBe(1);
    expect(s.round.playLevel).toBe(s.round.level + cfg.boss.levelBonus);
    expect(s.round.difficulty).toBeGreaterThan(difficultyFor(cfg, tier - 1) + 0.2);
    const before = s.chrono.remaining;
    const r = s.reportSuccess(false)!;
    // A boss pays like the others, within the chrono cap.
    expect(s.chrono.remaining).toBeCloseTo(
      Math.min(cfg.maxTime, before + gainFor(cfg, tier, false)),
    );
    expect(s.chrono.remaining).toBeLessThanOrEqual(cfg.maxTime);
    expect(r.tier).toBe(tier + 1);
    expect(r.isBoss).toBe(false);
  });

  it('rounds carry a visible difficulty level that goes up every tiersPerLevel tiers', () => {
    const { s } = newSession();
    expect(s.round.level).toBe(1);
    for (let i = 0; i < cfg.difficulty.tiersPerLevel; i++) s.reportSuccess(false);
    expect(s.round.level).toBe(2);
  });
});

describe('long games and coin revivals', () => {
  it('long mini-games grant a small extra gain', () => {
    const long = [
      { id: 'a', category: 'x', duration: 30 },
      { id: 'b', category: 'y', duration: 30 },
    ];
    const s = new GameSession(cfg, long, 5);
    s.start();
    expect(s.round.long).toBe(true);
    s.tick(30);
    const before = s.chrono.remaining;
    s.reportSuccess(false);
    expect(s.chrono.remaining).toBeCloseTo(before + gainFor(cfg, 0, false) + cfg.gain.longBonus);
  });
});

describe('skips', () => {
  it('cost time, change the game, keep the tier, grant nothing', () => {
    const { s, events } = newSession();
    s.reportSuccess();
    s.reportSuccess();
    const round = s.round;
    const before = s.chrono.remaining;
    const cost = skipCost(cfg, 2, 0);
    const next = s.skip()!;
    expect(next.gameId).not.toBe(round.gameId);
    expect(next.tier).toBe(round.tier);
    expect(s.chrono.remaining).toBeCloseTo(before - cost);
    expect(events.filter((e) => e.type === 'time' && e.reason === 'skip')).toHaveLength(1);
  });

  it('are limited per run and get more expensive', () => {
    const config = withBalance({ startTime: 99, maxTime: 99 });
    const { s } = newSession(config);
    const costs: number[] = [];
    for (let i = 0; i < config.skip.maxPerRun; i++) {
      costs.push(s.skipStatus().cost);
      expect(s.skip()).not.toBeNull();
    }
    expect(costs[1]).toBeGreaterThan(costs[0]);
    const st = s.skipStatus();
    expect(st.allowed).toBe(false);
    expect(st.reason).toBe('noSkipsLeft');
    expect(s.skip()).toBeNull();
  });

  it('are disabled when the remaining time is not above the cost (no accidental suicide)', () => {
    const { s } = newSession();
    const cost = s.skipStatus().cost;
    s.tick(cfg.startTime - cost);
    expect(s.chrono.remaining).toBeCloseTo(cost);
    const st = s.skipStatus();
    expect(st.allowed).toBe(false);
    expect(st.reason).toBe('notEnoughTime');
    expect(s.skip()).toBeNull();
    expect(s.phase).toBe('playing');
  });

  it('free skips (future reward) cost nothing and do not use the quota', () => {
    const { s } = newSession();
    s.grantFreeSkip();
    const before = s.chrono.remaining;
    const st = s.skipStatus();
    expect(st).toMatchObject({ allowed: true, cost: 0, free: true });
    expect(s.skip()).not.toBeNull();
    expect(s.chrono.remaining).toBe(before);
    const after = s.skipStatus();
    expect(after.free).toBe(false);
    expect(after.remaining).toBe(cfg.skip.maxPerRun);
  });
});

describe('saving a run in progress', () => {
  it('a snapshot restored (through JSON) continues exactly like the original', () => {
    const { s } = newSession();
    for (let i = 0; i < 7; i++) {
      s.tick(3);
      if (i % 3 === 2) s.reportFail();
      else s.reportSuccess(i % 2 === 0);
    }
    const snap = JSON.parse(JSON.stringify(s.snapshot()));
    const r = GameSession.restore(cfg, games, snap)!;
    expect(r).not.toBeNull();
    expect(r.paused).toBe(true);
    expect(r.stats).toEqual(s.stats);
    expect(r.round).toEqual(s.round);
    expect(r.chrono.remaining).toBeCloseTo(s.chrono.remaining);
    r.resume();
    // Same future: same picks, same seeds.
    for (let i = 0; i < 5; i++) {
      expect(r.reportSuccess(false)).toEqual(s.reportSuccess(false));
    }
  });

  it('no snapshot once the run is over, and broken saves are refused', () => {
    const { s } = newSession();
    const snap = s.snapshot()!;
    s.end();
    expect(s.snapshot()).toBeNull();
    expect(GameSession.restore(cfg, games, null)).toBeNull();
    expect(
      GameSession.restore(cfg, games, { ...snap, current: { ...snap.current, gameId: 'gone' } }),
    ).toBeNull();
  });
});
