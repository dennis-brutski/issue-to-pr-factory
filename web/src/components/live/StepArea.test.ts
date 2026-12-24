import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { nextTick, ref } from 'vue';
import { useLiveStep } from '../../composables/useLiveStep';
import { rounds } from '../../model/rounds';
import type { Activity, Run, RunSteps, StepDetail, StepItem } from '../../types';
import { makeRun, makeSession, NOW, USAGE_LINE } from './fixtures';
import StepArea from './StepArea.vue';

const SCRIPT = "⚙ # Write the usage model\ncat > usage.ts <<'E'\nimport a;\n\n  indented\nE";
const line = (text: string, at: number): Activity => ({ session: 'implement', text, at });
const steps = [{ name: 'implement', kind: 'agent' as const, at: NOW - 60_000, failed: false }];

/** A running run whose last activity line is its step. */
function runOf(activity: Activity[], over: Partial<Run> = {}): Run {
  const last = activity.at(-1);
  return makeRun({ steps, session: 'implement', step: last?.text ?? null, lastStepAt: last?.at ?? null, activity, ...over });
}

/** An entry of a factory step: `from` and `to` are seconds ago, null for one that has not started or ended. */
const item = (name: string, from: number | null = null, to: number | null = null, ok = true, more: Partial<StepItem> = {}): StepItem => ({
  name, startedAt: from === null ? null : NOW - from * 1000, endedAt: to === null ? null : NOW - to * 1000, ok: to === null ? null : ok, ...more,
});
const HELD_OUT = { heldOut: 2 };

/** A run in one of the factory's own steps, started `ago` seconds ago. */
function factoryRun(name: string, detail?: Partial<StepDetail>, ago = 65, after: Activity[] = []): Run {
  const at = NOW - ago * 1000;
  const ran = detail ? { detail: { kind: 'checks' as const, items: [], output: [], usualMs: null, ...detail } } : {};
  return makeRun({ steps: [{ name, kind: 'factory', at, failed: false, ...ran }], step: name, lastStepAt: at, activity: [{ session: 'factory', text: name, at }, ...after] });
}

/** The step area of a run, with what decides its step. */
function show(first: Run, phone = false) {
  const run = ref(first);
  const step = useLiveStep(run);
  const area = mount(StepArea, { props: { step, phone }, attachTo: document.body });
  return { area, run, step };
}

const lines = ({ area }: Pick<ReturnType<typeof show>, 'area'>) => area.findAll('.code li').map((l) => l.element.textContent);

enableAutoUnmount(afterEach);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  setActivePinia(createPinia());
});

afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = '';
});

test('follows the running step: its description, every line as it is, and Following now', () => {
  const { area } = show(runOf([line('📖 a.ts', NOW - 9000), line(SCRIPT, NOW - 5000)]));
  expect(area.find('[data-title]').text()).toBe('Write the usage model');
  expect(lines({ area })).toEqual(["cat > usage.ts <<'E'", 'import a;', '', '  indented', 'E']);
  expect(area.find('[data-meta]').text()).toBe('Bash · 5 lines · step 2');
  expect(area.find('[data-follow]').text()).toBe('Following now');
  expect(area.classes()).toContain('following');
  expect(area.find('button').exists()).toBe(false);
});

test('a command with no description has its first line as the title', () => {
  const { area } = show(runOf([line('⚙ cd web\nnpm test', NOW)]));
  expect(area.find('[data-title]').text()).toBe('cd web');
  expect(lines({ area })).toEqual(['cd web', 'npm test']);
});

test('a factory step with nothing to list has one sentence; Read shows its path', () => {
  const { area } = show(factoryRun('push'));
  expect(area.find('[data-title]').text()).toBe('Push');
  expect(area.find('[data-meta]').text()).toBe('factory · step 1');
  expect(area.find('[data-sentence]').text()).toBe("Pushes the checked commit to the issue's branch on GitHub. If GitHub has a problem, it tries up to 3 times.");
  expect(area.text()).not.toContain('$');
  expect(lines(show(runOf([line('📖 lib/a.mjs', NOW)])))).toEqual(['lib/a.mjs']);
});

test('while the agent thinks, the area keeps the step before, with the time that step took', () => {
  const { area } = show(runOf([line('⚙ npm test', NOW - 9000), line('🧠 thinking', NOW - 2000)]));
  expect(lines({ area })).toEqual(['npm test']);
  expect(area.find('[data-meta]').text()).toBe('Bash · 1 line · 7s · step 1');
  expect(area.find('[data-follow]').exists()).toBe(true);
});

