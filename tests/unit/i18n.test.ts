import { describe, expect, it } from 'vitest';
import en from '../../src/config/i18n/en.json';
import fr from '../../src/config/i18n/fr.json';
import { formatTime, setLang, t } from '../../src/core/i18n';

describe('i18n', () => {
  it('FR and EN define exactly the same keys', () => {
    expect(Object.keys(fr).sort()).toEqual(Object.keys(en).sort());
  });

  it('translates with placeholders and falls back to the key', () => {
    setLang('fr');
    expect(t('game.tier', { n: 3 })).toBe('PALIER 3');
    setLang('en');
    expect(t('game.tier', { n: 3 })).toBe('LEVEL 3');
    expect(t('does.not.exist')).toBe('does.not.exist');
  });

  it('formats durations', () => {
    expect(formatTime(0)).toBe('0:00');
    expect(formatTime(65.9)).toBe('1:05');
    expect(formatTime(905)).toBe('15:05');
  });
});
