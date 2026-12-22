import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createMemoryHistory } from 'vue-router';
import { makeRun, NOW } from '../components/live/fixtures';
import StopButton from '../components/live/StopButton.vue';
import { createAppRouter } from '../router';
import { useCockpitStore } from '../stores/cockpit';
import type { Run } from '../types';
import RunPhone from './RunPhone.vue';

async function mountRun(runs: Run[], path: string) {
  const pinia = createPinia();
  setActivePinia(pinia);
  useCockpitStore().receive({ repo: 'acme/score-pad', phase: 'running', warnings: [], poll: null, nextCheckAt: null, runs });
  const router = createAppRouter(createMemoryHistory());
  await router.push(path);
  return mount(RunPhone, { global: { plugins: [pinia, router] } });
}

const step = (name: string, kind: 'agent' | 'factory', ago: number, failed = false) => ({ name, kind, at: NOW - ago, failed });

// Round 1: setup, gate, implement, review, checks (failed). Round 2: implement runs, then review … pull request to come.
const twoRounds = makeRun({
  issue: 13, title: 'Add a sort order', step: 'reading the tests', activity: [{ session: 'implement', text: 'reading the tests', at: NOW - 55_000 }],
  steps: [
    step('setup', 'factory', 500_000), step('gate', 'agent', 480_000), step('implement', 'agent', 400_000),
    step('review', 'agent', 300_000), step('checks', 'factory', 200_000, true), step('implement', 'agent', 60_000),
  ],
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});

afterEach(() => vi.useRealTimers());

test('a two-round run shows one fold line and the second round as rows, the running one current', async () => {
  const run = await mountRun([twoRounds], '/run/13');
  expect(run.findAll('.fold')).toHaveLength(1);
  expect(run.find('.fold').text()).toContain('Round 1');
  const rows = run.findAll('.vr');
  expect(rows.map((r) => r.find('[data-name]').text())).toEqual(['implement', 'review', 'brakes', 'checks', 'push', 'pull request']);
  expect(rows.filter((r) => r.classes().includes('cur')).map((r) => r.find('[data-name]').text())).toEqual(['implement']);
  expect(rows[0].find('[data-time]').text()).toBe('1:00');
});

test('the steps list keeps its rows apart at the running step; the Now bar and the step area sit above the activity', async () => {
  const run = await mountRun([twoRounds], '/run/13');
  const lists = run.findAll('ol.vl');
  expect(lists[0].findAll('.vr')).toHaveLength(1);
  expect(lists[1].findAll('.vr')).toHaveLength(5);
  expect(run.find('.now [data-now-title]').text()).toBe('reading the tests');
  expect(run.find('.now + .sa').exists()).toBe(true);
  expect(run.find('.sa + details').exists()).toBe(true);
  expect(run.find('.sa').classes()).toContain('following');
});

test('the Now bar shows the description of a command; the step area all its lines', async () => {
  const text = '⚙ # Write it\ncat > a <<E\nx\nE';
  const run = await mountRun([{ ...twoRounds, step: text, activity: [{ session: 'implement', text, at: NOW - 50_000 }] }], '/run/13');
  expect(run.find('.now [data-now-title]').text()).toBe('Write it');
  expect(run.findAll('.sa .code li').map((l) => l.text())).toEqual(['cat > a <<E', 'x', 'E']);
});

