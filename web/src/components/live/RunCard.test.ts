import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Activity, Run } from '../../types';
import ActivityFeed from './ActivityFeed.vue';
import { makeRun, NOW } from './fixtures';
import { useCockpitStore } from '../../stores/cockpit';
import { useSettingsStore } from '../../stores/settings';
import IdleReadout from './IdleReadout.vue';
import RunCard from './RunCard.vue';
import RunPipeline from './RunPipeline.vue';
import StopButton from './StopButton.vue';

function mountCard(run: Run) {
  return mount(RunCard, { props: { run } });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  setActivePinia(createPinia());
});

afterEach(() => vi.useRealTimers());

const running = makeRun({
  issue: 13, stage: 'review', title: 'Add a sort order', startedAt: NOW - 125_000, lastStepAt: NOW - 7000,
  step: 'npm test', steps: [{ name: 'checks', kind: 'factory', at: NOW - 7000, failed: false }],
  activity: [{ session: 'factory', text: 'npm test', at: NOW - 7000 }],
});

const line = (text: string, at: number): Activity => ({ session: 'implement', text, at });

/** A running agent run whose last activity line is its step. */
const agentRun = (activity: Activity[]) => makeRun({
  steps: [{ name: 'implement', kind: 'agent', at: NOW - 60_000, failed: false }], session: 'implement',
  step: activity.at(-1)?.text ?? null, lastStepAt: activity.at(-1)?.at ?? null, activity,
});

test('the header has the tag, the stage, a small Stop and the title', () => {
  const card = mountCard(running);
  expect(card.find('.tag').text()).toBe('#13');
  expect(card.find('.chip').text()).toBe('review');
  expect(card.findComponent(StopButton).props()).toMatchObject({ issue: 13, small: true });
  expect(card.find('h3').text()).toBe('Add a sort order');
});

test('shows Elapsed and Since last step', () => {
  const card = mountCard(running);
  expect(card.find('[data-elapsed]').text()).toBe('2:05');
  expect(card.find('[data-idle]').text()).toBe('0:07');
});

test('Since last step shows the idle limit and its gauge across the card', () => {
  useSettingsStore().settings = {
    settings: [{ key: 'sessionIdleMin', value: 25, source: 'default', editable: true, applies: 'now', fileValue: 25 }],
    restartNeeded: [],
  };
  const card = mountCard(running);
  expect(card.findComponent(IdleReadout).props()).toMatchObject({ run: running, fill: true });
  expect(card.find('[data-idle-limit]').text()).toBe('of 25:00 idle limit');
  expect(card.find('.gauge').attributes('role')).toBe('meter');
});

test('the pipeline is compact', () => {
  expect(mountCard(running).findComponent(RunPipeline).props('compact')).toBe(true);
});

test('the Now bar shows the step, its kind, its time and the command', () => {
  const card = mountCard(running);
  const now = card.find('.now');
  expect(now.find('b').text()).toBe('checks');
  expect(now.find('.chip').text()).toBe('factory');
  expect(now.find('[data-step-time]').text()).toBe('0:07');
  expect(now.find('[data-now-title]').text()).toBe('npm test');
  expect(card.find('.sa [data-sentence]').text()).toBe('npm test');
});

test('the Now bar shows the description of a command; the step area all its lines', () => {
  const card = mountCard(agentRun([line('⚙ # Write it\ncat > a <<E\nx\nE', NOW - 3000)]));
  expect(card.find('.now [data-now-title]').text()).toBe('Write it');
  expect(card.findAll('.sa .code li')).toHaveLength(3);
});

test('a step with no title shows its first line in the Now bar and its full text in the step area', () => {
  const card = mountCard(agentRun([line('⚙ cd web\nnpm test', NOW - 3000)]));
  expect(card.find('.now [data-now-title]').text()).toBe('cd web');
  expect(card.findAll('.sa .code li').map((l) => l.text())).toEqual(['cd web', 'npm test']);
});

