import { describe, expect, it } from 'vitest';
import { ago, cachedPercent, clock, duration, kindTitle, money, sessionTitle, timeOfDay, tokens, dateTime } from './format';

describe('clock', () => {
  it.each([
    [42, '0:42'],
    [3725, '1:02:05'],
    [-5, '0:00'],
    [NaN, '0:00'],
  ])('%s → %s', (seconds, text) => {
    expect(clock(seconds)).toBe(text);
  });
});

describe('duration', () => {
  it.each([
    [2, '2s'],
    [362, '6m02s'],
    [360, '6m'],
    [1320, '22m'],
    [4320, '1h 12m'],
    [-5, '0s'],
    [NaN, '0s'],
  ])('%s → %s', (seconds, text) => {
    expect(duration(seconds)).toBe(text);
  });
});

describe('tokens', () => {
  it.each([
    [812, '812'],
    [1500, '1.5k'],
    [195000, '195k'],
    [1300000, '1.3M'],
    [-5, '0'],
    [NaN, '0'],
  ])('%s → %s', (n, text) => {
    expect(tokens(n)).toBe(text);
  });
});

describe('money', () => {
  it.each([
    [3.52, '≈ $3.52'],
    [-5, '≈ $0.00'],
    [NaN, '≈ $0.00'],
  ])('%s → %s', (usd, text) => {
    expect(money(usd)).toBe(text);
  });
});

describe('ago', () => {
  const now = Date.parse('2026-12-03T12:00:00Z');

  it.each([
    ['30 s', 30_000, 'now'],
    ['5 min', 5 * 60_000, '5m'],
    ['3 h', 3 * 3_600_000, '3h'],
    ['2 days', 2 * 86_400_000, '2d'],
    ['a time ahead of now', -5 * 60_000, 'now'],
  ])('%s → %s', (_name, passed, text) => {
    expect(ago(now - passed, now)).toBe(text);
  });

  it('reads an unknown time as now', () => {
    expect(ago(NaN, now)).toBe('now');
  });
});

describe('timeOfDay', () => {
  it('is the local time as HH:MM:SS', () => {
    expect(timeOfDay(new Date(2026, 11, 3, 9, 5, 7).getTime())).toBe('09:05:07');
    expect(timeOfDay(new Date(2026, 11, 3, 23, 59, 0).getTime())).toBe('23:59:00');
  });
});

describe('dateTime', () => {
  it('is the local date and time as YYYY-MM-DD HH:MM', () => {
    expect(dateTime(new Date(2026, 10, 3, 9, 5, 7).getTime())).toBe('2026-11-03 09:05');
    expect(dateTime(new Date(2026, 0, 31, 23, 59).getTime())).toBe('2026-01-31 23:59');
  });
});

describe('cachedPercent', () => {
  it.each([
    [2000, 1000, 50],
    [3, 1, 33],
    [0, 0, 0],
    [0, 5, 0],
  ])('%s in, %s cached → %s', (tokensIn, cachedIn, pct) => {
    expect(cachedPercent({ tokensIn, cachedIn })).toBe(pct);
  });
});

describe('kindTitle', () => {
  it.each([
    ['factory', 'A step the factory runs itself, no agent'],
    ['agent', 'A step an agent session runs'],
  ])('%s → %s', (kind, text) => {
    expect(kindTitle(kind)).toBe(text);
  });
});

describe('sessionTitle', () => {
  it.each([
    ['factory', 'Logged by the factory itself'],
    ['implement', 'Logged by the implement agent session'],
  ])('%s → %s', (session, text) => {
    expect(sessionTitle(session)).toBe(text);
  });
});