test('the phone run page picks a step from the activity list, and keeps it when the checks fail and a fix step starts', async () => {
  const script = { session: 'implement', text: '⚙ # Write it\ncat > a <<E\nx\nE', at: NOW - 50_000 };
  const shown = { ...twoRounds, step: '📖 a.ts', activity: [script, { session: 'implement', text: '📖 a.ts', at: NOW - 40_000 }] };
  const activity = [...shown.activity];
  const run = await mountRun([shown], '/run/13');
  expect(run.find('details').attributes('open')).toBeDefined();
  await run.findAll('details .fr')[0].trigger('click');
  // As the factory sends it: a new step is also the last activity line.
  const moveOn = async (change: Partial<Run>, session = 'factory') => {
    if (change.step) activity.push({ session, text: change.step, at: change.steps?.at(-1)?.at ?? NOW });
    useCockpitStore().receive({ repo: 'acme/score-pad', phase: 'running', warnings: [], poll: null, nextCheckAt: null, runs: [{ ...shown, ...change, activity: [...activity] }] });
    await run.vm.$nextTick();
    expect(run.findAll('.sa .code li').map((l) => l.text())).toEqual(['cat > a <<E', 'x', 'E']);
  };
  await moveOn({});
  expect(run.find('.sa [data-meta]').text()).toBe('Bash · 3 lines · 10s · step 1 · 1 newer');
  await moveOn({ step: 'checks', steps: [...twoRounds.steps, step('checks', 'factory', 30_000)] });
  const failed = [...twoRounds.steps, step('checks', 'factory', 30_000, true)];
  await moveOn({ steps: failed });
  const lists = run.findAll('ol.vl');
  expect(lists.map((l) => l.findAll('[data-name]').map((n) => n.text()))).toEqual([['implement', 'checks'], ['push', 'pull request']]);
  await moveOn({ step: '⚙ npm test', steps: [...failed, step('fix', 'agent', 10_000)] }, 'fix');
  await run.find('.sa button').trigger('click');
  expect(run.findAll('.sa .code li').map((l) => l.text())).toEqual(['npm test']);
});

test('the header has the back link, the tag, the stage, the title and the Stop button', async () => {
  const run = await mountRun([twoRounds], '/run/13');
  expect(run.find('a[aria-label="Back to Live"]').attributes('href')).toBe('/live');
  expect(run.find('h1').text()).toBe('Add a sort order');
  expect(run.text()).toContain('implement');
  expect(run.findComponent(StopButton).props('issue')).toBe(13);
  expect(run.find('[data-elapsed]').text()).toBe('10:00');
  expect(run.find('[data-idle]').text()).toBe('10:00');
});

test('the activity is in a details with at most 12 rows', async () => {
  const activity = Array.from({ length: 20 }, (_, i) => ({ session: 'implement', text: `Read file${i}.ts`, at: NOW - (20 - i) * 1000 }));
  const run = await mountRun([{ ...twoRounds, step: activity[19].text, activity }], '/run/13');
  const details = run.find('details');
  expect(details.find('summary').text()).toContain('Activity');
  expect(details.find('summary').text()).toContain('20 steps');
  expect(details.findAll('.fr')).toHaveLength(12);
});

test('the usage card shows cost, tokens and denials', async () => {
  const run = await mountRun([{ ...twoRounds, costUsd: 1.5, tokensIn: 2000, cachedIn: 1000, tokensOut: 300, denials: 2 }], '/run/13');
  const usage = run.find('[aria-label="Usage"]');
  expect(usage.text()).toContain('50%');
  expect(usage.text()).toContain('2 denied');
});

test('the usage card says on hover that the cost is the API list price, not the bill', async () => {
  const run = await mountRun([{ ...twoRounds, costUsd: 1.5 }], '/run/13');
  const cost = run.find('[aria-label="Usage"] [data-u=cost]');
  expect(cost.text()).toContain('1.50');
  expect(cost.attributes('title')).toBe('What the run has cost so far: an estimate at API list price, not your bill');
});

test('an unknown issue says it is not running, with links to its history and back to Live', async () => {
  const run = await mountRun([twoRounds], '/run/99');
  expect(run.find('.empty').text()).toContain('#99 is not running.');
  expect(run.findAll('.empty a').map((a) => [a.text(), a.attributes('href')])).toEqual([
    ['See its history', '/history/99'], ['Back to Live', '/live'],
  ]);
  expect(run.text()).not.toContain('Nothing to do.');
  expect(run.find('.vl').exists()).toBe(false);
});