/** What the card shows above its usage line, as tags and classes, leaving out the lines inside the step area's scroll box. */
function shapeAboveUsage(card: ReturnType<typeof mountCard>) {
  const shape: string[] = [];
  const walk = (el: Element) => {
    if (el.classList.contains('uline')) return false;
    shape.push(`${el.tagName}.${[...el.classList].join('.')}`);
    if (el.classList.contains('code')) return true;
    for (const child of el.children) if (walk(child) === false) return false;
    return true;
  };
  walk(card.element);
  return shape;
}

test('a 1-line step and a 60-line step with a title give the card the same shape above the usage line', async () => {
  const one = line('⚙ npm test', NOW - 9000);
  const card = mountCard(agentRun([one]));
  const before = shapeAboveUsage(card);
  const long = `⚙ # Write the usage model\n${Array.from({ length: 60 }, (_, i) => `line ${i}`).join('\n')}`;
  await card.setProps({ run: agentRun([one, line(long, NOW - 1000)]) });
  expect(card.findAll('.sa .code li')).toHaveLength(60);
  expect(shapeAboveUsage(card)).toEqual(before);
});

test('a click on an older activity row shows it in the step area; a new step keeps it there; Back to now and Esc follow again', async () => {
  const old = line('⚙ # Run it\nnpm test\nnpm run lint', NOW - 9000);
  const card = mountCard(agentRun([old, line('📖 a.ts', NOW - 2000)]));
  await card.findAll('.fr')[0].trigger('click');
  expect(card.findAll('.sa .code li').map((l) => l.text())).toEqual(['npm test', 'npm run lint']);
  expect(card.findAll('.fr')[0].attributes('aria-pressed')).toBe('true');
  await card.setProps({ run: agentRun([old, line('📖 a.ts', NOW - 2000), line('📖 b.ts', NOW)]) });
  expect(card.findAll('.sa .code li').map((l) => l.text())).toEqual(['npm test', 'npm run lint']);
  expect(card.find('[data-newer]').text()).toBe('2 newer steps');
  await card.find('.sa button').trigger('click');
  expect(card.findAll('.sa .code li').map((l) => l.text())).toEqual(['b.ts']);
  await card.findAll('.fr')[0].trigger('click');
  await card.find('.sa .code').trigger('keydown', { key: 'Escape' });
  expect(card.findAll('.sa .code li').map((l) => l.text())).toEqual(['b.ts']);
  expect(card.find('[data-follow]').text()).toBe('Following now');
});

test('the Now bar is one row: the step area is below it', () => {
  const card = mountCard(running);
  expect(card.find('.now [data-step-time]').text()).toBe('0:07');
  expect(card.find('.now .sa').exists()).toBe(false);
  expect(card.find('.now + .sa').exists()).toBe(true);
});

test('no step yet, no Now bar and no step area', () => {
  expect(mountCard(makeRun()).find('.now').exists()).toBe(false);
  expect(mountCard(makeRun()).find('.sa').exists()).toBe(false);
});

test('one usage line', () => {
  const card = mountCard(makeRun({ costUsd: 3.5, tokensIn: 2000, cachedIn: 1000, tokensOut: 812, sessions: 2, denials: 1 }));
  expect(card.find('.uline').text()).toBe('cost≈ $3.50in2.0kcached50%out812sessions2denied1');
});

test('the activity passes no line limit, without the session', () => {
  expect(mountCard(running).findComponent(ActivityFeed).props()).toMatchObject({ limit: 0, chips: false });
});

test('the activity renders every line, also more than the 5 its box shows at once', () => {
  const lines = Array.from({ length: 8 }, (_, i) => line(`📖 f${i}.ts`, NOW - (8 - i) * 1000));
  const card = mountCard(agentRun(lines));
  expect(card.findAll('.feed .fr')).toHaveLength(8);
});

test('a halted factory parks the Now box: a pause icon, the parked class, the wait-coloured time', () => {
  useCockpitStore().receive({ repo: 'acme/score-pad', phase: 'stopped', warnings: [], poll: null, nextCheckAt: null, runs: [running] });
  const now = mountCard(running).find('.now');
  expect(now.classes()).toContain('parked');
  expect(now.find('.ico').exists()).toBe(true);
  expect(now.find('.live').exists()).toBe(false);
  expect(now.find('[data-step-time]').classes()).toContain('parked');
});