test('a run that has only thought so far has no area', () => {
  expect(show(runOf([line('🧠 thinking', NOW)])).area.find('.sa').exists()).toBe(false);
});

test('thinking steps are not counted as steps, or as newer ones', async () => {
  const old = line('📖 old.ts', NOW - 9000);
  const { area, step } = show(runOf([line('🧠 thinking', NOW - 10_000), old, line('🧠 thinking', NOW - 8000), line('📖 a.ts', NOW - 2000), line('🧠 thinking', NOW)]));
  step.pick(old);
  await nextTick();
  expect(area.find('[data-meta]').text()).toBe('Read · 1 line · 1s · step 1');
  expect(area.find('[data-newer]').text()).toBe('1 newer step');
});

test('picking a thinking step lets it go and follows', async () => {
  const thought = line('🧠 thinking', NOW - 2000);
  const { area, step } = show(runOf([line('📖 a.ts', NOW - 9000), thought, line('📖 b.ts', NOW)]));
  step.pick(thought);
  await nextTick();
  expect(step.following).toBe(true);
  expect(lines({ area })).toEqual(['b.ts']);
});

test('the area changes with the run while it follows', async () => {
  const { area, run } = show(runOf([line('📖 a.ts', NOW)]));
  run.value = runOf([line('📖 a.ts', NOW), line('⚙ npm test', NOW + 1000)]);
  await nextTick();
  expect(lines({ area })).toEqual(['npm test']);
});

test('a picked step stays while the run moves on, says how many steps are newer, and Back to now follows again', async () => {
  const old = line('⚙ # Run it\nnpm test\nnpm run lint', NOW - 9000);
  const { area, run, step } = show(runOf([old, line('📖 a.ts', NOW - 2000)]));
  step.pick({ ...old });
  await nextTick();
  expect(lines({ area })).toEqual(['npm test', 'npm run lint']);
  expect(area.find('[data-meta]').text()).toBe('Bash · 2 lines · 7s · step 1');
  expect(area.find('[data-newer]').text()).toBe('1 newer step');
  run.value = runOf([old, line('📖 a.ts', NOW - 2000), line('📖 b.ts', NOW)]);
  await nextTick();
  expect(lines({ area })).toEqual(['npm test', 'npm run lint']);
  expect(area.find('[data-newer]').text()).toBe('2 newer steps');
  expect(area.classes()).not.toContain('following');
  await area.find('button').trigger('click');
  expect(step.following).toBe(true);
  expect(lines({ area })).toEqual(['b.ts']);
  expect(area.find('[data-follow]').exists()).toBe(true);
});

test('Esc inside the area follows again', async () => {
  const old = line('📖 old.ts', NOW - 9000);
  const { area, step } = show(runOf([old, line('📖 a.ts', NOW)]));
  step.pick(old);
  await nextTick();
  await area.find('.code').trigger('keydown', { key: 'Escape' });
  expect(lines({ area })).toEqual(['a.ts']);
});

test('a click, a wheel or a touch inside the area keeps it on the step it shows', async () => {
  for (const event of ['pointerdown', 'wheel', 'touchstart']) {
    const { area, run } = show(runOf([line('📖 a.ts', NOW)]));
    await area.find('.sa-b').trigger(event);
    run.value = runOf([line('📖 a.ts', NOW), line('📖 b.ts', NOW + 1000)]);
    await nextTick();
    expect(lines({ area }), event).toEqual(['a.ts']);
    expect(area.find('[data-newer]').text()).toBe('1 newer step');
  }
});

test('a picked step that drops out of the activity goes back to following', async () => {
  const old = line('📖 old.ts', NOW - 9000);
  const { area, run, step } = show(runOf([old, line('📖 a.ts', NOW)]));
  step.pick(old);
  await nextTick();
  run.value = runOf([line('📖 a.ts', NOW), line('📖 b.ts', NOW + 1000)]);
  await nextTick();
  expect(lines({ area })).toEqual(['b.ts']);
  expect(step.following).toBe(true);
});

test('on a phone the newer count goes into the meta line', async () => {
  const old = line('📖 old.ts', NOW - 9000);
  const { area, step } = show(runOf([old, line('📖 a.ts', NOW)]), true);
  step.pick(old);
  await nextTick();
  expect(area.find('[data-meta]').text()).toBe('Read · 1 line · 9s · step 1 · 1 newer');
  expect(area.find('[data-newer]').exists()).toBe(false);
  expect(area.find('button').text()).toBe('Back to now');
});

test('no running step and nothing picked: no area', () => {
  expect(show(makeRun()).area.find('.sa').exists()).toBe(false);
});