test('an ended run still in the state keeps showing its details', async () => {
  const ended = { ...twoRounds, status: 'done' as const, endedAt: NOW, end: 'merged' as const, costUsd: 1.5 };
  const run = await mountRun([ended], '/run/13');
  expect(run.find('h1').text()).toBe('Add a sort order');
  expect(run.find('.vl').exists()).toBe(true);
  expect(run.find('[aria-label="Usage"]').text()).toContain('1.50');
  expect(run.text()).not.toContain('is not running');
});

test('an ended run has no Stop button', async () => {
  const ended = { ...twoRounds, status: 'done' as const, endedAt: NOW, end: 'merged' as const };
  const run = await mountRun([ended], '/run/13');
  expect(run.findComponent(StopButton).exists()).toBe(false);
});

test('an ended run stops its clocks at its end', async () => {
  const ended = { ...twoRounds, status: 'failed' as const, lastStepAt: NOW - 300_000, endedAt: NOW - 240_000, end: 'failed' as const };
  const run = await mountRun([ended], '/run/13');
  expect(run.find('[data-elapsed]').text()).toBe('6:00');
  expect(run.find('[data-idle]').text()).toBe('1:00');
  await vi.advanceTimersByTimeAsync(60_000);
  expect(run.find('[data-elapsed]').text()).toBe('6:00');
  expect(run.find('[data-idle]').text()).toBe('1:00');
});

test('while connecting, the page says so in the loading card', async () => {
  const pinia = createPinia();
  setActivePinia(pinia);
  const router = createAppRouter(createMemoryHistory());
  await router.push('/run/13');
  const run = mount(RunPhone, { global: { plugins: [pinia, router] } });
  expect(run.find('[role=status] b').text()).toBe('Connecting to the factory…');
  expect(run.text()).not.toContain('Nothing to do.');
  expect(run.text()).not.toContain('is not running');
  useCockpitStore().receive({ repo: 'acme/score-pad', phase: 'running', warnings: [], poll: null, nextCheckAt: null, runs: [twoRounds] });
  await run.vm.$nextTick();
  expect(run.find('[role=status]').exists()).toBe(false);
  expect(run.find('h1').text()).toBe('Add a sort order');
});

test('the stage chip explains itself on hover', async () => {
  const run = await mountRun([twoRounds], '/run/13');
  expect(run.find('.head .chip').attributes('title')).toBe('The stage this run is in');
});

test('the step kind chips say who runs each step on hover', async () => {
  const run = await mountRun([twoRounds], '/run/13');
  expect(run.find('.vr .chip').attributes('title')).toBe('A step an agent session runs');
});

test('a tap on "1 denied" opens the list of refused calls', async () => {
  vi.stubGlobal('fetch', () => Promise.resolve(new Response(JSON.stringify({
    refusals: [{ stage: 'implement', session: 'implement', tool: 'Write', input: '/tmp/x/edit.py', reason: 'Not allowed.' }],
  }))));
  const run = await mountRun([{ ...twoRounds, denials: 1 }], '/run/13');
  await run.find('[aria-label="Usage"] button').trigger('click');
  await flushPromises();
  const list = run.find('[data-refusals]').text();
  for (const part of ['Write', '/tmp/x/edit.py', 'implement session', 'Not allowed.']) expect(list).toContain(part);
  vi.unstubAllGlobals();
});

test('while the first session runs, the usage card has dashes and says when they are counted', async () => {
  const run = await mountRun([{ ...twoRounds, session: 'implement', sessions: 1 }], '/run/13');
  const usage = run.find('[aria-label="Usage"]');
  expect(usage.findAll('.u-v').map((v) => v.text())).toEqual(['–', '– · –', '–']);
  expect(usage.find('[data-counted]').text()).toBe('counted when a session ends');
});