test('a running factory keeps the live dot in the Now box', () => {
  useCockpitStore().receive({ repo: 'acme/score-pad', phase: 'running', warnings: [], poll: null, nextCheckAt: null, runs: [running] });
  const now = mountCard(running).find('.now');
  expect(now.classes()).not.toContain('parked');
  expect(now.find('.live').exists()).toBe(true);
  expect(now.find('.ico').exists()).toBe(false);
});

test('the stage chip, the step kind and the usage line explain themselves on hover', () => {
  const card = mountCard(running);
  expect(card.find('.rc-top .chip').attributes('title')).toBe('The stage this run is in');
  expect(card.find('.now .chip').attributes('title')).toBe('A step the factory runs itself, no agent');
  expect(card.findAll('.uline span').map((s) => s.attributes('title'))).toEqual([
    'What the run has cost so far: an estimate at API list price, not your bill', 'Input tokens', 'Share of input tokens read from the cache', 'Output tokens',
    'Agent sessions started', 'Tool calls the agent was denied',
  ]);
});

test('a click on the denied count opens the list of refused calls under the usage line', async () => {
  vi.stubGlobal('fetch', () => Promise.resolve(new Response(JSON.stringify({
    refusals: [{ stage: 'implement', session: 'implement', tool: 'Write', input: '/tmp/x/edit.py', reason: null }],
  }))));
  const card = mountCard(makeRun({ denials: 1 }));
  await card.find('.uline button').trigger('click');
  await flushPromises();
  expect(card.find('[data-refusals]').text()).toContain('/tmp/x/edit.py');
  expect(card.find('[data-refusals]').text()).toContain('the log gives no reason');
  vi.unstubAllGlobals();
  expect(mountCard(makeRun()).find('.uline button').exists()).toBe(false);
});

test('while the first session runs, the usage line has dashes and says when they are counted', () => {
  const card = mountCard(makeRun({ session: 'implement', sessions: 1 }));
  expect(card.find('.uline').text()).toBe('cost–in–cached–out–sessions1denied0counted when a session ends');
});

test('an ended run has plain activity rows, and a step picked while it ran is no longer marked', async () => {
  const old = line('📖 old.ts', NOW - 9000);
  const card = mountCard(agentRun([old, line('📖 a.ts', NOW - 2000)]));
  await card.findAll('.fr')[0].trigger('click');
  await card.setProps({ run: { ...agentRun([old, line('📖 a.ts', NOW - 2000)]), status: 'done', endedAt: NOW, end: 'merged' } });
  expect(card.find('.sa').exists()).toBe(false);
  expect(card.findAll('.fr').map((r) => r.element.tagName)).toEqual(['DIV', 'DIV']);
  expect(card.findAll('.fr-on')).toHaveLength(0);
  expect(card.findComponent(ActivityFeed).props('marked')).toBe(-1);
});

test('a click on a pipeline step opens it in the step area; an activity row and the pipeline let go of each other', async () => {
  const card = mountCard(makeRun({
    steps: [{ name: 'brakes', kind: 'factory', at: NOW - 60_000, failed: false }, { name: 'fix', kind: 'agent', at: NOW - 12_000, failed: false }],
    session: 'fix', step: '📖 b.ts', lastStepAt: NOW - 1000, activity: [line('📖 a.ts', NOW - 9000), line('📖 b.ts', NOW - 1000)],
  }));
  await card.find('button.nd').trigger('click');
  expect(card.find('.sa [data-title]').text()).toBe('brakes');
  expect(card.findAll('.fr-on')).toHaveLength(0);
  await card.findAll('.fr')[0].trigger('click');
  expect(card.findAll('.nd.on')).toHaveLength(0);
  expect(card.find('.sa .code li').text()).toBe('a.ts');
  await card.find('button.nd').trigger('click');
  expect(card.findAll('.nd.on')).toHaveLength(1);
  expect(card.findAll('.fr-on')).toHaveLength(0);
});
