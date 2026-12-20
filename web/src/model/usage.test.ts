import { expect, test } from 'vitest';
import { makeRun } from '../components/live/fixtures';
import { usageOf } from './usage';

const used = { costUsd: 3.5, tokensIn: 2000, cachedIn: 1000, tokensOut: 812, sessions: 2 };

test('no session runs: the figures as they are, zeros too', () => {
  expect(usageOf(makeRun(used))).toEqual({ cost: '≈ $3.50', tin: '2.0k', cached: '50%', tout: '812', note: null });
  expect(usageOf(makeRun())).toEqual({ cost: '≈ $0.00', tin: '0', cached: '0%', tout: '0', note: null });
});

test('the first session runs: dashes, and the note', () => {
  expect(usageOf(makeRun({ session: 'gate', sessions: 1 }))).toEqual({ cost: '–', tin: '–', cached: '–', tout: '–', note: 'counted when a session ends' });
});

test('a later session runs: the figures so far, and the note', () => {
  expect(usageOf(makeRun({ ...used, session: 'review' }))).toEqual({ cost: '≈ $3.50', tin: '2.0k', cached: '50%', tout: '812', note: 'counted when a session ends' });
});
