import { expect, test } from 'vitest';
import { makeInbox, makeReady, makeSetup, makeStopped } from '../components/inbox/fixtures';
import { detailOf, itemsOf, shown } from './inbox';

const box = makeInbox({
  stopped: [
    makeStopped({ number: 1, at: '2026-12-03T08:00:00Z' }),
    makeStopped({ number: 2, at: '2026-12-03T09:00:00Z' }),
    makeStopped({ number: 3, at: null, label: null }),
  ],
  setup: [makeSetup({ number: 2, at: '2026-12-03T09:00:00Z' })],
  ready: [makeReady(5), makeReady(4)],
});

test('a setup stop shows once, as setup; the newest stop comes first, hand-set labels and ready issues after', () => {
  expect(itemsOf(box).map((i) => [i.kind, i.item.number])).toEqual([['setup', 2], ['stopped', 1], ['stopped', 3], ['ready', 5], ['ready', 4]]);
});

test('no inbox yet has no items', () => {
  expect(itemsOf(null)).toEqual([]);
});

test.each([
  ['all', [2, 1, 3, 5, 4]],
  ['stopped', [1, 3]],
  ['setup', [2]],
  ['ready', [5, 4]],
] as const)('the filter %s keeps only its kind', (filter, numbers) => {
  expect(shown(itemsOf(box), filter).map((i) => i.item.number)).toEqual(numbers);
});

test('a stop\'s detail is its first paragraph after the heading, the rest is more', () => {
  const stop = '🏭 **Factory stopped (implement).**\n\n`npm test` failed when the factory ran the checks:\n\nexpected 1, got 2\n\nRemove the `agent:needs-human` label to try again.';
  expect(detailOf(stop)).toEqual({
    detail: '`npm test` failed when the factory ran the checks:',
    more: '`npm test` failed when the factory ran the checks:\n\nexpected 1, got 2\n\nRemove the `agent:needs-human` label to try again.',
  });
});

test('a one-paragraph stop has no more, and a hand-set label says so', () => {
  expect(detailOf('🏭 **Factory stopped (merge).**\n\nThe merge is still unresolved.')).toEqual({ detail: 'The merge is still unresolved.', more: null });
  expect(detailOf(null)).toEqual({ detail: 'The label was set by hand.', more: null });
});