const text = (area: ReturnType<typeof show>['area'], part: string) => area.findAll(`[data-${part}]`).map((e) => e.text());

test('running checks: which one of how many, the finished ones folded with their time, its output, and what is next', () => {
  const { area } = show(factoryRun('checks', {
    items: [item('npm test', 65, 20), item('npm run lint', 20, 13), item('npm run typecheck', 13), item('npm --prefix web run lint'), item('a'), item('b'), item('c')],
    output: ['> tsc -p', '  <b>not html</b>'],
  }));
  expect(text(area, 'title')).toEqual(['Check 3 of 7']);
  expect(text(area, 'meta')).toEqual(['factory · step 1']);
  expect(text(area, 'done')).toEqual(['npm test, npm run lint52s']);
  expect(text(area, 'running')).toEqual(['npm run typecheck13s']);
  expect(area.findAll('[data-output] li').map((l) => l.element.textContent)).toEqual(['> tsc -p', '  <b>not html</b>']);
  expect(text(area, 'next')).toEqual(['npm --prefix web run lint, then 3 more']);
  expect(area.findAll('[role="img"]').map((i) => i.attributes('aria-label'))).toEqual(['finished', 'running', 'next']);
});

test('setup counts its commands; the last one has nothing after it, and the first nothing before it', () => {
  const { area } = show(factoryRun('setup', { kind: 'setup', items: [item('npm ci', 5), item('npm run build')] }));
  expect(text(area, 'title')).toEqual(['Setup 1 of 2']);
  expect(area.find('[data-done]').exists()).toBe(false);
  expect(text(area, 'next')).toEqual(['npm run build']);
  const last = show(factoryRun('setup', { kind: 'setup', items: [item('npm ci', 65, 60), item('npm run build', 60)] })).area;
  expect(last.find('[data-next]').exists()).toBe(false);
});

test('the running time goes on; a check with no output so far says so', async () => {
  const { area } = show(factoryRun('checks', { items: [item('bash tool/check.sh', 18), item('2 held-out checks', null, null, true, HELD_OUT)] }));
  expect(text(area, 'title')).toEqual(['Check 1 of 1']);
  expect(text(area, 'note')).toEqual(['No output yet.']);
  expect(text(area, 'next')).toEqual(['2 held-out checks']);
  vi.advanceTimersByTime(60_000);
  await nextTick();
  expect(text(area, 'running')).toEqual(['bash tool/check.sh1m 18s']);
});

test('the held-out checks are one entry with a sentence, and no output line', () => {
  const { area } = show(factoryRun('checks and held-out checks', { items: [item('bash tool/check.sh', 27, 3), item('2 held-out checks', 3, null, true, HELD_OUT)] }));
  expect(text(area, 'title')).toEqual(['Held-out checks']);
  expect(text(area, 'meta')).toEqual(['factory · 2 checks · step 1']);
  expect(text(area, 'running')).toEqual(['2 held-out checks3s']);
  expect(text(area, 'note')).toEqual(['Tests the agents never see. Their names and output stay off this page.']);
});

test('tests on the base: the running file, the finished ones, how many are left, and what the step is for', () => {
  const { area } = show(factoryRun('tests on the base', { kind: 'files', items: [item('test/run.test.mjs', 9, 4, false), item('test/checks.test.mjs', 4), item('c'), item('d'), item('e')] }));
  expect(text(area, 'title')).toEqual(['File 2 of 5']);
  expect(text(area, 'done')).toEqual(['test/run.test.mjs5s']);
  expect(text(area, 'running')).toEqual(['test/checks.test.mjs4s']);
  expect(text(area, 'note')).toEqual(['Runs the new and changed tests on the old code. A test that passes there does not prove the change.']);
  expect(text(area, 'next')).toEqual(['3 more files']);
});

test('a finished step picked from the list has every command with its time, the failed one, and those not run', async () => {
  const run = factoryRun('checks and held-out checks', { items: [item('npm test', 65, 13), item('npm run lint', 13, 10, false), item('npm run e2e'), item('2 held-out checks', null, null, true, HELD_OUT)] },
    65, [line('📖 a.ts', NOW - 5000)]);
  const { area, step } = show(run);
  step.pick(run.activity[0]);
  await nextTick();
  expect(text(area, 'title')).toEqual(['Checks']);
  expect(text(area, 'meta')).toEqual(['factory · 5 checks · 1m · step 1']);
  expect(text(area, 'item')).toEqual(['npm test52s', 'npm run lintfailed3s', 'npm run e2enot run', '2 held-out checksnot run']);
  await area.find('.sa-b').trigger('keydown', { key: 'Escape' });
  expect(step.following).toBe(true);
});

