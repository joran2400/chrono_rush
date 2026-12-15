import { describe, expect, it } from 'vitest';
import { Chrono } from '../../src/core/Chrono';

describe('Chrono', () => {
  it('counts down and tracks survived time', () => {
    const c = new Chrono(10, 99);
    c.tick(3);
    expect(c.remaining).toBeCloseTo(7);
    expect(c.survived).toBeCloseTo(3);
  });

  it('expires exactly once and stops counting', () => {
    const c = new Chrono(2, 99);
    expect(c.tick(1)).toBe(false);
    expect(c.tick(5)).toBe(true);
    expect(c.remaining).toBe(0);
    expect(c.survived).toBeCloseTo(2);
    expect(c.tick(1)).toBe(false);
    expect(c.survived).toBeCloseTo(2);
  });

  it('is frozen while paused', () => {
    const c = new Chrono(10, 99);
    c.paused = true;
    c.tick(5);
    expect(c.remaining).toBe(10);
    expect(c.survived).toBe(0);
  });

  it('drains faster with a speed multiplier but scores real time', () => {
    const c = new Chrono(10, 99);
    c.tick(2, 2);
    expect(c.remaining).toBeCloseTo(6);
    expect(c.survived).toBeCloseTo(2);
    c.tick(10, 2);
    expect(c.survived).toBeCloseTo(5);
  });

  it('caps added time at maxTime', () => {
    const c = new Chrono(90, 99);
    expect(c.add(20)).toBeCloseTo(9);
    expect(c.remaining).toBe(99);
  });

  it('an uncapped gain can go above maxTime, and a capped one never takes it back', () => {
    const c = new Chrono(95, 99);
    expect(c.add(20, false)).toBe(20);
    expect(c.remaining).toBe(115);
    expect(c.add(5)).toBe(0);
    expect(c.remaining).toBe(115);
  });
});
