import { expect, test } from 'vitest';
import { percentOfMost, pullRequestBars, weekDuration, weekLabel, weekRows } from './stats';

test('values scale to the highest one', () => {
  expect(percentOfMost([2, 4, 1])).toEqual([50, 100, 25]);
});

test('all zero, or nothing, scales to zero, not NaN', () => {
  expect(percentOfMost([0, 0])).toEqual([0, 0]);
  expect(percentOfMost([])).toEqual([]);
});

test('a day\'s pull request bar scales its parts to the period\'s busiest day', () => {
  const bars = pullRequestBars([
    { day: '2026-12-01', merged: 2, open: 1, draft: 0, closedUnmerged: 1 },
    { day: '2026-12-02', merged: 0, open: 0, draft: 0, closedUnmerged: 0 },
    { day: '2026-12-03', merged: 1, open: 0, draft: 1, closedUnmerged: 0 },
  ]);
  expect(bars.map((b) => b.parts.map((p) => p.height))).toEqual([[50, 25, 0, 25], [0, 0, 0, 0], [25, 0, 25, 0]]);
  expect(bars[0].parts.map((p) => p.kind)).toEqual(['merged', 'open', 'draft', 'closedUnmerged']);
  expect(bars[0].title).toBe('2026-12-01: 2 merged, 1 open, 1 closed unmerged');
  expect(bars[1].title).toBe('2026-12-02: none');
});

test('a week reads as w49', () => {
  expect(weekLabel('2026-W49')).toBe('w49');
  expect(weekLabel('2027-W01')).toBe('w01');
});

test('a week\'s time reads in minutes, hours, or days and hours', () => {
  expect(weekDuration(0)).toBe('0m');
  expect(weekDuration(45 * 60_000)).toBe('45m');
  expect(weekDuration(13 * 3_600_000 + 5 * 60_000)).toBe('13h 5m');
  expect(weekDuration(13 * 3_600_000)).toBe('13h');
  expect(weekDuration((4 * 24 + 2) * 3_600_000 + 20 * 60_000)).toBe('4d 2h');
  expect(weekDuration(7 * 24 * 3_600_000)).toBe('7d');
});

test('a week\'s bars are on one scale, a full bar being the whole week, and say what they show', () => {
  const rows = weekRows([
    { week: '2026-W48', machineMs: 42 * 3_600_000, waitingMs: 84 * 3_600_000, waitingItems: 9 },
    { week: '2026-W49', machineMs: 0, waitingMs: 170 * 3_600_000, waitingItems: 1 },
  ]);
  expect(rows).toEqual([
    { week: 'w48', machineWidth: 25, waitingWidth: 50, short: '1d 18h · 3d 12h', text: 'machine 1d 18h · waiting 3d 12h (9 items)' },
    { week: 'w49', machineWidth: 0, waitingWidth: 100, short: '0m · 7d 2h', text: 'machine 0m · waiting 7d 2h (1 item)' },
  ]);
});