test('finished tests on the base say which files passed there', async () => {
  const run = factoryRun('tests on the base', { kind: 'files', items: [item('a.test.mjs', 9, 4, false), item('b.test.mjs', 4, 2)] }, 9, [line('📖 a.ts', NOW - 2000)]);
  const { area, step } = show(run);
  step.pick(run.activity[0]);
  await nextTick();
  expect(text(area, 'item')).toEqual(['a.test.mjsfailed there5s', 'b.test.mjspassed there2s']);
  expect(text(area, 'meta')).toEqual(['factory · 2 files · 7s · step 1']);
  expect(text(area, 'note')).toEqual(['Runs the new and changed tests on the old code. A test that passes there does not prove the change.']);
});

const ago = (s: number) => NOW - s * 1000;
/** A run with steps of every kind: gate, review, failed checks with what they ran, fix, a second review, brakes, and a push that runs. */
const PIPED = (over: Partial<Run> = {}) => makeRun({
  steps: [
    { name: 'gate', kind: 'agent', at: ago(900), failed: false }, { name: 'review', kind: 'agent', at: ago(800), failed: false },
    { name: 'checks', kind: 'factory', at: ago(700), failed: true,
      detail: { kind: 'checks', items: [item('npm test', 700, 660), item('npm run lint', 660, 650, false), item('npm run e2e')], output: [], usualMs: null } },
    { name: 'fix', kind: 'agent', at: ago(600), failed: false },
    { name: 'review', kind: 'agent', at: ago(500), failed: false }, { name: 'brakes', kind: 'factory', at: ago(400), failed: false },
    { name: 'push', kind: 'factory', at: ago(5), failed: false },
  ],
  step: 'push', lastStepAt: ago(5),
  activity: [
    { session: 'factory', text: 'checks', at: ago(700) },
    { session: 'factory', text: 'push', at: ago(5) },
  ], ...over,
});
const LOGS: RunSteps = {
  sessions: [
    makeSession('gate', ago(900), { confidence: 88, output: { confidence: 88, missing: [] } }), makeSession('review', ago(800)),
    makeSession('fix', ago(600), { output: null, usage: null }), makeSession('review', ago(500), { output: { verdict: 'clean', findings: [] } }),
  ],
};
type Answer = { status?: number; body: unknown };

/** Answers each read of the steps route in turn, the last answer again after that, and notes the URLs. */
function answer(...answers: Answer[]) {
  const urls: string[] = [];
  vi.stubGlobal('fetch', (url: string) => {
    const { status = 200, body } = answers[Math.min(urls.length, answers.length - 1)];
    urls.push(url);
    return Promise.resolve(new Response(JSON.stringify(body), { status }));
  });
  return urls;
}
/** Opens the pipeline's `n`th step of that name, from 0. */
async function openStep({ run, step }: Pick<ReturnType<typeof show>, 'run' | 'step'>, name: string, n = 0) {
  step.open(rounds(run.value, NOW).flatMap((r) => r.steps).filter((s) => s.name === name)[n]);
  await nextTick();
}
/** What the opened step says, header and body. */
const says = (area: ReturnType<typeof show>['area']) => ({
  title: area.find('[data-title]').text(), meta: area.find('[data-meta]').text(), body: area.find('.sa-b').text(),
  decisions: area.findAll('dt').map((dt, i) => [dt.text(), area.findAll('dd')[i].text()]),
});
afterEach(() => vi.unstubAllGlobals());

test('an opened review shows its name, kind, time, usage line and decisions, open, from one read of the logs', async () => {
  const urls = answer({ body: LOGS });
  const s = show(PIPED());
  await openStep(s, 'review');
  expect(says(s.area).body).toBe('Loading…');
  await flushPromises();
  expect(says(s.area)).toMatchObject({ title: 'review', meta: 'finished · 1m40s', decisions: [['verdict', 'findings'], ['findings', 'src/a.ts: the sum is wrong.'], ['test concerns', 'none']] });
  expect(s.area.find('[data-usage]').text()).toBe(USAGE_LINE);
  expect(s.area.find('.chip').text()).toBe('agent');
  expect(s.area.find('details').exists()).toBe(false);
  expect(s.area.classes()).toContain('opened');
  await openStep(s, 'review', 1);
  expect(says(s.area).decisions).toEqual([['verdict', 'clean'], ['findings', 'none']]);
  await openStep(s, 'gate');
  expect(s.area.find('[data-note]').text()).toBe('confidence 88');
  expect(urls).toEqual(['/api/runs/score-pad/7/steps']);
});

