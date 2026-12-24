import { nextTick, ref } from 'vue';
import { expect, test } from 'vitest';
import { makeRun, NOW } from '../components/live/fixtures';
import { rounds, type ShownStep } from '../model/rounds';
import type { Activity, Run, StepDetail } from '../types';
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

const DETAIL: StepDetail = { kind: 'checks', items: [{ name: 'npm test', startedAt: NOW - 60_000, endedAt: NOW - 31_000, ok: false }], output: [], usualMs: null };
// Two reviews, a check of the factory and a running fix; #2 of the steps is the second review.
const at = (ago: number) => NOW - ago * 1000;
const steps: Run['steps'] = [
  { name: 'review', kind: 'agent', at: at(90), failed: false }, { name: 'checks', kind: 'factory', at: at(60), failed: true, detail: DETAIL },
  { name: 'review', kind: 'agent', at: at(30), failed: false }, { name: 'fix', kind: 'agent', at: at(9), failed: false },
];
const CHECKS: Activity = { session: 'factory', text: 'checks', at: at(60) };
const piped = (over: Partial<Run> = {}) => runOf([CHECKS, A, B], { steps, ...over });
const shownSteps = (run: Run | undefined) => (run ? rounds(run, NOW).flatMap((r) => r.steps) : []);
/** The names and starts of the pipeline's marked steps. */
const marked = ({ run, step }: ReturnType<typeof live>) => shownSteps(run.value).filter((s) => step.isOpen(s)).map((s) => [s.name, s.startedAt]);

test('an opened step is the only one marked in the pipeline, also when its name comes twice, and stays while the run goes on', async () => {
  const l = live(piped());
  expect(marked(l)).toEqual([]);
  l.step.open(shownSteps(l.run.value)[2]);
  expect(marked(l)).toEqual([['review', at(30)]]);
  expect(l.step).toMatchObject({ following: false, shown: null, index: -1, opened: { target: 'score-pad', issue: 7, step: { name: 'review', seconds: 21 } } });
  const before = l.step.opened;
  l.run.value = piped({ steps: [...steps, { name: 'brakes', kind: 'factory', at: NOW, failed: false }] });
  await nextTick();
  expect(l.step.opened).toBe(before);
  expect(marked(l)).toEqual([['review', at(30)]]);
  l.step.follow();
  expect(l.step).toMatchObject({ following: true, opened: null, shown: B });
});

test('an opened factory step has what it ran, also when its line has left the activity', async () => {
  const { run, step } = live(piped({ activity: [A, B] }));
  step.open(shownSteps(run.value)[1]);
  expect(step.opened?.step.detail).toEqual(DETAIL);
  run.value = piped({ activity: [B, C] });
  await nextTick();
  expect(step.opened?.step.detail).toEqual(DETAIL);
});

test('a factory line has the detail of the step with its name and start time; any other line has none', () => {
  const again = { name: 'checks', kind: 'factory' as const, at: at(5), failed: false, detail: { ...DETAIL, usualMs: 7 } };
  const line2 = { ...CHECKS, at: at(5) };
  const { step } = live(piped({ steps: [...steps, again], activity: [CHECKS, A, line2] }));
  expect(step.detail).toEqual(again.detail);
  step.pick(CHECKS);
  expect(step.detail).toEqual(DETAIL);
  step.pick(A);
  expect(step.detail).toBeNull();
});

test('opening the running step follows the run', () => {
  const { run, step } = live(piped());
  step.pick(A);
  step.open(shownSteps(run.value)[3]);
  expect(step).toMatchObject({ following: true, opened: null, shown: B });
});

test('a pipeline step and an activity line let go of each other', () => {
  const { run, step } = live(piped());
  step.pick(A);
  step.open(shownSteps(run.value)[0]);
  expect(step).toMatchObject({ shown: null, index: -1, opened: { step: { name: 'review' } } });
  step.pick(A);
  expect(step).toMatchObject({ shown: A, opened: null });
});

test('an opened step still to come stays as it was opened, and stays marked once it runs', async () => {
  const l = live(piped({ steps: steps.slice(0, 1) }));
  l.step.open(shownSteps(l.run.value).find((s) => s.name === 'checks') as ShownStep);
  expect(marked(l)).toEqual([['checks', null]]);
  l.run.value = piped({ steps: [steps[0], { name: 'checks and held-out checks', kind: 'factory', at: at(5), failed: false }] });
  await nextTick();
  expect(l.step.opened?.step.status).toBe('next');
  expect(marked(l)).toEqual([['checks and held-out checks', at(5)]]);
});

test.each<[string, Run]>([
  ['another run shows', piped({ issue: 8 })],
  ['the run ended', piped({ status: 'done', endedAt: NOW })],
  ['a new run of the same issue shows', piped({ startedAt: NOW, steps: steps.slice(3) })],
])('an opened step is let go when %s, and does not come back', async (_, next) => {
  const { run, step } = live(piped());
  step.open(shownSteps(run.value)[0]);
  await nextTick();
  run.value = next;
  expect(step.opened).toBeNull();
  expect(step.following).toBe(true);
  await nextTick();
  run.value = piped();
  expect(step.opened).toBeNull();
});