test('an ended run has plain activity rows, and a step picked while it ran is let go', async () => {
  const shown = { ...twoRounds, step: '📖 a.ts', activity: [{ session: 'implement', text: '📖 old.ts', at: NOW - 50_000 }, { session: 'implement', text: '📖 a.ts', at: NOW - 40_000 }] };
  const run = await mountRun([shown], '/run/13');
  await run.findAll('details .fr')[0].trigger('click');
  expect(run.findAll('details .fr')[0].attributes('aria-pressed')).toBe('true');
  useCockpitStore().receive({ repo: 'acme/score-pad', phase: 'running', warnings: [], poll: null, nextCheckAt: null, runs: [{ ...shown, status: 'done', endedAt: NOW, end: 'merged' }] });
  await run.vm.$nextTick();
  expect(run.find('.sa').exists()).toBe(false);
  expect(run.findAll('details .fr').map((r) => r.element.tagName)).toEqual(['DIV', 'DIV']);
  expect(run.findAll('details .fr-on')).toHaveLength(0);
});

test('a step picked on one run is let go when the page shows another run', async () => {
  const activity = [{ session: 'implement', text: '📖 old.ts', at: NOW - 50_000 }, { session: 'implement', text: '📖 a.ts', at: NOW - 40_000 }];
  const shown = { ...twoRounds, step: '📖 a.ts', activity };
  const run = await mountRun([shown, { ...shown, issue: 14 }], '/run/13');
  await run.findAll('details .fr')[0].trigger('click');
  await run.vm.$router.push('/run/14');
  await flushPromises();
  expect(run.findAll('details .fr').map((r) => r.attributes('aria-pressed'))).toEqual(['false', 'true']);
  expect(run.find('.sa [data-follow]').exists()).toBe(true);
});

test('an open Stop popup is gone when the page shows another run', async () => {
  const run = await mountRun([twoRounds, { ...twoRounds, issue: 14 }], '/run/13');
  await run.find('.head .btn-stop').trigger('click');
  expect(run.find('[role=dialog]').text()).toContain('Stop #13?');
  await run.vm.$router.push('/run/14');
  await flushPromises();
  expect(run.find('.head .tag').text()).toBe('#14');
  expect(run.find('[role=dialog]').exists()).toBe(false);
});

test('a tap on a step opens it and brings the step area into view, without an animation for reduced motion', async () => {
  for (const [reduced, behavior] of [[false, 'smooth'], [true, 'auto']] as const) {
    vi.stubGlobal('matchMedia', () => ({ matches: reduced, addEventListener: () => {}, removeEventListener: () => {} }));
    const scroll = vi.spyOn(HTMLElement.prototype, 'scrollIntoView').mockImplementation(() => {});
    const run = await mountRun([twoRounds], '/run/13');
    const row = run.findAll('.vr button').find((b) => b.text().startsWith('push'));
    expect(row?.attributes('aria-label')).toBe('push, factory step, still to come');
    await row?.trigger('click');
    await flushPromises();
    expect(run.find('.sa [data-title]').text()).toBe('push');
    expect(row?.attributes('aria-pressed')).toBe('true');
    expect(scroll).toHaveBeenCalledExactlyOnceWith({ block: 'start', behavior });
    expect((scroll.mock.contexts[0] as HTMLElement).className).toContain('sa');
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  }
});

test('a folded round opens to its steps, which can be opened, and closes again', async () => {
  const run = await mountRun([twoRounds], '/run/13');
  const fold = run.find('button.fold');
  expect(fold.attributes('aria-expanded')).toBe('false');
  await fold.trigger('click');
  expect(fold.attributes('aria-expanded')).toBe('true');
  expect(run.findAll('.vl')[0].findAll('[data-name]').map((n) => n.text())).toEqual(['setup', 'gate', 'implement', 'review', 'checks']);
  await run.findAll('.vr button')[0].trigger('click');
  expect(run.find('.sa [data-title]').text()).toBe('setup');
  await fold.trigger('click');
  expect(run.findAll('.vl')).toHaveLength(2);
});

test('an ended run has plain steps: nothing can be opened', async () => {
  const run = await mountRun([{ ...twoRounds, status: 'done', endedAt: NOW, end: 'merged' }], '/run/13');
  expect(run.findAll('.vr button')).toHaveLength(0);
});
