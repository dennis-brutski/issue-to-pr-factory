import { expect, test } from 'vitest';
import { percentOfMost, pullRequestBars, weekLabel } from './stats';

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
