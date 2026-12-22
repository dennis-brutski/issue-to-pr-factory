import { nextTick, ref } from 'vue';
import { expect, test } from 'vitest';
import { makeRun, NOW } from '../components/live/fixtures';
import type { Activity, Run } from '../types';
import { useLiveStep } from './useLiveStep';

const line = (text: string, at: number): Activity => ({ session: 'implement', text, at });
const [A, B, C] = [line('📖 a.ts', NOW - 9000), line('📖 b.ts', NOW - 5000), line('⚙ npm test', NOW - 1000)];
const thought = (at: number) => line('🧠 thinking', at);

/** A running run whose last activity line is its step. */
const runOf = (activity: Activity[], over: Partial<Run> = {}): Run => makeRun({
  steps: [{ name: 'implement', kind: 'agent', at: NOW - 60_000, failed: false }], session: 'implement',
  step: activity.at(-1)?.text ?? null, lastStepAt: activity.at(-1)?.at ?? null, activity, ...over,
});

function live(first: Run | undefined) {
  const run = ref(first);
  return { run, step: useLiveStep(run) };
}

test('following shows the last step that is not thinking, and goes on with the run', () => {
  const { run, step } = live(runOf([A, B, thought(NOW - 2000)]));
  expect(step).toMatchObject({ following: true, shown: B, index: 1, number: 2, newer: 0, took: 3000 });
  expect(step.entry).toEqual(thought(NOW - 2000));
  run.value = runOf([A, B, thought(NOW - 2000), C]);
  expect(step).toMatchObject({ following: true, shown: C, index: 3, number: 3, newer: 0, took: null });
});

test('the current step is the last one of a running run', () => {
  const { run, step } = live(runOf([A]));
  expect(step.current?.name).toBe('implement');
  run.value = runOf([A], { status: 'done', endedAt: NOW });
  expect(step).toMatchObject({ current: undefined, entry: null, shown: null, index: -1 });
});

test.each([
  ['no run', undefined],
  ['a run with no steps', makeRun()],
  ['a session that has logged no step yet', runOf([])],
  ['a run that has only thought', runOf([thought(NOW)])],
])('%s shows no step', (_, run) => {
  expect(live(run).step).toMatchObject({ shown: null, index: -1 });
});

test('a picked step stays while new steps arrive, with the count of newer ones, thinking left out', async () => {
  const { run, step } = live(runOf([thought(NOW - 9500), A, B]));
  step.pick({ ...A });
  expect(step).toMatchObject({ following: false, shown: A, index: 1, number: 1, newer: 1, took: 4000 });
  run.value = runOf([thought(NOW - 9500), A, B, thought(NOW - 2000), C]);
  await nextTick();
  expect(step).toMatchObject({ following: false, shown: A, newer: 2 });
  step.follow();
  expect(step).toMatchObject({ following: true, shown: C, newer: 0 });
});

test('stay keeps the step that shows, and with a picked one changes nothing', () => {
  const { run, step } = live(runOf([A, B]));
  step.stay();
  run.value = runOf([A, B, C]);
  expect(step).toMatchObject({ following: false, shown: B, newer: 1 });
  step.stay();
  expect(step.shown).toEqual(B);
});

// Each reason to let go, and the way back: the step is let go for good, not only hidden.
test.each<[string, Run]>([
  ['the page shows another run', runOf([A, B], { issue: 8 })],
  ['the page shows the run of the same number in another target', runOf([A, B], { target: 'job-search' })],
  ['the run ended', runOf([A, B], { status: 'done', endedAt: NOW })],
  ['the step is no longer in the activity', runOf([B, C])],
])('a picked step is let go when %s', async (_, next) => {
  const { run, step } = live(runOf([A, B]));
  step.pick(A);
  await nextTick();
  run.value = next;
  expect(step.following).toBe(true);
  expect(step.shown).toEqual(next.status === 'running' ? next.activity.at(-1) : null);
  await nextTick();
  run.value = runOf([A, B]);
  expect(step).toMatchObject({ following: true, shown: B });
});

test('a picked thinking step is let go: the page follows', async () => {
  const t = thought(NOW - 7000);
  const { step } = live(runOf([A, t, B]));
  step.pick(A);
  await nextTick();
  step.pick(t);
  expect(step).toMatchObject({ following: true, shown: B });
  await nextTick();
  expect(step).toMatchObject({ following: true, shown: B });
});

test('of two equal lines, following gives the place of the last one only', () => {
  expect(live(runOf([A, { ...A }])).step.index).toBe(1);
});