test('a session that ended without a result says so', async () => {
  answer({ body: LOGS });
  const s = show(PIPED());
  await openStep(s, 'fix');
  await flushPromises();
  expect(says(s.area)).toMatchObject({ title: 'fix', meta: 'finished · 1m40s', body: 'This session ended without a result.' });
});

test('new states read nothing and change nothing; a result that is not there yet is read when its step is opened', async () => {
  const urls = answer({ body: { ...LOGS, sessions: LOGS.sessions.slice(0, 1) } }, { body: LOGS });
  const s = show(PIPED());
  await openStep(s, 'gate');
  await flushPromises();
  const before = s.area.html();
  s.run.value = PIPED({ lastStepAt: NOW, activity: [...PIPED().activity, line('📖 a.ts', NOW)] });
  vi.advanceTimersByTime(60_000);
  await flushPromises();
  expect(s.area.html()).toBe(before);
  expect(urls).toHaveLength(1);
  await openStep(s, 'review');
  await flushPromises();
  expect(says(s.area).decisions[0]).toEqual(['verdict', 'findings']);
  expect(urls).toHaveLength(2);
});

test('a read that fails shows its error, and opening the step again reads again', async () => {
  const urls = answer({ status: 500, body: { error: 'the cockpit hit an error' } }, { body: LOGS });
  const s = show(PIPED());
  await openStep(s, 'review');
  await flushPromises();
  expect(s.area.find('[role=alert]').text()).toBe('Could not load what the step did: the cockpit hit an error');
  await openStep(s, 'review');
  await flushPromises();
  expect(says(s.area).decisions).toHaveLength(3);
  expect(urls).toHaveLength(2);
});

test('an opened factory step lists its commands with their times without a read, also once its line is gone', async () => {
  const urls = answer({ body: LOGS });
  const s = show(PIPED());
  await openStep(s, 'checks');
  expect(says(s.area)).toMatchObject({ title: 'checks', meta: 'failed · 1m40s' });
  expect(text(s.area, 'item')).toEqual(['npm test40s', 'npm run lintfailed10s', 'npm run e2enot run']);
  expect(urls).toEqual([]);
  const gone = show(PIPED({ activity: PIPED().activity.slice(1) }));
  await openStep(gone, 'checks');
  await flushPromises();
  expect(text(gone.area, 'item')).toEqual(['npm test40s', 'npm run lintfailed10s', 'npm run e2enot run']);
  expect(urls).toEqual([]);
});

test.each([
  ['setup', { kind: 'setup' as const, items: [item('npm ci', 700, 660), item('npm run build', 660, 650)] }, ['npm ci40s', 'npm run build10s']],
  ['tests on the base', { kind: 'files' as const, items: [item('a.test.mjs', 700, 660, false), item('b.test.mjs', 660, 650)] }, ['a.test.mjsfailed there40s', 'b.test.mjspassed there10s']],
])('an opened %s step whose line is gone lists all it ran with the times, without a read', async (name, detail, items) => {
  const urls = answer({ body: LOGS });
  const { steps: all, activity } = PIPED();
  const s = show(PIPED({ steps: [{ name, kind: 'factory', at: ago(700), failed: false, detail: { output: [], usualMs: null, ...detail } }, ...all.slice(3)], activity: activity.slice(1) }));
  await openStep(s, name);
  await flushPromises();
  expect(text(s.area, 'item')).toEqual(items);
  expect(urls).toEqual([]);
});

test('any other finished factory step, and a step still to come, show one sentence without a read', async () => {
  const urls = answer({ body: LOGS });
  const s = show(PIPED());
  await openStep(s, 'brakes');
  expect(says(s.area)).toMatchObject({ meta: 'finished · 6m35s', body: 'Looks at what the branch changed, and stops it if it may not be pushed.' });
  await openStep(s, 'pull request');
  expect(says(s.area)).toMatchObject({ title: 'pull request', meta: 'Still to come', body: 'Opens the pull request on GitHub.' });
  expect(urls).toEqual([]);
});

test('Back to now and Esc go from an opened step to the run', async () => {
  answer({ body: LOGS });
  const s = show(PIPED());
  await openStep(s, 'brakes');
  expect(s.area.find('[data-newer]').exists()).toBe(false);
  await s.area.find('button').trigger('click');
  expect(s.area.find('[data-follow]').exists()).toBe(true);
  expect(s.area.classes()).not.toContain('opened');
  await openStep(s, 'brakes');
  await s.area.find('.sa-b').trigger('keydown', { key: 'Escape' });
  expect(s.step.following).toBe(true);
});
